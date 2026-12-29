/**
 * Places things in a row as near as possible to where each wants to be, without two of them touching and without
 * changing their order: the least-squares answer, found by merging neighbours that push each other.
 */
export function spread(wanted: readonly number[], sizes: readonly number[], gap: number, weights?: readonly number[]): number[] {
  const offsets: number[] = []
  let at = 0

  wanted.forEach((_center, index) => {
    at += index === 0 ? 0 : (sizes[index - 1]! + sizes[index]!) / 2 + gap
    offsets.push(at)
  })

  const groups: { count: number; sum: number; weight: number }[] = []

  wanted.forEach((center, index) => {
    const weight = weights?.[index] ?? 1
    groups.push({ count: 1, sum: (center - offsets[index]!) * weight, weight })

    while (groups.length > 1 && groups.at(-2)!.sum / groups.at(-2)!.weight > groups.at(-1)!.sum / groups.at(-1)!.weight) {
      const last = groups.pop()!
      const before = groups.at(-1)!
      before.count += last.count
      before.sum += last.sum
      before.weight += last.weight
    }
  })

  return groups.flatMap(({ count, sum, weight }) => Array.from({ length: count }, () => sum / weight)).map((base, index) => base + offsets[index]!)
}

/** The same, kept between two edges where there is room. */
export function spreadWithin(wanted: readonly number[], sizes: readonly number[], gap: number, low: number, high: number): number[] {
  const needed = sizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, sizes.length - 1)
  const placed = spread(wanted, sizes, gap)
  let before = 0

  return placed.map((center, index) => {
    const size = sizes[index]!
    const least = low + before + size / 2
    const most = low + Math.max(needed, high - low) - (needed - before - size / 2)
    before += size + gap

    return Math.min(Math.max(center, least), most)
  })
}

/** Round values from low to high, about `count` of them. */
export function roundTicks(low: number, high: number, count: number, whole = false): number[] {
  const rough = (high - low) / Math.max(1, count)

  if (!(rough > 0) || !Number.isFinite(rough)) {
    return [low]
  }

  const magnitude = 10 ** Math.floor(Math.log10(rough))
  const factor = [1, 2, 5, 10].find(candidate => candidate * magnitude >= rough * (1 - 1e-9)) ?? 10
  const step = whole ? Math.max(1, factor * magnitude) : factor * magnitude
  const first = Math.ceil(low / step - 1e-9)
  const last = Math.floor(high / step + 1e-9)

  return Array.from({ length: Math.min(60, Math.max(0, last - first + 1)) }, (_none, at) => Number(((first + at) * step).toPrecision(12)))
}
