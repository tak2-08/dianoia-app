import { useMemo } from 'react'

import { pick, type Raw } from '../fields'
import { DrawFrame, StepPlayer, useSteps } from '../frame'
import type { DrawProps } from '../index'
import { MUTED } from '../plot'

import { layoutCycle } from './cycle-layout'
import { Lines } from './parts'
import { type Entry, readEntries, SMALL, teach, tidyText, wrap } from './words'

/** The steps in order; a chain "A -> B -> A" is one too, and a last step that is the first again is dropped. */
export function readCycle(raw: Raw): Entry[] {
  const given = pick(raw, 'steps', 'items', 'stages', 'phases', 'nodes', 'cycle', 'data', 'values', 'links', 'text', '단계', '순서')
  const chain = typeof given === 'string' ? given : Array.isArray(given) && given.length === 1 && typeof given[0] === 'string' ? given[0] : ''
  const entries = readEntries(/->|→|⇒/.test(chain) ? chain.split(/\s*(?:-+>|→|⇒)\s*/) : given, 16)

  if (entries.length > 2 && entries.at(-1)!.name === entries[0]!.name) {
    entries.pop()
  }

  if (entries.length === 0) {
    throw teach('A cycle needs "steps"', '{"type":"cycle","steps":["증발","응결","강수","집수"]}')
  }

  return entries
}

/** Steps that lead back to the first. */
export default function Cycle({ raw }: DrawProps) {
  const entries = useMemo(() => readCycle(raw), [raw])
  const steps = useSteps(entries.length, 1800)
  const told = entries.some(entry => entry.text)

  return (
    <DrawFrame controls={entries.length > 1 && <StepPlayer steps={steps} />} note={tidyText(raw.note)} onReset={steps.onReset} title={tidyText(raw.title)}>
      {width => <Ring at={steps.at} entries={entries} go={steps.go} told={told} width={width} />}
    </DrawFrame>
  )
}

function Ring({ at, entries, go, told, width }: { at: number; entries: Entry[]; go: (at: number) => void; told: boolean; width: number }) {
  const names = entries.map(entry => wrap(entry.name, width < 460 ? 92 : 132, { most: 3, weight: 600 }))
  const sizes = names.map(name => ({ height: name.height + 18, width: Math.max(56, name.width + 26) }))
  const { arrows, centre, height, spots } = layoutCycle(sizes, width, told)
  const texts = entries.map(entry => wrap(entry.text, Math.max(20, centre.width), { most: 9, size: SMALL }))
  // In the middle only when every step's text fits there, so that it never jumps in and out.
  const inside = told && centre.width >= 110 && texts.every((text, index) => !text.lines.at(-1)?.endsWith('…') && text.height + names[index]!.height + 6 <= centre.height)
  const now = entries[at]!

  return (
    <>
      <svg aria-label={`${entries.map(entry => entry.name).join(' → ')} → ${entries[0]!.name}`} height={height} role="img" style={{ display: 'block', marginBlockStart: 6, overflow: 'visible' }} viewBox={`0 0 ${width} ${height}`} width={width}>
        {arrows.map((arrow, index) => {
          const color = index === at ? 'var(--chart-1)' : MUTED

          return (
            <g key={index} opacity={index === at ? 1 : 0.6}>
              <path d={arrow.path} fill="none" stroke={color} strokeLinecap="round" strokeWidth="2" />
              <path d={arrow.tip} fill={color} stroke={color} strokeLinejoin="round" />
            </g>
          )
        })}
        {spots.map((spot, index) => {
          const size = sizes[index]!

          return (
            <g key={index} onClick={() => go(index)} style={{ cursor: 'pointer' }}>
              <rect
                fill={index === at ? 'color-mix(in srgb, var(--chart-1) 14%, var(--chart-surface))' : 'var(--chart-soft)'}
                height={size.height}
                rx={Math.min(12, size.height / 2)}
                stroke={index === at ? 'var(--chart-1)' : 'none'}
                strokeWidth="1.5"
                width={size.width}
                x={spot.x - size.width / 2}
                y={spot.y - size.height / 2}
              />
              <Lines block={names[index]!} weight={600} x={spot.x} y={spot.y} />
            </g>
          )
        })}
        {inside && now.text && (
          <>
            <Lines block={names[at]!} weight={600} x={centre.x} y={centre.y - texts[at]!.height / 2 - 2} />
            <Lines block={texts[at]!} x={centre.x} y={centre.y + names[at]!.height / 2 + 2} />
          </>
        )}
      </svg>
      {told && !inside && (
        // As tall as the longest, so that nothing under it moves while the steps go round.
        <div aria-live="polite" className="draw-step-stage draw-cycle-text">
          {entries.map((entry, index) => (
            <p aria-hidden={index !== at} data-now={index === at || undefined} key={index}>
              <b>{entry.name}</b> {entry.text}
            </p>
          ))}
        </div>
      )}
    </>
  )
}
