import './geo-parts.css'

import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from 'react'

import { say, useKo } from '../frame'
import { FONT, GRID, INK, MUTED } from '../plot'

import type { Pt } from './geo-maths'
import { gridStep, labelSize, type Placed, ticksBetween, type View } from './geo-place'

const ARROWS: Record<string, Pt> = { ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1] }

export interface GripProps {
  /** Where it is on the page. */
  at: Pt
  label: string
  /** Called with a place on the page while it is dragged. */
  onDrag: (at: Pt) => void
  /** Called with a direction (y up) for each press of an arrow key; `far` with Shift. */
  onKey: (way: Pt, far: boolean) => void
}

/** Where the pointer is in the drawing's own pixels; the larger view shows them enlarged. */
function within(element: HTMLElement, event: { clientX: number; clientY: number }): Pt {
  const box = element.getBoundingClientRect()
  const scale = box.width / element.offsetWidth || 1

  return [(event.clientX - box.left) / scale, (event.clientY - box.top) / scale]
}

/** A corner to take hold of: a real button over the picture, so the keyboard and screen readers reach it too. */
export function Grip({ at, label, onDrag, onKey }: GripProps) {
  const held = useRef<null | Pt>(null)

  const place = (event: PointerEvent<HTMLButtonElement>): Pt => within(event.currentTarget.parentElement!, event)

  return (
    <button
      aria-label={label}
      className="draw-geo-grip"
      onKeyDown={event => {
        const way = ARROWS[event.key]

        if (way) {
          event.preventDefault()
          onKey(way, event.shiftKey)
        }
      }}
      onLostPointerCapture={() => {
        held.current = null
      }}
      onPointerDown={event => {
        const [x, y] = place(event)
        // The corner stays under the finger where it was taken, not jumping to its middle.
        held.current = [at[0] - x, at[1] - y]
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }}
      onPointerMove={event => {
        if (held.current) {
          const [x, y] = place(event)
          onDrag([x + held.current[0], y + held.current[1]])
        }
      }}
      onPointerUp={() => {
        held.current = null
      }}
      style={{ left: at[0], top: at[1] }}
      type="button"
    />
  )
}

/** The dot under a grip; part of the picture, so it is saved with it. */
export const Dot = ({ at, color = INK, r = 4 }: { at: Pt; color?: string; r?: number }) => <circle cx={at[0]} cy={at[1]} fill={color} r={r} stroke="var(--chart-surface)" strokeWidth={2} />

/** Text centred on a point. Where it could not avoid a line, it gets a rim of the background. */
export function Words({ bold, children, color = INK, fontSize = FONT, placed }: { bold?: boolean; children: string; color?: string; fontSize?: number; placed: Placed }) {
  return (
    <text
      dy="0.35em"
      fill={color}
      fontSize={fontSize}
      fontWeight={bold ? 600 : 400}
      paintOrder="stroke"
      stroke={placed.cost > 0 ? 'var(--chart-surface)' : 'none'}
      strokeLinejoin="round"
      strokeWidth={placed.cost > 0 ? 3 : 0}
      textAnchor="middle"
      x={placed.at[0]}
      y={placed.at[1]}
    >
      {children}
    </text>
  )
}

/** The arrow of a vector: a line that ends inside its head. */
export function Arrow({ color, dashed, from, to, width = 2 }: { color: string; dashed?: boolean; from: Pt; to: Pt; width?: number }) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
  const long = Math.hypot(dx, dy)

  if (long < 1) {
    return <circle cx={to[0]} cy={to[1]} fill={color} r={3} />
  }

  const [ux, uy] = [dx / long, dy / long]
  const head = Math.min(10, long * 0.6)
  const half = head * 0.42
  const neck: Pt = [to[0] - ux * head, to[1] - uy * head]

  return (
    <g>
      <line stroke={color} strokeDasharray={dashed ? '5 4' : undefined} strokeLinecap="round" strokeWidth={width} x1={from[0]} x2={neck[0]} y1={from[1]} y2={neck[1]} />
      <path d={`M${to[0]} ${to[1]}L${neck[0] - uy * half} ${neck[1] + ux * half}L${neck[0] + uy * half} ${neck[1] - ux * half}Z`} fill={color} />
    </g>
  )
}

const tickText = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })
const bigText = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, notation: 'compact' })
const tick = (value: number) => (Math.abs(value) >= 1e5 ? bigText.format(value) : tickText.format(value)).replace('-', '−')

interface PaperMark {
  at: Pt
  height: number
  width: number
  words: string
}

function paperLines({ height, invert, scale, width }: View, least = 0) {
  const step = Math.max(least, gridStep(scale))
  const [low, high] = [invert([0, height]), invert([width, 0])]

  return { step, xs: ticksBetween(low[0], high[0], step), ys: ticksBetween(low[1], high[1], step) }
}

/** The numbers along the axes, and the room they take. They stay in sight when an axis is off the page. */
export function paperMarks(view: View, least = 0): PaperMark[] {
  const { height, scale, to, width } = view
  const { step, xs, ys } = paperLines(view, least)
  const zero = to([0, 0])
  const [axisX, axisY] = [Math.min(width, Math.max(0, zero[0])), Math.min(height, Math.max(0, zero[1]))]
  const widest = Math.max(...xs.map(value => labelSize(tick(value), 10).width))
  const every = Math.max(1, Math.ceil((widest + 10) / (step * scale)))
  const under = axisY + 15 > height ? axisY - 9 : axisY + 10
  const beside = axisX < 30

  return [
    ...xs.flatMap((value): PaperMark[] => {
      const [x] = to([value, 0])

      return value !== 0 && Math.round(value / step) % every === 0 && x > widest / 2 && x < width - widest / 2 ? [{ at: [x, under], height: 11, width: labelSize(tick(value), 10).width, words: tick(value) }] : []
    }),
    ...ys.flatMap((value): PaperMark[] => {
      const [, y] = to([0, value])
      const box = labelSize(tick(value), 10)

      return value !== 0 && y > 10 && y < height - 8 ? [{ at: [beside ? axisX + 4 + box.width / 2 : axisX - 4 - box.width / 2, y], height: 11, width: box.width, words: tick(value) }] : []
    })
  ]
}

/** Faint squared paper with its two axes; no finer than `least` where the squares themselves mean something. */
export function Paper({ least = 0, view }: { least?: number; view: View }) {
  const { height, to, width } = view
  const { xs, ys } = paperLines(view, least)
  const zero = to([0, 0])

  return (
    <g fontSize={10}>
      {xs.map(value => (
        <line key={value} stroke={GRID} strokeWidth={value === 0 ? 0 : 1} x1={to([value, 0])[0]} x2={to([value, 0])[0]} y1={0} y2={height} />
      ))}
      {ys.map(value => (
        <line key={value} stroke={GRID} strokeWidth={value === 0 ? 0 : 1} x1={0} x2={width} y1={to([0, value])[1]} y2={to([0, value])[1]} />
      ))}
      {zero[1] >= 0 && zero[1] <= height && <line stroke={MUTED} strokeOpacity={0.6} x1={0} x2={width} y1={zero[1]} y2={zero[1]} />}
      {zero[0] >= 0 && zero[0] <= width && <line stroke={MUTED} strokeOpacity={0.6} x1={zero[0]} x2={zero[0]} y1={0} y2={height} />}
      {paperMarks(view, least).map(({ at, words }, index) => (
        <text dy="0.35em" fill={MUTED} key={index} textAnchor="middle" x={at[0]} y={at[1]}>
          {words}
        </text>
      ))}
    </g>
  )
}

export interface Chip {
  label: string
  on: boolean
  toggle: () => void
}

/** Small switches for what else to draw. */
export function Chips({ chips, label }: { chips: Chip[]; label: string }) {
  return (
    <div aria-label={label} className="draw-geo-chips" role="group">
      {chips.map(chip => (
        <button aria-pressed={chip.on} key={chip.label} onClick={chip.toggle} type="button">
          {chip.label}
        </button>
      ))}
    </div>
  )
}

/** A name and what was measured. */
export function Fact({ children, name, wide }: { children: ReactNode; name: string; wide?: boolean }) {
  return (
    <div className={wide ? 'draw-geo-fact draw-geo-wide' : 'draw-geo-fact'}>
      <span>{name}</span>
      <b>{children}</b>
    </div>
  )
}

/** Shown in place of a figure the sliders have made impossible. */
export const Nothing = ({ children, height }: { children: ReactNode; height: number }) => (
  <div className="draw-geo-empty" role="status" style={{ minHeight: height }}>
    {children}
  </div>
)

export interface Turn {
  /** Degrees seen from above, −90 to 90. */
  pitch: number
  yaw: number
}

const PER_PIXEL = 0.5
const PER_KEY = 5

/** How a solid stands to the reader, and turning it. */
export function useTurn(first: Turn) {
  const [turn, setTurn] = useState(first)
  const turned = turn.yaw !== first.yaw || turn.pitch !== first.pitch

  const by = (yaw: number, pitch: number) =>
    setTurn(now => ({ pitch: Math.min(90, Math.max(-90, now.pitch + pitch)), yaw: (((now.yaw + yaw) % 360) + 360) % 360 }))

  return { by, onReset: turned && (() => setTurn(first)), turn, turned }
}

/** The stage a solid is turned on: drag it, or use the arrow keys. */
export function TurnTable({ children, label, onHover, turning }: { children: ReactNode; label: string; onHover?: (at: null | Pt) => void; turning: ReturnType<typeof useTurn> }) {
  const ko = useKo()
  const last = useRef<null | Pt>(null)

  const keys = (event: KeyboardEvent) => {
    const way = ARROWS[event.key]

    if (way) {
      event.preventDefault()
      turning.by(way[0] * PER_KEY, -way[1] * PER_KEY)
    }
  }

  const release = () => {
    last.current = null
  }

  return (
    <>
      <div
        aria-label={`${label}. ${say(ko, '화살표 키로 돌려요', 'Turn with the arrow keys')}`}
        className="draw-geo-plot draw-geo-turn"
        onKeyDown={keys}
        onLostPointerCapture={release}
        onPointerDown={event => {
          last.current = [event.clientX, event.clientY]
          event.currentTarget.setPointerCapture?.(event.pointerId)
          onHover?.(null)
        }}
        onPointerLeave={() => onHover?.(null)}
        onPointerMove={event => {
          if (last.current) {
            turning.by((event.clientX - last.current[0]) * PER_PIXEL, (event.clientY - last.current[1]) * PER_PIXEL)
            last.current = [event.clientX, event.clientY]
          } else {
            onHover?.(within(event.currentTarget, event))
          }
        }}
        onPointerUp={release}
        role="group"
        tabIndex={0}
      >
        {children}
      </div>
      <div className="draw-geo-hint" data-not-saved="" style={{ visibility: turning.turned ? 'hidden' : 'visible' }}>
        {say(ko, '끌어서 돌려 보세요', 'Drag to turn')}
      </div>
    </>
  )
}
