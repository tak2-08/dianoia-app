import { isRaw, number, type Param, pick, type Raw, reading, readParams, roundStep, text } from '../fields'

/** A length or angle of a figure: a number, a slider triple, or a formula of the block's sliders. */
export type Dim = (values: Readonly<Record<string, number>>) => number

interface Bounds {
  /** Give a plain number a slider of its own. */
  always?: boolean
  /** What the reader sees beside the slider, or the Korean and the English for it. */
  label?: string | [string, string]
  max?: number
  min?: number
  /** Behind the number; lengths take the block's own unit. */
  unit?: string
  whole?: boolean
}

/** Thrown for a figure that cannot be; the reader sees the Korean or English line, the model the English one. */
export class Impossible extends Error {
  constructor(
    message: string,
    readonly ko: string
  ) {
    super(message)
  }
}

export interface Dims {
  /** Reads one measure; adds a slider when the block asks for one. Null when there is nothing to read. */
  dim: (value: unknown, name: string, bounds?: Bounds) => Dim | null
  /** Every slider so far, in the order they were met. */
  params: () => Param[]
}

const nice = (value: number) => Number(value.toPrecision(6))

/** A round number a little above: 7.4 → 10, 12 → 20. */
export function roundUp(value: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(value) + 1e-9)

  return nice(([1, 1.5, 2, 3, 4, 5, 6, 8, 10].find(factor => factor * magnitude >= value * (1 - 1e-9)) ?? 10) * magnitude)
}

const slides = (value: unknown) => (Array.isArray(value) && value.length > 1) || (isRaw(value) && pick(value, 'min', 'max', 'range', 'domain', 'value') !== undefined)

export function readDims(raw: Raw, ko = true): Dims {
  const measure = readUnit(raw)
  const shared = readParams(raw.params, [])
  const own: Param[] = []
  const names = shared.map(param => param.name)

  const dim = (value: unknown, name: string, { always = false, label = name, max = Infinity, min = 0, unit = measure, whole = false }: Bounds = {}): Dim | null => {
    const alone = Array.isArray(value) && value.length === 1 ? value[0] : value
    const plain = number(alone)

    if (slides(alone) || (always && plain !== null && plain > min)) {
      const given = slides(alone) ? alone : [plain, whole ? min : Math.max(min, roundStep(plain! / 5)), Math.min(max, whole ? plain! * 2 : roundUp(plain! * 2))]
      const read = readParams({ [name]: given }, [])[0]

      if (read) {
        const step = whole ? 1 : read.step
        // A length of nothing draws nothing: the slider stops one step before it.
        const low = Math.max(read.min, whole ? min : min === 0 ? Math.min(step, read.value) : min)
        const high = Math.min(read.max, max)
        const value = Math.min(high, Math.max(low, whole ? Math.round(read.value) : read.value))

        if (low < high) {
          own.push({ ...read, label: read.label === name ? (typeof label === 'string' ? label : label[ko ? 0 : 1]) : read.label, max: high, min: low, step, unit: read.unit || (whole ? '' : unit), value })

          return values => values[name] ?? value
        }

        return () => value
      }
    }

    return plain === null ? reading(alone, names) : () => plain
  }

  return { dim, params: () => [...shared, ...own.filter(param => !names.includes(param.name))].slice(0, 6) }
}

/** The unit lengths are in: the block's own field, or what stands behind a number ("5 cm"). */
export function readUnit(raw: Raw): string {
  const given = isRaw(raw.units) ? Object.values(raw.units)[0] : pick(raw, 'unit', 'units')
  const word = text(given)

  if (word) {
    return word.slice(0, 8)
  }

  for (const value of Object.values(raw).flat()) {
    const match = typeof value === 'string' ? /^\s*[\d.]+\s*(mm|cm|m|km|in|ft|px)\s*$/.exec(value) : null

    if (match) {
      return match[1]!
    }
  }

  return ''
}

/** Every slider at one end, to know how big a figure can get. */
export const atMost = (params: readonly Param[]) => Object.fromEntries(params.map(param => [param.name, param.max]))
export const atStart = (params: readonly Param[]) => Object.fromEntries(params.map(param => [param.name, param.value]))

/** A letter as a figure's corner, or the words the block gave. */
export const cornerName = (value: unknown, index: number) => {
  const word = text(value)

  return word.length === 1 ? word.toUpperCase() : word || (index < 26 ? String.fromCharCode(65 + index) : `P${index + 1}`)
}
