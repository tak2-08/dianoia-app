import type { Branch } from './read-tree'
import { type Block, SMALL, wrap } from './words'

export type TreeLook = 'across' | 'both' | 'down' | 'outline'

export interface TreeNode {
  about: Block | null
  /** Which of the root's branches it is on; -1 for the root. */
  branch: number
  depth: number
  height: number
  name: Block
  node: Branch
  parent: null | TreeNode
  /** 1 when it grows to the right (or down), -1 when to the left. */
  side: -1 | 1
  width: number
  x: number
  y: number
}

export interface TreePicture {
  height: number
  look: TreeLook
  nodes: TreeNode[]
  width: number
}

const PAD = 12
const INDENT = 20

/** Boxes for the root and its branches; everything deeper is plain text on its line. */
export const boxed = (depth: number) => depth < 2

function sized(node: Branch, depth: number, branch: number, side: -1 | 1, most: number, parent: null | TreeNode): TreeNode {
  const name = wrap(node.name, most, { most: 4, weight: boxed(depth) ? 600 : 400 })
  const about = node.about ? wrap(node.about, most, { most: 3, size: SMALL }) : null
  const air = boxed(depth) ? PAD * 2 : 12

  return { about, branch, depth, height: name.height + (about ? about.height + 1 : 0) + (boxed(depth) ? 14 : 8), name, node, parent, side, width: Math.max(boxed(depth) ? 30 : 14, name.width, about?.width ?? 0) + air, x: 0, y: 0 }
}

/** The side a branch of a mind map goes to: the first half to the right, the rest to the left, by how tall they are. */
export function sidesOf(weights: readonly number[]): (-1 | 1)[] {
  const whole = weights.reduce((sum, weight) => sum + weight, 0)
  let best = 1
  let least = Infinity
  let sum = 0

  weights.forEach((weight, at) => {
    sum += weight
    const off = Math.abs(whole - 2 * sum)

    if (off < least && at < weights.length - (weights.length > 1 ? 1 : 0)) {
      least = off
      best = at + 1
    }
  })

  return weights.map((_weight, at) => (at < best ? 1 : -1))
}

/** Stacks each subtree beside its parent; the parent stands at the middle of its children. */
function lay(root: Branch, folded: ReadonlySet<string>, look: 'across' | 'both' | 'down', most: number): TreePicture {
  const down = look === 'down'
  const nodes: TreeNode[] = []
  const open = (node: Branch) => (folded.has(node.id) ? [] : node.children)
  const leaves = (node: Branch): number => (open(node).length === 0 ? 1 : open(node).reduce((sum, child) => sum + leaves(child), 0))
  const sides = look === 'both' ? sidesOf(open(root).map(leaves)) : open(root).map((): 1 => 1)

  const build = (node: Branch, depth: number, branch: number, side: -1 | 1, parent: null | TreeNode): TreeNode => {
    const made = sized(node, depth, branch, side, depth === 0 ? most * 1.1 : most, parent)
    nodes.push(made)
    open(node).forEach((child, at) => build(child, depth + 1, depth === 0 ? at : branch, depth === 0 ? sides[at]! : side, made))

    return made
  }

  const top = build(root, 0, -1, 1, null)
  const kids = new Map<TreeNode, TreeNode[]>()
  nodes.forEach(node => node.parent && kids.set(node.parent, [...(kids.get(node.parent) ?? []), node]))
  const breadth = (node: TreeNode) => (down ? node.width : node.height)
  const length = (node: TreeNode) => (down ? node.height : node.width)
  const gap = (depth: number) => (down ? 14 : depth === 1 ? 12 : 4)

  // How far each depth reaches, so that children of one depth start on one line.
  const reach = new Map<string, number>()
  nodes.forEach(node => reach.set(`${node.side}${node.depth}`, Math.max(reach.get(`${node.side}${node.depth}`) ?? 0, length(node))))
  const step = 34

  const startOf = (side: -1 | 1, depth: number): number => {
    let at = length(top) / 2

    for (let before = 1; before < depth; before += 1) {
      at += step + (reach.get(`${side}${before}`) ?? 0)
    }

    return depth === 0 ? -length(top) / 2 : at + step
  }

  const spanOf = new Map<TreeNode, number>()
  const span = (node: TreeNode, children: readonly TreeNode[]): number => {
    const found = Math.max(breadth(node), children.reduce((sum, child, at) => sum + span(child, kids.get(child) ?? []) + (at ? gap(child.depth) : 0), 0))
    spanOf.set(node, found)

    return found
  }

  const put = (node: TreeNode, from: number, children: readonly TreeNode[]) => {
    const own = children === kids.get(node) || children.length === 0 ? spanOf.get(node)! : Math.max(breadth(node), children.reduce((sum, child, at) => sum + spanOf.get(child)! + (at ? gap(child.depth) : 0), 0))
    const needed = children.reduce((sum, child, at) => sum + spanOf.get(child)! + (at ? gap(child.depth) : 0), 0)
    let at = from + (own - needed) / 2

    for (const child of children) {
      put(child, at, kids.get(child) ?? [])
      at += spanOf.get(child)! + gap(child.depth)
    }

    const centre = (child: TreeNode) => (down ? child.x + child.width / 2 : child.y + child.height / 2)
    const between = children.length > 0 ? (centre(children[0]!) + centre(children.at(-1)!)) / 2 : from + own / 2
    // Nearly in line with one of them: exactly in line, for a straight line instead of a tiny step.
    const middle = children.map(centre).find(at => Math.abs(at - between) < 16) ?? between
    const main = startOf(node.side, node.depth)

    if (down) {
      node.x = middle - node.width / 2
      node.y = main
    } else {
      node.x = node.side < 0 && node.depth > 0 ? -main - node.width : main
      node.y = middle - node.height / 2
    }
  }

  const all = kids.get(top) ?? []

  if (look === 'both') {
    // Each side is stacked by itself, then both are brought to the root's height.
    for (const side of [1, -1] as const) {
      const own = all.filter(child => child.side === side)
      span(top, own)
      put(top, 0, own)
      const middle = top.y + top.height / 2
      nodes.filter(node => node !== top && node.side === side).forEach(node => (node.y -= middle))
    }

    top.y = -top.height / 2
  } else {
    span(top, all)
    put(top, 0, all)
  }

  const [left, high] = [Math.min(...nodes.map(node => node.x)), Math.min(...nodes.map(node => node.y))]
  nodes.forEach(node => {
    node.x -= left - 1
    node.y -= high - 1
  })

  return { height: Math.max(...nodes.map(node => node.y + node.height)) + 2, look, nodes, width: Math.max(...nodes.map(node => node.x + node.width)) + 2 }
}

/** One line under the other, set in by depth: for narrow places and very deep trees. */
function outline(root: Branch, folded: ReadonlySet<string>, width: number): TreePicture {
  const nodes: TreeNode[] = []
  let y = 1

  const add = (node: Branch, depth: number, branch: number, parent: null | TreeNode) => {
    // A very deep tree stops moving in, so that its text keeps some width.
    const x = Math.min(depth, 9) * INDENT
    const made = sized(node, depth, branch, 1, Math.max(90, width - x - 52), parent)
    y += depth === 1 ? 8 : depth === 0 ? 0 : 1
    Object.assign(made, { x, y })
    y += made.height
    nodes.push(made)

    if (!folded.has(node.id)) {
      node.children.forEach((child, at) => add(child, depth + 1, depth === 0 ? at : branch, made))
    }
  }

  add(root, 0, -1, null)

  return { height: y + 2, look: 'outline', nodes, width }
}

/** The look that fits: what the kind asks for, with narrower text if need be, else an outline. */
export function layoutTree(root: Branch, folded: ReadonlySet<string>, width: number, wish: 'across' | 'both' | 'down'): TreePicture {
  for (const look of wish === 'across' ? (['across'] as const) : ([wish, 'across'] as const)) {
    for (const most of [180, 140, 108]) {
      const found = lay(root, folded, look, most)

      // Room for the round marks at the outer edge.
      if (found.width + 22 <= width) {
        return found
      }
    }
  }

  return outline(root, folded, width)
}

