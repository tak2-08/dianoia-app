import { useMemo, useState } from 'react'

import { DrawFrame, useKo } from '../frame'
import type { DrawProps } from '../index'
import { INK, MUTED, stepKeys } from '../plot'

import { headAt, type Size } from './cycle-layout'
import { type FlowLayout, layoutFlow } from './flow-layout'
import { Lines, ScrollBox } from './parts'
import { type Flow as Chart, readFlow } from './read-flow'
import { type Block, SMALL, tidyText, wrap } from './words'

/** Things and the ways between them, laid out by the app. */
export default function Flow({ raw }: DrawProps) {
  const ko = useKo()
  const chart = useMemo(() => readFlow(raw), [raw])
  const name = (at: number) => chart.nodes[at]!.name

  return (
    <DrawFrame note={tidyText(raw.note)} table={() => ({ head: ko ? ['에서', '으로', '조건'] : ['From', 'To', 'Label'], rows: chart.links.map(link => [name(link.from), name(link.to), link.label]) })} title={tidyText(raw.title)}>
      {width => <Picture chart={chart} width={width} />}
    </DrawFrame>
  )
}

export interface FlowFit {
  labels: (Block | null)[]
  layout: FlowLayout
  names: Block[]
}

/** The size a box needs for its name; in a diamond the text has to stay within the slanted sides. */
function sizeOf(block: Block, look: string): Size {
  const width = Math.max(look === 'end' ? 64 : 56, block.width + 28)
  const height = block.height + 18

  if (look !== 'ask') {
    return { height, width: Math.ceil(width) }
  }

  const wide = Math.max(92, block.width * 1.62 + 22)

  return { height: Math.ceil(Math.max(52, (block.height + 4) / (1 - (block.width + 4) / wide))), width: Math.ceil(wide) }
}

function layOut(chart: Chart, across: boolean, most: number): FlowFit {
  const names = chart.nodes.map(node => wrap(node.name, node.look === 'ask' ? most * 0.72 : most - 28, { most: 5, weight: node.look === 'box' ? 400 : 600 }))
  const labels = chart.links.map(link => (link.label ? wrap(link.label, across ? 110 : 130, { most: 3, size: SMALL }) : null))
  const sizes = names.map((name, at) => sizeOf(name, chart.nodes[at]!.look))

  const layout = layoutFlow(
    sizes,
    chart.links.map((link, at) => ({ both: link.both, from: link.from, label: labels[at] ? { height: labels[at].height + 4, width: labels[at].width + 10 } : null, to: link.to })),
    across,
    chart.nodes.map(node => node.look === 'ask')
  )

  return { labels, layout, names }
}

/** The first way of drawing it that fits the width: across when there is room, else downwards, with ever narrower boxes. */
export function fitFlow(chart: Chart, width: number): FlowFit {
  const wide: [boolean, number][] = [
    [true, 170],
    [true, 136]
  ]
  const tall: [boolean, number][] = [
    [false, 190],
    [false, 150],
    [false, 118]
  ]
  const tries: [boolean, number][] = [...(chart.across ?? width >= 560 ? [...wide, ...tall] : tall), [true, 100], [false, 92]]
  let narrowest: FlowFit | null = null
  const fitting: FlowFit[] = []

  for (const [across, most] of tries) {
    const found = layOut(chart, across, most)

    if (found.layout.width <= width) {
      fitting.push(found)

      // Across but far taller than wide reads worse than down.
      if (!across || found.layout.height < width * 0.9) {
        return found
      }
    }

    if (!narrowest || found.layout.width < narrowest.layout.width) {
      narrowest = found
    }
  }

  return fitting[0] ?? narrowest!
}

function Picture({ chart, width }: { chart: Chart; width: number }) {
  const { labels, layout, names } = useMemo(() => fitFlow(chart, width), [chart, width])
  const [at, setAt] = useState<null | number>(null)
  // Only when nothing fits is there something to scroll.
  const breadth = Math.max(width, Math.ceil(layout.width))
  const shift = (breadth - layout.width) / 2
  const touches = (index: number) => at === null || chart.links[index]!.from === at || chart.links[index]!.to === at
  const near = (node: number) => at === null || node === at || chart.links.some(link => (link.from === at && link.to === node) || (link.to === at && link.from === node))

  return (
    <ScrollBox className="draw-flow">
      <svg
        aria-label={chart.links.map(link => `${chart.nodes[link.from]!.name} → ${chart.nodes[link.to]!.name}${link.label ? ` (${link.label})` : ''}`).join(', ')}
        height={Math.ceil(layout.height)}
        onBlur={() => setAt(null)}
        onKeyDown={stepKeys(chart.nodes.length, at, setAt)}
        onPointerLeave={() => setAt(null)}
        role="img"
        tabIndex={0}
        viewBox={`${-shift} 0 ${breadth} ${Math.ceil(layout.height)}`}
        width={breadth}
      >
        {layout.links.map((link, index) => {
          const color = at !== null && touches(index) ? 'var(--chart-1)' : MUTED

          return (
            <g className="draw-fades" key={index} opacity={touches(index) ? 1 : 0.25}>
              <path d={link.path} fill="none" stroke={color} strokeLinecap="round" strokeWidth="1.5" />
              <path d={headAt(link.tip.x, link.tip.y, link.tip.angle)} fill={color} />
              {chart.links[index]!.both && <path d={headAt(link.start.x, link.start.y, link.start.angle)} fill={color} />}
            </g>
          )
        })}
        {layout.links.map((link, index) => {
          const label = labels[index]

          return (
            label &&
            link.label && (
              <g className="draw-fades" key={index} opacity={touches(index) ? 1 : 0.25}>
                <rect fill="var(--chart-surface)" height={label.height + 2} width={label.width + 10} x={link.label.x - label.width / 2 - 5} y={link.label.y - label.height / 2 - 1} />
                <Lines block={label} fill={MUTED} x={link.label.x} y={link.label.y} />
              </g>
            )
          )
        })}
        {layout.nodes.map((node, index) => {
          const { look } = chart.nodes[index]!
          const [half, rise] = [node.width / 2, node.height / 2]
          const painted = {
            fill: look === 'ask' ? 'color-mix(in srgb, var(--chart-1) 9%, var(--chart-surface))' : 'var(--chart-soft)',
            stroke: at === index ? 'var(--chart-1)' : look === 'ask' ? 'color-mix(in srgb, var(--chart-1) 55%, var(--chart-surface))' : 'var(--chart-line)'
          }

          return (
            <g className="draw-fades" key={index} onPointerEnter={() => setAt(index)} opacity={near(index) ? 1 : 0.35}>
              {look === 'ask' ? (
                <path d={`M${node.x - half} ${node.y}L${node.x} ${node.y - rise}L${node.x + half} ${node.y}L${node.x} ${node.y + rise}Z`} strokeLinejoin="round" {...painted} />
              ) : (
                <rect height={node.height} rx={look === 'end' ? rise : 9} width={node.width} x={node.x - half} y={node.y - rise} {...painted} />
              )}
              <Lines block={names[index]!} fill={INK} weight={look === 'box' ? 400 : 600} x={node.x} y={node.y} />
            </g>
          )
        })}
      </svg>
    </ScrollBox>
  )
}
