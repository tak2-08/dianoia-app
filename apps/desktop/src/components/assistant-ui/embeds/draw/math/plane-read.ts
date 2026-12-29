import { compileExpression, type Evaluate, plainMaths, unknownLetters } from '../../chart/expression'
import { isRaw, list, number, type Param, pick, point, pretty, type Raw, reading, readParams, span, text } from '../fields'

import { derivative } from './plane-maths'

/** One thing drawn on the plane. Every form keeps the formulas; the sliders' values come in when it is drawn. */
export type Curve = { name: string } & (
  | { evaluate: Evaluate; form: 'explicit'; source: string }
  | { evaluate: Evaluate; form: 'implicit' }
  | { evaluate: Evaluate; form: 'region'; strict: boolean }
  | { evaluate: Evaluate; form: 'vertical' }
  | { form: 'parametric'; from: Evaluate; letter: string; to: Evaluate; x: Evaluate; y: Evaluate }
)

export interface PlaneSpec {
  /** Between these: the area under the first curve, or between the first two. */
  area: [Evaluate, Evaluate] | null
  curves: Curve[]
  /** Draw the slope of the first curve as a curve of its own. */
  derivative: boolean
  domain: [number, number] | null
  marks: boolean
  note: string
  params: Param[]
  points: { label: string; x: Evaluate; y: Evaluate | null }[]
  /** How many rectangles approach the area. */
  riemann: Evaluate | null
  segments: { from: [Evaluate, Evaluate]; label: string; to: [Evaluate, Evaluate] }[]
  tangent: Evaluate | null
  title: string
  xLabel: string
  yLabel: string
  yRange: [number, number] | null
}

const MAX_CURVES = 6
/** Slider names the app adds by itself; no formula can use them. */
export const OWN = { count: 'n·', from: 'a·', tangent: 'x·', to: 'b·' }

/** y =, f(x) =, and the ways of naming a slope: y' =, f'(x) =, dy/dx =. */
const LEFT_Y = /^\s*(?:y['′]*|[a-zA-Z]\w?['′]*\s*\(\s*x\s*\)|dy\s*\/\s*dx)\s*$/
/** d/dx in front of a formula, also as LaTeX leaves it: ((d)/(dx)). */
const SLOPE_OF = /^\(*\s*d\s*\)?\s*\/\s*\(?\s*dx\s*\)*\s*\*?\s*(?=\S)/

/** The formula as the reader of formulas wants it: X and Y are x and y unless a slider has that name. */
const lowered = (source: string, names: readonly string[]) => source.replace(/(?<![a-zA-Z_])[XY](?![a-zA-Z_\d])/g, letter => (names.includes(letter) ? letter : letter.toLowerCase()))

/** LaTeX in a title reads like the rest: \\frac{x^{2}}{2} as x²/2. */
function titled(given: string): string {
  let formula = given.replace(/\$/g, '').trim()

  if (!/[\\{]/.test(formula)) {
    return pretty(formula)
  }

  formula = plainMaths(formula)

  // Brackets around a single term say nothing.
  for (let round = 0; round < 6; round += 1) {
    formula = formula.replace(/(?<![\w)])\(([\w.]+(?:\^\w+)?)\)(?!\^)/g, '$1').replace(/\^\((\w)\)/g, '^$1')
  }

  return pretty(formula.replace(/(^|=\s*)\((.*)\)$/, (all, lead: string, inner: string) => (balanced(inner) ? lead + inner : all)))
}

/** "x^2 (x >= 0)", "x^2, x >= 0", "x^2 for 0 < x < 2": the formula, and where it counts. */
function limited(source: string): [string, string] | null {
  const found = source.includes('?') ? null : /^(.*[^\s*/+(,-])\s*(?:,|\(|\b(?:for|if|when|where)\b)\s*\(?([^()<>=!,]*(?:<=|>=|!=|<|>)[^()=!,]*(?:=[^()=!,]*)?)\)?\s*$/.exec(source)

  return found && balanced(found[1]!) && !/=\s*$/.test(found[1]!) && /(?<![a-zA-Z])x(?![a-zA-Z(])/.test(found[2]!) && !/y/.test(found[2]!) ? [found[1]!, found[2]!] : null
}

function within(condition: string, names: readonly string[]): (values: Readonly<Record<string, number>>) => boolean {
  const [left, right] = condition.split('!=')

  if (right !== undefined) {
    const gap = compileExpression(`(${left})-(${right})`, [...names, 'x'])

    return values => gap(values) !== 0
  }

  const side = readCurve(condition, names)

  return side.form === 'region' ? values => (side.strict ? side.evaluate({ ...values, y: 0 }) < 0 : side.evaluate({ ...values, y: 0 }) <= 0) : () => true
}

const slider = (name: string, label: string, value: number, min: number, max: number, step: number): Param => ({ label, max, min, name, step, unit: '', value })

/** What a formula given as text is: y = f(x), x = c, r = f(θ), a pair of formulas in t, an equation or an inequality. */
export function readCurve(given: string, names: readonly string[], name = '', reach?: unknown): Curve {
  try {
    return curveOf(given, names, name, reach)
  } catch (error) {
    throw new Error(`Cannot read the formula "${given}": ${error instanceof Error ? error.message : ''}. Write it like "sin(2*x)" or "x^2-4".`)
  }
}

function curveOf(given: string, names: readonly string[], name: string, reach: unknown): Curve {
  const written = plainMaths(given).trim()
  const part = limited(written)

  if (part) {
    const curve = curveOf(part[0], names, name || titled(given), reach)
    const inside = within(part[1], names)

    if (curve.form === 'explicit' || curve.form === 'implicit' || curve.form === 'region') {
      // Outside there is no curve; a region is simply not entered.
      return { ...curve, evaluate: values => (inside(values) ? curve.evaluate(values) : curve.form === 'region' ? 1 : NaN) }
    }
  }

  const source = unwrapped(lowered(written, names))
  const label = name || titled(given)
  const pair = /^\(?\s*(.+?)\s*[,;]\s*(.+?)\s*\)?$/.exec(source)
  const compile = (expression: string, extra: string[] = []) => compileExpression(expression, [...names, ...extra])

  // (cos(t), sin(t)); a comma inside max(x, 2) is not one.
  if (pair && /^\(/.test(source) && balanced(pair[1]!) && balanced(pair[2]!)) {
    return parametric({ ...ends(reach), x: pair[1]!, y: pair[2]! }, names, label)
  }

  const body = source.replace(/^[^=<>]*=(?!=)/, all => (LEFT_Y.test(all.slice(0, -1)) ? '' : all)).trim()

  if (SLOPE_OF.test(body)) {
    const f = compile(body.replace(SLOPE_OF, ''), ['x'])

    return { evaluate: values => derivative(x => f({ ...values, x }))(values.x!), form: 'explicit', name: name || (body === source ? `y = ${label}` : label), source: body }
  }

  if (/\bd\)?\s*\/\s*\(?dx\b/.test(body) && !names.includes('d')) {
    throw new Error('for a slope write the curve itself and "derivative":true')
  }

  const sign = /(<=|>=|<|>|(?<![<>!=])=(?!=))/.exec(outside(source.includes('?') ? source.replace(/\?.*$/, all => ' '.repeat(all.length)) : source))

  if (!sign || (source.includes('?') && sign[0] !== '=')) {
    return /\by\b/.test(source) ? { evaluate: compile(source, ['x', 'y']), form: 'implicit', name: `${label} = 0` } : { evaluate: compile(source, ['x']), form: 'explicit', name: name || `y = ${label}`, source }
  }

  const left = source.slice(0, sign.index).trim()
  const right = source.slice(sign.index + sign[0].length).trim()

  if (sign[0] === '=') {
    if (/^dy/.test(left) && /\by\b/.test(right)) {
      throw new Error('a differential equation is not a curve; write its solution, y = f(x)')
    }

    if (LEFT_Y.test(left) && !/\by\b/.test(right)) {
      return { evaluate: compile(right, ['x']), form: 'explicit', name: label, source: right }
    }

    if (/^(?:r|r\s*\(\s*(?:θ|theta|t)\s*\))$/.test(left) && !/[xy]/.test(right.replace(/exp|max/g, ''))) {
      return parametric({ ...ends(reach), r: right }, names, label)
    }

    if (left === 'x' && !/\b[xy]\b/.test(right)) {
      return { evaluate: compile(right), form: 'vertical', name: label }
    }

    return { evaluate: compile(`(${left})-(${right})`, ['x', 'y']), form: 'implicit', name: label }
  }

  const second = /(<=|>=|<|>)/.exec(right)

  // -1 < x < 2
  if (second) {
    const middle = right.slice(0, second.index)
    const end = right.slice(second.index + second[0].length)
    const flip = sign[0].startsWith('<')

    return { evaluate: compile(flip ? `max((${left})-(${middle}),(${middle})-(${end}))` : `max((${middle})-(${left}),(${end})-(${middle}))`, ['x', 'y']), form: 'region', name: label, strict: !sign[0].includes('=') }
  }

  // Kept as "below zero" whichever way it was written.
  const below = sign[0].startsWith('<') ? `(${left})-(${right})` : `(${right})-(${left})`

  return { evaluate: compile(below, ['x', 'y']), form: 'region', name: label, strict: !sign[0].includes('=') }
}

/** From and to of a parameter, from [0, "2pi"]; whole turns in degrees are turned into radians. */
function ends(reach: unknown): { from?: unknown; to?: unknown } {
  const given = Array.isArray(reach) ? reach : (span(reach) ?? [])
  const degrees = given.length === 2 && [180, 360, 720].includes(number(given[1]) ?? 0) && !(number(given[0])! % 15)

  return degrees ? { from: (number(given[0])! * Math.PI) / 180, to: (number(given[1])! * Math.PI) / 180 } : { from: given[0], to: given[1] }
}

/** The text with what is in brackets blanked out: in x^2*(x>0) the comparison is a factor. */
function outside(source: string): string {
  let depth = 0

  return [...source].map(char => ((depth += Number(char === '(')), depth > 0 ? ((depth -= Number(char === ')')), ' ') : char)).join('')
}

/** "(y > x+1)" without its brackets; (cos(t), sin(t)) keeps them. */
const unwrapped = (source: string) => (/^\(.*[<>=].*\)$/.test(source) && !outside(source).trim() ? source.slice(1, -1).trim() : source)

const balanced = (expression: string) => [...expression].reduce((open, char) => (open < 0 ? open : open + Number(char === '(') - Number(char === ')')), 0) === 0

function parametric(given: { from?: unknown; r?: string; to?: unknown; x?: string; y?: string }, names: readonly string[], name: string): Curve {
  const all = `${given.x ?? ''} ${given.y ?? ''} ${given.r ?? ''}`
  const letter = ['θ', 't', 's', 'u'].find(one => new RegExp(`(?<![a-zA-Z])${one}(?![a-zA-Z])`).test(plainMaths(all)) && !names.includes(one)) ?? 't'
  const known = [...names, letter]
  const compile = (expression: string) => compileExpression(expression, known)
  const radius = given.r ? compile(given.r) : null

  return {
    form: 'parametric',
    from: reading(given.from ?? 0, names) ?? (() => 0),
    letter,
    name,
    to: reading(given.to ?? 2 * Math.PI, names) ?? (() => 2 * Math.PI),
    x: radius ? v => radius(v) * Math.cos(v[letter]!) : compile(given.x ?? '0'),
    y: radius ? v => radius(v) * Math.sin(v[letter]!) : compile(given.y ?? '0')
  }
}

interface Given {
  name: string
  raw: Raw | null
  text: string
}

/** "x^2, x^3" is two formulas; "x^2, x >= 0", "1,000x" and "max(x, 2)" are one each. */
const apart = (all: string): string[] =>
  all.split(/[;\n]/).flatMap(line => {
    const parts: string[] = []

    for (const part of line.split(/,(?!\d{3}(?!\d))/)) {
      const last = parts.at(-1)

      if (last !== undefined && (!balanced(last) || (/^[^y]*(?:<|>|≤|≥|≠|!=)[^y]*$/.test(part) && /^\s*(?:x|-?[\d.]+\s*[<≤])/.test(part)))) {
        parts[parts.length - 1] = `${last},${part}`
      } else {
        parts.push(part)
      }
    }

    return parts
  })

/** The formulas of the block, wherever they were put. */
function formulas(raw: Raw, type: string): Given[] {
  const from = pick(raw, 'series', 'functions', 'expressions', 'equations', 'curves', 'exprs', 'expr', 'expression', 'equation', 'function', 'formula', 'inequalities', 'data')
  const single = isRaw(from) || typeof from === 'string'
  const entries = (single ? [from] : list(from)).flatMap(entry => (typeof entry === 'string' ? apart(entry) : [entry]))

  const found = entries.flatMap((entry): Given[] => {
    if (isRaw(entry)) {
      const formula = text(pick(entry, 'expr', 'expression', 'equation', 'formula', 'function', 'fn', 'f', 'data'))
      const polar = text(entry.r)
      const name = text(pick(entry, 'name', 'label', 'title'))

      if (!formula && !polar && entry.x === undefined && /[xyθt=]/.test(name)) {
        return [{ name: '', raw: null, text: name }]
      }

      return [{ name, raw: entry, text: formula || (polar ? `r=${polar}` : '') }]
    }

    return text(entry) ? [{ name: '', raw: null, text: text(entry) }] : []
  })

  if (found.length === 0 && (text(raw.y) || text(raw.r))) {
    return [{ name: '', raw, text: text(raw.r) ? `r=${text(raw.r)}` : '' }]
  }

  return type === 'polar' ? found.map(entry => (/=/.test(entry.text) || !entry.text ? entry : { ...entry, text: `r=${entry.text}` })) : found
}

export function readPlane(raw: Raw, type: string, korean: boolean): PlaneSpec {
  const given = formulas(raw, type).slice(0, MAX_CURVES)
  const polar = given.some(entry => /^\s*r\s*(?:\(|=)/.test(entry.text))
  const params = readParams(raw.params, ['x', 'y'])
  const texts = [...given.flatMap(entry => [entry.text, text(entry.raw?.x), text(entry.raw?.y)]), text(raw.tangent), ...list(raw.area).map(text)].filter(entry => /[^-\d.\s]/.test(entry)).map(entry => plainMaths(entry).replace(/(^|=)\s*\(*\s*d\s*\)?\s*\/\s*\(?\s*dx\b/, '$1').replace(/^\s*dy\s*\/\s*dx\s*=/, ''))
  const running = given.some(entry => /[(,].*\bt\b/.test(entry.text) || (entry.raw?.x !== undefined && entry.raw.y !== undefined)) || polar
  const known = ['x', 'y', ...params.map(param => param.name), ...(running ? ['t', 'θ', 'theta', 's', 'u'] : []), ...(polar ? ['r'] : [])]

  const written = params.map(param => param.name)

  // A letter nobody explained gets a slider: "y = ax + b" is meant to be played with.
  for (const letter of new Set(texts.flatMap(entry => unknownLetters(lowered(entry, written).replace(/^\s*[a-zA-Z]\w?['′]*\s*\(\s*x\s*\)\s*=/, ''), known)))) {
    // {"series": ["a*x^2"], "a": 2}: its value stands beside the formula.
    const [beside] = raw[letter.toLowerCase()] === undefined ? [] : readParams({ [letter]: raw[letter.toLowerCase()] })
    params.push(beside ?? slider(letter, letter, 1, -5, 5, 0.1))
  }

  // Sliders no formula uses move nothing: a copied example leaves them behind.
  const used = (name: string) => texts.some(entry => new RegExp(`(?<![a-zA-Z])${name}(?![a-zA-Z0-9_(])|(?<![a-zA-Z])[a-zA-Z]?${name}[xy]?(?![a-zA-Z(])`).test(entry.replace(/(?<![a-zA-Z])(sin|cos|tan|ln|log)(?!h\b|\d)(?=[a-zA-Zα-ω]{1,3}(?![a-zA-Z]))/g, '$1 ')))
  const idle = params.filter(param => !used(param.name) && !usedByPoints(raw, param.name)).map(param => param.name)
  params.splice(0, params.length, ...params.filter(param => !idle.includes(param.name)))

  const names = params.map(param => param.name)
  // For r = f(θ) and (x(t), y(t)) a domain is how far the parameter runs, not a stretch of the x axis.
  const parameterReach = pick(raw, 't', 'theta', 'θ', 'trange', 'thetarange') ?? (parameterOnly(given) && !(polar && isWindow(raw.domain)) ? pick(raw, 'domain') : undefined)

  const curves = given.flatMap((entry): Curve[] => {
    if (entry.raw && !entry.text && (entry.raw.x !== undefined || entry.raw.y !== undefined)) {
      const reach = pick(entry.raw, 't', 'range', 'domain', 'θ', 'theta') ?? parameterReach

      return typeof entry.raw.x === 'string' || typeof entry.raw.y === 'string' ? [parametric({ ...ends(reach), x: text(entry.raw.x), y: text(entry.raw.y) }, names, entry.name || `(${pretty(text(entry.raw.x))}, ${pretty(text(entry.raw.y))})`)] : []
    }

    return entry.text ? [readCurve(entry.text, names, entry.name, (entry.raw && entry.raw !== raw ? pick(entry.raw, 't', 'range', 'domain', 'θ', 'theta') : undefined) ?? parameterReach)] : []
  })

  const explicit = curves.some(curve => curve.form === 'explicit')
  const points = readPoints(pick(raw, 'points', 'point'), names)

  if (curves.length === 0 && points.length === 0) {
    throw new Error('No formula: give "series": ["x^2-4", "x^2+y^2=25", "y>x+1"]')
  }

  const wanted = pick(raw, 'area', 'integral', 'integrate')
  const bounds = explicit && wanted !== undefined && wanted !== false ? (span(wanted) ?? (Array.isArray(wanted) ? wanted.map(text) : isRaw(wanted) ? [pick(wanted, 'from', 'min', 'a', 'start'), pick(wanted, 'to', 'max', 'b', 'end')] : [0, 1])) : null
  const riemann = explicit ? pick(raw, 'riemann', 'rectangles') : undefined
  const touching = explicit ? pick(raw, 'tangent', 'tangentat') : undefined
  // [1, 1], "(1, 1)" and {"x": 1} are places on the curve; "x = 1" is one, too.
  const touch = touching === true || touching === 'true' ? 1 : touching === false || touching === 'false' ? undefined : isRaw(touching) ? pick(touching, 'x', 'at') : (Array.isArray(touching) || /,/.test(text(touching)) ? (point(touching)?.[0] ?? (Array.isArray(touching) ? touching[0] : touching)) : touching)

  // Plain figures become sliders of the app's own, so even a block without params can be moved.
  const bound = (given: unknown, name: string, label: string): Evaluate | null => {
    const value = typeof given === 'string' ? given.replace(/^\s*[a-zA-Z]\s*=\s*/, '') : given
    const figure = number(value)

    if (figure === null) {
      return reading(value, names)
    }

    const reach = Math.max(3, Math.ceil(Math.abs(figure) * 1.5))
    params.push(slider(name, label, figure, -reach, reach, 0.05))

    return values => values[name]!
  }

  const [start, stop] = bounds || riemann ? [bound(bounds?.[0] ?? 0, OWN.from, korean ? '시작' : 'From'), bound(bounds?.[1] ?? 1, OWN.to, korean ? '끝' : 'To')] : []
  const area: PlaneSpec['area'] = start && stop ? [start, stop] : null
  let count: Evaluate | null = null

  if (riemann && area) {
    params.push(slider(OWN.count, korean ? '직사각형 수' : 'Rectangles', Math.min(100, Math.max(1, Math.round(number(riemann) ?? 8))), 1, 100, 1))
    count = values => values[OWN.count]!
  }

  const at = touch === undefined ? null : bound(touch, OWN.tangent, korean ? '접점 x' : 'Touch at x')

  return {
    area,
    curves,
    derivative: explicit && raw.derivative !== undefined && raw.derivative !== false,
    domain: span(parameterReach !== undefined && parameterReach === raw.domain ? pick(raw, 'xrange') : pick(raw, 'domain', 'xrange', 'x')),
    marks: raw.marks !== false && raw.labels !== false,
    note: text(pick(raw, 'note', 'text')),
    params,
    points,
    riemann: count,
    segments: list(pick(raw, 'segments', 'lines')).flatMap(entry => {
      const ends = isRaw(entry) ? [pick(entry, 'from', 'a'), pick(entry, 'to', 'b')] : list(entry)
      const [from, to] = ends.map(end => (Array.isArray(end) ? end.map(value => reading(value, names)) : []))

      return from?.[0] && from[1] && to?.[0] && to[1] ? [{ from: [from[0], from[1]] as [Evaluate, Evaluate], label: isRaw(entry) ? text(pick(entry, 'label', 'name')) : '', to: [to[0], to[1]] as [Evaluate, Evaluate] }] : []
    }),
    tangent: at,
    title: text(raw.title),
    xLabel: text(raw.xlabel),
    yLabel: text(raw.ylabel),
    yRange: span(pick(raw, 'range', 'yrange'))
  }
}

/** [-3, 3] around a polar curve is a stretch of the axis; angles go from 0, or by parts of π. */
function isWindow(domain: unknown): boolean {
  const [low, high] = span(domain) ?? [0, 1]
  const eighths = (high / Math.PI) * 8

  return low === -high && high < Math.PI && Math.abs(eighths - Math.round(eighths)) > 1e-2
}

/** Whether every curve runs along a parameter of its own. */
const parameterOnly = (given: readonly Given[]) =>
  given.length > 0 && given.every(entry => /^\s*r\s*(?:\([^)]*\))?\s*=/.test(entry.text) || /^\s*\(.*\bt\b.*,.*\)\s*$|^\s*\(.*,.*\bt\b.*\)\s*$/.test(entry.text) || (!entry.text && entry.raw?.x !== undefined && entry.raw.y !== undefined))

const usedByPoints = (raw: Raw, name: string) => new RegExp(`(?<![a-zA-Z])${name}(?![a-zA-Z])`).test(JSON.stringify([raw.points, raw.point, raw.segments, raw.lines, raw.riemann, raw.area, raw.tangent, given(raw)]))

/** Bounds of parametric curves may use sliders too. */
const given = (raw: Raw) => list(raw.series).filter(isRaw).map(entry => [entry.t, entry.range, entry.domain])

/** [x, y, "name"], {x, y, label}, "(1, 2)", or a bare x that lies on the first curve. */
function readPoints(value: unknown, names: readonly string[]): PlaneSpec['points'] {
  const entries = Array.isArray(value) && value.length >= 2 && value.every(entry => number(entry) !== null || (typeof entry === 'string' && !entry.includes(','))) && number(value[0]) !== null ? [value] : list(typeof value === 'string' ? [value] : value)

  return entries.slice(0, 40).flatMap(entry => {
    const row = isRaw(entry) ? [entry.x, entry.y, pick(entry, 'label', 'name', 'text')] : Array.isArray(entry) ? entry : typeof entry === 'string' && entry.includes(',') ? entry.replace(/^\s*\(|\)\s*$/g, '').split(',') : [entry]
    const x = reading(row[0], names)

    return x ? [{ label: text(row[2]), x, y: reading(row[1], names) }] : []
  })
}
