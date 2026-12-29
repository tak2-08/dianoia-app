import { isRaw, list, number, pairs, pick, point, type Raw, span, text } from '../draw/fields'

export type ChartType = 'area' | 'bar' | 'bubble' | 'line' | 'pie' | 'scatter'

export interface ChartSeries {
  data: (null | number)[]
  name: string
  /** Scatter and bubble: [x, y, size, label] per point. */
  points: { label: string; size: number; x: number; y: number }[]
}

export interface ChartSpec {
  /** Bars lying down, for long names. */
  horizontal: boolean
  labels: string[]
  note: string
  /** Read, but not drawn: what is past the sixth colour, or past the first series of a pie. They stay in the table. */
  rest: ChartSeries[]
  series: ChartSeries[]
  stacked: boolean
  title: string
  type: ChartType
  unit: string
  /** Names whose value was written but is no number (or, in a pie, no part of a whole). */
  unread: string[]
  xLabel: string
  yLabel: string
  yRange: [number, number] | null
}

/** Six colours are told apart safely; more series than that are not a chart anyone reads. */
export const MAX_SERIES = 6
const MAX_READ = 40
const MAX_POINTS = 2000

const TYPES: Record<string, ChartType> = {
  area: 'area',
  bar: 'bar',
  barchart: 'bar',
  bars: 'bar',
  bubble: 'bubble',
  column: 'bar',
  donut: 'pie',
  doughnut: 'pie',
  line: 'line',
  linechart: 'line',
  pie: 'pie',
  piechart: 'pie',
  scatter: 'scatter'
}

const dots = (values: unknown[]) =>
  values.slice(0, MAX_POINTS).flatMap(value => {
    const at = point(value)
    const [size, label] = isRaw(value) ? [number(pick(value, 'size', 'r', 'value')), text(pick(value, 'label', 'name'))] : Array.isArray(value) ? [number(value[2]), text(value.slice(2).find(entry => typeof entry === 'string'))] : [null, '']

    return at ? [{ label, size: Math.abs(size ?? 1), x: at[0], y: at[1] }] : []
  })

interface Source {
  data: unknown
  name: string
  /** The names or places its own values stand at. */
  own?: string[]
  sizes?: unknown[]
}

const LISTS = ['data', 'values', 'points', 'y'] as const
const TITLES = ['name', 'label', 'title', 'x', 'category', 'month', 'date', 'year', 'quarter', 'week', 'day', 'time', 'period'] as const
/** Columns that say something about a row but are not what is counted. */
const ASIDE = new Set(['color', 'id', 'index', 'order', 'percent', 'percentage', 'rank', 'ratio', 'share'])
/** Written where a number is missing on purpose. */
const BLANK = /^\s*(?:[-–—.?]|n\/?a|null|none|nan|없음|미정)?\s*$/i

const scalar = (value: unknown) => !isRaw(value) && !Array.isArray(value)
/** "1, 2, 3" but not "1,200". */
const manyIn = (value: unknown) => Array.isArray(value) || (typeof value === 'string' && /[,|;\n]\s*\S/.test(value.replace(/\d,(?=\d{3}(?!\d))/g, '')))
const holds = (entry: unknown): entry is Raw => isRaw(entry) && LISTS.some(key => manyIn(entry[key]) || isRaw(entry[key]))
const cell = (value: unknown): unknown => (isRaw(value) ? pick(value, 'y', 'value') : Array.isArray(value) ? value.at(-1) : value)
const caption = (value: unknown): string => (isRaw(value) ? caption(pick(value, 'text', 'name', 'title', 'label')) : text(value))
const sourceOf = (entry: unknown): Source => {
  if (!isRaw(entry)) {
    return { data: entry, name: '' }
  }

  const data = pick(entry, ...LISTS)
  const values = Array.isArray(data) ? data : []

  const own = Array.isArray(entry.x)
    ? entry.x.map(text)
    : isRaw(data)
      ? Object.keys(data)
      : values.every(value => isRaw(value) || (Array.isArray(value) && value.length > 1))
        ? values.map(value => (isRaw(value) ? text(pick(value, 'x', 'name', 'label')) : text((value as unknown[])[0])))
        : []

  return { data: isRaw(data) ? Object.values(data) : data, name: text(pick(entry, 'name', 'label', 'title')), own, sizes: Array.isArray(entry.size) ? entry.size : undefined }
}

/** The names under an axis: a list, "a, b", or the axis of ECharts and ApexCharts with its list inside. */
function axisNames(value: unknown): string[] {
  if (isRaw(value)) {
    return axisNames(pick(value, 'data', 'categories', 'labels'))
  }

  if (Array.isArray(value) && isRaw(value[0]) && (Array.isArray(value[0].data) || Array.isArray(value[0].categories))) {
    return axisNames(value[0])
  }

  return Array.isArray(value) || (typeof value === 'string' && /[,|]/.test(value)) ? list(value).filter(scalar).map(text) : []
}

interface Table {
  names: string[]
  sources: Source[]
}

/** [{month: "1월", sales: 3, cost: 2}, …]: one column names the rows, every other column of numbers is a series. */
function fromRecords(rows: Raw[]): Table {
  const keys = [...new Set(rows.flatMap(row => Object.keys(row)))].slice(0, MAX_READ * 2)
  const wordy = (test: (value: string) => boolean) => keys.find(key => rows.some(row => typeof row[key] === 'string' && test(row[key])))
  const title = TITLES.find(key => keys.includes(key)) ?? wordy(value => number(value) === null) ?? (keys.length > 1 ? wordy(value => /[^\d.,\s%+-]/.test(value)) : undefined)
  const counted = keys.filter(key => key !== title && rows.some(row => number(row[key]) !== null))
  const main = counted.filter(key => !ASIDE.has(key))
  const used = main.length > 0 ? main : counted

  return { names: title ? rows.map(row => text(row[title])) : [], sources: used.map(key => ({ data: rows.map(row => row[key]), name: used.length > 1 ? key : '' })) }
}

/** [["1월", 3, 2], …], under a first row of headings or not. */
function fromRows(rows: unknown[][], told: string[]): Table {
  const headed = rows.length > 1 && rows[0]!.length > 1 && rows[0]!.every(value => typeof value === 'string' && number(value) === null) && rows.slice(1).some(row => row.slice(1).some(value => number(value) !== null))
  const body = headed ? rows.slice(1) : rows
  const names = headed ? rows[0]!.slice(1).map(text) : told
  const wide = Math.min(MAX_READ, Math.max(...body.map(row => row.length)))
  const columns = Array.from({ length: wide - 1 }, (_value, index) => index + 1).filter(at => at === 1 || body.some(row => number(row[at]) !== null))

  return { names: body.map(row => text(row[0])), sources: columns.map((at, index) => ({ data: body.map(row => row[at]), name: columns.length > 1 ? (names[index] ?? '') : '' })) }
}

const PAIR = /^([^:：]*[^\d:：\s][^:：]*)[:：]\s*(\S.*)$/

function fromList(direct: unknown, labels: string[], told: string[]): Table {
  if (isRaw(direct)) {
    const entries = Object.entries(direct)

    // {"2023": [1, 2], "2024": [3, 4]}
    return entries.some(([, value]) => manyIn(value))
      ? { names: [], sources: entries.map(([name, data]) => ({ data, name })) }
      : { names: entries.map(([name]) => name), sources: [{ data: entries.map(([, value]) => value), name: '' }] }
  }

  const entries = list(direct).slice(0, MAX_POINTS)
  const records = entries.filter(isRaw)

  if (records.length > 0 && entries.every(entry => isRaw(entry) || entry === null)) {
    return fromRecords(records)
  }

  const rows = entries.filter(entry => Array.isArray(entry))

  if (rows.length > 0 && rows.length === entries.length) {
    if (rows.every(row => typeof row[0] === 'string' && row.length > 1)) {
      return fromRows(rows, told)
    }

    // A grid of plain numbers: a row for each series, unless only its columns fit the names.
    if (told.length > 0 || (labels.length > 0 && rows.every(row => row.length > 1))) {
      const across = told.length > 0 ? told.length !== rows.length && rows.every(row => row.length === told.length) : rows.length === labels.length && rows.some(row => row.length !== labels.length)
      const grid = across ? rows[0]!.map((_value, at) => rows.map(row => row[at])) : rows

      return { names: [], sources: grid.map(data => ({ data, name: '' })) }
    }
  }

  if (entries.length > 0 && entries.every(entry => typeof entry === 'string' && PAIR.test(entry))) {
    const parts = entries.map(entry => PAIR.exec(entry as string)!)

    return { names: parts.map(part => part[1]!.trim()), sources: [{ data: parts.map(part => part[2]), name: '' }] }
  }

  return entries.some(entry => isRaw(entry) || (Array.isArray(entry) && typeof entry[0] === 'string'))
    ? { names: pairs(entries).map(([name]) => name), sources: [{ data: pairs(entries).map(([, value]) => value), name: '' }] }
    : { names: [], sources: [sourceOf({ data: entries })] }
}

/** The values of each series put under the same names, when each came with its own. */
function lineUp(sources: Source[], labels: string[]): Table | null {
  const own = sources.map(source => source.own ?? [])

  if (own.length === 0 || own.some(names => names.length === 0 || names.includes('') || new Set(names).size < names.length)) {
    return null
  }

  const all = [...new Set(own.flat())]
  const names = labels.length === 0 ? all : all.every(name => labels.includes(name)) ? labels : null

  return names && { names, sources: sources.map((source, index) => {
    const places = new Map(own[index]!.map((name, at) => [name, at]))
    const values = list(source.data)

    return { ...source, data: names.map(name => (places.has(name) ? values[places.get(name)!] : undefined)) }
  }) }
}

/** Dots given as pairs, or as one list of x and one of y. */
function dotsOf(source: Source, raw: Raw): ChartSeries['points'] {
  const values = list(source.data)
  const across = source.own?.length === values.length && values.every(scalar) ? source.own : Array.isArray(raw.x) ? raw.x : []

  if (across.length === 0 || !values.every(scalar)) {
    return dots(values)
  }

  const sizes = source.sizes ?? list(pick(raw, 'size', 'sizes'))
  const names = Array.isArray(raw.labels) ? raw.labels : []

  return dots(values.map((value, index) => ({ label: names[index], size: sizes[index], x: across[index], y: value })))
}

const bare = ({ data, name, points }: ChartSeries): ChartSeries => ({ data, name, points })
const oneNumber = (entry: unknown) => isRaw(entry) && [entry.data, entry.values].some(value => Array.isArray(value) && value.length === 1 && scalar(value[0]))

/**
 * A chart of numbers over names. Read in the short form the model is taught (x, series[].data), as Chart.js, ECharts and
 * Plotly write it, as {x: […], y: […]}, as rows ({name, value} or {month, sales, cost}), or as an object of names and numbers.
 */
export function readChart(raw: Raw, given = ''): ChartSpec {
  const chartJs = isRaw(raw.data) && (Array.isArray(raw.data.datasets) || Array.isArray(raw.data.labels)) ? raw.data : {}
  const type = TYPES[given] ?? TYPES[text(raw.type).toLowerCase()] ?? 'bar'
  const dotted = type === 'scatter' || type === 'bubble'
  const places = [raw.data, raw.values, raw.value, raw.y, raw.slices, raw.points, raw.items].filter(entry => entry !== raw.data || Object.keys(chartJs).length === 0)
  const figured = (entry: unknown) => (isRaw(entry) ? Object.keys(entry).length > 0 : (Array.isArray(entry) || manyIn(entry)) && list(entry).some(value => !scalar(value) || number(value) !== null || PAIR.test(text(value))))
  let direct = places.find(figured)
  let sets = [raw.series, chartJs.datasets, raw.datasets].map(entry => (Array.isArray(entry) ? entry : isRaw(entry) ? (holds(entry) ? [entry] : pairs(entry).map(([name, data]) => ({ data, name }))) : [])).find(entries => entries.length > 0) ?? []
  let told: string[] = []

  const labels =
    [raw.x, raw.labels, raw.categories, chartJs.labels, raw.names, raw.xaxis, isRaw(raw.yaxis) ? raw.yaxis : undefined, raw.items === direct ? undefined : raw.items].map(axisNames).find(entries => entries.length > 0) ?? []

  if (sets.length > 0 && sets.every(scalar)) {
    // Names alone, with the numbers beside them; or else the numbers themselves.
    told = direct === undefined ? [] : sets.map(text)
    direct ??= sets
    sets = []
  } else if (sets.length > 0 && sets.every(isRaw) && !sets.some(holds) && labels.length !== 1) {
    // Rows under another name: "series": [{"name": "식비", "value": 60}, …].
    direct = sets
    sets = []
  } else if (sets.length === 0 && Array.isArray(direct) && direct.some(holds)) {
    sets = direct
  }

  if (type === 'pie' && sets.length > 1 && sets.every(oneNumber)) {
    direct = sets.map(entry => ({ name: sourceOf(entry).name, value: list(sourceOf(entry).data)[0] }))
    sets = []
  }

  const read: Table = sets.length > 0 ? { names: [], sources: sets.map(sourceOf) } : dotted ? { names: [], sources: [{ data: direct, name: '' }] } : fromList(direct, labels, told)
  const { names, sources } = (!dotted && lineUp(read.sources, labels)) || read

  // "series": ["사과", "배"], "data": [3, 5]: names of the bars, not of the series.
  const [only] = sources
  const beside = told.length > 1 && sources.length === 1 && labels.length === 0 && list(only!.data).length === told.length ? told : []

  const all = sources.slice(0, MAX_READ).map((source, index): ChartSeries & { given: unknown[] } => {
    const values = dotted ? [] : list(source.data).slice(0, MAX_POINTS).map(cell)

    return {
      data: values.map(number),
      given: values,
      name: source.name || (beside.length > 0 ? '' : told[index]) || (sources.length > 1 ? String(index + 1) : ''),
      points: dotted ? dotsOf(source, raw) : []
    }
  })

  if (!all.some(entry => entry.points.length > 0 || entry.data.some(value => value !== null))) {
    throw new Error(dotted ? 'The points need numbers: "data": [[1, 2], [3, 4]]' : 'The chart has no numbers: give "series": [{"name": "A", "data": [1, 2]}]')
  }

  const size = Math.max(0, ...all.map(entry => entry.data.length))
  const called = [names, beside, labels, only?.own ?? []].find(entries => entries.some(Boolean)) ?? []
  const steps = Array.from({ length: size }, (_value, index) => called[index] || String(index + 1))
  const drawn = type === 'pie' ? 1 : MAX_SERIES
  const missing = (value: null | number, written: unknown) => (type === 'pie' ? value === null || value < 0 : value === null && !(written === undefined || written === null || BLANK.test(text(written))))

  return {
    horizontal: raw.horizontal === true || /^(?:h|y)/i.test(text(pick(raw, 'orientation', 'direction', 'indexaxis'))) || (isRaw(raw.options) && raw.options.indexaxis === 'y') || (isRaw(raw.yaxis) && axisNames(raw.yaxis).length > 0),
    labels: steps,
    note: text(pick(raw, 'note', 'text')),
    rest: all.slice(drawn).map(bare),
    series: all.slice(0, drawn).map(bare),
    stacked: raw.stacked === true,
    title: text(raw.title),
    type,
    unit: text(raw.unit),
    unread: all.slice(0, drawn).flatMap(entry => entry.data.flatMap((value, index) => (missing(value, entry.given[index]) ? [drawn > 1 && all.length > 1 ? `${entry.name} ${steps[index]}` : steps[index]!] : []))),
    xLabel: caption(pick(raw, 'xlabel', 'xtitle', 'xaxis')) || (typeof raw.x === 'string' && !/[,|]/.test(raw.x) ? text(raw.x) : ''),
    // What the numbers are counted in stands at the top of the axis when nothing else does.
    yLabel: caption(pick(raw, 'ylabel', 'ytitle', 'yaxis')) || (typeof raw.y === 'string' && !manyIn(raw.y) ? text(raw.y) : '') || (type === 'pie' || text(raw.unit) === '%' ? '' : text(raw.unit)),
    yRange: span(pick(raw, 'range', 'yrange'))
  }
}

/** About `count` round steps covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) {
    return [min]
  }

  const rough = (max - min) / count
  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find(factor => factor * magnitude >= rough) ?? 10) * magnitude
  const first = Math.floor(min / step + 1e-9)
  const last = Math.ceil(max / step - 1e-9)

  return Array.from({ length: last - first + 1 }, (_value, index) => Number(((first + index) * step).toPrecision(12)))
}

const plain = (value: null | number | undefined) => (value === null || value === undefined || !Number.isFinite(value) ? '' : String(Number(value.toPrecision(8))))

/** The rows a table or a CSV file shows. */
export function chartTable(spec: ChartSpec): { head: string[]; rows: string[][] } {
  if (spec.type === 'scatter' || spec.type === 'bubble') {
    const sized = spec.type === 'bubble'

    return {
      head: ['', spec.xLabel || 'x', spec.yLabel || 'y', ...(sized ? ['●'] : [])],
      rows: [...spec.series, ...spec.rest].flatMap(entry => entry.points.map(dot => [dot.label || entry.name, plain(dot.x), plain(dot.y), ...(sized ? [plain(dot.size)] : [])]))
    }
  }

  const all = [...spec.series, ...spec.rest]

  return {
    head: [spec.xLabel, ...all.map(entry => entry.name || spec.unit)],
    rows: spec.labels.map((label, index) => [label, ...all.map(entry => plain(entry.data[index]))])
  }
}

/** Spreadsheet programs run a cell that starts with one of these; a quote in front keeps it text. */
export const toCsv = ({ head, rows }: { head: string[]; rows: string[][] }): string =>
  `\uFEFF${[head, ...rows]
    .map(row => row.map(cell => `"${(/^[=+@\t\r]|^-(?![\d.])/.test(cell) ? `'${cell}` : cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n')}`
