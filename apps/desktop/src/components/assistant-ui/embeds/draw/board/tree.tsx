import { type KeyboardEvent, useMemo, useState } from 'react'

import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { INK, MUTED, seriesColor } from '../plot'

import { Lines } from './parts'
import { type Branch, countOf, depthOf, readTree } from './read-tree'
import { boxed, layoutTree, type TreeNode, type TreePicture } from './tree-layout'
import { tidyText } from './words'

const OPEN_AT_MOST = 40

/** What a large tree starts with closed: everything below the first depth that would show too much. */
export function foldedAtFirst(root: Branch): ReadonlySet<string> {
  const folded = new Set<string>()
  const width = (depth: number, node: Branch): number => (depth === 0 ? 1 : 1 + node.children.reduce((sum, child) => sum + width(depth - 1, child), 0))
  let depth = 1

  while (depth < depthOf(root) && width(depth + 1, root) <= OPEN_AT_MOST) {
    depth += 1
  }

  const walk = (node: Branch, at: number) => {
    if (at >= depth && node.children.length > 0) {
      folded.add(node.id)
    }

    node.children.forEach(child => walk(child, at + 1))
  }

  walk(root, 0)

  return folded
}

const parents = (node: Branch): string[] => (node.children.length > 0 ? [node.id, ...node.children.flatMap(parents)] : [])

/** What belongs to what. A mind map is the same, grown to both sides. */
export default function Tree({ raw, type }: DrawProps) {
  const ko = useKo()
  const root = useMemo(() => readTree(raw, ko), [ko, raw])
  const first = useMemo(() => foldedAtFirst(root), [root])
  const [folded, setFolded] = useState(first)
  const wish = type === 'mindmap' ? 'both' : type.startsWith('org') ? 'down' : 'across'
  const many = countOf(root) > 14
  const inner = parents(root).slice(1)

  const toggle = (id: string) =>
    setFolded(now => {
      const next = new Set(now)

      if (!next.delete(id)) {
        next.add(id)
      }

      return next
    })

  const rows = (node: Branch, above: string[]): string[][] => [[[...above, node.name].join(' > '), node.about], ...node.children.flatMap(child => rows(child, [...above, node.name]))]

  return (
    <DrawFrame
      controls={
        many &&
        inner.length > 0 && (
          <div className="draw-table-tools">
            <button className="draw-button" disabled={folded.size === 0} onClick={() => setFolded(new Set())} type="button">
              {say(ko, '모두 펼치기', 'Open all')}
            </button>
            <button className="draw-button" disabled={inner.every(id => folded.has(id))} onClick={() => setFolded(new Set(inner))} type="button">
              {say(ko, '모두 접기', 'Close all')}
            </button>
          </div>
        )
      }
      note={tidyText(raw.note)}
      onReset={folded !== first && (() => setFolded(first))}
      table={() => ({ head: [say(ko, '경로', 'Path'), say(ko, '설명', 'About')], rows: rows(root, []) })}
      title={tidyText(raw.title)}
    >
      {width => <Picture folded={folded} ko={ko} picture={layoutTree(root, folded, width, wish)} toggle={toggle} width={width} />}
    </DrawFrame>
  )
}

function Picture({ folded, ko, picture, toggle, width }: { folded: ReadonlySet<string>; ko: boolean; picture: TreePicture; toggle: (id: string) => void; width: number }) {
  const { look, nodes } = picture
  const branches = Math.max(...nodes.map(node => node.branch)) + 1
  // Colours are never used twice: with more branches than colours there is none.
  const color = (node: TreeNode) => (node.branch >= 0 && branches <= 6 ? seriesColor(node.branch) : MUTED)
  // The first lines run together for a while here, so none of them can wear one branch's colour.
  const shared = (node: TreeNode) => node.depth === 1 && (look === 'down' || look === 'outline')
  const shift = look === 'outline' ? 0 : Math.max(0, (width - picture.width) / 2)

  return (
    <div className="draw-flow">
      <svg aria-label={say(ko, `나무 그림: ${nodes[0]!.node.name}`, `Tree: ${nodes[0]!.node.name}`)} data-picture height={Math.ceil(picture.height)} role="tree" style={{ overflow: 'visible' }} viewBox={`${-shift} 0 ${width} ${Math.ceil(picture.height)}`} width={width}>
        {nodes.map(node => node.parent && <path d={linkOf(node, node.parent, look)} fill="none" key={node.node.id} stroke={shared(node) ? MUTED : color(node)} strokeLinecap="round" strokeOpacity={shared(node) ? 0.6 : 1} strokeWidth={node.depth === 1 && !shared(node) ? 2 : 1.5} />)}
        {nodes.map(node => {
          const closed = folded.has(node.node.id)
          const foldable = node.node.children.length > 0
          const air = boxed(node.depth) ? 12 : 6
          // Text starts where its line ends; in boxes, and in charts that grow down, it stands in the middle.
          const anchor = look === 'outline' ? 'start' : look === 'down' || boxed(node.depth) ? 'middle' : node.side > 0 ? 'start' : 'end'
          const text = anchor === 'start' ? node.x + air : anchor === 'end' ? node.x + node.width - air : node.x + node.width / 2
          const whole = node.name.height + (node.about ? node.about.height + 1 : 0)
          const top = node.y + (node.height - whole) / 2

          const act = {
            'aria-expanded': !closed,
            onClick: () => toggle(node.node.id),
            onKeyDown: (event: KeyboardEvent) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                toggle(node.node.id)
              }
            },
            style: { cursor: 'pointer' },
            tabIndex: 0
          }

          return (
            <g aria-label={`${node.node.name}${node.node.about ? `: ${node.node.about}` : ''}`} aria-level={node.depth + 1} className="draw-node" key={node.node.id} role="treeitem" {...(foldable ? act : {})}>
              <rect
                fill={boxed(node.depth) ? (node.depth === 0 ? 'color-mix(in srgb, var(--chart-ink) 10%, var(--chart-surface))' : branches <= 6 ? `color-mix(in srgb, ${color(node)} 13%, var(--chart-surface))` : 'var(--chart-soft)') : 'transparent'}
                height={node.height}
                rx={boxed(node.depth) ? 9 : 6}
                width={node.width}
                x={node.x}
                y={node.y}
              />
              <Lines anchor={anchor} block={node.name} fill={INK} weight={boxed(node.depth) ? 600 : 400} x={text} y={top + node.name.height / 2} />
              {node.about && <Lines anchor={anchor} block={node.about} fill={MUTED} x={text} y={top + node.name.height + 1 + node.about.height / 2} />}
              {foldable && node.depth > 0 && <Knob closed={closed} color={color(node)} count={countOf(node.node) - 1} look={look} node={node} />}
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** The round mark where a branch grows on: a small ring when open, the number of what is hidden when closed. */
function Knob({ closed, color, count, look, node }: { closed: boolean; color: string; count: number; look: TreePicture['look']; node: TreeNode }) {
  const wide = count > 9 ? 22 : 16
  const y = look === 'down' ? node.y + node.height : look === 'outline' ? node.y + (boxed(node.depth) ? 7 : 4) + node.name.size * 0.71 : node.y + node.height / 2
  const edge = look === 'down' ? node.x + node.width / 2 : node.side > 0 ? node.x + node.width : node.x
  const x = closed && look !== 'down' ? edge + (node.side * wide) / 2 + node.side * 4 : edge

  if (!closed) {
    return look === 'outline' ? <path d={`M${edge + 6} ${y - 2}l4 4 4-4`} fill="none" stroke={MUTED} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" /> : <circle cx={x} cy={y} fill="var(--chart-surface)" r="3.5" stroke={color} strokeWidth="1.5" />
  }

  return (
    <>
      <rect fill="var(--chart-surface)" height="16" rx="8" stroke={color} strokeWidth="1.5" width={wide} x={x - wide / 2} y={y - 8} />
      <text fill={INK} fontSize="10" fontWeight="600" textAnchor="middle" x={x} y={y + 3.6}>
        {count}
      </text>
    </>
  )
}

/** The line from a parent to its child: a soft curve, or a corner in outlines and charts that grow down. */
function linkOf(node: TreeNode, parent: TreeNode, look: TreePicture['look']): string {
  const at = (value: number) => value.toFixed(1)

  if (look === 'outline') {
    const x = parent.x + 9
    const y = node.y + Math.min(node.height / 2, node.name.size * 0.71 + (boxed(node.depth) ? 7 : 4))

    return `M${at(x)} ${at(parent.y + parent.height + 1)}V${at(y - 6)}Q${at(x)} ${at(y)} ${at(x + 6)} ${at(y)}H${at(node.x - 1)}`
  }

  if (look === 'down') {
    const from = parent.x + parent.width / 2
    const to = node.x + node.width / 2
    const start = parent.y + parent.height
    const middle = (start + node.y) / 2
    const turn = Math.min(8, Math.abs(to - from) / 2)
    const way = Math.sign(to - from)

    return turn < 1 ? `M${at(to)} ${at(start)}V${at(node.y)}` : `M${at(from)} ${at(start)}V${at(middle - turn)}Q${at(from)} ${at(middle)} ${at(from + way * turn)} ${at(middle)}H${at(to - way * turn)}Q${at(to)} ${at(middle)} ${at(to)} ${at(middle + turn)}V${at(node.y)}`
  }

  const from = node.side > 0 ? parent.x + parent.width : parent.x
  const to = node.side > 0 ? node.x : node.x + node.width
  const [y, goal] = [parent.y + parent.height / 2, node.y + node.height / 2]
  const half = (to - from) / 2

  return `M${at(from)} ${at(y)}C${at(from + half)} ${at(y)} ${at(to - half)} ${at(goal)} ${at(to)} ${at(goal)}`
}
