import { isRaw, pick, type Raw, text } from '../fields'

import { figures, isBlank, lines, teach, tidyText } from './words'

const MOST_ROWS = 500
const MOST_COLUMNS = 30
const EXAMPLE = '{"type":"table","columns":["행성","지름(km)"],"rows":[["수성",4879],["금성",12104]]}'

export interface TableColumn {
  /** Figures worth a bar: years are not. */
  barred: boolean
  /** The figures behind the cells when all of them are figures; sorted and drawn as such. */
  figures: (null | number)[] | null
  name: string
}

export interface TableSpec {
  columns: TableColumn[]
  /** The place of a closing "합계" row, which stays last however the rest is sorted. */
  last: null | number
  /** How many rows the block had, when more than are shown. */
  of: number
  rows: string[][]
}

/** Keys arrive in lower case without separators; a column's title is compared the same way. */
export const squash = (name: string) => name.trim().toLowerCase().replace(/[\s_-]+/g, '')

const plainNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 10 })
const yearOf = (value: unknown) => (typeof value === 'number' ? value : /^\d{4}년?$/.test(text(value)) ? Number.parseInt(text(value), 10) : Number.NaN)

/** A cell as text. Figures get their thousands separators, except in a column of years. */
function cellText(value: unknown, years: boolean, ko: boolean): string {
  if (typeof value === 'number') {
    return !Number.isFinite(value) ? '' : years || (Math.abs(value) > 0 && Math.abs(value) < 1e-9) || Math.abs(value) >= 1e15 ? String(value) : plainNumber.format(value)
  }

  if (typeof value === 'boolean') {
    return value ? (ko ? '예' : 'Yes') : ko ? '아니요' : 'No'
  }

  if (Array.isArray(value)) {
    return value.map(entry => cellText(entry, years, ko)).filter(Boolean).join(', ')
  }

  return isRaw(value) ? cellText(pick(value, 'value', 'text', 'name', 'label'), years, ko) : tidyText(value)
}

function columnName(value: unknown): { key: string; name: string } {
  if (isRaw(value)) {
    const key = text(pick(value, 'key', 'dataindex', 'field', 'accessor', 'id'))
    const name = tidyText(pick(value, 'title', 'label', 'name', 'header', 'headername')) || key
    const unit = text(value.unit)

    return { key: key || name, name: unit && !name.includes(unit) ? `${name} (${unit})` : name }
  }

  return { key: tidyText(value), name: tidyText(value) }
}

/** "| a | b |" lines, "a, b" lines or tabs. */
function splitRow(line: string): string[] {
  const inner = line.trim().replace(/^\||\|$/g, '')

  return inner.split(inner.includes('|') ? '|' : inner.includes('\t') ? '\t' : /,(?!\d{3}(?!\d))\s*/).map(cell => cell.trim())
}

export function readTable(raw: Raw, ko = true): TableSpec {
  let heads = lines(pick(raw, 'columns', 'headers', 'header', 'head', 'cols', 'fields', 'columnnames', '열', '머리글')).map(columnName)
  let given = pick(raw, 'rows', 'data', 'items', 'body', 'values', 'records', 'entries', 'table', 'text', '행')

  if (typeof given === 'string') {
    given = given.split('\n').filter(line => line.trim() && !/^[\s|:-]+$/.test(line))
  }

  let body: unknown[] = Array.isArray(given) ? given : []

  if (isRaw(given)) {
    const entries = Object.entries(given)

    // {"행성": [..], "지름": [..]} is written by column; {"수성": [..], "금성": [..]} beside given columns is by row.
    if (entries.every(([, value]) => Array.isArray(value)) && heads.length === 0) {
      heads = entries.map(([name]) => ({ key: name, name }))
      body = Array.from({ length: Math.max(0, ...entries.map(([, value]) => (value as unknown[]).length)) }, (_none, at) => entries.map(([, value]) => (value as unknown[])[at]))
    } else {
      body = entries.map(([name, value]) => (isRaw(value) && heads.length > 0 ? { [squash(heads[0]!.key)]: name, ...value } : [name, ...(Array.isArray(value) ? value : isRaw(value) ? Object.values(value) : [value])]))
    }
  }

  // One row not wrapped in a list of rows.
  if (body.length > 0 && body.every(entry => !Array.isArray(entry) && !isRaw(entry) && !/[|\t,]/.test(text(entry)))) {
    body = heads.length === 1 ? body.map(entry => [entry]) : heads.length > 1 && body.length % heads.length === 0 ? Array.from({ length: body.length / heads.length }, (_none, at) => body.slice(at * heads.length, (at + 1) * heads.length)) : [body]
  }

  const ofRaws = body.filter(isRaw)

  if (heads.length === 0 && ofRaws.length > 0) {
    heads = [...new Set(ofRaws.flatMap(row => Object.keys(row)))].slice(0, MOST_COLUMNS).map(name => ({ key: name, name }))
  }

  let rows: unknown[][] = body.slice(0, MOST_ROWS + 1).map(row => {
    if (Array.isArray(row)) {
      return row
    }

    if (!isRaw(row)) {
      return splitRow(text(row))
    }

    const cells = pick(row, 'cells', 'values')
    const own = heads.map(({ key, name }) => row[squash(key)] ?? row[squash(name)])

    return own.some(cell => cell !== undefined) ? own : Array.isArray(cells) ? [...(row.name === undefined ? [] : [row.name]), ...cells] : Object.values(row)
  })

  if (heads.length === 0 && rows.length > 1) {
    heads = rows[0]!.map(columnName)
    rows = rows.slice(1)
  }

  // The head repeated as the first row, or rows named without a column for the names.
  if (rows.length > 1 && heads.length > 0 && rows[0]!.length === heads.length && rows[0]!.every((cell, at) => squash(text(cell)) === squash(heads[at]!.name))) {
    rows = rows.slice(1)
  }

  const widest = Math.min(MOST_COLUMNS, Math.max(heads.length, ...rows.map(row => row.length)))

  if (heads.length > 0 && rows.length > 0 && rows.every(row => row.length === heads.length + 1)) {
    heads = [{ key: '', name: '' }, ...heads]
  }

  while (heads.length < widest) {
    heads.push({ key: '', name: '' })
  }

  rows = rows.filter(row => row.some(cell => cell !== null && cell !== undefined && cell !== ''))

  if (heads.length === 0 || rows.length === 0) {
    throw teach('A table needs "columns" and "rows"', EXAMPLE)
  }

  heads = heads.slice(0, MOST_COLUMNS)
  const of = Math.max(rows.length, body.length > MOST_ROWS ? body.length : 0)
  rows = rows.slice(0, MOST_ROWS)

  const years = heads.map(({ name }, at) => {
    const column = rows.map(row => row[at]).filter(cell => !isBlank(text(cell))).map(yearOf)

    return column.length > 0 && column.every(year => Number.isInteger(year) && year >= 1000 && year <= 2200) && (/년|연도|year|개봉|출생|발매|설립/i.test(name) || column.every(year => year >= 1500 && year <= 2100 && year % 100 !== 0))
  })

  const shown = rows.map(row => heads.map((_head, at) => cellText(row[at], years[at]!, ko)))
  const closing = shown.length > 2 && /^(?:합계|총계|총합|계|전체|소계|total|sum|합)$/i.test(shown.at(-1)![0]!) ? shown.length - 1 : null

  return {
    columns: heads.map(({ name }, at) => {
      const cells = shown.map(row => row[at]!)

      const read = figures(cells)

      return { barred: Boolean(read) && !years[at], figures: read, name }
    }),
    last: closing,
    of,
    rows: shown
  }
}

export interface Sorting {
  column: number
  down: boolean
}

const collator = new Intl.Collator('ko', { numeric: true })

/** The order of the rows: as written until something is asked for; empty cells and the total stay at the end. */
export function sortedRows(spec: TableSpec, sorting: null | Sorting, filter = ''): number[] {
  const wanted = filter.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const order = spec.rows.flatMap((row, at) => (at !== spec.last && wanted.every(word => row.some(cell => cell.toLowerCase().includes(word))) ? [at] : []))

  if (sorting) {
    const { column, down } = sorting
    const read = spec.columns[column]!.figures
    const blank = (at: number) => (read ? read[at] === null : isBlank(spec.rows[at]![column]!))
    const compare = (a: number, b: number) => (read ? read[a]! - read[b]! : collator.compare(spec.rows[a]![column]!, spec.rows[b]![column]!))
    order.sort((a, b) => Number(blank(a)) - Number(blank(b)) || (blank(a) ? 0 : (down ? -1 : 1) * compare(a, b)) || a - b)
  }

  return spec.last !== null && wanted.length === 0 ? [...order, spec.last] : order
}

/** Where a figure's bar starts and ends across its cell, in parts of the whole; the total is left out of the scale. */
export function barsOf(spec: TableSpec, column: number): ([number, number] | null)[] {
  const read = spec.columns[column]!.figures

  if (!read || !spec.columns[column]!.barred) {
    return spec.rows.map(() => null)
  }

  const within = read.filter((value, at): value is number => value !== null && at !== spec.last)
  const low = Math.min(0, ...within)
  const high = Math.max(0, ...within)
  const reach = high - low || 1

  return read.map((value, at) => (value === null || at === spec.last || value === 0 ? null : [(Math.min(0, value) - low) / reach, (Math.max(0, value) - low) / reach]))
}

