import { describe, expect, it } from 'vitest'

import { depthOf, halfTooth, turned } from './gears'

/** Whether a point lies inside a tooth or the body of a wheel standing at `angle`. */
function inside(teeth: number, angle: number, x: number, y: number, depth: number): boolean {
  const radius = Math.hypot(x, y)
  const [pitch, each] = [teeth / 2, (Math.PI * 2) / teeth]

  if (radius >= pitch + depth || radius <= pitch - depth - 0.25) {
    return radius <= pitch - depth - 0.25
  }

  const off = Math.atan2(y, x) - angle

  return Math.abs(off - Math.round(off / each) * each) < halfTooth(teeth, 1, Math.max(radius, pitch * Math.cos(Math.PI / 9)))
}

describe('meshing gears', () => {
  it.each([[16, 32], [20, 20], [17, 40], [30, 24], [12, 12], [9, 30]])('%i and %i teeth never cut into each other', (one, two) => {
    const apart = (one + two) / 2
    const depth = depthOf([one, two])
    let shared = 0

    for (let turn = 0; turn < 24; turn += 1) {
      const [first, second] = turned([one, two], (turn / 24) * ((Math.PI * 2) / one) * 3)

      for (let x = one / 2 - 1.3; x <= one / 2 + 1.3; x += 0.04) {
        for (let y = -4; y <= 4; y += 0.04) {
          shared += inside(one, first!, x, y, depth) && inside(two, second!, x - apart, y, depth) ? 1 : 0
        }
      }
    }

    // Of some 300,000 places looked at.
    expect(shared).toBeLessThan(60)
  })

  it('turns the second the other way, by the ratio of the teeth', () => {
    const [from, to] = [turned([10, 40], 0), turned([10, 40], 1)]
    expect(to[1]! - from[1]!).toBeCloseTo(-0.25)
    expect(turned([10, 12, 40], 1)[2]! - turned([10, 12, 40], 0)[2]!).toBeCloseTo(0.25)
  })
})
