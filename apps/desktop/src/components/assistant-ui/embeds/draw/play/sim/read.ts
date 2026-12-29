import { isRaw, list, number, type Param, pick, type Raw, readParams, roundStep, text, tidy } from '../../fields'
import { degreesFrom } from '../../math/geo-angles'

/** A value of a simulation: the names a model may give it, and what it is when the block does not say. */
export interface Field {
  en: string
  ko: string
  /** Lowest and highest that mean anything: an angle of 200° is held at `most`. */
  least?: number
  max: number
  min: number
  most?: number
  name: string
  names: string
  /** Shown only when the block names it. */
  optional?: boolean
  step: number
  unit: string
  value: number
}

/** Values written in another unit than the one drawn. */
const FACTORS: Record<string, Record<string, number>> = {
  cm: { cm: 1, m: 100, mm: 0.1 },
  kg: { g: 0.001, kg: 1 },
  m: { cm: 0.01, km: 1000, m: 1, mm: 0.001 },
  'm/s': { 'cm/s': 0.01, 'km/h': 1 / 3.6, 'm/s': 1 },
  '°': { rad: 180 / Math.PI, '°': 1 }
}

/** "72 km/h" for a field in m/s is 20; words that hold no number stay as they are. */
function converted(value: unknown, unit: string): unknown {
  if (Array.isArray(value)) {
    return value.map(entry => converted(entry, unit))
  }

  if (isRaw(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, ['label', 'name', 'title', 'unit'].includes(key) ? entry : converted(entry, unit)]))
  }

  if (typeof value !== 'string') {
    return value
  }

  // "pi/4" for an angle is in radians.
  if (unit === '°' && /π|pi/i.test(value)) {
    return degreesFrom(value) ?? value
  }

  const measured = /^\s*([-+−]?\d*\.?\d+)\s*(km\/h|cm\/s|m\/s|rad|km|cm|mm|kg|[gm°])(?:[²2^/].*)?\s*$/i.exec(value)
  const factor = measured && FACTORS[unit]?.[measured[2]!.toLowerCase()]

  return factor ? Number(measured[1]!.replace('−', '-')) * factor : (number(value) ?? (/^\s*[-+]?\d/.test(value) && !/[,|~]/.test(value) ? Number.parseFloat(value) : value))
}

/** Every field of the block, wherever it was put: beside the type, under params or values, or as a list of named values. */
export function gathered(raw: Raw): Raw {
  const inner = [raw.params, raw.values, raw.data, raw.settings, raw.options].map((entry): Raw => {
    if (Array.isArray(entry)) {
      return Object.fromEntries(entry.filter(isRaw).map(item => [text(pick(item, 'name', 'symbol', 'id')).toLowerCase(), item]))
    }

    return isRaw(entry) ? (tidy(entry) as Raw) : {}
  })

  return Object.assign({}, ...inner.reverse(), raw) as Raw
}

/** A round number not far above this one, for the far end of a slider or a picture. */
export function roomFor(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) {
    return 1
  }

  const magnitude = 10 ** Math.floor(Math.log10(value) + 1e-9)

  return Number((([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(factor => factor * magnitude >= value * (1 - 1e-9)) ?? 10) * magnitude).toPrecision(12))
}

const held = (value: number, { least = -Infinity, most = Infinity }: Field) => Math.min(most, Math.max(least, value))

/** A value the block gives that is not drawn as a slider itself, such as a period; null when it does not. */
export function givenValue(raw: Raw, unit: string, ...names: string[]): null | number {
  const [param] = readFields(raw, [{ en: '', ko: '', max: 1, min: 0, name: names[0]!, names: names.join(' '), optional: true, step: 1, unit, value: 0 }], true)

  return param && param.value > 0 ? param.value : null
}

/** What the block says twice must agree, or the drawing would contradict one of the two. */
export function agree(given: number, found: number, words: string, within = 0.02) {
  if (Math.abs(found - given) > within * given) {
    throw new Error(`${words} do not fit together: they give ${Number(found.toPrecision(4))}, not ${Number(given.toPrecision(4))}. Leave one of them out`)
  }
}

/** Whether the block names a value of this field. */
export const hasField = (raw: Raw, field: Field) => pick(raw, field.name, ...field.names.split(' ')) !== undefined

/** The simulation's values as sliders. A plain number gets the usual range, wider when it lies outside. */
export function readFields(raw: Raw, fields: readonly Field[], ko: boolean): Param[] {
  const all = gathered(raw)

  return fields.flatMap((field): Param[] => {
    const given = converted(pick(all, field.name, ...field.names.split(' ')), field.unit)
    const range = typeof given === 'string' ? list(given.replace(/\s*(?:~|\.\.)\s*/, ',')) : given
    // [5, 5, 5] holds a value but no range.
    const read = range === undefined ? undefined : (readParams({ v: range }, [])[0] ?? readParams({ v: Array.isArray(range) ? range.find(entry => number(entry) !== null) : undefined }, [])[0])

    if (!read && field.optional) {
      return []
    }

    const usual: Param = { label: ko ? field.ko : field.en, max: field.max, min: field.min, name: field.name, step: field.step, unit: field.unit, value: field.value }

    if (!read) {
      return [usual]
    }

    const value = held(read.value, field)
    const label = read.label === 'v' ? usual.label : read.label
    const bounded = isRaw(range) ? pick(range, 'min', 'max', 'from', 'to', 'range') !== undefined : Array.isArray(range) && range.filter(entry => number(entry) !== null).length > 1

    if (!bounded) {
      const wide = value > field.max || value < field.min

      return [{ ...usual, label, max: held(Math.max(field.max, value > field.max ? roomFor(value * 1.5) : value), field), min: Math.min(field.min, value), step: wide ? read.step : field.step, value }]
    }

    const [min, max] = [held(read.min, field), held(read.max, field)]

    return [{ ...usual, label, ...(min < max ? { max, min, step: Math.min(read.step, roundStep((max - min) / 20)) } : {}), value }]
  })
}
