import { cross, type Pt, sub, toRadians } from './geo-maths'
import type { Turn } from './geo-parts'

/** Space seen from afar: a plain parallel projection, so equal lengths side by side stay equal. */

export type Vec = readonly [number, number, number]

export interface Seen {
  /** Across and up, as on paper. */
  at: Pt
  /** Larger is nearer to the reader. */
  near: number
}

export const dot3 = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const sub3 = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add3 = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const cross3 = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const long3 = (a: Vec) => Math.hypot(...a)

/** z is up; the yaw turns the solid around it, the pitch lifts the reader's eye. */
export function camera({ pitch, yaw }: Turn) {
  const [cy, sy, cp, sp] = [Math.cos(toRadians(yaw)), Math.sin(toRadians(yaw)), Math.cos(toRadians(pitch)), Math.sin(toRadians(pitch))]

  return {
    see: ([x, y, z]: Vec): Seen => {
      const across = x * cy - y * sy
      const deep = x * sy + y * cy

      return { at: [across, z * cp + deep * sp], near: z * sp - deep * cp }
    },
    /** The direction from the solid to the reader. */
    toEye: [-sy * cp, -cy * cp, sp] as Vec
  }
}

/** The outline around a set of points, counter-clockwise. */
export function hull(points: readonly Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])

  const half = (row: readonly Pt[]) => {
    const kept: Pt[] = []

    for (const point of row) {
      while (kept.length > 1 && cross(sub(kept.at(-1)!, kept.at(-2)!), sub(point, kept.at(-1)!)) <= 0) {
        kept.pop()
      }

      kept.push(point)
    }

    return kept.slice(0, -1)
  }

  return [...half(sorted), ...half([...sorted].reverse())]
}
