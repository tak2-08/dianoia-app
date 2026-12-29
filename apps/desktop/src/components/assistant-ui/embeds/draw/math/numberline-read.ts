import { compileExpression, type Evaluate, plainMaths } from '../../chart/expression'
import { isRaw, list, number, pick, pretty, type Raw, show, span, text } from '../fields'

/** One piece of the line; a single point has low = high. */
export interface Piece {
  high: number
  /** Whether the ends belong to it. Infinite ends never do. */
  hasHigh: boolean
  hasLow: boolean
  low: number
}

/** Pieces from left to right, none touching the next. */
export type NumberSet = Piece[]

export interface Range {
  label: string
  /** The condition as it was given, for "2x + 1 ≤ 9"; what it comes to is worked out. */
  said?: string
  set: NumberSet
}

export interface Point {
  label: string
  open: boolean
  x: number
}

export interface NumberLine {
  domain: [number, number] | null
  points: Point[]
  ranges: Range[]
  /** The letter of the unknown. */
  unknown: string
}

const ALL: Piece = { hasHigh: false, hasLow: false, high: Infinity, low: -Infinity }
const near = (a: number, b: number) => a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))

export function intersect(a: NumberSet, b: NumberSet): NumberSet {
  return a.flatMap(one =>
    b.flatMap((two): Piece[] => {
      const low = Math.max(one.low, two.low)
      const high = Math.min(one.high, two.high)
      const hasLow = (one.low < low || one.hasLow) && (two.low < low || two.hasLow)
      const hasHigh = (one.high > high || one.hasHigh) && (two.high > high || two.hasHigh)

      return low < high || (low === high && hasLow && hasHigh) ? [{ hasHigh, hasLow, high, low }] : []
    })
  )
}

export function unite(a: NumberSet, b: NumberSet): NumberSet {
  const found: NumberSet = []

  for (const piece of [...a, ...b].sort((one, two) => one.low - two.low || Number(two.hasLow) - Number(one.hasLow))) {
    const last = found.at(-1)

    if (last && (piece.low < last.high || (piece.low === last.high && (piece.hasLow || last.hasHigh)))) {
      if (piece.high > last.high || (piece.high === last.high && piece.hasHigh)) {
        found[found.length - 1] = { ...last, hasHigh: piece.hasHigh, high: piece.high }
      }
    } else {
      found.push(piece)
    }
  }

  return found
}

export const holds = (set: NumberSet, x: number) => set.some(piece => (x > piece.low || (piece.hasLow && near(x, piece.low))) && (x < piece.high || (piece.hasHigh && near(x, piece.high))))

const COMPARE: Record<string, (value: number) => boolean> = { '!=': v => v !== 0, '<': v => v < 0, '<=': v => v <= 0, '=': v => v === 0, '>': v => v > 0, '>=': v => v >= 0 }
const NEAR = 200
/** More ends than this is a set that repeats. */
const MOST_ENDS = 12

interface Cut {
  x: number
  /** f vanishes here; otherwise it jumps, or stops being defined. */
  zero: boolean
}

/** Close together around zero, and further and further apart up to 10¹². */
const PLACES = (() => {
  const steps = 8000
  const close = Array.from({ length: steps + 1 }, (_value, index) => -NEAR + (2 * NEAR * index) / steps)
  const far = Array.from({ length: 560 }, (_value, index) => NEAR * 1.0408 ** (index + 1))

  return [...far.map(x => -x).reverse(), ...close, ...far]
})()

/** Negative, zero, positive, or not a number at all. */
const side = (value: number) => (Number.isFinite(value) ? Math.sign(value) : 2)

/** Where f is zero or changes sides: exactly for lines and parabolas, by halving for the rest. */
function turningPoints(f: (x: number) => number): Cut[] {
  const [f0, f1, f2] = [f(0), f(1), f(-1)]
  const [a, b] = [(f1 + f2) / 2 - f0, (f1 - f2) / 2]
  // Looked at far out as well: |x − 500| is a straight line near zero.
  const smooth = [f0, f1, f2].every(Number.isFinite) && [2.5, -3.7, 11, -47, 173, -911, 4099, 1e6, -1e6, 3e9, -3e9].every(x => near(f(x), a * x * x + b * x + f0))

  if (smooth) {
    const zeros = (...found: number[]) => found.map(x => ({ x, zero: true }))

    if (Math.abs(a) < 1e-12) {
      return Math.abs(b) < 1e-12 ? [] : zeros(-f0 / b)
    }

    const inner = b * b - 4 * a * f0

    return Math.abs(inner) < 1e-9 ? zeros(-b / (2 * a)) : inner < 0 ? [] : zeros((-b - Math.sqrt(inner)) / (2 * a), (-b + Math.sqrt(inner)) / (2 * a))
  }

  const found: Cut[] = []
  const add = (x: number, zero: boolean) => {
    const settled = Math.abs(x) < 1e-9 ? 0 : Number(x.toPrecision(10))
    const same = found.find(cut => near(cut.x, settled))

    if (same) {
      same.zero ||= zero
    } else {
      found.push({ x: settled, zero })
    }
  }

  /** The place between two others where f leaves the side it is on at the first of them. */
  const cross = (from: number, to: number) => {
    let [low, high] = [from, to]
    const [left, right] = [f(low), f(high)]

    for (let round = 0; round < 80; round += 1) {
      const middle = (low + high) / 2

      if (side(f(middle)) === side(left)) {
        low = middle
      } else {
        high = middle
      }
    }

    const ends = [left, right].map(Math.abs).filter(Number.isFinite)
    const least = Math.min(...[f(low), f(high)].map(Math.abs).filter(Number.isFinite))

    // eˣ grows too large to be written far out; nothing ends there.
    if ((side(left) === 2 || side(right) === 2) && Math.abs(low) > NEAR && least > 1e100) {
      return
    }

    add((low + high) / 2, side(left) !== 2 && side(right) !== 2 && least <= 1e-6 * Math.max(1e-3, ...ends))
  }

  for (let index = 1; index < PLACES.length && found.length <= MOST_ENDS; index += 1) {
    const [low, high] = [PLACES[index - 1]!, PLACES[index]!]
    const [left, right] = [f(low), f(high)]

    if (side(left) !== side(right)) {
      cross(low, high)
    }

    const next = PLACES[index + 1]
    const after = next === undefined ? NaN : f(next)

    // Nearest to zero here without reaching it: it may touch, or cross twice, between these places (|x − 1000001| < 5).
    if (next !== undefined && side(left) === side(right) && side(right) === side(after) && side(right) % 2 !== 0 && Math.abs(right) <= Math.abs(left) && Math.abs(right) <= Math.abs(after) && Math.abs(right) < Math.max(Math.abs(left), Math.abs(after))) {
      const x = closest(value => f(value) * side(right), low, next)

      if (side(f(x)) !== side(right)) {
        cross(low, x)
        cross(x, next)
      } else if (Math.abs(f(x)) < 1e-9 * Math.max(Math.abs(left), Math.abs(after))) {
        add(x, true)
      }
    }
  }

  return found
}

/** The lowest place of a dip between two others, or any place already below zero. */
function closest(f: (x: number) => number, from: number, to: number): number {
  let [low, high] = [from, to]

  for (let round = 0; round < 90; round += 1) {
    const [one, two] = [low + (high - low) * 0.381966, low + (high - low) * 0.618034]
    const [first, second] = [f(one), f(two)]

    if (first <= 0 || second <= 0) {
      return first <= 0 ? one : two
    }

    if (first < second) {
      high = two
    } else {
      low = one
    }
  }

  return (low + high) / 2
}

/** Whether a set whose end is a jump holds there; √x begins at 0, 1/x and log x never arrive. */
function holdsAt(f: (x: number) => number, test: (value: number) => boolean, x: number): boolean {
  if (Number.isFinite(f(x))) {
    return test(f(x))
  }

  // The end itself may be a rounding away from where f begins.
  return [-1, 1].some(way => {
    const size = Math.max(1, Math.abs(x)) * way
    const [close, further] = [f(x + size * 1e-9), f(x + size * 1e-7)]

    return x !== 0 && Math.abs(close - further) < 1e-2 && test(close)
  })
}

function solve(f: (x: number) => number, sign: string, words: string): NumberSet {
  const test = COMPARE[sign]!
  const cuts = turningPoints(f).sort((a, b) => a.x - b.x)

  if (cuts.length > MOST_ENDS) {
    throw new Error(`"${words}" has too many separate parts for a number line (it may repeat for ever). Write the part that matters, like "0<x<3".`)
  }

  const edges = [-Infinity, ...cuts.map(cut => cut.x || 0), Infinity]
  let found: NumberSet = []

  for (let index = 0; index < edges.length - 1; index += 1) {
    const [low, high] = [edges[index]!, edges[index + 1]!]
    const inside = low === -Infinity ? (high === Infinity ? 0.123 : high - 1) : high === Infinity ? low + 1 : (low + high) / 2

    if (test(f(inside))) {
      found = unite(found, [{ hasHigh: false, hasLow: false, high, low }])
    }

    if (high !== Infinity && (cuts[index]!.zero ? test(0) : holdsAt(f, test, high))) {
      found = unite(found, [{ hasHigh: true, hasLow: true, high, low: high }])
    }
  }

  return found
}

const plainSigns = (words: string) =>
  words
    .replace(/[−–]/g, '-')
    .replace(/≤|⩽|=<|\\leq?\b/g, '<=')
    .replace(/≥|⩾|=>|\\geq?\b/g, '>=')
    .replace(/≠|<>|\\neq?\b/g, '!=')
    .replace(/＜/g, '<')
    .replace(/＞/g, '>')
    .replace(/==/g, '=')

/** The unknown of an inequality: x where there is one, or the only letter. */
function unknownOf(words: string): string {
  const letters = plainMaths(words).match(/[a-zA-Zα-ω]+/g) ?? []

  return letters.some(name => name === 'x') ? 'x' : (letters.find(name => name.length === 1 && name !== 'e') ?? 'x')
}

/** "-3 < x <= 1", "2x+1 > 5", "|x| < 3", "x^2 >= 4": the numbers for which it is true. */
function comparison(words: string, unknown: string): NumberSet | null {
  const parts = words.split(/(<=|>=|!=|<|>|=)/).map(part => part.trim())

  if (parts.length < 3 || parts.length > 7) {
    return null
  }

  // An end written as ∞ says nothing; 1/x, infinite at 0, does.
  const sides: (Evaluate | null)[] = []

  try {
    for (let index = 0; index < parts.length; index += 2) {
      const side = parts[index]!.replace(/^[+-]?(?:∞|inf(?:inity)?|무한대?)$/i, value => (value.startsWith('-') ? '-1e999' : '1e999'))
      sides.push(/^-?1e999$/.test(side) ? null : compileExpression(side, [unknown]))
    }
  } catch {
    return null
  }

  let found: NumberSet = [ALL]

  for (let index = 0; index < sides.length - 1; index += 1) {
    const [left, right, sign] = [sides[index]!, sides[index + 1]!, parts[index * 2 + 1]!]

    if (!left || !right) {
      continue
    }

    const gap = (x: number) => {
      const [one, two] = [left({ [unknown]: x }), right({ [unknown]: x })]

      // Far out, what rounding leaves of two equal sides is not a difference.
      return Number.isFinite(one - two) && Math.abs(one - two) <= 1e-13 * (Math.abs(one) + Math.abs(two)) ? 0 : one - two
    }

    found = intersect(found, solve(gap, sign, words.trim()))
  }

  return found
}

const KOREAN_SIGNS: Record<string, string> = { 미만: '<', 이상: '>=', 이하: '<=', 초과: '>' }

/** A set in words: an inequality, an interval "[0, 1)", "2 이상 5 미만", with 또는/or and 그리고/and between them. */
export function readSet(given: string, unknown: string): NumberSet | null {
  const words = plainSigns(given.replace(/^\s*[a-zA-Z](?:\s*∈|\s+in\b)\s*/, ''))
  const either = words.split(/\s*(?:∪|\bor\b|또는|이거나|\|\||\bU\b)\s*/).filter(Boolean)

  if (either.length > 1) {
    return either.map(part => readSet(part, unknown)).reduce((all, part) => (all && part ? unite(all, part) : null))
  }

  const both = words.split(/\s*(?:∩|\band\b|그리고|이고|&&)\s*/).filter(Boolean)

  if (both.length > 1) {
    return both.map(part => readSet(part, unknown)).reduce((all, part) => (all && part ? intersect(all, part) : null))
  }

  const korean = [...words.matchAll(/(-?[\d./√]+)\s*(?:보다\s*)?(이상|이하|초과|미만)/g)]

  if (korean.length > 0) {
    return korean.map(match => comparison(`${unknown}${KOREAN_SIGNS[match[2]!]}${match[1]}`, unknown)).reduce((all, part) => (all && part ? intersect(all, part) : null))
  }

  const interval = /^\s*([[(\]])\s*([^,;~]*?)\s*[,;~]\s*([^,;~]*?)\s*([\])[])\s*$/.exec(words)

  if (interval) {
    const [low, high] = [end(interval[2]!, -Infinity), end(interval[3]!, Infinity)]

    return low === null || high === null || low > high ? null : [{ hasHigh: interval[4] === ']' && high !== Infinity, hasLow: interval[1] === '[' && low !== -Infinity, high, low }]
  }

  const loose = /[<>=]/.test(words) ? null : span(words)

  return loose ? [{ hasHigh: true, hasLow: true, high: loose[1], low: loose[0] }] : comparison(words, unknown)
}

/** One end of an interval; nothing or ∞ is open towards that side. */
function end(value: unknown, without: number): null | number {
  if (value === null || value === undefined || value === '') {
    return without
  }

  const infinite = /^\s*([-+−]?)\s*(?:∞|inf(?:inity)?|무한대?)\s*$/i.exec(text(value))

  return infinite ? (infinite[1] === '-' || infinite[1] === '−' ? -Infinity : Infinity) : number(value)
}

function readRange(given: unknown, unknown: string): Range | null {
  if (typeof given === 'string') {
    const set = readSet(given, unknown)

    return set ? { label: '', said: pretty(given), set } : null
  }

  const raw = isRaw(given) ? given : null
  const row = Array.isArray(given) ? given : []
  const inner = raw && pick(raw, 'inequality', 'expr', 'expression', 'range', 'interval', 'set', 'value', 'condition')
  const label = raw ? text(pick(raw, 'label', 'name', 'title', 'text')) : row.slice(2).filter(entry => typeof entry === 'string' && !/^(?:open|closed|\(|\[)/i.test(entry)).map(text)[0] ?? ''

  if (inner !== undefined && inner !== null) {
    const found = readRange(inner, unknown)

    return found && { ...found, label: label || found.label }
  }

  // ["x>=2", "A반"]
  if (typeof row[0] === 'string' && /[<>=≤≥≠]/.test(row[0])) {
    const found = readRange(row[0], unknown)

    return found && { ...found, label: text(row[1]) }
  }

  const low = end(raw ? pick(raw, 'from', 'min', 'low', 'start', 'left', 'a') : row[0], -Infinity)
  const high = end(raw ? pick(raw, 'to', 'max', 'high', 'end', 'right', 'b') : row[1], Infinity)

  if (low === null || high === null || (low === -Infinity && high === Infinity && !raw && row.length < 2)) {
    return null
  }

  const said = text(raw ? raw.open : row.slice(2).find(entry => typeof entry === 'boolean' || /^open/i.test(text(entry)))).toLowerCase()
  const both = said === '✓' || said === 'both' || said === 'true' || said === 'open'
  const [openLow, openHigh] = [both || /left|low|start|from/.test(said) || raw?.openleft === true || raw?.openstart === true, both || /right|high|end|to/.test(said) || raw?.openright === true || raw?.openend === true]
  const [a, b] = low <= high ? [low, high] : [high, low]

  return { label, set: [{ hasHigh: !openHigh && b !== Infinity, hasLow: !openLow && a !== -Infinity, high: b, low: a }] }
}

function readPoint(given: unknown): Point | null {
  if (isRaw(given)) {
    const x = number(pick(given, 'x', 'value', 'at', 'point', 'position', 'number'))

    return x === null ? null : { label: text(pick(given, 'label', 'name', 'title', 'text')), open: given.open === true || given.closed === false, x }
  }

  if (Array.isArray(given)) {
    const [first, second] = [number(given[0]), number(given[1])]

    // ["A", -1] is as common as [-1, "A"].
    return first !== null ? { label: text(given[1]), open: false, x: first } : second !== null ? { label: text(given[0]), open: false, x: second } : null
  }

  const plain = number(given)

  if (plain !== null) {
    const words = text(given)

    return { label: typeof given === 'string' && !/^-?[\d.,\s]+$/.test(words) ? pretty(words) : '', open: false, x: plain }
  }

  const named = /^\s*([^:=(]+?)\s*(?:[:=]|\()\s*(.+?)\)?\s*$/.exec(text(given))
  const x = named ? number(named[2]) : null

  return named && x !== null ? { label: /^x$/i.test(named[1]!) ? '' : named[1]!, open: false, x } : null
}

const MOST_RANGES = 6

export function readNumberLine(raw: Raw): NumberLine {
  const limits = [raw.min, raw.max].map(number)
  const pointsGiven = pick(raw, 'points', 'point', 'marks', 'dots', 'numbers')
  const rangeGiven = pick(raw, 'ranges', 'intervals', 'inequalities', 'inequality', 'interval', 'conditions', 'sets', 'set', 'solution', 'expr', 'expression')
  // "range" is the part shown when there is something else to show, and otherwise what is shown.
  const loose = raw.range
  const domain = span(pick(raw, 'domain', 'view', 'axis')) ?? (limits[0] !== null && limits[1] !== null && limits[0]! < limits[1]! ? (limits as [number, number]) : null) ?? (loose !== undefined && (pointsGiven !== undefined || rangeGiven !== undefined) ? span(loose) : null)
  const ranged = rangeGiven ?? (domain && loose !== undefined && span(loose) ? undefined : loose)
  const others = pick(raw, 'values', 'data', 'items', 'value', 'x')
  const entries = (value: unknown): unknown[] => {
    // [0, 1] and [-1, "A"] are one range and one point, not two; [1, 2, 3] are three points.
    const single = Array.isArray(value) && value.length === 2 && value.every(entry => !Array.isArray(entry) && !isRaw(entry)) && (value.every(entry => end(entry, 0) !== null) || value.some(entry => entry === null))

    return typeof value === 'string' ? (/^\s*[[(]/.test(value) ? [value] : value.split(/\s*[,;\n]\s*/)) : isRaw(value) ? (['from', 'to', 'min', 'max', 'low', 'high', 'x', 'expr', 'value'].some(key => value[key] !== undefined) ? [value] : Object.entries(value).map(([name, x]) => (isRaw(x) || Array.isArray(x) ? x : [x, name.length === 1 ? name.toUpperCase() : name]))) : single ? [value] : list(value)
  }

  const comparing = (value: unknown) => typeof value === 'string' && (/[<>≤≥≠]|이상|이하|초과|미만/.test(value) || /^\s*[[(].*[,~].*[\])]\s*$/.test(value))
  const pointList = pointsGiven === undefined ? [] : Array.isArray(pointsGiven) && pointsGiven.length === 2 && number(pointsGiven[0]) !== null && number(pointsGiven[1]) !== null ? pointsGiven : entries(pointsGiven)
  const loosePoints = others === undefined ? [] : Array.isArray(others) ? others : entries(others)
  const allRanges = [...(ranged === undefined ? [] : entries(ranged)), ...[...pointList, ...loosePoints].filter(comparing)]
  const unknown = unknownOf(allRanges.filter(entry => typeof entry === 'string' && comparing(entry)).join(' ').replace(/\b(?:or|and|U)\b/g, ' ')) || 'x'
  const ranges = allRanges.map(entry => readRange(entry, unknown)).filter(entry => entry !== null).slice(0, MOST_RANGES)
  const points = [...pointList, ...loosePoints].filter(entry => !comparing(entry)).map(readPoint).filter(entry => entry !== null).slice(0, 40)

  if (ranges.length === 0 && points.length === 0) {
    throw new Error('Give "points" or "ranges". Example: {"type":"numberline","points":[2,[-1,"A"]],"ranges":["x>=2","-3<x<1",[0,1]]}')
  }

  return { domain, points, ranges, unknown }
}

const minus = (value: number) => show(value).replace('-', '−')

/** The set as an inequality: "−3 < x ≤ 1", "x < 2 또는 x > 5". */
export function describeSet(set: NumberSet, unknown: string, or: string, words: { all: string; none: string }): string {
  if (set.length === 0) {
    return words.none
  }

  const cut = set.length === 2 && set[0]!.low === -Infinity && set[1]!.high === Infinity && set[0]!.high === set[1]!.low

  if (cut) {
    return `${unknown} ≠ ${minus(set[0]!.high)}`
  }

  return set
    .map(({ hasHigh, hasLow, high, low }) => {
      if (low === high) {
        return `${unknown} = ${minus(low)}`
      }

      if (low === -Infinity) {
        return high === Infinity ? words.all : `${unknown} ${hasHigh ? '≤' : '<'} ${minus(high)}`
      }

      return high === Infinity ? `${unknown} ${hasLow ? '≥' : '>'} ${minus(low)}` : `${minus(low)} ${hasLow ? '≤' : '<'} ${unknown} ${hasHigh ? '≤' : '<'} ${minus(high)}`
    })
    .join(` ${or} `)
}

/** The part of the line to show: every end and point, with air, and more air where something runs on for ever. */
export function viewOf({ domain, points, ranges }: NumberLine): [number, number] {
  if (domain) {
    return domain
  }

  const ends = ranges.flatMap(({ set }) => set.flatMap(piece => [piece.low, piece.high])).filter(Number.isFinite)
  const marks = [...ends, ...points.map(point => point.x)]

  if (marks.length === 0) {
    return [-5, 5]
  }

  let [low, high] = [Math.min(...marks), Math.max(...marks)]

  // Zero is shown when it is not far off.
  if (low > 0 && low <= (high - low) * 1.2) {
    low = 0
  } else if (high < 0 && -high <= (high - low) * 1.2) {
    high = 0
  }

  const reach = high - low
  const size = Math.max(Math.abs(low), Math.abs(high))
  const air = reach > 0 ? reach * 0.25 : size >= 1 ? Math.max(3, size * 0.3) : size || 3

  return [low - air, high + air]
}
