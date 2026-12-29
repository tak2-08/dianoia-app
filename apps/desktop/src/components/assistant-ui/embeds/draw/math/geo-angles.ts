import { number, text } from '../fields'

/** Formulas and values whose angles are meant in degrees; the formula reader itself counts in radians. */

const CALL = /(?<![a-zA-Z])(a|arc)?(sin|cos|tan|sec|csc|cot)(?!h)(\s*\^\s*\(?-?\d+\)?|\s*[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)?/g
/** Already turned into radians by whoever wrote it. */
const TURNED = /rad\w*\s*\(|(?:π|pi\b)[^+-]*?(?:180|360)|(?:180|360)[^+-]*?(?:π|pi\b)|57\.\d|0?\.0174/i
const SMALL = '⁰¹²³⁴⁵⁶⁷⁸⁹'

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Any of these names, the longest first; θ and theta are one. */
const anyOf = (names: readonly string[]) => [...new Set(names.flatMap(name => (name === 'theta' || name === 'θ' ? ['theta', 'θ'] : [name])))].sort((a, b) => b.length - a.length).map(escaped).join('|')

/** Finds a name standing by itself; "2a" holds a, "rad" does not. */
export const nameFinder = (names: readonly string[]) => new RegExp(`(?<![a-zA-Zα-ωΑ-Ω가-힣_])(?:${anyOf(names)})(?![\\wα-ωΑ-Ω가-힣])`, 'g')

/** Where the bracket opened at `from` is closed, or -1. */
function closing(formula: string, from: number): number {
  let depth = 0

  for (let at = from; at < formula.length; at += 1) {
    depth += formula[at] === '(' ? 1 : formula[at] === ')' ? -1 : 0

    if (depth === 0) {
      return at
    }
  }

  return -1
}

/** What stands inside sin( ), in radians. */
function inRadians(inside: string, names: readonly string[]): string {
  // sin(30) can only mean degrees; sin(2) may well be radians.
  const figure = /^\s*-?\s*(\d{2,3}(?:\.\d+)?)\s*(°)?\s*$/.exec(inside)

  if (/°/.test(inside) || (figure && Number(figure[1]) >= 15)) {
    return `rad(${inside.replace(/°/g, '')})`
  }

  const held = names.length > 0 ? inside.match(nameFinder(names)) : null

  if (!held || TURNED.test(inside)) {
    return inside
  }

  const others = inside.replace(nameFinder(names), ' ').replace(/\\(?:left|right|cdot|times)/g, ' ')

  // 180 − a is an angle as a whole; in 2πft + a only a is one.
  return /[a-zA-Zα-ωΑ-Ω가-힣π]/.test(others) ? inside.replace(nameFinder(names), name => `rad(${name})`) : `rad(${inside})`
}

/**
 * The formula with every angle under sin, cos and tan turned from degrees into radians: the names given, and plain figures
 * such as sin(30). With `answers`, what asin and the like give is turned into degrees as well.
 */
export function degreesToRadians(formula: string, names: readonly string[], answers = false): string {
  let found = ''
  let at = 0

  for (const match of formula.matchAll(CALL)) {
    if (match.index < at) {
      continue
    }

    const power = (match[3] ?? '').replace(/[\s()^]/g, '').replace(/⁻/g, '-').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, digit => String(SMALL.indexOf(digit)))
    const inverse = Boolean(match[1]) || power === '-1'
    const start = match.index + match[0].length
    const gap = /^\s*/.exec(formula.slice(start))![0].length
    const bare = names.length > 0 && !inverse ? new RegExp(`^(?:\\s+\\d*\\s*|(?=[^\\w]))(?:${anyOf(names)})(?![\\wα-ωΑ-Ω가-힣])`).exec(formula.slice(start)) : null
    const open = formula[start + gap] === '(' ? start + gap : -1
    const end = open < 0 ? -1 : closing(formula, open)
    const inside = end > 0 ? formula.slice(open + 1, end) : (bare?.[0].trim() ?? '')

    if (!inside) {
      continue
    }

    const deeper = degreesToRadians(inside, names)
    const next = inverse ? deeper : inRadians(deeper, names)
    const till = end > 0 ? end + 1 : start + bare![0].length

    if (next !== inside || (inverse && answers)) {
      const call = `${inverse ? 'a' : ''}${match[2]}(${next})`
      found += `${formula.slice(at, match.index)}${inverse ? (answers ? `deg(${call})` : call) : power ? `(${call})^${power.startsWith('-') ? `(${power})` : power}` : call}`
      at = till
    }
  }

  return found + formula.slice(at)
}

/** Words that name a measure in degrees; °C is another matter. */
export const saysDegrees = (words: string) => /°(?!\s*[CFcf]\b)|\bdeg(?:rees?)?\b|(?:^|[\s(\d])도(?=\s|\)|$)/.test(words)

/** An angle in degrees from 90, "90°", "pi/2" or "1.57 rad"; null when there is none. */
export function degreesFrom(value: unknown): null | number {
  const words = text(value)
  const found = number(words.replace(/\s*(?:rad(?:ians?)?|라디안|°|deg(?:rees?)?|도)\s*$/i, ''))

  return found === null ? null : /π|pi|rad|라디안/i.test(words) ? Number(((found * 180) / Math.PI).toPrecision(12)) : found
}
