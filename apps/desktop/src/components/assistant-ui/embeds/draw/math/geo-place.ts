import { textWidth } from '../plot'

import { add, cross, dot, mix, type Pt, size, sub, times, unit } from './geo-maths'

/** Putting figures on the page, and labels beside them without touching a line or each other. */

export interface View {
  height: number
  /** From the page back to the figure's own plane. */
  invert: (at: Pt) => Pt
  scale: number
  to: (at: Pt) => Pt
  width: number
}

interface Fit {
  high: Pt
  low: Pt
  maxHeight?: number
  minHeight?: number
  padX?: number
  padY?: number
}

/** One scale both ways, so a square is a square. The page gets as tall as the figure needs. */
export function makeView(width: number, { high, low, maxHeight = 320, minHeight = 160, padX = 44, padY = 34 }: Fit): View {
  const [wide, tall] = [high[0] - low[0], high[1] - low[1]]
  const scale = Math.min(wide > 0 ? (width - padX * 2) / wide : Infinity, tall > 0 ? (maxHeight - padY * 2) / tall : Infinity)
  const height = Math.round(Math.min(maxHeight, Math.max(minHeight, tall * scale + padY * 2)))
  const middle: Pt = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2]

  return {
    height,
    invert: at => [middle[0] + (at[0] - width / 2) / scale, middle[1] - (at[1] - height / 2) / scale],
    scale,
    to: at => [width / 2 + (at[0] - middle[0]) * scale, height / 2 - (at[1] - middle[1]) * scale],
    width
  }
}

export interface Line {
  from: Pt
  to: Pt
}

/** A label by its middle; `cost` above 0 means it still touches something. */
export interface Placed {
  at: Pt
  cost: number
  height: number
  width: number
}

export const labelSize = (text: string, fontSize: number) => ({ height: fontSize * 1.15, width: (textWidth(text) * fontSize) / 11 + 2 })

/** How far a label's middle must be from a line so its box stays clear of it in this direction. */
export const clearance = (direction: Pt, { height, width }: { height: number; width: number }) => (Math.abs(direction[0]) * width + Math.abs(direction[1]) * height) / 2

/** How much of the segment runs through the box, from 0 to 1 (Liang and Barsky). */
function through({ from, to }: Line, x0: number, y0: number, x1: number, y1: number): number {
  const [dx, dy] = sub(to, from)
  let [start, end] = [0, 1]

  for (const [step, room] of [[-dx, from[0] - x0], [dx, x1 - from[0]], [-dy, from[1] - y0], [dy, y1 - from[1]]] as const) {
    if (step === 0) {
      if (room < 0) {
        return 0
      }
    } else if (step < 0) {
      start = Math.max(start, room / step)
    } else {
      end = Math.min(end, room / step)
    }
  }

  return end > start ? (end - start) * Math.hypot(dx, dy) : 0
}

/** Places labels one after another; the first ones get the best spots. */
export function makePlacer(width: number, height: number, lines: readonly Line[]) {
  const taken: Placed[] = []

  return {
    /** The first spot that is free, or the one least in the way. */
    place(size: { height: number; width: number }, spots: readonly Pt[]): Placed {
      let best: null | Placed = null

      for (const [index, spot] of spots.entries()) {
        // Pushed inside the page rather than cut off by it.
        const at: Pt = [Math.min(width - size.width / 2 - 1, Math.max(size.width / 2 + 1, spot[0])), Math.min(height - size.height / 2 - 1, Math.max(size.height / 2 + 1, spot[1]))]
        const [x0, y0, x1, y1] = [at[0] - size.width / 2 - 2, at[1] - size.height / 2 - 1, at[0] + size.width / 2 + 2, at[1] + size.height / 2 + 1]
        const onLines = lines.reduce((sum, line) => sum + Math.min(20, through(line, x0, y0, x1, y1)), 0)
        const onLabels = taken.reduce((sum, other) => {
          const across = Math.min(x1, other.at[0] + other.width / 2) - Math.max(x0, other.at[0] - other.width / 2)
          const down = Math.min(y1, other.at[1] + other.height / 2) - Math.max(y0, other.at[1] - other.height / 2)

          return across > 0 && down > 0 ? sum + across * down : sum
        }, 0)
        const cost = onLines + onLabels * 2

        if (!best || cost + index * 0.01 < best.cost + 0.005) {
          best = { at, cost, ...size }
        }

        if (cost === 0) {
          break
        }
      }

      const found = best ?? { at: [0, 0] as Pt, cost: Infinity, ...size }
      taken.push(found)

      return found
    },
    /** A dot or mark labels must keep off. */
    block(at: Pt, half: number) {
      taken.push({ at, cost: 0, height: half * 2, width: half * 2 })
    },
    /** Words already on the page. */
    keep(box: { at: Pt; height: number; width: number }) {
      taken.push({ cost: 0, ...box })
    },
    /** Gives the last spot back. */
    undo() {
      taken.pop()
    }
  }
}

/** Beside a side, away from `inside`: the middle first, then along it, then further out. */
export function besideLine(from: Pt, to: Pt, away: Pt, box: { height: number; width: number }, gap = 7): Pt[] {
  const off = clearance(away, box) + gap

  return [off, off + 10].flatMap(far => [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map(t => add(mix(from, to, t), times(away, far))))
}

/** Around a point, the wanted direction first. */
export function aroundPoint(at: Pt, away: Pt, box: { height: number; width: number }, gap = 8): Pt[] {
  const first = Math.atan2(away[1], away[0])

  return [gap, gap + 14].flatMap(far =>
    [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.57, -1.57, 2.2, -2.2, 3.14].map(turn => {
      const way: Pt = [Math.cos(first + turn), Math.sin(first + turn)]

      return add(at, times(way, clearance(way, box) + far))
    })
  )
}

/** Inside an angle at a corner, as near to it as the label fits between the arms. */
export function insideAngle(at: Pt, middle: Pt, half: number, box: { height: number; width: number }, start: number, reach: number): Pt[] {
  const first = Math.atan2(middle[1], middle[0])

  return Array.from({ length: 16 }, (_value, index) => start + index * 5)
    .filter(far => far < reach)
    .flatMap(far =>
      [0, 0.35, -0.35].map(part => {
        const turn = first + part * Math.min(half, Math.PI / 3)
        const way: Pt = [Math.cos(turn), Math.sin(turn)]

        return add(at, times(way, far + clearance(way, box)))
      })
    )
}

/** How far one can go from `from` in a direction before leaving the figure. */
export function rayReach(from: Pt, way: Pt, points: readonly Pt[]): number {
  let nearest = Infinity

  for (let index = 0; index < points.length; index += 1) {
    const [a, b] = [points[index]!, points[(index + 1) % points.length]!]
    const along = sub(b, a)
    const across = cross(way, along)

    if (Math.abs(across) > 1e-9 * size(along)) {
      const far = cross(sub(a, from), along) / across
      const on = cross(sub(a, from), way) / across

      if (far > 1e-3 && on >= -1e-9 && on <= 1 + 1e-9) {
        nearest = Math.min(nearest, far)
      }
    }
  }

  return nearest
}

/** Whether a point lies inside a closed figure. */
export const contains = (points: readonly Pt[], [x, y]: Pt) =>
  points.reduce((inside, [ax, ay], index) => {
    const [bx, by] = points[(index + 1) % points.length]!

    return ay > y !== by > y && x < ax + ((bx - ax) * (y - ay)) / (by - ay) ? !inside : inside
  }, false)

/** The unit direction square to a segment on the side away from a point. */
export function awayFrom(from: Pt, to: Pt, inside: Pt): Pt {
  const along = unit(sub(to, from))
  const normal: Pt = [along[1], -along[0]]

  return dot(normal, sub(inside, from)) > 0 ? times(normal, -1) : normal
}

/** The line through two points, cut at the edges of a page of this size. */
export function acrossPage(from: Pt, to: Pt, width: number, height: number, ray = false): Line | null {
  const along = unit(sub(to, from))

  if (along[0] === 0 && along[1] === 0) {
    return null
  }

  let [start, end] = [ray ? 0 : -Infinity, Infinity]

  for (const [step, low, high] of [[along[0], -from[0], width - from[0]], [along[1], -from[1], height - from[1]]] as const) {
    if (Math.abs(step) < 1e-12) {
      if (low > 0 || high < 0) {
        return null
      }
    } else {
      start = Math.max(start, Math.min(low / step, high / step))
      end = Math.min(end, Math.max(low / step, high / step))
    }
  }

  return start < end ? { from: add(from, times(along, start)), to: add(from, times(along, end)) } : null
}

/** A round step for grid lines at least this many pixels apart: 0.5, 1, 2, 5, 10… */
export function gridStep(scale: number, least = 34): number {
  const rough = least / scale
  const magnitude = 10 ** Math.floor(Math.log10(rough))

  return Number((([1, 2, 5, 10].find(factor => factor * magnitude >= rough) ?? 10) * magnitude).toPrecision(6))
}

export const ticksBetween = (low: number, high: number, step: number) => {
  const [first, last] = [Math.ceil(low / step - 1e-9), Math.floor(high / step + 1e-9)]

  return Array.from({ length: Math.min(200, Math.max(0, last - first + 1)) }, (_value, index) => Number(((first + index) * step).toPrecision(10)))
}
