/** The numerical part of the coordinate plane: sampling, roots, turning points, areas, contours, crossings. */

export type Fn = (x: number) => number
export type Field = (x: number, y: number) => number
export type Dot = readonly [number, number]
export type Line = Dot[]

export interface Box {
  x: [number, number]
  y: [number, number]
}

const STEPS = 480

/** The x where `f` changes sign between a and b. */
export function bisect(f: Fn, a: number, b: number): number {
  let [low, high] = [a, b]
  let left = f(low)

  for (let round = 0; round < 60; round += 1) {
    const middle = (low + high) / 2
    const value = f(middle)

    if (value === 0) {
      return middle
    }

    if (Math.sign(value) === Math.sign(left)) {
      low = middle
      left = value
    } else {
      high = middle
    }
  }

  return (low + high) / 2
}

/** 2.9999999997 is 3: rounding that never moves a value by more than the search itself could be off. */
export function settle(value: number, scale = 1): number {
  const near = Number(value.toPrecision(12))

  for (const places of [0, 1, 2, 3, 4, 5, 6]) {
    const rounded = Number(near.toFixed(places))

    if (Math.abs(rounded - near) <= 1e-7 * Math.max(1, Math.abs(scale))) {
      return rounded === 0 ? 0 : rounded
    }
  }

  return near
}

const slope = (f: Fn, x: number, h: number) => (f(x + h) - f(x - h)) / (2 * h)

export const derivative =
  (f: Fn): Fn =>
  x =>
    slope(f, x, 1e-5 * Math.max(1, Math.abs(x)))

export interface Features {
  /** Where f begins or stops being defined, coming to a value: 0 for √x. */
  edges: number[]
  /** Where f leaps from one value to another. */
  jumps: number[]
  maxima: Dot[]
  minima: Dot[]
  poles: number[]
  roots: number[]
}

/** Whether |f| keeps growing on this side as x is approached, as 1/x, 1/x² and ln x do. */
function growsAt(f: Fn, x: number, step: number): boolean {
  return [-1, 1].some(way => {
    const [far, middle, near] = [1e-2, 1e-4, 1e-6].map(share => Math.abs(f(x + way * step * share))) as [number, number, number]

    return far < middle && middle < near && near - middle > 0.5 * (middle - far)
  })
}

/** Between a and b, where the greatest part of the change from f(a) to f(b) is; null when f only climbs steeply. A measured slope leaps within `blur`. */
function leap(f: Fn, a: number, b: number, blur: number): null | number {
  let [low, high] = [a, b]
  const whole = Math.abs(f(high) - f(low))

  for (let round = 0; round < 40; round += 1) {
    const middle = (low + high) / 2

    if (Math.abs(f(middle) - f(low)) > Math.abs(f(high) - f(middle))) {
      high = middle
    } else {
      low = middle
    }
  }

  return Math.abs(f(high + blur) - f(low - blur)) > whole / 2 ? (low + high) / 2 : null
}

/** The last x, coming from `inside`, where f still has a value. */
export function edgeOf(f: Fn, inside: number, outside: number): number {
  let [defined, not] = [inside, outside]

  for (let round = 0; round < 60; round += 1) {
    const middle = (defined + not) / 2

    if (Number.isFinite(f(middle))) {
      defined = middle
    } else {
      not = middle
    }
  }

  return defined
}

/** Roots, turning points, leaps and vertical asymptotes of f inside [from, to]. */
export function features(f: Fn, from: number, to: number, blur = 0): Features {
  const found: Features = { edges: [], jumps: [], maxima: [], minima: [], poles: [], roots: [] }
  const step = (to - from) / STEPS
  // A little past both edges, and off round numbers, so a root exactly on a sample or on an edge is still crossed.
  const xs = Array.from({ length: STEPS + 2 }, (_value, index) => from + step * index - step * 0.0137)
  const ys = xs.map(f)
  const finite = ys.filter(Number.isFinite).map(Math.abs).sort((a, b) => a - b)
  const typical = finite[Math.floor(finite.length / 2)] || 1
  const largest = finite.at(-1) ?? 1

  if (largest < 1e-12) {
    return found
  }

  const wide = to - from
  const addRoot = (x: number, scale = wide) => !found.roots.some(root => Math.abs(root - x) < step * 0.01) && found.roots.push(settle(x, scale))
  const addPole = (x: number) => !found.poles.some(pole => Math.abs(pole - x) < step) && found.poles.push(settle(x, wide))
  const isZero = (y: number) => Math.abs(y) < 1e-6 * Math.max(typical, 1)
  const change = (index: number) => Math.abs(ys[index]! - ys[index - 1]!)

  // Breaks first: what turns there is not a turn of the curve.
  for (let index = 1; index < xs.length; index += 1) {
    const [x0, x1, y0, y1] = [xs[index - 1]!, xs[index]!, ys[index - 1]!, ys[index]!]

    if (Number.isFinite(y0) !== Number.isFinite(y1)) {
      const x = Number.isFinite(y0) ? edgeOf(f, x0, x1) : edgeOf(f, x1, x0)

      // Past 1.8e308 there are no numbers; that is not an end of eˣ.
      if (growsAt(f, x, step)) {
        addPole(x)
      } else if (Math.abs(f(x)) < 1e100) {
        found.edges.push(settle(x, wide))
        const inward = f(x + (Number.isFinite(y0) ? -step : step) * 1e-3)

        if (Math.abs(f(x)) < 1e-3 * Math.abs(inward) || (isZero(f(x)) && f(x) === 0)) {
          addRoot(x)
        }
      }

      continue
    }

    if (!Number.isFinite(y0)) {
      continue
    }

    const around = Math.max(index > 1 ? change(index - 1) || 0 : 0, index + 1 < xs.length ? change(index + 1) || 0 : 0)

    if (y0 * y1 < 0 || Math.abs(y1 - y0) > 3 * around) {
      const x = leap(f, x0, x1, blur)

      if (x !== null && growsAt(f, x, step)) {
        addPole(x)
      } else if (x !== null && Math.abs(y1 - y0) > 1e-9 * Math.max(typical, 1)) {
        found.jumps.push(settle(x, wide))
      }
    }

    // 1/x² climbs on both sides of its pole.
    const y2 = ys[index + 1]

    if (y2 !== undefined && Math.abs(y1) > Math.abs(y0) && Math.abs(y1) >= Math.abs(y2)) {
      const x = golden(value => Math.abs(f(value)), x0, xs[index + 1]!, true)

      if (growsAt(f, x, step)) {
        addPole(x)
      }
    }
  }

  const broken = (low: number, high: number) => [...found.poles, ...found.jumps].some(x => x >= low - step * 1e-3 && x <= high + step * 1e-3)

  for (let index = 1; index < xs.length; index += 1) {
    const [x0, x1, y0, y1] = [xs[index - 1]!, xs[index]!, ys[index - 1]!, ys[index]!]

    if (y0 * y1 < 0) {
      const x = bisect(f, x0, x1)

      if (isZero(f(x)) && !broken(x, x)) {
        addRoot(x)
      }
    } else if ((y0 === 0) !== (y1 === 0) && Number.isFinite(y0) && Number.isFinite(y1)) {
      // Zero from here on: max(0, 1 − x). Where e^(−x²) grows too small to be written it was next to nothing one step before.
      const [zero, other] = y0 === 0 ? [x0, x1] : [x1, x0]
      const x = lastZero(f, zero, other)

      if (Math.abs(f(x + Math.sign(other - zero) * step)) > 1e-12 * largest && !broken(x, x)) {
        addRoot(x)
      }
    }

    const y2 = ys[index + 1]

    if (y2 === undefined || !Number.isFinite(y0) || !Number.isFinite(y2) || broken(x0, xs[index + 1]!)) {
      continue
    }

    const top = y1 > y0 && y1 >= y2
    const low = y1 < y0 && y1 <= y2

    if (top || low) {
      const x = golden(f, x0, xs[index + 1]!, top)
      const y = f(x)
      const curved = Math.abs(y0 - 2 * y1 + y2)
      // A flat stretch has no turn: the curve must go beyond what it is on both sides.
      const flat = y1 === y2 && y === y1

      // A corner next to a pole is not a turning point, and neither is rounding noise on a flat line.
      if (!flat && Number.isFinite(y) && Math.abs(y - y1) <= Math.max(Math.abs(y0 - y1), Math.abs(y2 - y1)) * 2 && curved > 1e-9 * Math.max(1, Math.abs(y1))) {
        const dot: Dot = [settle(x, 10), settle(y, 10)]
        ;(top ? found.maxima : found.minima).push(dot)

        // The curve touches the axis without crossing it.
        if (Math.abs(y) < 1e-7 * Math.max(typical, 1) && !found.roots.some(root => Math.abs(root - x) < step)) {
          found.roots.push(settle(x, 10))
        }
      }
    }
  }

  const slack = wide * 2e-7
  const inside = (x: number) => x >= from - slack && x <= to + slack
  const places = (all: number[]) => all.filter(inside).sort((a, b) => a - b)

  return { edges: places(found.edges), jumps: places(found.jumps), maxima: found.maxima.filter(dot => inside(dot[0])), minima: found.minima.filter(dot => inside(dot[0])), poles: places(found.poles), roots: places(found.roots) }
}

/** The end of a stretch of zeros, towards `other`. */
function lastZero(f: Fn, zero: number, other: number): number {
  let [inside, outside] = [zero, other]

  for (let round = 0; round < 60; round += 1) {
    const middle = (inside + outside) / 2

    if (f(middle) === 0) {
      inside = middle
    } else {
      outside = middle
    }
  }

  return inside
}

/** The slope of a tangent, or why there is none: a corner, or a line standing upright. */
export function slopeAt(f: Fn, x: number): 'none' | 'upright' | number {
  const y = f(x)

  const sides = [1e-3, 1e-5].map(share => {
    const h = share * Math.max(1, Math.abs(x))

    return [(y - f(x - h)) / h, (f(x + h) - y) / h] as const
  })

  const [[left, right], [nearLeft, nearRight]] = sides as [readonly [number, number], readonly [number, number]]

  if (![y, left, right, nearLeft, nearRight].every(Number.isFinite)) {
    return 'none'
  }

  const size = Math.max(1, Math.abs(nearLeft), Math.abs(nearRight))

  if (Math.abs(nearLeft) > 5 * Math.abs(left) && Math.abs(nearRight) > 5 * Math.abs(right) && size > 10) {
    return Math.sign(nearLeft) === Math.sign(nearRight) ? 'upright' : 'none'
  }

  // On a smooth curve the two sides come together as the step shrinks.
  return Math.abs(nearRight - nearLeft) > 1e-3 * size && Math.abs(nearRight - nearLeft) > 0.5 * Math.abs(right - left) ? 'none' : derivative(f)(x)
}

/** The turning point between a and b, by golden section and then by the slope, which is far sharper. */
function golden(f: Fn, a: number, b: number, top: boolean): number {
  const ratio = (Math.sqrt(5) - 1) / 2
  const better = (left: number, right: number) => (top ? left > right : left < right)
  let [low, high] = [a, b]

  for (let round = 0; round < 40; round += 1) {
    const one = high - ratio * (high - low)
    const two = low + ratio * (high - low)

    if (better(f(one), f(two))) {
      high = two
    } else {
      low = one
    }
  }

  const rough = (low + high) / 2
  const reach = (b - a) / 4
  const rise = (x: number) => slope(f, x, reach * 1e-3)
  const [left, right] = [rise(rough - reach), rise(rough + reach)]

  return Number.isFinite(left) && Number.isFinite(right) && Math.sign(left) !== Math.sign(right) ? bisect(rise, rough - reach, rough + reach) : rough
}

/** Simpson's rule. */
function simpson(f: Fn, from: number, to: number, count: number): number {
  const step = (to - from) / count
  let sum = f(from) + f(to)

  for (let index = 1; index < count; index += 1) {
    sum += f(from + step * index) * (index % 2 ? 4 : 2)
  }

  return (sum * step) / 3
}

/** The poles of f from a to b, both included. */
export function polesWithin(f: Fn, a: number, b: number): number[] {
  const [low, high] = [Math.min(a, b), Math.max(a, b)]
  const air = (high - low) * 0.02

  return low < high ? features(f, low - air, high + air).poles.filter(pole => pole >= low - air * 1e-4 && pole <= high + air * 1e-4) : []
}

/** The integral; NaN where the curve is not defined all the way, runs off to infinity, or is too wild to be measured. */
export function integral(f: Fn, from: number, to: number): number {
  if (from === to) {
    return 0
  }

  if (polesWithin(f, from, to).length > 0) {
    return NaN
  }

  const [low, high] = [Math.min(from, to), Math.max(from, to)]
  const inset = (high - low) * 1e-12
  // From leap to leap: across one no rule is exact.
  const stops = [low, ...features(f, low, high).jumps.filter(x => x > low + inset && x < high - inset), high]
  let [rough, fine, size] = [0, 0, 0]

  for (let index = 1; index < stops.length; index += 1) {
    const [a, b] = [stops[index - 1]! + (index > 1 ? inset : 0), stops[index]! - (index < stops.length - 1 ? inset : 0)]
    rough += simpson(f, a, b, 400)
    fine += simpson(f, a, b, 1600)
    size += simpson(x => Math.abs(f(x)), a, b, 1600)
  }

  return Math.abs(rough - fine) > 1e-2 * size ? NaN : from < to ? fine : -fine
}

/** An explicit curve as lines, broken at the given places (poles, leaps) and where it is undefined. */
export function trace(f: Fn, box: Box, breaks: readonly number[] = [], blur = 0): Line[] {
  const lines: Line[] = [[]]
  const [low, high] = box.y
  const tall = high - low
  const fits = (y: number) => Number.isFinite(y) && y > low - tall * 30 && y < high + tall * 30
  const add = (x: number) => fits(f(x)) && lines.at(-1)!.push([x, f(x)])
  const hair = Math.max(blur, (box.x[1] - box.x[0]) * 1e-9)
  let before: null | number = null
  let last = box.x[0]

  for (let index = 0; index <= STEPS; index += 1) {
    const x = box.x[0] + ((box.x[1] - box.x[0]) * index) / STEPS
    const y = f(x)
    const usable = fits(y)
    const crossed = breaks.filter(at => at > last && at <= x)
    const jumped = before !== null && usable && Math.abs(y - before) > tall * 1.5 && Math.sign(y - (low + high) / 2) !== Math.sign(before - (low + high) / 2)

    if (crossed.length > 0) {
      // Each piece reaches all the way to the place where it ends.
      for (const at of crossed) {
        add(at - hair)
        lines.push([])
        add(at + hair)
      }
    } else if (index > 0 && Number.isFinite(y) !== Number.isFinite(f(last))) {
      // √(9 − x²) comes down to the axis, though 3 is not one of the places looked at.
      const inside = Number.isFinite(y) ? x : last
      add(edgeOf(f, inside, inside === x ? last : x))

      if (inside === last) {
        lines.push([])
      }
    } else if (!usable || jumped) {
      lines.push([])
    }

    // A measured slope means nothing right at a corner.
    const blurred = blur > 0 && breaks.some(at => Math.abs(at - x) < hair)

    if (usable && !blurred && lines.at(-1)!.at(-1)?.[0] !== x) {
      lines.at(-1)!.push([x, y])
    }

    before = usable ? y : null
    last = x
  }

  return lines.filter(line => line.length > 1)
}

/** A curve given by a parameter. */
export function traceParametric(x: Fn, y: Fn, from: number, to: number): Line[] {
  const lines: Line[] = [[]]
  // Many turns of a spiral need as many points each as one does.
  const count = Math.min(6000, 720 * Math.max(1, Math.ceil(Math.abs(to - from) / (2 * Math.PI))))

  for (let index = 0; index <= count; index += 1) {
    const t = from + ((to - from) * index) / count
    const dot: Dot = [x(t), y(t)]

    if (dot.every(value => Number.isFinite(value) && Math.abs(value) < 1e6)) {
      lines.at(-1)!.push(dot)
    } else if (lines.at(-1)!.length > 0) {
      lines.push([])
    }
  }

  return lines.filter(line => line.length > 1)
}

const CELLS = 128

function sampled(field: Field, box: Box) {
  const wide = (box.x[1] - box.x[0]) / CELLS
  const tall = (box.y[1] - box.y[0]) / CELLS
  // Slightly off the grid lines: a curve lying exactly on them would otherwise vanish.
  const x = (column: number) => box.x[0] + wide * (column + 0.000123)
  const y = (row: number) => box.y[0] + tall * (row + 0.000217)
  const values = Array.from({ length: CELLS + 1 }, (_row, row) => Float64Array.from({ length: CELLS + 1 }, (_column, column) => field(x(column), y(row))))

  return { values, x, y }
}

const between = (a: number, b: number, from: number, to: number) => from + ((to - from) * a) / (a - b)

/** Where field(x, y) = 0, as joined lines (marching squares). */
export function contour(field: Field, box: Box): Line[] {
  const { values, x, y } = sampled(field, box)
  const pieces: [string, Dot, string, Dot][] = []

  for (let row = 0; row < CELLS; row += 1) {
    for (let column = 0; column < CELLS; column += 1) {
      const corner = [values[row]![column]!, values[row]![column + 1]!, values[row + 1]![column + 1]!, values[row + 1]![column]!]

      if (!corner.every(Number.isFinite)) {
        continue
      }

      const [a, b, c, d] = corner as [number, number, number, number]
      const crossings: [string, Dot][] = []

      if (a > 0 !== b > 0) {
        crossings.push([`h${row},${column}`, [between(a, b, x(column), x(column + 1)), y(row)]])
      }

      if (b > 0 !== c > 0) {
        crossings.push([`v${row},${column + 1}`, [x(column + 1), between(b, c, y(row), y(row + 1))]])
      }

      if (d > 0 !== c > 0) {
        crossings.push([`h${row + 1},${column}`, [between(d, c, x(column), x(column + 1)), y(row + 1)]])
      }

      if (a > 0 !== d > 0) {
        crossings.push([`v${row},${column}`, [x(column), between(a, d, y(row), y(row + 1))]])
      }

      // A sign change without a zero (1/x) is a pole, not a line: the middle is larger than the corners.
      const middle = Math.abs(field((x(column) + x(column + 1)) / 2, (y(row) + y(row + 1)) / 2))

      if (crossings.length < 2 || middle > 4 * Math.max(...corner.map(Math.abs))) {
        continue
      }

      pieces.push([crossings[0]![0], crossings[0]![1], crossings[1]![0], crossings[1]![1]])

      if (crossings.length === 4) {
        pieces.push([crossings[2]![0], crossings[2]![1], crossings[3]![0], crossings[3]![1]])
      }
    }
  }

  return join(pieces)
}

function join(pieces: [string, Dot, string, Dot][]): Line[] {
  const at = new Map<string, number[]>()
  pieces.forEach(([from, , to], index) => {
    for (const key of [from, to]) {
      at.set(key, [...(at.get(key) ?? []), index])
    }
  })

  const used = new Set<number>()
  const lines: Line[] = []

  const walk = (start: string, line: Line) => {
    let key = start

    for (;;) {
      const next = at.get(key)?.find(index => !used.has(index))

      if (next === undefined) {
        return
      }

      used.add(next)
      const [from, first, to, second] = pieces[next]!
      line.push(from === key ? second : first)
      key = from === key ? to : from
    }
  }

  pieces.forEach(([from, first, to, second], index) => {
    if (used.has(index)) {
      return
    }

    used.add(index)
    const forward: Line = [second]
    walk(to, forward)
    const backward: Line = [first]
    walk(from, backward)
    lines.push([...backward.reverse(), ...forward])
  })

  return lines
}

/** Where every field is below zero, as closed shapes ready for one path. */
export function region(fields: readonly Field[], box: Box): Line[] {
  const { values, x, y } = sampled((px, py) => Math.max(...fields.map(field => field(px, py))), box)
  const shapes: Line[] = []

  for (let row = 0; row < CELLS; row += 1) {
    let run = -1

    const close = (column: number) => {
      if (run >= 0) {
        shapes.push([[x(run), y(row)], [x(column), y(row)], [x(column), y(row + 1)], [x(run), y(row + 1)]])
        run = -1
      }
    }

    for (let column = 0; column < CELLS; column += 1) {
      const corners: [Dot, number][] = [
        [[x(column), y(row)], values[row]![column]!],
        [[x(column + 1), y(row)], values[row]![column + 1]!],
        [[x(column + 1), y(row + 1)], values[row + 1]![column + 1]!],
        [[x(column), y(row + 1)], values[row + 1]![column]!]
      ]

      if (corners.every(([, value]) => value < 0)) {
        run = run < 0 ? column : run
        continue
      }

      close(column)

      if (corners.some(([, value]) => value < 0) && corners.every(([, value]) => Number.isFinite(value))) {
        const shape: Line = []

        corners.forEach(([dot, value], index) => {
          const [next, after] = corners[(index + 1) % 4]!

          if (value < 0) {
            shape.push(dot)
          }

          if (value < 0 !== after < 0) {
            shape.push([between(value, after, dot[0], next[0]), between(value, after, dot[1], next[1])])
          }
        })

        shapes.push(shape)
      }
    }

    close(CELLS)
  }

  return shapes
}

/** Where two traced curves cross. */
export function crossings(one: readonly Line[], two: readonly Line[], limit = 40): Dot[] {
  const found: Dot[] = []

  for (const a of one) {
    for (let i = 1; i < a.length && found.length < limit; i += 1) {
      const [p, q] = [a[i - 1]!, a[i]!]

      for (const b of two) {
        for (let j = 1; j < b.length; j += 1) {
          const [r, s] = [b[j - 1]!, b[j]!]

          if (Math.max(p[0], q[0]) < Math.min(r[0], s[0]) || Math.max(r[0], s[0]) < Math.min(p[0], q[0]) || Math.max(p[1], q[1]) < Math.min(r[1], s[1]) || Math.max(r[1], s[1]) < Math.min(p[1], q[1])) {
            continue
          }

          const across = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0])

          if (across === 0) {
            continue
          }

          const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / across
          const u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / across

          if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            found.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])])
          }
        }
      }
    }
  }

  return found
}

/** Where two traced curves come within `reach` of each other without crossing: they may touch there. */
export function approaches(one: readonly Line[], two: readonly Line[], reach: number, limit = 24): Dot[] {
  const [thick, others] = [one.flat(), two.flat()]
  const found: Dot[] = []

  if (thick.length * others.length > 2e6) {
    return found
  }

  let best: { gap: number; middle: Dot } | null = null

  for (const [x, y] of thick) {
    let gap = reach
    let middle: Dot | null = null

    for (const [u, v] of others) {
      const apart = Math.abs(u - x) < reach ? Math.hypot(u - x, v - y) : reach

      if (apart < gap) {
        gap = apart
        middle = [(x + u) / 2, (y + v) / 2]
      }
    }

    if (middle) {
      best = !best || gap < best.gap ? { gap, middle } : best
    } else if (best) {
      found.push(best.middle)
      best = null
    }
  }

  return [...found, ...(best ? [best.middle] : [])].slice(0, limit)
}

/** Newton's method in two unknowns: a crossing read off the drawing, made exact. */
export function sharpen(one: Field, two: Field, start: Dot): Dot {
  let [x, y] = start
  const h = 1e-6

  // Where curves touch, each round only halves the way that is left.
  for (let round = 0; round < 40; round += 1) {
    const [f, g] = [one(x, y), two(x, y)]
    const [fx, fy] = [(one(x + h, y) - one(x - h, y)) / (2 * h), (one(x, y + h) - one(x, y - h)) / (2 * h)]
    const [gx, gy] = [(two(x + h, y) - two(x - h, y)) / (2 * h), (two(x, y + h) - two(x, y - h)) / (2 * h)]
    const across = fx * gy - fy * gx

    if (!Number.isFinite(across) || Math.abs(across) < 1e-14) {
      break
    }

    const [dx, dy] = [(f * gy - g * fy) / across, (g * fx - f * gx) / across]
    ;[x, y] = [x - dx, y - dy]

    if (Math.hypot(dx, dy) < 1e-12) {
      break
    }
  }

  // Walked off to another crossing: keep what was seen.
  return Number.isFinite(x + y) && Math.hypot(x - start[0], y - start[1]) < 0.5 * Math.max(1, Math.hypot(...start)) ? [settle(x, 10), settle(y, 10)] : start
}

/** The part of [low, high] most of the values live in, so one pole does not flatten everything else. */
export function comfortable(values: readonly number[]): [number, number] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)

  if (sorted.length === 0) {
    return [-1, 1]
  }

  const part = (share: number) => sorted[Math.round(share * (sorted.length - 1))]!
  const [low, high, inner, outer] = [sorted[0]!, sorted.at(-1)!, part(0.06), part(0.94)]
  const spread = outer - inner || Math.abs(outer) || 1
  let from = low < inner - spread * 2.5 ? inner - spread * 0.4 : low
  let to = high > outer + spread * 2.5 ? outer + spread * 0.4 : high

  // The axis belongs in the picture when it is anywhere near.
  if (from > 0 && from < (to - from) * 0.6) {
    from = 0
  }

  if (to < 0 && -to < (to - from) * 0.6) {
    to = 0
  }

  const air = (to - from) * 0.07 || 1

  return [from - air, to + air]
}
