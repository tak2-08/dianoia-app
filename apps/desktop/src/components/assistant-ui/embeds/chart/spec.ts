import { compileExpression, type Evaluate } from './expression'

export type ChartType = 'area' | 'bar' | 'function' | 'line' | 'pie' | 'scatter'

export interface ChartSeries {
  data: (null | number)[]
  name: string
  /** Scatter: one [x, y] per point. */
  points: [number, number][]
  evaluate?: Evaluate
}

export interface ChartParam {
  max: number
  min: number
  name: string
  step: number
  value: number
}

export interface ChartSpec {
  domain: [number, number]
  /** Bars lying down, for long names. */
  horizontal: boolean
  labels: string[]
  params: ChartParam[]
  series: ChartSeries[]
  stacked: boolean
  title: string
  type: ChartType
  unit: string
  xLabel: string
  yLabel: string
  yRange: [number, number] | null
}

export const MAX_SERIES = 6
const MAX_POINTS = 2000

const TYPES: Record<string, ChartType> = {
  area: 'area',
  bar: 'bar',
  column: 'bar',
  donut: 'pie',
  doughnut: 'pie',
  function: 'function',
  histogram: 'bar',
  line: 'line',
  pie: 'pie',
  plot: 'function',
  scatter: 'scatter'
}

type Raw = Record<string, unknown>

const isRaw = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '')

/** A number, also written as "1,200" or "35%"; null for a gap. */
function number(value: unknown): null | number {
  if (value === null || value === undefined || value === '') {
    return null
  }

  const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[,\s%]/g, ''))

  return Number.isFinite(parsed) ? parsed : null
}

/** JSON as models write it: comments and trailing commas are forgiven, nothing is run. */
export function readLooseJson(source: string): unknown {
  try {
    return JSON.parse(source)
  } catch {
    // Strings are matched first, so a "//" inside one stays.
    const cleaned = source
      .replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_all, quoted?: string) => quoted ?? '')
      .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (_all, quoted?: string, end?: string) => quoted ?? end ?? '')

    return JSON.parse(cleaned)
  }
}

function pair(value: unknown): [number, number] | null {
  const [a, b] = list(value).map(number)

  return a !== null && b !== null && a !== undefined && b !== undefined && a < b ? [a, b] : null
}

function point(value: unknown): [number, number] | null {
  const [x, y] = isRaw(value) ? [number(value.x), number(value.y)] : list(value).map(number)

  return x === null || y === null || x === undefined || y === undefined ? null : [x, y]
}

/** The next smaller round step, so a slider passes through 1, 2.5 and 0. */
function roundStep(rough: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(rough) + 1e-9)

  return Number((([5, 2, 1].find(factor => factor * magnitude <= rough * (1 + 1e-9)) ?? 1) * magnitude).toPrecision(6))
}

function readParams(value: unknown): ChartParam[] {
  return Object.entries(isRaw(value) ? value : {}).flatMap(([name, raw]) => {
    const [start, low, high, by] = isRaw(raw)
      ? [number(raw.value ?? raw.default), number(raw.min), number(raw.max), number(raw.step)]
      : Array.isArray(raw)
        ? raw.map(number)
        : [number(raw)]

    if (start === null || start === undefined || !/^[a-zA-Zθ]\w*$/.test(name) || name === 'x') {
      return []
    }

    const reach = Math.max(1, Math.abs(start) * 2)
    const min = Math.min(low ?? start - reach, start)
    const max = Math.max(high ?? start + reach, start)

    return min < max ? [{ max, min, name, step: by && by > 0 ? by : roundStep((max - min) / 100), value: start }] : []
  })
}

/**
 * A chart from the text of a ```chart block, or an error that says what is wrong. Two shapes are read: the short one the
 * model is taught (x, series[].data) and the Chart.js one it may remember (data.labels, data.datasets).
 */
export function parseChartSpec(source: string): ChartSpec {
  const raw = readLooseJson(source)

  if (!isRaw(raw)) {
    throw new Error('Not a chart')
  }

  const chartJs = isRaw(raw.data) ? raw.data : {}
  const type = TYPES[text(raw.type).toLowerCase()]

  if (!type) {
    throw new Error(`Unknown chart type "${text(raw.type)}"`)
  }

  const given = [raw.series, chartJs.datasets, raw.datasets].map(list).find(entries => entries.length > 0) ?? []
  // One unnamed series may be given as plain numbers, or as {name, value} rows.
  const direct = list(raw.data).length > 0 ? list(raw.data) : list(raw.values)
  const rows = direct.filter(isRaw).filter(row => 'value' in row)
  const params = readParams(raw.params)
  const names = ['x', ...params.map(param => param.name)]

  const sources: Raw[] =
    given.length > 0
      ? given.map(entry => (isRaw(entry) ? entry : Array.isArray(entry) ? { data: entry } : { expr: entry }))
      : raw.expr
        ? [{ expr: raw.expr, name: raw.name }]
        : [{ data: rows.length > 0 ? rows.map(row => row.value) : direct }]

  const series = sources.slice(0, MAX_SERIES).map((entry, index): ChartSeries => {
    const expr = text(entry.expr ?? entry.expression ?? entry.fn)
    const values = list(entry.data ?? entry.values ?? entry.points).slice(0, MAX_POINTS)

    return {
      data: type === 'scatter' ? [] : values.map(value => number(isRaw(value) ? (value.y ?? value.value) : value)),
      evaluate: type === 'function' ? compileExpression(expr, names) : undefined,
      name: text(entry.name ?? entry.label) || (expr ? `y = ${expr.replace(/^\s*y\s*=\s*/, '')}` : sources.length > 1 ? `${index + 1}` : ''),
      points: type === 'scatter' ? values.map(point).filter(value => value !== null) : []
    }
  })

  const size = Math.max(0, ...series.map(entry => entry.data.length))
  const labels = [raw.x, raw.labels, raw.categories, chartJs.labels].map(list).find(entries => entries.length > 0)?.map(text) ?? rows.map(row => text(row.name ?? row.label))
  const drawable = type === 'function' || series.some(entry => entry.points.length > 0 || entry.data.some(value => value !== null))

  if (!drawable) {
    throw new Error('The chart has no numbers')
  }

  return {
    domain: pair(raw.domain) ?? [-10, 10],
    horizontal: raw.horizontal === true || (isRaw(raw.options) && raw.options.indexAxis === 'y'),
    labels: Array.from({ length: size }, (_value, index) => labels[index] || String(index + 1)),
    params,
    series,
    stacked: raw.stacked === true,
    title: text(raw.title),
    type,
    unit: text(raw.unit),
    xLabel: text(raw.xLabel ?? raw.xlabel),
    yLabel: text(raw.yLabel ?? raw.ylabel),
    yRange: pair(raw.range ?? raw.yRange)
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

/** The rows a table or a CSV file shows. */
export function chartTable(spec: ChartSpec, values: Readonly<Record<string, number>>): { head: string[]; rows: string[][] } {
  const show = (value: null | number | undefined) => (value === null || value === undefined || !Number.isFinite(value) ? '' : String(Number(value.toPrecision(8))))

  if (spec.type === 'scatter') {
    return {
      head: ['', spec.xLabel || 'x', spec.yLabel || 'y'],
      rows: spec.series.flatMap(entry => entry.points.map(([x, y]) => [entry.name, show(x), show(y)]))
    }
  }

  if (spec.type === 'function') {
    const [from, to] = spec.domain

    return {
      head: ['x', ...spec.series.map(entry => entry.name)],
      rows: Array.from({ length: 21 }, (_value, index) => from + ((to - from) * index) / 20).map(x => [
        show(x),
        ...spec.series.map(entry => show(entry.evaluate?.({ ...values, x })))
      ])
    }
  }

  return {
    head: [spec.xLabel, ...spec.series.map(entry => entry.name || spec.unit)],
    rows: spec.labels.map((label, index) => [label, ...spec.series.map(entry => show(entry.data[index]))])
  }
}

/** Spreadsheet programs run a cell that starts with one of these; a quote in front keeps it text. */
export const toCsv = ({ head, rows }: { head: string[]; rows: string[][] }): string =>
  `\uFEFF${[head, ...rows]
    .map(row => row.map(cell => `"${(/^[=+@\t\r]|^-(?![\d.])/.test(cell) ? `'${cell}` : cell).replace(/"/g, '""')}"`).join(','))
    .join('\r\n')}`
