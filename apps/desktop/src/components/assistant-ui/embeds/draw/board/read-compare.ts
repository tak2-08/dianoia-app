import { isRaw, number, pick, type Raw, text } from '../fields'

import { squash } from './read-table'
import { figures, isBlank, lines, NAMES, teach, tidyText, yesNo } from './words'

const MOST_ITEMS = 8
const MOST_ROWS = 60
const EXAMPLE = '{"type":"compare","items":["전기차","하이브리드"],"rows":[["연료비","낮음","중간"],["충전소 필요","예","아니요"]]}'

export interface CompareRow {
  /** The place of the item that wins this row, when the block says so. */
  best: null | number
  cells: string[]
  /** 0 to 1 per cell when the whole row is figures that can share a scale. */
  lengths: (null | number)[] | null
  /** Whether the row is answered with yes and no. */
  marks: boolean
  name: string
  /** Whether every item says the same. */
  same: boolean
}

export interface CompareSpec {
  best: null | number
  items: string[]
  rows: CompareRow[]
}

const NOT_FEATURES = new Set([...NAMES, 'color', 'icon', 'id', 'type', 'best'])
/** What a row object may call its feature. */
const FEATURE = ['feature', 'criterion', 'aspect', 'category', 'key', 'what', 'question', 'q', '기준', '질문', '구분', '비교항목', '비교 항목', '항목']
/** A word that stands over the features, not a thing compared. */
const HEADING = /^(?:|(?:비교|주요)?\s*(?:항목|구분|기준|특징|특성|요소|분류|질문|내용|속성|차이점?)|비교|(?:comparison\s*)?(?:features?|categor(?:y|ies)|criteri(?:a|on)|aspects?|items?|attributes?|factors?|metrics?|propert(?:y|ies)|questions?|what|topics?|specs?))$/i
const FIGURE = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })

function cell(value: unknown): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? FIGURE.format(value) : ''
  }

  // Several points in one cell keep a line each.
  return Array.isArray(value) ? value.map(cell).filter(Boolean).join('\n') : isRaw(value) ? cell(pick(value, 'value', 'text', 'name', 'label')) : tidyText(value)
}

const nameOf = (value: unknown): string => (isRaw(value) ? tidyText(pick(value, ...NAMES)) : tidyText(value))

/** Features written inside each item: {"name": "전기차", "연료비": "낮음"} or {"name": …, "features": {…}}. */
function fromItems(items: Raw[], wanted: readonly string[]): [string, unknown[]][] {
  const inner = items.map(item => pick(item, 'features', 'values', 'data', 'specs', 'properties', 'attributes', 'details', 'points', 'items'))

  // Lists in the order of the features, or just points to read.
  if (inner.some(Array.isArray)) {
    const lists = inner.map(entry => (Array.isArray(entry) ? entry : []))

    return wanted.length > 0 ? wanted.map((name, at) => [name, lists.map(entry => entry[at])]) : [['', lists]]
  }

  const maps = items.map((item, at) => (isRaw(inner[at]) ? inner[at] : Object.fromEntries(Object.entries(item).filter(([key]) => !NOT_FEATURES.has(key)))))
  const keys = [...new Set(maps.flatMap(map => Object.keys(map)))]

  return keys.map(key => [wanted.find(name => squash(name) === squash(key)) ?? key, maps.map(map => map[key])])
}

export function readCompare(raw: Raw): CompareSpec {
  const sides = pick(raw, 'left') !== undefined && pick(raw, 'right') !== undefined ? [raw.left, raw.right] : pick(raw, 'a') !== undefined && pick(raw, 'b') !== undefined ? [raw.a, raw.b] : undefined
  let given = pick(raw, 'items', 'options', 'columns', 'headers', 'products', 'things', 'subjects', 'choices', 'names', 'x', '대상', '비교대상') ?? sides
  let rowsGiven = pick(raw, 'rows', 'features', 'criteria', 'points', 'aspects', 'values', 'data', 'comparison', 'categories', '기준', '비교')

  // {"전기차": {"연료비": …}, "하이브리드": {…}}
  if (isRaw(given)) {
    given = Object.entries(given).map(([name, value]) => (isRaw(value) ? { name, ...value } : { name, features: Array.isArray(value) ? value : [value] }))
  }

  if (given === undefined && isRaw(rowsGiven) && Object.values(rowsGiven).every(isRaw)) {
    given = Object.entries(rowsGiven).map(([name, value]) => ({ name, features: value }))
    rowsGiven = undefined
  }

  const things = lines(given)
  let items = things.map(nameOf)
  const holders = things.filter(isRaw)
  let table: [string, unknown[]][] = []

  const rows = isRaw(rowsGiven) && !Object.values(rowsGiven).every(isRaw) ? Object.entries(rowsGiven).map(([name, value]) => [name, ...(Array.isArray(value) ? value : [value])]) : lines(rowsGiven)

  // Items that carry their own features; `rows` is then only a list of the features' names.
  if (holders.length === things.length && holders.length > 0 && !rows.some(row => Array.isArray(row) || isRaw(row))) {
    table = fromItems(holders, rows.map(nameOf))
  }

  if (table.length === 0) {
    table = rows.flatMap((row): [string, unknown[]][] => {
      if (Array.isArray(row)) {
        return [[nameOf(row[0]), row.slice(1)]]
      }

      if (isRaw(row)) {
        const holds = new Set(items.map(squash))
        // Failing a known word, the field that is none of the things compared.
        const spare = Object.keys(row).find(key => !holds.has(squash(key)) && !NOT_FEATURES.has(key) && typeof row[key] === 'string')
        const values = pick(row, 'values', 'cells', 'data', 'items', 'value')
        const own = items.map(item => row[squash(item)] ?? row[item])
        const owned = own.some(value => value !== undefined)
        const name = nameOf(row) || text(pick(row, ...FEATURE)) || (owned && spare ? tidyText(row[spare]) : '')

        return [[name, owned ? own : Array.isArray(values) ? values : isRaw(values) ? items.map(item => values[item] ?? values[squash(item)]) : Object.entries(row).filter(([key]) => !NOT_FEATURES.has(key) && !FEATURE.includes(key)).map(([, value]) => value)]]
      }

      const [name, ...rest] = text(row).split(/\s*[|\t]\s*|\s*[:：]\s+/).filter(Boolean)
      const values = rest.length === 1 && items.length > 1 ? rest[0]!.split(/\s*(?:,|\/| vs\.? )\s*/) : rest

      return name && values.length > 0 ? [[tidyText(name), values]] : []
    })
  }

  // The heading over the features counted among the items: ["항목", "전기차", "하이브리드"].
  const widest = Math.max(0, ...table.map(([, cells]) => cells.length))

  if (items.length === widest + 1 && widest > 0) {
    if (HEADING.test(items[0]!) || !rows.every(row => Array.isArray(row) && row.length === items.length)) {
      items = items.slice(1)
    } else {
      // Rows of values alone: [["1500원", "1400원"]] under ["버스", "지하철"].
      table = table.map(([first, cells]) => ['', [first, ...cells]])
    }
  }

  // The criteria written where the things compared belong: a wrong name over a column is worse than none.
  const criteria = new Set(table.map(([name]) => squash(name)))

  if (items.length > 1 && items.filter(item => criteria.has(squash(item))).length * 2 >= items.length) {
    const named = text(raw.title).split(/\s+(?:vs\.?|versus|대)\s+/i).filter(Boolean)
    items = named.length === widest ? named : Array.from({ length: widest }, (_item, at) => String(at + 1))
  }

  // No items: the first row names them.
  if (items.length === 0 && table.length > 1) {
    items = table[0]![1].map(nameOf)
    table = table.slice(1)
  }

  while (items.length < Math.min(widest, MOST_ITEMS)) {
    items.push(String(items.length + 1))
  }

  items = items.slice(0, MOST_ITEMS)
  table = table.filter(([, cells]) => cells.some(value => cell(value) !== '')).slice(0, MOST_ROWS)

  if (items.length === 0 || table.length === 0) {
    throw teach('A comparison needs "items" and "rows", each row a feature and one value per item', EXAMPLE)
  }

  const place = (value: unknown): null | number => {
    const name = squash(nameOf(value))
    const at = name ? items.findIndex(item => squash(item) === name) : -1
    const counted = number(value)

    return at >= 0 ? at : counted !== null && Number.isInteger(counted) && counted >= 1 && counted <= items.length ? counted - 1 : null
  }

  const best = pick(raw, 'best', 'winner', 'recommended', 'recommend', 'highlight', 'pick', '추천', '승자')
  const perRow = isRaw(best) ? best : null

  return {
    best: perRow || Array.isArray(best) ? null : place(best),
    items: items.map((item, at) => item || String(at + 1)),
    rows: table.map(([name, given], at) => {
      const cells = items.map((_item, column) => cell(given[column]))
      const read = figures(cells)
      const enough = read && read.filter(value => value !== null).length > 1 && read.every(value => value === null || value >= 0)
      const high = enough ? Math.max(...read.map(value => value ?? 0)) : 0
      const spoken = cells.filter(value => !isBlank(value))

      return {
        best: perRow ? place(perRow[squash(name)] ?? perRow[name]) : Array.isArray(best) ? place(best[at]) : null,
        cells,
        lengths: enough && high > 0 && !read.every(value => value === read[0]) ? read.map(value => (value === null ? null : value / high)) : null,
        marks: spoken.length > 0 && spoken.some(value => yesNo(value) !== null) && spoken.every(value => yesNo(value) !== null || value.length > 1),
        name,
        same: items.length > 1 && cells.every(value => squash(value) === squash(cells[0]!))
      }
    })
  }
}

export type CompareLook = 'cards' | 'scroll' | 'side' | 'stacked'

/** How the comparison fits: names at the side, names above each row, one card per item, or a table to scroll. */
export function compareLook(width: number, items: number): CompareLook {
  const names = Math.min(160, width * 0.24)

  return (width - names) / items >= 112 ? 'side' : width / items >= 130 ? 'stacked' : width < 560 ? 'cards' : 'scroll'
}
