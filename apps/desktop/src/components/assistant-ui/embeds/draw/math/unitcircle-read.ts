import { isRaw, list, number, type Param, pick, type Raw, text } from '../fields'

/** sin of the angles in the first quarter that have a short exact form. */
const EXACT: Record<number, string> = { 0: '0', 15: '(√6 − √2)/4', 30: '1/2', 45: '√2/2', 60: '√3/2', 75: '(√6 + √2)/4', 90: '1' }
const TANGENT: Record<number, string> = { 0: '0', 15: '2 − √3', 30: '√3/3', 45: '1', 60: '√3', 75: '2 + √3' }

const turned = (degrees: number) => ((degrees % 360) + 360) % 360
const negative = (value: string) => (value === '0' ? value : value.includes(' ') && !value.startsWith('(') ? `−(${value})` : `−${value}`)
const special = (degrees: number) => Math.abs(degrees / 15 - Math.round(degrees / 15)) < 1e-9

/** "√3/2" for sin 60°, or '' when there is no short form. */
export function exactSin(degrees: number): string {
  if (!special(degrees)) {
    return ''
  }

  const at = Math.round(turned(degrees)) % 360
  const inner = at % 180
  const value = EXACT[inner > 90 ? 180 - inner : inner]!

  return at > 180 ? negative(value) : value
}

export const exactCos = (degrees: number): string => exactSin(degrees + 90)

/** '∅' where the tangent does not exist. */
export function exactTan(degrees: number): string {
  if (!special(degrees)) {
    return ''
  }

  const at = Math.round(turned(degrees)) % 180

  return at === 90 ? '∅' : at > 90 ? negative(TANGENT[180 - at]!) : TANGENT[at]!
}

const divisor = (a: number, b: number): number => (b === 0 ? Math.abs(a) : divisor(b, a % b))

/** 30 → "π/6", 210 → "7π/6"; '' when the fraction would be no help. */
export function inPi(degrees: number): string {
  if (!Number.isInteger(degrees)) {
    return ''
  }

  if (degrees === 0) {
    return '0'
  }

  const shared = divisor(degrees, 180)
  const [top, bottom] = [Math.abs(degrees) / shared, 180 / shared]

  return bottom > 36 ? '' : `${degrees < 0 ? '−' : ''}${top === 1 ? '' : top}π${bottom === 1 ? '' : `/${bottom}`}`
}

/** One angle in degrees; π, "rad" or a long decimal below 2π means radians. */
function degreesOf(value: unknown, radians: boolean): null | number {
  const words = text(value).replace(/(?:rad(?:ians?)?|라디안)\s*$/i, '')
  const found = number(words.replace(/(?:deg(?:rees?)?|도)\s*$/i, ''))

  if (found === null) {
    return null
  }

  const turns = radians || /π|pi|rad|라디안/i.test(text(value)) || (Math.abs(found) <= 6.284 && /\.\d{3,}$/.test(String(found)))

  return Number(((turns ? (found * 180) / Math.PI : found) || 0).toFixed(6))
}

/** The angle as a slider over whole turns: 0° to 360°, or as far as the block's angle needs. */
export function readAngle(raw: Raw): Omit<Param, 'label'> {
  const inner = isRaw(raw.params) ? Object.values(raw.params)[0] : undefined
  const inRadians = pick(raw, 'radians', 'radian', 'rad')
  const given = pick(raw, 'angle', 'degrees', 'degree', 'deg', 'theta', 'θ', 'value', 'start', 'data', 'x') ?? inRadians ?? inner
  const radians = given === inRadians || /rad|라디안/i.test(text(raw.unit))
  const parts = (isRaw(given) ? [pick(given, 'value', 'start', 'default'), pick(given, 'min', 'from'), pick(given, 'max', 'to')] : list(given)).map(entry => degreesOf(entry, radians))
  const held = (value: number) => Math.min(1080, Math.max(-1080, value))
  const start = held(parts[0] ?? 30)
  const bounds = parts.slice(1, 3).filter(entry => entry !== null && entry !== undefined).map(held)

  return {
    max: Math.max(360, start, ...bounds.map(entry => Math.ceil(entry / 360) * 360), Math.ceil(start / 360) * 360),
    min: Math.min(0, ...bounds.map(entry => Math.floor(entry / 360) * 360), Math.floor(start / 360) * 360),
    name: 'angle',
    step: 1,
    unit: '°',
    value: start
  }
}
