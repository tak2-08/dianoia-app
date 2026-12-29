import { isRaw, list, number, pick, type Raw, text } from '../fields'

/** One row of numbers with its name. `given` keeps what was written, for the few words that mean something ("total"). */
export interface Group {
  data: (null | number)[]
  given: unknown[]
  name: string
  /** The entry as written, when it was an object. */
  raw?: Raw
}

export interface Groups {
  groups: Group[]
  /** What each place in a row stands for; empty when nothing said so. */
  names: string[]
}

const MAX_GROUPS = 60
const MAX_VALUES = 2000

const LISTS = ['data', 'values', 'value', 'scores', 'points', 'numbers', 'stats', 'y', 'count', 'frequency', 'freq'] as const
const NAMED = ['name', 'label', 'title', 'group', 'category', 'step', 'stage', 'bin', 'range', 'interval', 'x', 'q'] as const
const SOURCES = ['series', 'datasets', 'groups', 'data', 'values', 'items', 'steps', 'stages', 'scores', 'points', 'numbers', 'stats', 'rows'] as const
const PLACES = ['x', 'labels', 'axes', 'axis', 'categories', 'indicators', 'indicator', 'dimensions', 'columns', 'keys'] as const

interface Found {
  given: unknown[]
  name: string
  names?: string[]
  raw?: Raw
}

const scalar = (value: unknown) => !isRaw(value) && !Array.isArray(value)
const filled = (value: unknown) => (Array.isArray(value) ? value.length > 0 : isRaw(value) ? Object.keys(value).length > 0 : typeof value === 'string' && value.trim() !== '')

/** A number, also in Korean units and with the accountant's minus: "8천만", "(40)", "△40", "▼ 3%". */
export function signed(value: unknown): null | number {
  if (typeof value === 'string') {
    const minus = /^\s*(?:\((.+)\)|[△▽▼](.+))\s*$/.exec(value)

    if (minus) {
      const size = signed(minus[1] ?? minus[2])

      return size === null ? null : -Math.abs(size)
    }

    const plain = value.replace(/^\s*▲/, '')

    return number(plain)
  }

  return number(value)
}

/** The figure in one place of a row: 3, "3", {value: 3} or [name, 3]. */
const figure = (value: unknown): null | number => signed(isRaw(value) ? pick(value, 'value', 'y', 'count', 'score') : Array.isArray(value) ? value.at(-1) : value)

const words = (value: unknown): string[] =>
  (Array.isArray(value) || (typeof value === 'string' && /[,|;\n]/.test(value)) ? list(value) : []).map(entry => (isRaw(entry) ? text(pick(entry, ...NAMED, 'text')) : text(Array.isArray(entry) ? entry[0] : entry)))

/** What stands behind one name: a list, "9, 5, 8", or an object of its own names. */
function row(name: string, value: unknown, raw?: Raw): Found {
  return isRaw(value) ? { given: Object.values(value), name, names: Object.keys(value), raw: raw ?? value } : { given: list(value), name, raw }
}

const single = (entries: [string, unknown][]): Found[] => [{ given: entries.map(([, value]) => value), name: '', names: entries.map(([name]) => name) }]

function fromEntries(entries: [string, unknown][]): Found[] {
  return entries.every(([, value]) => scalar(value) && (typeof value !== 'string' || !/[,|;]\s|[,|;]\D/.test(value))) ? single(entries) : entries.map(([name, value]) => row(name, value))
}

function fromObjects(entries: Raw[]): Found[] {
  const inside = (entry: Raw) => pick(entry, ...LISTS)

  // [{name: "힘", value: 9}, …] is one row; [{name: "전사", data: [9, 5]}, …] is one per entry.
  if (entries.some(entry => inside(entry) !== undefined)) {
    return entries.every(entry => scalar(inside(entry)) && !/[,|]\s*\S/.test(text(inside(entry)).replace(/\d,(?=\d{3})/g, '')))
      ? single(entries.map(entry => [text(pick(entry, ...NAMED)), inside(entry)]))
      : entries.map(entry => row(text(pick(entry, ...NAMED)), inside(entry), entry))
  }

  // {name: "전사", 힘: 9, 속도: 5}
  return entries.map(entry => {
    const own = Object.entries(entry).filter(([key, value]) => !(NAMED as readonly string[]).includes(key) && signed(value) !== null)

    return { given: own.map(([, value]) => value), name: text(pick(entry, ...NAMED)), names: own.map(([key]) => key), raw: entry }
  })
}

function parse(source: unknown): Found[] {
  if (isRaw(source)) {
    return fromEntries(Object.entries(source))
  }

  const entries = list(source).slice(0, MAX_VALUES)

  if (entries.some(isRaw)) {
    return fromObjects(entries.filter(isRaw))
  }

  if (entries.some(Array.isArray)) {
    const rows = entries.filter(entry => Array.isArray(entry))
    // "2024.01" in front of true numbers is a name too.
    const titled = rows.every(entry => typeof entry[0] === 'string' && (signed(entry[0]) === null || (entry.length > 1 && entry.slice(1).every(cell => typeof cell === 'number'))))

    return !titled
      ? rows.map(entry => ({ given: entry, name: '' }))
      : rows.every(entry => entry.length <= 2 && scalar(entry[1]))
        ? single(rows.map(entry => [text(entry[0]), entry[1]]))
        : rows.map(entry => row(text(entry[0]), entry.length === 2 ? entry[1] : entry.slice(1)))
  }

  const pair = /^([^:=：]*[^\d\s:=：][^:=：]*)[:=：]\s*(.+)$/

  if (entries.length > 0 && entries.every(entry => typeof entry === 'string' && pair.test(entry))) {
    return fromEntries(
      entries.map(entry => {
        const [, name, value] = pair.exec(entry as string)!

        return [name!.trim(), value!]
      })
    )
  }

  return [{ given: entries, name: '' }]
}

/**
 * Rows of numbers and what their places mean, however they were written: series with data, Chart.js datasets, an object of
 * lists, rows of [name, …], {name, value} pairs or plain numbers.
 */
export function readGroups(raw: Raw): Groups {
  const nested = isRaw(raw.data) && (Array.isArray(raw.data.datasets) || Array.isArray(raw.data.labels)) ? raw.data : null
  const from = nested ? { ...raw, data: undefined, datasets: nested.datasets, labels: raw.labels ?? nested.labels } : raw
  // A list of bare names is not the numbers.
  const key = SOURCES.find(name => filled(from[name]) && parse(from[name]).some(entry => entry.given.some(value => figure(value) !== null)))
  const found = key ? parse(from[key]).slice(0, MAX_GROUPS) : []
  const place = PLACES.find(name => words(from[name]).length > 0)
  const told = place ? words(from[place]) : key !== 'items' && key !== undefined ? words(from.items) : []
  const own = [...new Set(found.flatMap(entry => entry.names ?? []))].filter(name => name !== '')
  const names = told.length > 0 ? told : own
  const called = [from.names, from.legend, from.y].map(words).find(entries => entries.length > 0) ?? []

  return {
    groups: found.map((entry, index): Group => {
      // Objects may list their names in another order, or leave some out.
      const matched = entry.names && names.length > 0 && entry.names.every(name => names.includes(name)) && new Set(entry.names).size === entry.names.length
      const given = (matched ? names.map(name => (entry.names!.includes(name) ? entry.given[entry.names!.indexOf(name)] : null)) : entry.given).slice(0, MAX_VALUES)

      return {
        data: given.map(figure),
        given,
        name: entry.name || called[index] || (found.length > 1 ? String(index + 1) : ''),
        raw: entry.raw
      }
    }),
    names: names.slice(0, MAX_VALUES)
  }
}

export interface Row {
  given: unknown
  name: string
  value: null | number
}

/** One row of numbers, each with its name: what a funnel or a waterfall is made of. */
export function readRows(raw: Raw, limit = 30): Row[] {
  const { groups, names } = readGroups(raw)
  // Rows of one number each ([["방문", [1000]], …]) are one row too.
  const lone = groups.length > 1 && groups.every(entry => entry.data.length === 1)
  const values = lone ? groups.map(entry => entry.data[0]!) : (groups[0]?.data ?? [])
  const given = lone ? groups.map(entry => entry.given[0]) : (groups[0]?.given ?? [])
  const titles = lone ? groups.map(entry => entry.name) : names

  return Array.from({ length: Math.min(limit, Math.max(values.length, lone ? 0 : Math.min(names.length, values.length + 1))) }, (_value, index) => ({
    given: given[index],
    name: titles[index] || String(index + 1),
    value: values[index] ?? null
  }))
}

/** Title, note and unit are read the same way everywhere. */
export const heading = (raw: Raw) => ({ note: text(pick(raw, 'note', 'text', 'description')), title: text(raw.title), unit: text(raw.unit) })
