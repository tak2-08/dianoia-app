/** The statistics behind the drawings. Plain functions, checked against known values in data.test.tsx. */

export const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

/** Quantile by linear interpolation between order statistics (type 7: Excel QUARTILE.INC, R and NumPy defaults). */
export function quantile(sorted: readonly number[], part: number): number {
  const at = (sorted.length - 1) * part
  const below = Math.floor(at)
  const low = sorted[below]!

  return low + (at - below) * ((sorted[below + 1] ?? low) - low)
}

/** Sample standard deviation (n − 1); null for a single value. */
export function sampleDeviation(values: readonly number[]): null | number {
  if (values.length < 2) {
    return null
  }

  const middle = mean(values)

  return Math.sqrt(values.reduce((sum, value) => sum + (value - middle) ** 2, 0) / (values.length - 1))
}

export interface Box {
  count: null | number
  high: number
  low: number
  mean: null | number
  median: number
  outliers: number[]
  q1: number
  q3: number
}

/** Tukey's box: whiskers reach the furthest values within 1.5 IQR of the box, the rest are outliers. */
export function boxOf(values: readonly number[]): Box {
  const sorted = [...values].sort((a, b) => a - b)
  const [q1, median, q3] = [quantile(sorted, 0.25), quantile(sorted, 0.5), quantile(sorted, 0.75)]
  const reach = 1.5 * (q3 - q1)
  // Rounding must not turn a value standing exactly on the fence into an outlier.
  const slack = 1e-9 * Math.max(1, Math.abs(q1), Math.abs(q3))
  const inside = sorted.filter(value => value >= q1 - reach - slack && value <= q3 + reach + slack)

  return {
    count: sorted.length,
    high: Math.max(q3, inside.at(-1)!),
    low: Math.min(q1, inside[0]!),
    mean: mean(sorted),
    median,
    outliers: sorted.filter(value => value < q1 - reach - slack || value > q3 + reach + slack),
    q1,
    q3
  }
}

export interface Bins {
  counts: number[]
  /** One more than there are bins. Each bin holds its lower edge; the last holds both. */
  edges: number[]
  /** Whole numbers one by one: a bar stands for its number, not for a stretch. */
  each: boolean
}

const tidyNumber = (value: number) => Number(value.toPrecision(12))

/** Counts per bin: lower edge in, upper edge out, except the last bin, which holds both. */
export function countInto(values: readonly number[], edges: readonly number[]): number[] {
  const counts = Array.from({ length: edges.length - 1 }, () => 0)
  const last = counts.length - 1

  for (const value of values) {
    if (value < edges[0]! || value > edges.at(-1)!) {
      continue
    }

    const above = edges.findIndex(edge => edge > value)
    counts[above < 0 ? last : above - 1]! += 1
  }

  return counts
}

/** `count` equal bins with edges a person would choose, covering every value. */
export function binsOf(values: readonly number[], count: number): Bins {
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const whole = values.every(Number.isInteger)

  if (low === high) {
    const half = whole ? 0.5 : Math.max(Math.abs(low) * 0.05, 0.5)

    return { counts: [values.length], each: whole, edges: [low - half, high + half].map(tidyNumber) }
  }

  const wanted = Math.max(1, Math.round(count))
  const rough = (high - low) / wanted
  const unit = 10 ** Math.floor(Math.log10(rough) + 1e-9)

  const made = (start: number, width: number): Bins => {
    const edges = Array.from({ length: wanted + 1 }, (_value, index) => tidyNumber(start + index * width))

    return { counts: countInto(values, edges), each: whole && width === 1, edges }
  }

  /** One by one, the largest number needs a bar of its own; otherwise it may stand on the last edge. */
  const covers = (start: number, width: number) => (whole && width === 1 ? start + wanted * width > high : start + wanted * width >= high - Math.abs(high) * 1e-12)

  // First a round width whose bins start at its multiples, with neither end empty.
  for (const factor of [1, 2, 2.5, 5, 10, 20]) {
    const width = tidyNumber(factor * unit)

    if (whole && !Number.isInteger(width)) {
      continue
    }

    const start = Math.floor(low / width + 1e-9) * width
    const needed = whole && width === 1 ? high - start + 1 : Math.max(1, Math.ceil((high - start) / width - 1e-9))

    if (needed === wanted) {
      return made(start, width)
    }
  }

  // Otherwise the smallest width of two figures that reaches the end.
  const grain = whole ? Math.max(1, unit / 10) : unit / 10

  for (let steps = Math.max(1, Math.ceil(rough / grain - 1e-9)), tries = 0; tries < 200; steps += 1, tries += 1) {
    const width = tidyNumber(steps * grain)
    const start = [width, unit, grain].map(step => Math.floor(low / step + 1e-9) * step).find(from => covers(from, width))

    if (start !== undefined) {
      return made(start, width)
    }
  }

  return made(low, rough)
}

/** Sturges' count, moved to where the edges are round. */
export function usualCount(values: readonly number[]): number {
  const [low, high] = [Math.min(...values), Math.max(...values)]

  if (low === high) {
    return 1
  }

  if (values.every(Number.isInteger) && high - low < 12) {
    return high - low + 1
  }

  const wanted = Math.min(20, Math.max(5, Math.ceil(Math.log2(values.length)) + 1))
  const rough = (high - low) / wanted
  const unit = 10 ** Math.floor(Math.log10(rough) + 1e-9)
  const width = [1, 2, 2.5, 5, 10].map(factor => factor * unit).find(size => size >= rough * 0.8 && (size !== 2.5 || !values.every(Number.isInteger)))!

  return Math.max(2, Math.ceil(high / width - 1e-9) - Math.floor(low / width + 1e-9))
}

export const normalDensity = (x: number, middle: number, deviation: number) => Math.exp(-((x - middle) ** 2) / (2 * deviation ** 2)) / (deviation * Math.sqrt(2 * Math.PI))

/** Area under the standard normal curve up to z, by Marsaglia's series: right to about 1e-15 where it is not 0 or 1. */
export function normalArea(z: number): number {
  if (z < -8 || z > 8) {
    return z < 0 ? 0 : 1
  }

  let sum = z
  let term = z
  let before = 0

  for (let index = 3; sum !== before && index < 400; index += 2) {
    before = sum
    term *= (z * z) / index
    sum += term
  }

  return 0.5 + sum * Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)
}

/** P(X = k) for every k from 0 to n, walked outward from the likeliest so nothing under- or overflows. */
export function binomialAll(n: number, p: number): number[] {
  if (p <= 0 || p >= 1) {
    return Array.from({ length: n + 1 }, (_value, k) => Number(k === (p <= 0 ? 0 : n)))
  }

  const peak = Math.min(n, Math.floor((n + 1) * p))
  const weights = Array.from({ length: n + 1 }, () => 0)
  weights[peak] = 1

  for (let k = peak; k < n; k += 1) {
    weights[k + 1] = (weights[k]! * (n - k) * p) / ((k + 1) * (1 - p))
  }

  for (let k = peak; k > 0; k -= 1) {
    weights[k - 1] = (weights[k]! * k * (1 - p)) / ((n - k + 1) * p)
  }

  const total = weights.reduce((sum, weight) => sum + weight, 0)

  return weights.map(weight => weight / total)
}

/** To four places, without calling something possible impossible. */
export const probability = (value: number): string => (value > 0 && value < 0.00005 ? '< 0.0001' : value < 1 && value > 0.99995 ? '> 0.9999' : value.toFixed(4))
