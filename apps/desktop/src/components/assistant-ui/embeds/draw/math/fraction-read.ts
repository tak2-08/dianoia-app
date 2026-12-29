import { isRaw, list, number, pick, type Raw, text } from '../fields'

export interface Fraction {
  /** The decimal was a cut-off repeating one (0.3333): nearly this, not exactly. */
  about?: boolean
  bottom: number
  /** As it was written, when that is not a plain fraction: 0.75, 40%. */
  said: string
  top: number
}

const HANGUL_PARTS = /^(\d+)\s*분의\s*(\d+)$/
const VULGAR: Record<string, [number, number]> = { '¼': [1, 4], '½': [1, 2], '¾': [3, 4], '⅓': [1, 3], '⅔': [2, 3], '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8] }
const LARGEST = 1_000_000

export function divisor(a: number, b: number): number {
  let [x, y] = [Math.abs(a), Math.abs(b)]

  while (y) {
    ;[x, y] = [y, x % y]
  }

  return x || 1
}

const whole = (value: null | number): value is number => value !== null && Number.isInteger(value) && Math.abs(value) <= LARGEST

const made = (top: null | number, bottom: null | number, said = ''): Fraction | null => {
  if (!whole(top) || !whole(bottom) || bottom === 0) {
    return null
  }

  return bottom < 0 ? { bottom: -bottom, said, top: -top || 0 } : { bottom, said, top }
}

/** 0.75 → 3/4; 0.3333 → 1/3, for repeating decimals cut off after a few digits. */
export function fromDecimal(value: number, said = String(value)): Fraction | null {
  if (!Number.isFinite(value) || Math.abs(value) > LARGEST) {
    return null
  }

  const digits = (/\.(\d+)/.exec(String(value))?.[1] ?? '').length

  const repeating = digits > 3 ? fromRepeating(value, digits) : null

  if (repeating) {
    return { ...repeating, about: true, said }
  }

  const scale = 10 ** Math.min(digits, 6)
  const top = Math.round(value * scale)
  const shared = divisor(top, scale)

  const found = made(top / shared, scale / shared, digits > 0 ? said : '')

  return found && digits > 6 ? { ...found, about: true } : found
}

/** 0.3333, 0.6667 or 0.1429 as a third, two thirds, a seventh; 0.121212 by the digits that repeat. Any other decimal is what it says. */
function fromRepeating(value: number, digits: number): Fraction | null {
  const size = Math.abs(value)
  const unit = 10 ** -Math.min(digits, 14)
  const signed = (top: number, bottom: number) => made((value < 0 ? -top : top) / divisor(top, bottom), bottom / divisor(top, bottom))

  for (const bottom of [3, 6, 7, 9, 11, 12]) {
    const top = Math.round(size * bottom)
    const gap = top / bottom - size

    // Rounded, or simply cut off.
    if (top % bottom !== 0 && gap > -0.51 * unit && gap < 1.01 * unit) {
      return signed(top, bottom)
    }
  }

  const [, whole = '', first = '', block = ''] = /^(\d+)\.(\d?)(\d{2})\3{2,}$/.exec(String(size)) ?? []
  const bottom = 99 * 10 ** first.length

  return block ? signed(Number(`${whole}${first}${block}`) - Number(`${whole}${first}`), bottom) : null
}

export function readFraction(value: unknown): Fraction | null {
  if (Array.isArray(value)) {
    return value.length === 2 ? made(number(value[0]), number(value[1])) : value.length === 1 ? readFraction(value[0]) : null
  }

  if (isRaw(value)) {
    const top = pick(value, 'top', 'n', 'num', 'numerator', '분자', 'a')

    return top === undefined ? readFraction(pick(value, 'value', 'fraction', 'text', 'name')) : made(number(top), number(pick(value, 'bottom', 'd', 'den', 'denominator', '분모', 'b')))
  }

  const words = text(value).replace(/[−–]/g, '-').replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '$1/$2').replace(/[$()]/g, '').trim()
  const korean = HANGUL_PARTS.exec(words)

  if (korean) {
    return made(Number(korean[2]), Number(korean[1]))
  }

  const sign = /^([-+]?)(\d*)\s*([¼½¾⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])$/.exec(words)

  if (sign) {
    const [top, bottom] = VULGAR[sign[3]!]!

    return made((sign[1] === '-' ? -1 : 1) * (Number(sign[2] || 0) * bottom + top), bottom)
  }

  // "1 1/2" is one and a half; "3/4" may have spaces around its line.
  const mixed = /^([-+]?)(?:(\d+)\s+(?:과\s*)?)?(\d+)\s*[/÷:]\s*(-?\d+)$/.exec(words)

  if (mixed) {
    const bottom = Number(mixed[4])

    return made((mixed[1] === '-' ? -1 : 1) * (Number(mixed[2] ?? 0) * Math.abs(bottom) + Number(mixed[3])), bottom)
  }

  const percent = /^([-+]?[\d.]+)\s*%$/.exec(words)

  if (percent) {
    const found = fromDecimal(Number((Number(percent[1]) / 100).toPrecision(12)))

    return found && { ...found, said: words }
  }

  return words && /^[-+]?[\d.]+$/.test(words) ? fromDecimal(Number(words), words) : null
}

export const lcm = (values: readonly number[]) => values.reduce((all, value) => (all / divisor(all, value)) * value, 1)

export function readFractions(raw: Raw): Fraction[] {
  const given = pick(raw, 'values', 'fractions', 'fraction', 'data', 'items', 'value', 'numbers', 'list')
  // [1, 2] could be a half or two whole numbers; next to other fractions it is a half.
  const entries =
    given === undefined
      ? [raw]
      : typeof given === 'string'
        ? given.split(/\s*(?:[,;|\n]|<|>|=|vs\.?|과|와|,)\s*/)
        : isRaw(given) && pick(given, 'n', 'top', 'numerator', 'num') === undefined
          ? Object.values(given)
          : isRaw(given)
            ? [given]
            : list(given)
  const found = entries.slice(0, 12).map(readFraction).filter(entry => entry !== null)

  if (found.length === 0) {
    throw new Error('Give fractions in "values". Example: {"type":"fraction","values":["1/2","1/3","3/4"]}')
  }

  return found
}

export const compareFractions = (a: Fraction, b: Fraction) => a.top * b.bottom - b.top * a.bottom

/** 7/4 as "1과 3/4" parts, or null when there is no whole in it. */
export function mixedParts({ bottom, top }: Fraction): [number, number] | null {
  return Math.abs(top) > bottom && top % bottom !== 0 ? [Math.trunc(top / bottom), Math.abs(top) % bottom] : null
}
