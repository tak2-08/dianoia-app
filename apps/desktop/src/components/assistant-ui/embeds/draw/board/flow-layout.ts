/**
 * A small layered layout. Links that would run in a circle are turned round, things stand in layers by the longest way
 * to them, long links and labels get places of their own in the layers they pass, a few sweeps bring neighbours
 * together, and what remains is placed as near to its neighbours as the others allow.
 */
import type { Size } from './cycle-layout'
import { spread } from './spread'

export interface LayoutLink {
  /** Whether it points both ways. */
  both?: boolean
  from: number
  label: null | Size
  to: number
}

export interface PlacedLink {
  /** Where its label's middle stands. */
  label: { x: number; y: number } | null
  /** Its way as cubic curves; the ends are the outlines of its two boxes. */
  path: string
  start: { angle: number; x: number; y: number }
  tip: { angle: number; x: number; y: number }
}

export interface FlowLayout {
  height: number
  links: PlacedLink[]
  nodes: { height: number; width: number; x: number; y: number }[]
  width: number
}

/** Which links must be turned round so that no way leads back to itself. */
export function turned(count: number, links: readonly Pick<LayoutLink, 'from' | 'to'>[]): boolean[] {
  const out = Array.from({ length: count }, (): number[] => [])

  links.forEach((link, at) => {
    if (link.from !== link.to) {
      out[link.from]!.push(at)
    }
  })

  const back = links.map(() => false)
  const state = new Uint8Array(count)

  // From the first thing named on: what the writer began with is where a circle begins.
  for (let root = 0; root < count; root += 1) {
    if (state[root]) {
      continue
    }

    const stack: [number, number][] = [[root, 0]]
    state[root] = 1

    while (stack.length > 0) {
      const top = stack.at(-1)!
      const at = out[top[0]]![top[1]]
      top[1] += 1

      if (at === undefined) {
        state[top[0]] = 2
        stack.pop()
      } else {
        const next = links[at]!.to

        if (state[next] === 1) {
          back[at] = true
        } else if (!state[next]) {
          state[next] = 1
          stack.push([next, 0])
        }
      }
    }
  }

  return back
}

/** The layer of each node: one past the farthest of those before it. */
export function layersOf(count: number, links: readonly { from: number; to: number }[]): number[] {
  const layer = Array.from({ length: count }, () => 0)
  const waiting = Array.from({ length: count }, () => 0)
  links.forEach(link => (waiting[link.to]! += 1))
  const ready = [...Array(count).keys()].filter(node => waiting[node] === 0)
  const sources = new Set(ready)

  for (let at = 0; at < ready.length; at += 1) {
    for (const link of links) {
      if (link.from === ready[at]) {
        layer[link.to] = Math.max(layer[link.to]!, layer[link.from]! + 1)
        waiting[link.to]! -= 1

        if (waiting[link.to] === 0) {
          ready.push(link.to)
        }
      }
    }
  }

  // A start that is only needed late stands just before what needs it.
  for (const node of sources) {
    const needed = links.filter(link => link.from === node).map(link => layer[link.to]!)

    if (needed.length > 0) {
      layer[node] = Math.min(...needed) - 1
    }
  }

  return layer
}

interface Item {
  /** Its size along the layer, air included. */
  cross: number
  kind: 'bend' | 'label' | 'node'
  layer: number
  /** Its size in the direction of the flow. */
  main: number
  place: number
}

const crossings = (rows: readonly number[][], down: readonly number[][], rank: readonly number[]): number =>
  rows.reduce((sum, row) => {
    const ends = row.flatMap(item => down[item]!.map(next => rank[next]!).sort((a, b) => a - b))
    let found = 0

    for (let a = 0; a < ends.length; a += 1) {
      for (let b = a + 1; b < ends.length; b += 1) {
        found += ends[a]! > ends[b]! ? 1 : 0
      }
    }

    return sum + found
  }, 0)

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length

export function layoutFlow(sizes: readonly Size[], links: readonly LayoutLink[], across: boolean, slanted: readonly boolean[] = []): FlowLayout {
  const back = turned(sizes.length, links)
  const forward = links.map((link, at) => (back[at] ? { from: link.to, to: link.from } : { from: link.from, to: link.to }))
  const ranks = layersOf(
    sizes.length,
    forward.filter(link => link.from !== link.to)
  )

  const [mainOf, crossOf] = across ? [(size: Size) => size.width, (size: Size) => size.height] : [(size: Size) => size.height, (size: Size) => size.width]
  const air = across ? 18 : 22

  // Labels stand in a layer of their own, right after the thing the link comes from.
  const labelled = new Set<number>()
  links.forEach((link, at) => {
    if (link.label && link.from !== link.to) {
      labelled.add(back[at] ? ranks[forward[at]!.to]! - 1 : ranks[forward[at]!.from]!)
    }
  })

  // A link back to the same box turns beside it, in room kept for it there.
  const beside = sizes.map((_size, at) => Math.max(0, ...links.map(link => (link.from === at && link.to === at ? 24 + (link.label ? crossOf(link.label) + 4 : 0) : 0))))
  const items: Item[] = sizes.map((size, at) => ({ cross: crossOf(size) + air + beside[at]!, kind: 'node', layer: ranks[at]! * 2, main: mainOf(size), place: 0 }))

  const ways = links.map((link, at) => {
    const { from, to } = forward[at]!
    const way = [from]

    if (from !== to) {
      const gap = back[at] ? ranks[to]! - 1 : ranks[from]!

      for (let layer = ranks[from]! * 2 + 1; layer < ranks[to]! * 2; layer += 1) {
        const own = link.label && layer === gap * 2 + 1

        if (layer % 2 === 0 || labelled.has((layer - 1) / 2)) {
          way.push(items.length)
          items.push(own ? { cross: crossOf(link.label!) + 10, kind: 'label', layer, main: mainOf(link.label!), place: 0 } : { cross: 16, kind: 'bend', layer, main: 0, place: 0 })
        }
      }

      way.push(to)
    }

    return way
  })

  const down = items.map((): number[] => [])
  const up = items.map((): number[] => [])
  ways.forEach(way =>
    way.slice(1).forEach((next, at) => {
      down[way[at]!]!.push(next)
      up[next]!.push(way[at]!)
    })
  )

  const used = [...new Set(items.map(item => item.layer))].sort((a, b) => a - b)
  let rows = used.map(layer => items.flatMap((item, at) => (item.layer === layer ? [at] : [])))
  const rank = items.map(() => 0)
  const number = (order: readonly number[][]) => order.forEach(row => row.forEach((item, at) => (rank[item] = at)))
  number(rows)

  let best = rows.map(row => [...row])
  let fewest = crossings(rows, down, rank)

  for (let sweep = 0; sweep < 10 && fewest > 0; sweep += 1) {
    const towards = sweep % 2 === 0 ? up : down
    const order = sweep % 2 === 0 ? rows.keys() : [...rows.keys()].reverse()

    for (const at of order) {
      const wish = new Map(rows[at]!.map(item => [item, towards[item]!.length > 0 ? mean(towards[item]!.map(next => rank[next]!)) : rank[item]!]))
      rows[at] = [...rows[at]!].sort((a, b) => wish.get(a)! - wish.get(b)! || rank[a]! - rank[b]!)
      rows[at].forEach((item, index) => (rank[item] = index))
    }

    const found = crossings(rows, down, rank)

    if (found < fewest) {
      fewest = found
      best = rows.map(row => [...row])
    }
  }

  rows = best

  // Side by side first, then again and again towards the middle of the neighbours.
  for (const row of rows) {
    const whole = row.reduce((sum, item) => sum + items[item]!.cross, 0)
    let at = -whole / 2

    for (const item of row) {
      items[item]!.place = at + items[item]!.cross / 2
      at += items[item]!.cross
    }
  }

  const settle = (row: readonly number[], near: (item: number) => readonly number[]) => {
    const wanted = row.map(item => {
      const next = near(item)

      return next.length > 0 ? mean(next.map(other => items[other]!.place)) : items[item]!.place
    })

    // Long links are kept straight before boxes are centred.
    const weights = row.map(item => (items[item]!.kind === 'node' ? Math.max(1, near(item).length) : 3))
    const placed = spread(
      wanted,
      row.map(item => items[item]!.cross),
      0,
      weights
    )
    row.forEach((item, at) => (items[item]!.place = placed[at]!))
  }

  // A label stands in line with where its link goes; to a box, the thing beyond the label counts as its neighbour.
  const goal = new Map(ways.flatMap((way, index) => way.slice(1, -1).flatMap((item, at) => (items[item]!.kind === 'label' ? [[item, way[back[index] ? at : at + 2]!] as const] : []))))
  const past = (item: number, side: readonly number[][]) => side[item]!.flatMap(next => (items[next]!.kind === 'label' ? [next, ...side[next]!] : [next]))
  const near = (item: number, sides: readonly (readonly number[][])[]) => (goal.has(item) ? [goal.get(item)!] : sides.flatMap(side => past(item, side)))

  for (let pass = 0; pass < 14; pass += 1) {
    rows.forEach(row => settle(row, item => near(item, [up])))
    ;[...rows].reverse().forEach(row => settle(row, item => near(item, [down])))
  }

  for (let pass = 0; pass < 12; pass += 1) {
    rows.forEach(row => settle(row, item => near(item, [up, down])))
    ;[...rows].reverse().forEach(row => settle(row, item => near(item, [up, down])))
  }

  // What is almost in line with its only neighbour is put in line, where nothing is in the way.
  for (const [order, side] of [[rows, up], [[...rows].reverse(), down]] as const) {
    for (const row of order) {
      row.forEach((item, index) => {
        const only = side[item]!.length === 1 ? items[side[item]![0]!]! : null
        const own = items[item]!
        const [before, after] = [row[index - 1], row[index + 1]].map(other => (other === undefined ? undefined : items[other]!))

        if (
          only &&
          Math.abs(only.place - own.place) < 14 &&
          (!before || only.place - before.place >= (own.cross + before.cross) / 2 - 6) &&
          (!after || after.place - only.place >= (own.cross + after.cross) / 2 - 6)
        ) {
          own.place = only.place
        }
      })
    }
  }

  // A long link runs straight, at best in line with one of its ends, as far as its neighbours let it.
  const placeInRow = new Map(rows.flatMap(row => row.map((item, index) => [item, [row, index]] as const)))
  const room = (item: number): [number, number] => {
    const [row, index] = placeInRow.get(item)!
    const [before, after] = [row[index - 1], row[index + 1]].map(other => (other === undefined ? undefined : items[other]!))
    const own = items[item]!

    return [before ? before.place + (before.cross + own.cross) / 2 - 1 : -Infinity, after ? after.place - (after.cross + own.cross) / 2 + 1 : Infinity]
  }

  for (let pass = 0; pass < 2; pass += 1) {
    for (const way of ways) {
      const ends = [way[0]!, way.at(-1)!].sort((a, b) => up[a]!.length + down[a]!.length - up[b]!.length - down[b]!.length).map(node => items[node]!.place)
      let run: number[] = []
      let free: [number, number] = [-Infinity, Infinity]

      const close = () => {
        const [least, most] = free
        const about = mean(run.map(item => items[item]!.place))
        const best = ends.find(place => place >= least && place <= most) ?? Math.min(most, Math.max(least, about))
        run.forEach(item => (items[item]!.place = best))
      }

      for (const item of way.slice(1, -1)) {
        const [least, most] = room(item)
        const both: [number, number] = [Math.max(free[0], least), Math.min(free[1], most)]

        if (run.length > 0 && both[0] > both[1]) {
          close()
          run = [item]
          free = [least, most]
        } else {
          run.push(item)
          free = both
        }
      }

      if (run.length > 0 && free[0] <= free[1]) {
        close()
      }
    }
  }

  const halfOf = (item: Item) => (item.kind === 'node' ? item.cross - air : item.kind === 'label' ? item.cross - 10 : 4) / 2
  const low = Math.min(...items.map(item => item.place - halfOf(item)))
  const high = Math.max(...items.map(item => item.place + halfOf(item)))

  const thick = rows.map(row => Math.max(...row.map(item => items[item]!.main)))
  const starts: number[] = []
  let at = 1

  rows.forEach((row, index) => {
    starts.push(at)
    const next = rows[index + 1]

    if (next) {
      const words = items[row[0]!]!.layer % 2 === 1
      const nextWords = items[next[0]!]!.layer % 2 === 1
      const slide = Math.max(0, ...row.flatMap(item => down[item]!.map(other => Math.abs(items[other]!.place - items[item]!.place))))
      at += thick[index]! + (nextWords ? 18 : words ? 24 : across ? 38 : 32) + Math.min(across ? 24 : 18, slide * 0.07)
    }
  })

  const layerAt = new Map(used.map((layer, index) => [layer, index]))
  const length = at + thick.at(-1)! + 1
  const spot = (main: number, cross: number) => (across ? { x: main, y: cross - low + 1 } : { x: cross - low + 1, y: main })
  const flat = (main: number, cross: number) => {
    const { x, y } = spot(main, cross)

    return `${x.toFixed(1)} ${y.toFixed(1)}`
  }

  /** The middle of a box itself, without the room its loop takes. */
  const centre = (node: number) => items[node]!.place - beside[node]! / 2
  const breadthOf = (node: number) => items[node]!.cross - air - beside[node]!
  const middle = (item: number) => starts[layerAt.get(items[item]!.layer)!]! + thick[layerAt.get(items[item]!.layer)!]! / 2

  // Links that leave, links that arrive and links that do both get a place each on a side of a box; those of one kind
  // share theirs, so an arrow head never sits on a line that only leaves.
  type Way = 'both' | 'in' | 'out'
  const kindOf = (index: number, node: number): Way => (links[index]!.both ? 'both' : links[index]!.from === node ? 'out' : 'in')

  const port = (node: number, side: 'down' | 'up', index: number): number => {
    const here = ways.flatMap((way, at) => (way.length > 1 && way[side === 'down' ? 0 : way.length - 1] === node ? [{ away: items[way[side === 'down' ? 1 : way.length - 2]!]!.place, kind: kindOf(at, node) }] : []))
    const order: Way[] = side === 'down' ? ['out', 'both', 'in'] : ['in', 'both', 'out']

    const kinds = order
      .flatMap((kind, at) => {
        const own = here.filter(entry => entry.kind === kind)

        return own.length > 0 ? [{ at, away: mean(own.map(entry => entry.away)), kind }] : []
      })
      .sort((a, b) => (Math.abs(a.away - b.away) < 1 ? a.at - b.at : a.away - b.away))

    const step = Math.min(22, (breadthOf(node) * 0.6) / kinds.length)

    return centre(node) + (kinds.findIndex(entry => entry.kind === kindOf(index, node)) - (kinds.length - 1) / 2) * step
  }

  /** How far the outline of a box is from its middle, `off` to the side of it: a diamond draws back. */
  const outline = (node: number, off: number) => (items[node]!.main / 2) * (slanted[node] ? 1 - Math.min(0.9, Math.abs(off) / (breadthOf(node) / 2)) : 1)

  const placed = links.map((link, index): PlacedLink => {
    const way = ways[index]!

    if (way.length < 2) {
      const node = link.from
      const edge = centre(node) + breadthOf(node) / 2
      const reach = Math.min(9, items[node]!.main / 4)
      const main = middle(node)
      const corner = slanted[node] ? reach * 1.2 : 0
      const angle = across ? -Math.PI / 2 : Math.PI

      return {
        label: link.label ? spot(main, edge + 26 + crossOf(link.label) / 2) : null,
        path: `M${flat(main - reach, edge - corner)}C${flat(main - reach * 2.4, edge + 28)} ${flat(main + reach * 2.4, edge + 28)} ${flat(main + reach, edge + 6 - corner)}`,
        start: { angle: angle + Math.PI, ...spot(main - reach, edge - corner) },
        tip: { angle, ...spot(main + reach, edge + 1 - corner) }
      }
    }

    const [first, last] = [way[0]!, way.at(-1)!]
    const begin = port(first, 'down', index)
    const finish = port(last, 'up', index)
    const head = middle(first) + outline(first, begin - centre(first))
    const tail = middle(last) - outline(last, finish - centre(last))
    // Arrow heads take the last few pixels, along the flow.
    const [inHead, inTail] = back[index] ? [6, 0] : [0, 6]
    let path = `M${flat(head + inHead, begin)}`
    let from: [number, number] = [head + inHead, begin]

    const curve = (main: number, cross: number) => {
      const half = (main - from[0]) / 2
      path += Math.abs(cross - from[1]) < 0.6 ? `L${flat(main, cross)}` : `C${flat(from[0] + half, from[1])} ${flat(main - half, cross)} ${flat(main, cross)}`
      from = [main, cross]
    }

    let label: PlacedLink['label'] = null

    for (const item of way.slice(1, -1)) {
      const layer = layerAt.get(items[item]!.layer)!
      curve(starts[layer]!, items[item]!.place)
      curve(starts[layer]! + thick[layer]!, items[item]!.place)

      if (items[item]!.kind === 'label') {
        label = spot(middle(item), items[item]!.place)
      }
    }

    curve(tail - inTail, finish)

    const onwards = across ? 0 : Math.PI / 2
    const ends = [
      { angle: onwards + Math.PI, ...spot(head + 1, begin) },
      { angle: onwards, ...spot(tail - 1, finish) }
    ] as const

    return { label, path, start: ends[back[index] ? 1 : 0], tip: ends[back[index] ? 0 : 1] }
  })

  const breadth = high - low + 2

  return {
    height: across ? breadth : length,
    links: placed,
    nodes: sizes.map((size, node) => ({ height: size.height, width: size.width, ...spot(middle(node), centre(node)) })),
    width: across ? length : breadth
  }
}
