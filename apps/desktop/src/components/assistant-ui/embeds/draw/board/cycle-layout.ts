/* Boxes around a loop, clockwise from the top, with the arrows between them. */

export interface Size {
  height: number
  width: number
}

export interface CycleLayout {
  arrows: { path: string; tip: string }[]
  /** The free space in the middle. */
  centre: { height: number; width: number; x: number; y: number }
  height: number
  spots: { x: number; y: number }[]
}

const AIR = 7
const HEAD = 7

/** A small solid arrow head with its point at (x, y), looking along the angle. */
export function headAt(x: number, y: number, angle: number, size = HEAD): string {
  const wing = (side: number) => `${(x - size * Math.cos(angle) + side * size * 0.55 * Math.sin(angle)).toFixed(1)} ${(y - size * Math.sin(angle) - side * size * 0.55 * Math.cos(angle)).toFixed(1)}`

  return `M${x.toFixed(1)} ${y.toFixed(1)}L${wing(1)}L${wing(-1)}Z`
}

const within = (x: number, y: number, spot: { x: number; y: number }, size: Size, air: number) => Math.abs(x - spot.x) < size.width / 2 + air && Math.abs(y - spot.y) < size.height / 2 + air

/** Around an ellipse, tall enough that the boxes stand clear; null when that would take too much height. */
function round(sizes: readonly Size[], width: number, most: number): CycleLayout | null {
  const count = sizes.length
  const wide = Math.max(...sizes.map(size => size.width))
  const tall = Math.max(...sizes.map(size => size.height))
  const rx = Math.min(most, (width - wide) / 2 - 2)
  const angles = sizes.map((_size, at) => (at / count) * Math.PI * 2 - Math.PI / 2)

  for (let ry = Math.max(84, Math.min(rx * 0.62, 150)); ry <= 210; ry += 6) {
    const x = width / 2
    const y = ry + tall / 2 + 2
    const spots = angles.map(angle => ({ x: x + rx * Math.cos(angle), y: y + ry * Math.sin(angle) }))
    const clear = spots.every((spot, at) => {
      const next = (at + 1) % count
      const other = spots[next]!

      return count === 1 || Math.abs(spot.x - other.x) > (sizes[at]!.width + sizes[next]!.width) / 2 + 26 || Math.abs(spot.y - other.y) > (sizes[at]!.height + sizes[next]!.height) / 2 + 24
    })

    if (!clear) {
      continue
    }

    const arrows = spots.map((spot, at) => {
      const next = (at + 1) % count
      const goal = spots[next]!
      const on = (part: number) => {
        const angle = angles[at]! + (part * Math.PI * 2) / count

        return { x: x + rx * Math.cos(angle), y: y + ry * Math.sin(angle) }
      }

      let start = 0
      let end = 1

      while (start < 0.5 && within(on(start).x, on(start).y, spot, sizes[at]!, AIR)) {
        start += 0.004
      }

      while (end > 0.5 && within(on(end).x, on(end).y, goal, sizes[next]!, AIR)) {
        end -= 0.004
      }

      const from = on(start)
      const to = on(end)
      const before = on(end - 0.03)
      const stop = on(end - 0.012)

      return { path: `M${from.x.toFixed(1)} ${from.y.toFixed(1)}A${rx} ${ry} 0 ${count === 1 ? 1 : 0} 1 ${stop.x.toFixed(1)} ${stop.y.toFixed(1)}`, tip: headAt(to.x, to.y, Math.atan2(to.y - before.y, to.x - before.x)) }
    })

    return { arrows, centre: { height: 2 * ry - tall - 28, width: 2 * rx - wide - 36, x, y }, height: 2 * ry + tall + 4, spots }
  }

  return null
}

/** Down one side and up the other: many boxes, or a narrow place. An odd one stands at the top. */
function columns(sizes: readonly Size[], width: number): CycleLayout {
  const count = sizes.length
  const odd = count % 2
  const side = (count - odd) / 2
  const wide = Math.max(...sizes.map(size => size.width))
  const reach = Math.min(170, (width - wide) / 2 - 1)
  const rows = Array.from({ length: side }, (_none, row) => Math.max(sizes[row + odd]!.height, sizes[count - 1 - row]!.height))
  const spots: { x: number; y: number }[] = Array.from({ length: count }, () => ({ x: width / 2, y: 0 }))
  let y = 1

  if (odd) {
    spots[0] = { x: width / 2, y: y + sizes[0]!.height / 2 }
    y += sizes[0]!.height + 18
  }

  rows.forEach((height, row) => {
    spots[row + odd] = { x: width / 2 + reach, y: y + height / 2 }
    spots[count - 1 - row] = { x: width / 2 - reach, y: y + height / 2 }
    y += height + 26
  })

  const arrows = spots.map((spot, at) => {
    const next = (at + 1) % count
    const goal = spots[next]!
    const [own, other] = [sizes[at]!, sizes[next]!]

    if (Math.abs(spot.x - goal.x) < 1) {
      const down = Math.sign(goal.y - spot.y)
      const from = spot.y + down * (own.height / 2 + 4)
      const to = goal.y - down * (other.height / 2 + 4)

      return { path: `M${spot.x} ${from}V${to - down * 5}`, tip: headAt(spot.x, to, (down * Math.PI) / 2) }
    }

    const right = Math.sign(goal.x - spot.x)
    const from = spot.x + right * (own.width / 2 + 5)

    // To and from the one at the top: a quarter turn.
    if (Math.abs(spot.y - goal.y) > 1) {
      if (at === 0) {
        const to = goal.y - other.height / 2 - 4

        return { path: `M${from} ${spot.y}Q${goal.x} ${spot.y} ${goal.x} ${to - 5}`, tip: headAt(goal.x, to, Math.PI / 2) }
      }

      const to = goal.x - right * (other.width / 2 + 4)

      return { path: `M${spot.x} ${spot.y - own.height / 2 - 4}Q${spot.x} ${goal.y} ${to - right * 5} ${goal.y}`, tip: headAt(to, goal.y, right > 0 ? 0 : Math.PI) }
    }

    const to = goal.x - right * (other.width / 2 + 4)

    return { path: `M${from} ${spot.y}H${to - right * 5}`, tip: headAt(to, goal.y, right > 0 ? 0 : Math.PI) }
  })

  return { arrows, centre: { height: 0, width: 0, x: width / 2, y: y / 2 }, height: y - 24, spots }
}

/** `told`: whether the middle is to hold text; without any, a few steps need only a small ring. */
export const layoutCycle = (sizes: readonly Size[], width: number, told = true): CycleLayout => round(sizes, width, told ? 230 : Math.min(230, 90 + sizes.length * 24)) ?? columns(sizes, width)
