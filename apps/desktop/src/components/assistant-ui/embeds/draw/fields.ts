import { compileExpression, type Evaluate } from '../chart/expression'

import { isRaw, type Raw } from './loose'

export { isRaw, type Raw } from './loose'

/** Names models translate or vary, as the one the drawings read. */
const SAME: Record<string, string> = {
  가로축: 'x',
  값: 'value',
  계열: 'series',
  내용: 'text',
  단위: 'unit',
  데이터: 'data',
  라벨: 'labels',
  범위: 'domain',
  설명: 'text',
  세로축: 'y',
  시리즈: 'series',
  이름: 'name',
  제목: 'title',
  종류: 'type',
  유형: 'type',
  항목: 'items',
  caption: 'note',
  chart_type: 'type',
  charttype: 'type',
  heading: 'title',
  kind: 'type',
  parameters: 'params',
  sliders: 'params',
  variables: 'params',
  x축: 'x',
  y축: 'y'
}

/** Keys in lower case without separators (x_label, xLabel → xlabel), at every level of the block. */
export function tidy(value: unknown, depth = 0, named = false): unknown {
  if (Array.isArray(value)) {
    return value.map(entry => tidy(entry, depth + 1))
  }

  if (!isRaw(value) || depth > 12) {
    return value
  }

  const found: Raw = {}

  for (const [key, entry] of Object.entries(value)) {
    const plain = key.trim().toLowerCase().replace(/[\s_-]+/g, '')
    // Names chosen by the writer (slider letters, results, "충전소 필요") are data, not our words.
    const own = KEEP.has(plain) && isRaw(entry)
    const mine = named && ((!OURS.has(plain) && !Object.hasOwn(SAME, plain)) || /^[A-Z]$/.test(key))
    const other = Object.hasOwn(SAME, plain) ? SAME[plain]! : plain
    // {"type": "sim", "kind": "wave"}: both say something.
    const name = mine || /[가-힣\s]/.test(key.trim()) && other === plain ? key.trim() : other !== plain && (other in value || other in found) ? plain : other

    if (name !== '__proto__' && !(name in found)) {
      found[name] = own ? entry : tidy(entry, depth + 1, NAMED.has(plain))
    }
  }

  // `params` is often written under its other names; those keep their letters too.
  return found
}

/** Holders whose own keys may be names: {"items": {"Team A": 3}}, {"points": {"A": [1, 2]}}. */
const NAMED = new Set(['cards', 'categories', 'children', 'choices', 'events', 'features', 'items', 'points', 'root', 'rows', 'series', 'sets', 'steps', 'vectors'])

/** Our own words, which stay ours even there. */
const OURS = new Set(['a', 'answer', 'b', 'back', 'change', 'children', 'color', 'data', 'front', 'label', 'labels', 'name', 'options', 'points', 'q', 'question', 'size', 'text', 'title', 'type', 'unit', 'value', 'values', 'why', 'x', 'y'])

const KEEP = new Set(['params', 'parameters', 'results', 'result', 'sliders', 'units', 'variables', 'names', 'values', 'data', 'outputs', 'formulas', 'y'])

/** The first of these fields that is there. */
export function pick(raw: Raw, ...names: string[]): unknown {
  for (const name of names) {
    const value = raw[name]

    if (value !== undefined && value !== null && value !== '') {
      return value
    }
  }

  return undefined
}

export const text = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : typeof value === 'boolean' ? (value ? '✓' : '✗') : ''

/** A list as it stands, or one written as "a, b, c" or "a | b". */
export function list(value: unknown): unknown[] {
  if (Array.isArray(value)) {
    return value
  }

  if (typeof value === 'string') {
    const by = value.includes('\n') ? /\n/ : value.includes('|') ? /\|/ : value.includes(';') ? /;/ : /,\s*/

    return value.split(by).map(entry => entry.trim()).filter(Boolean)
  }

  return value === undefined || value === null ? [] : isRaw(value) ? Object.values(value) : [value]
}

const LARGE: Record<string, number> = { 만: 1e4, 억: 1e8, 조: 1e12 }
const SMALL: Record<string, number> = { 백: 100, 십: 10, 천: 1000 }

/** "8천만", "1억 2,300만원", "3만 5천": Korean numbers whose units follow one another. */
function korean(value: string): null | number {
  const match = /^([-+]?)\s*((?:\d[\d,.]*\s*[조억만천백십]+\s*)+(?:\d[\d,.]*)?)\s*[a-zA-Z가-힣]{0,6}$/.exec(value)

  if (!match) {
    return null
  }

  let [total, part, figure] = [0, 0, null as null | number]

  for (const [token] of match[2]!.matchAll(/\d[\d,.]*|[조억만천백십]/g)) {
    if (LARGE[token]) {
      total += (part + (figure ?? 0) || 1) * LARGE[token]
      ;[part, figure] = [0, null]
    } else if (SMALL[token]) {
      part += (figure ?? 1) * SMALL[token]
      figure = null
    } else {
      figure = Number(token.replace(/,/g, ''))
    }
  }

  const size = Number((total + part + (figure ?? 0)).toPrecision(15))

  return Number.isFinite(size) ? (match[1] === '-' ? -size : size) : null
}

const TIMES: Record<string, number> = { b: 1e9, billion: 1e9, bn: 1e9, k: 1e3, m: 1e6, million: 1e6, mn: 1e6, thousand: 1e3, trillion: 1e12, 만: 1e4, 억: 1e8, 조: 1e12, 천: 1e3 }

/** The figure, what it is multiplied by ("k", but not the k of "kg"), and its unit. 2pi and 3e are formulas, not units. */
const MEASURED = new RegExp(
  String.raw`^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)\s*(조|억|만|천|[kKMB](?![a-zA-Z])|(?:thousand|million|billion|trillion|bn|mn)(?![a-zA-Z]))?\s*` +
    String.raw`(?:%p?|°[CF]?|[\u2103\u2109\u3380-\u33df]|(?!(?:pi|tau|e)(?![a-zA-Z]))\/?[a-zA-Zµμ가-힣Ω][a-zA-Zµμ가-힣Ω²³/^\d]{0,9})?$`
)

/** A day ("2024-01-05", "2024. 1. 5.", "2024-01", "1/5/2024") or a stretch ("30-40", "10대~20대"): neither is a sum. */
const NOT_A_SUM = /^(?:\d{4}(?:-\d{1,2}(?:-\d{1,2})?|\/\d{1,2}\/\d{1,2}|\.\s*\d{1,2}\.\s*\d{1,2})\.?|\d{1,2}\/\d{1,2}\/\d{4})$|^\d[\d.,]*\s*(?:%|[가-힣]{1,4})?\s*[-–~]\s*\d[\d.,]*\s*[%a-zA-Z가-힣]*$/

function figure(plain: string): null | number {
  const mixed = /^([-+]?)(\d+)\s+(\d+)\/(\d+)$/.exec(plain)

  if (mixed && Number(mixed[4]) > 0) {
    return (Number(mixed[2]) + Number(mixed[3]) / Number(mixed[4])) * (mixed[1] === '-' ? -1 : 1)
  }

  const counted = korean(plain)

  if (counted !== null) {
    return counted
  }

  const measured = MEASURED.exec(plain)

  if (measured) {
    return Number((Number(measured[1]) * (TIMES[(measured[2] ?? '').toLowerCase()] ?? 1)).toPrecision(15))
  }

  if (NOT_A_SUM.test(plain) || /\d\s+\d/.test(plain)) {
    return null
  }

  try {
    const found = compileExpression(plain, [])({})

    return Number.isFinite(found) ? found : null
  } catch {
    return null
  }
}

/** Longer than any figure; the patterns below would take seconds over a model's endless repetition. */
const MOST_LETTERS = 60

/** A number, also written as "1,200", "35%", "₩3만", "약 60만원", "▼2%", "1.5 million", "2/3" or "2*pi"; null when there is none. */
export function number(value: unknown): null | number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }

  if (typeof value !== 'string' || !value.trim() || value.length > MOST_LETTERS) {
    return null
  }

  const plain = value
    .trim()
    .replace(/^(?:약|대략|~|≈|about\b|approx\.?|around\b)\s*/i, '')
    .replace(/^[▲↑]\s*(?=\d)/, '+')
    // △ is the accountant's minus.
    .replace(/^(?:[△▼▽↓]\s*(?=\d)|−)/, '-')
    .replace(/−/g, '-')
    .replace(/^([-+]?)\s*[₩$€£¥]\s*/, '$1')
    .replace(/(\d),(?=\d{3})/g, '$1')
    // 12 345
    .replace(/^[-+]?\d{1,3}(?: \d{3})+(?![\d/])/, digits => digits.replace(/ /g, ''))

  // "300명 (추정)", "100+", "1천 명 이상"
  return figure(plain) ?? figure(plain.replace(/(?:\s*(?:\([^()]*\)|이상|이하|정도|쯤|내외|가량|\+))+$/, ''))
}

export const numbers = (value: unknown): number[] => list(value).map(number).filter(entry => entry !== null)

/** [low, high] in the right order, or null. */
export function span(value: unknown): [number, number] | null {
  const [a, b] = isRaw(value) ? [number(pick(value, 'min', 'from', 'start')), number(pick(value, 'max', 'to', 'end'))] : list(typeof value === 'string' ? value.slice(0, 400).replace(/\s*(?:~|\.\.|to)\s*/, ',') : value).map(number)

  return a === null || b === null || a === undefined || b === undefined || a === b ? null : a < b ? [a, b] : [b, a]
}

/** A point as [x, y], {x, y} or "(1, 2)". */
export function point(value: unknown): [number, number] | null {
  const [x, y] = isRaw(value) ? [number(value.x), number(value.y)] : list(typeof value === 'string' ? value.replace(/[()[\]]/g, '') : value).map(number)

  return x === null || y === null || x === undefined || y === undefined ? null : [x, y]
}

/** [name, value] pairs from {a: 1}, [["a", 1]], [{name, value}] or ["a: 1"]. */
export function pairs(value: unknown): [string, unknown][] {
  if (isRaw(value)) {
    return Object.entries(value)
  }

  return list(value).flatMap((entry): [string, unknown][] => {
    if (Array.isArray(entry)) {
      return [[text(entry[0]), entry[1]]]
    }

    if (isRaw(entry)) {
      return [[text(pick(entry, 'name', 'label', 'title', 'x')), pick(entry, 'value', 'text', 'data', 'y')]]
    }

    const match = /^(.+?)\s*[:=：]\s*(.+)$/.exec(text(entry))

    return match ? [[match[1]!, match[2]!]] : [[text(entry), undefined]]
  })
}

/** "80점" and "80%" are one word, "80 kg" is two, and money goes in front: "$1,200", "-$40", "$3k". */
export function withUnit(written: string, unit = ''): string {
  const money = /^([$€£¥₩])(.*)$/.exec(unit)

  return money ? `${written.replace(/^[-−+]?/, sign => sign + money[1])}${money[2]}` : unit ? `${written}${/^[%°℃℉\u3000-\ud7af]/.test(unit) ? '' : ' '}${unit}` : written
}

export interface Param {
  /** What a person reads: the name with its unit ("전압 V"), or the letter. */
  label: string
  max: number
  min: number
  name: string
  step: number
  unit: string
  value: number
}

/** The next smaller round step, so a slider passes through 1, 2.5 and 0. */
export function roundStep(rough: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(rough) + 1e-9)

  return Number((([5, 2, 1].find(factor => factor * magnitude <= rough * (1 + 1e-9)) ?? 1) * magnitude).toPrecision(6))
}

const LETTER = /^[a-zA-Zα-ωΑ-Ω][\w]*$/

/**
 * Sliders from {a: [start, min, max, "label"]}, {a: {value, min, max, step, label, unit}}, {a: 3} or
 * [{name: "a", value, min, max}]. A start outside its range widens the range; an equation's x, y and t are left out.
 */
export function readParams(value: unknown, taken: readonly string[] = ['x', 'y']): Param[] {
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.filter(isRaw).map(entry => [text(pick(entry, 'name', 'symbol', 'id')), entry])
    : isRaw(value)
      ? Object.entries(value)
      : []

  return entries.flatMap(([name, given]): Param[] => {
    const fields = isRaw(given) ? (tidy(given) as Raw) : null
    const row = Array.isArray(given) ? given : fields ? [] : [given]
    const words = row.filter(entry => typeof entry === 'string' && number(entry) === null).map(text)
    const figures = row.map(entry => (typeof entry === 'string' && words.includes(entry.trim()) ? null : number(entry))).filter(entry => entry !== null)
    const bounds = fields ? span(pick(fields, 'range', 'domain')) : null

    let [start, low, high, by] = fields
      ? [number(pick(fields, 'value', 'default', 'start', 'initial')), number(pick(fields, 'min', 'from')) ?? bounds?.[0], number(pick(fields, 'max', 'to')) ?? bounds?.[1], number(fields.step)]
      : figures

    // [min, max] alone starts in the middle.
    if (!fields && figures.length === 2) {
      ;[start, low, high] = [(figures[0]! + figures[1]!) / 2, figures[0], figures[1]]
    }

    // [min, max, start] is as common as [start, min, max].
    if (!fields && figures.length >= 3 && figures[0]! < figures[1]! && figures[2]! <= figures[1]! && figures[2]! >= figures[0]!) {
      ;[start, low, high] = [figures[2], figures[0], figures[1]]
    }

    if (low !== null && low !== undefined && high !== null && high !== undefined && low > high) {
      ;[low, high] = [high, low]
    }

    start ??= low !== null && low !== undefined && high !== null && high !== undefined ? (low + high) / 2 : null

    if (start === null || start === undefined || !LETTER.test(name) || taken.includes(name)) {
      return []
    }

    const reach = Math.max(1, Math.abs(start) * 2)
    const min = Math.min(low ?? (start > 0 ? 0 : start - reach), start)
    const max = Math.max(high ?? start + reach, start)
    const unit = fields ? text(fields.unit) : ''

    if (!(min < max)) {
      return []
    }

    const whole = Number.isInteger(min) && Number.isInteger(max) && Number.isInteger(start) && max - min >= 20

    return [
      {
        label: (fields ? text(pick(fields, 'label', 'title', 'text', 'description')) : words[0]) || name,
        max,
        min,
        name,
        step: by && by > 0 ? by : whole && max - min >= 100 ? Math.max(1, roundStep((max - min) / 100)) : roundStep((max - min) / 100),
        unit,
        value: start
      }
    ]
  })
}

/** A number that may be a formula of the sliders: 3, "a", "2*a+1". */
export function reading(value: unknown, names: readonly string[]): Evaluate | null {
  // "2a" is twice the slider a, not two of some unit called a.
  if (typeof value === 'string' && names.some(name => value.includes(name))) {
    try {
      return compileExpression(value, names)
    } catch {
      // A figure with a unit, then.
    }
  }

  const plain = number(value)

  if (plain !== null) {
    return () => plain
  }

  try {
    return typeof value === 'string' && value.trim() ? compileExpression(value, names) : null
  } catch {
    return null
  }
}

const RAISED: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', n: 'ⁿ', x: 'ˣ' }

/** Whether this place is below a line already: in d/v*t the star says that t is not. */
function isDivided(before: string): boolean {
  let depth = 0

  for (const char of [...before].reverse()) {
    depth += Number(char === ')') - Number(char === '(')

    if (depth < 0 || (depth === 0 && /[-+=<>,?:]/.test(char))) {
      return false
    }

    if (depth === 0 && char === '/') {
      return true
    }
  }

  return false
}

/** A power raised, as far as the reader of formulas takes it: e^2x is e²ˣ, x^2x is x²·x. */
function raise(all: string, inside: string | undefined, bare: string | undefined, at: number, whole: string): string {
  const up = (power: string) => [...power].map(char => RAISED[char] ?? char).join('')

  if (inside !== undefined) {
    return up(inside)
  }

  const before = whole.slice(0, at)
  const run = /(?<![a-zA-Z])e$|(?<![\w.])\d[\d.]*$/.test(before) && !/(?<![\d.])10$/.test(before) ? bare! : /^-?(?:\d+|[nx])/.exec(bare!)![0]

  // e^-x^2 raises all of -x^2, not -x.
  return whole.slice(at + 1 + run.length).startsWith('^') ? all : up(run) + bare!.slice(run.length)
}

/** A formula as a person writes it: a*x^2-4*x → ax² − 4x. */
export const pretty = (expression: string): string =>
  expression
    .replace(/\*\*/g, '^')
    .replace(/\^(?:\((-?[\dnx]+)\s*\)|(-?(?:\d+[nx]?|[nx])))/g, raise)
    .replace(/\bsqrt\b/g, '√')
    .replace(/\bpi\b/gi, 'π')
    .replace(/\btheta\b/g, 'θ')
    .replace(/<=/g, '≤')
    .replace(/>=/g, '≥')
    // a·sin(x), never "asin(x)".
    .replace(/([a-zA-Z\d)])\s*(\*?)\s*(?!(?<=(?<![a-zA-Z])(?:a|arc))(?:sin|cos|tan)h?\b)(?=(?:sinh?|cosh?|tanh?|arc(?:sin|cos|tan)|a(?:sin|cos|tan)|ln|log|exp|abs|max|min|sec|csc|cot)\b)/g, (_all, before: string, star: string, at: number, whole: string) => (/\d|\)/.test(before) && !(star && isDivided(whole.slice(0, at))) ? before : `${before}·`))
    .replace(/(\d|\)|\b[a-zA-Z])\s*\*\s*(?=[a-zA-Zα-ω(√])/g, (_all, before: string, at: number, whole: string) => (isDivided(whole.slice(0, at)) ? `${before}·` : before))
    .replace(/\*/g, '·')
    // max(0, 1 − x), not a decimal comma; 1,000 stays.
    .replace(/\s*,\s*(?!\d{3}(?!\d))/g, ', ')
    .replace(/\s*\?\s*(.*?)\s*:\s*/g, ' ? $1 : ')
    .replace(/\s*([+=<>≤≥])\s*/g, ' $1 ')
    .replace(/(?<=[\w)²³⁴ⁿˣ⁰¹])\s*-\s*/g, ' − ')
    .replace(/(^|[<>≤≥=(,])(\s*)-/g, '$1$2−')
    .trim()

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
const close = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 })

/** A value as a multiple of π when it is one (π/2, −3π, 2π/3); otherwise as `show` writes it. */
export function showPi(value: number): string {
  for (const below of [1, 2, 3, 4, 6]) {
    const above = (value / Math.PI) * below

    if (Math.abs(above) > 1e-9 && Math.abs(above - Math.round(above)) < 1e-5 && Math.abs(above) < 100) {
      const whole = Math.abs(Math.round(above))

      return `${above < 0 ? '−' : ''}${whole === 1 ? '' : whole}π${below === 1 ? '' : `/${below}`}`
    }
  }

  return show(value).replace(/-/g, '−')
}

/** 0.1 + 0.2 as 0.3, 5888 as 5,888, 0.00012 as itself. */
export function show(value: number, unit = ''): string {
  if (!Number.isFinite(value)) {
    return '–'
  }

  // 5 − 5.000000000000001: what rounding leaves behind is a whole number of the last binary places; no measured figure is.
  const size = Math.abs(value) < 1e-12 && Number.isInteger(value * 2 ** 60) ? 0 : Math.abs(value)
  const plain = size >= 1e12 || (size > 0 && size < 1e-6) ? value.toExponential(2) : size > 0 && size < 0.01 ? close.format(value) : formatter.format(size === 0 ? 0 : value)

  const written = plain.replace(/^-/, '−').replace(/(\.\d*?)0*e\+?(-?)(\d+)$/, (_all, digits: string, minus: string, power: string) => `${digits === '.' ? '' : digits} × 10${minus && '⁻'}${[...power].map(digit => RAISED[digit]).join('')}`)

  // 5만원, 80점, 3°; but 5 cm.
  return unit ? `${written}${/^[%°가-힣]/.test(unit) ? '' : ' '}${unit}` : written
}
