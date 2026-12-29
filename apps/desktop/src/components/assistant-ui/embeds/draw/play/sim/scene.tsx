import '../play.css'

import { type ReactNode, type RefObject, useCallback, useMemo, useRef, useState } from 'react'

import { type Param, pick, type Raw, show, text } from '../../fields'
import { DrawFrame, PlayButton, say, Sliders, type TableData, useClock, useFrameCopy, useKo, useSliders, type Values } from '../../frame'
import { FONT, GRID, INK, MUTED, textWidth } from '../../plot'
import { byHand } from '../words'

import { type Field, readFields } from './read'

export const SURFACE = 'var(--chart-surface)'
export const SOFT = 'var(--chart-soft)'
export const ORANGE = 'var(--chart-1)'
export const BLUE = 'var(--chart-2)'
export const GREEN = 'var(--chart-3)'

/** Four figures: as exact as a drawing can be read, without 40.816326. */
export const round = (value: number) => (Math.abs(value) >= 1000 ? Math.round(value) : Number(value.toPrecision(4)))
export const figure = (value: number, unit = '') => byHand(show(round(value), unit))
export const seconds = (ko: boolean, value: number) => (ko ? `${figure(value)}초` : figure(value, 's'))
/** A running clock keeps its number of digits, or it would tremble. */
const ticking = (ko: boolean, value: number, span: number) => (span >= 1000 ? seconds(ko, Math.round(value)) : `${value.toFixed(span < 10 ? 2 : 1)}${ko ? '초' : ' s'}`)

/** The block's values as sliders, in the reader's language. */
export function useFields(raw: Raw, fields: readonly Field[]) {
  const ko = useKo()
  const params = useMemo(() => readFields(raw, fields, ko), [raw, fields, ko])
  const sliders = useSliders(params)

  return { ko, params, sliders, values: sliders.values }
}

export interface Run {
  /** Goes on the player, by which the clock knows whether the drawing is on screen. */
  player: RefObject<HTMLDivElement | null>
  playing: boolean
  rate: number
  seek: (time: number) => void
  span: number
  time: number
  toggle: () => void
}

/**
 * Time in a simulation, standing still until Play. Something that takes a blink or a year is shown in a few seconds.
 * `loops` for what repeats after `span`; the rest stops at its end.
 */
export function useRun(span: number, loops: boolean, comfortable: [number, number] = [2, 9]): Run {
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = useRef(0)
  const rate = span < comfortable[0] ? span / comfortable[0] : span > comfortable[1] ? span / comfortable[1] : 1

  const player = useClock(playing, elapsed => {
    // Added up frame by frame, so a slider moved meanwhile does not make it jump.
    const next = time + Math.max(0, elapsed - last.current) * rate
    last.current = elapsed

    if (!loops && next >= span) {
      setPlaying(false)
      setTime(span)
    } else {
      setTime(loops && span > 0 ? next % span : next)
    }
  })

  return {
    player,
    playing,
    rate,
    seek: useCallback((to: number) => {
      setPlaying(false)
      setTime(to)
    }, []),
    span,
    time: Math.min(time, span),
    toggle: () => {
      last.current = 0

      if (!playing && !loops && time >= span) {
        setTime(0)
      }

      setPlaying(!playing)
    }
  }
}

function RunBar({ clock, run }: { clock: (time: number) => string; run: Run }) {
  const copy = useFrameCopy()
  const ko = useKo()
  const speed = run.rate > 1.05 ? say(ko, `${figure(Number(run.rate.toPrecision(2)))}배 빠르게`, `${figure(Number(run.rate.toPrecision(2)))}× faster`) : run.rate < 0.95 ? say(ko, `${figure(Number((1 / run.rate).toPrecision(2)))}배 느리게`, `${figure(Number((1 / run.rate).toPrecision(2)))}× slower`) : ''

  return (
    <div className="draw-player draw-try-run" ref={run.player}>
      <PlayButton label={run.playing ? copy.pause : copy.play} onClick={run.toggle} playing={run.playing} />
      <input
        aria-label={say(ko, '시간', 'Time')}
        aria-valuetext={clock(run.time)}
        max={run.span || 1}
        min={0}
        onChange={event => run.seek(Number(event.target.value))}
        step={(run.span || 1) / 400}
        type="range"
        value={run.time}
      />
      <output>{clock(run.time)}</output>
      {speed && <span className="draw-try-run-rate">{speed}</span>}
    </div>
  )
}

interface SceneProps {
  children: (width: number) => ReactNode
  /** Buttons above the sliders. */
  choices?: ReactNode
  clock?: (time: number) => string
  /** Named figures under the drawing. */
  facts: ([string, string] | false | null | undefined)[]
  height: (width: number) => number
  label: string
  legend?: ReactNode
  onReset?: (() => void) | false
  params: readonly Param[]
  raw: Raw
  run?: Run
  /** What the simulation leaves out or a sentence about what is seen. */
  said?: ReactNode
  sliders: { onReset: (() => void) | false; set: (name: string, value: number) => void; values: Values }
  table?: () => TableData
  title: string
}

/** A simulation's card: the picture, time, the values, and what comes out of them. */
export function Scene({ children, choices, clock, facts, height, label, legend, onReset, params, raw, run, said, sliders, table, title }: SceneProps) {
  const ko = useKo()
  const moved = Boolean(sliders.onReset || onReset || (run && run.time > 0))

  return (
    <DrawFrame
      controls={
        <>
          {run && <RunBar clock={clock ?? (time => ticking(ko, time, run.span))} run={run} />}
          {choices}
          {params.length > 0 && <Sliders onChange={sliders.set} params={params} values={sliders.values} />}
        </>
      }
      legend={legend}
      note={text(pick(raw, 'note', 'text'))}
      onReset={
        moved &&
        (() => {
          run?.seek(0)
          sliders.onReset && sliders.onReset()
          onReset && onReset()
        })
      }
      summary={<Facts rows={facts} said={said} />}
      table={table}
      title={text(raw.title) || title}
    >
      {width => (
        <div className="chart-plot">
          <svg aria-label={label} height={height(width)} role="img" style={{ overflow: 'hidden' }} viewBox={`0 0 ${width} ${height(width)}`} width={width}>
            {children(width)}
          </svg>
        </div>
      )}
    </DrawFrame>
  )
}

export function Facts({ rows, said }: { rows: SceneProps['facts']; said?: ReactNode }) {
  return (
    <>
      {rows.filter(row => Boolean(row)).map(row => (
        <span key={(row as [string, string])[0]}>
          {(row as [string, string])[0]} <b>{(row as [string, string])[1]}</b>
        </span>
      ))}
      {said && <span className="draw-try-said">{said}</span>}
    </>
  )
}

/** Words on a drawing, with a rim of background so a line behind them does not cut through. */
export function Mark({ anchor = 'middle', children, ink = false, size = FONT, weight, x, y }: { anchor?: 'end' | 'middle' | 'start'; children: ReactNode; ink?: boolean; size?: number; weight?: number; x: number; y: number }) {
  return (
    <text fill={ink ? INK : MUTED} fontSize={size} fontWeight={weight} paintOrder="stroke" stroke={SURFACE} strokeLinejoin="round" strokeWidth={4} textAnchor={anchor} x={x} y={y}>
      {children}
    </text>
  )
}

/** A label's middle kept so far from the edges that all of it shows. */
export const kept = (x: number, label: string, width: number) => Math.min(width - textWidth(label) / 2 - 2, Math.max(textWidth(label) / 2 + 2, x))

/** An arrow whose head is part of the drawing: markers get lost when a picture is saved. */
export function Arrow({ color, dashed, from, to, wide = 2 }: { color: string; dashed?: boolean; from: readonly [number, number]; to: readonly [number, number]; wide?: number }) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])

  if (length < 1.5) {
    return null
  }

  const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
  const head = Math.min(9, length * 0.6)
  const base = [to[0] - ux * head, to[1] - uy * head] as const
  const half = head * 0.45

  return (
    <g>
      <line stroke={color} strokeDasharray={dashed ? '4 4' : undefined} strokeLinecap={dashed ? undefined : 'round'} strokeWidth={wide} x1={from[0]} x2={base[0]} y1={from[1]} y2={base[1]} />
      <path d={`M${to[0]} ${to[1]}L${base[0] - uy * half} ${base[1] + ux * half}L${base[0] + uy * half} ${base[1] - ux * half}Z`} fill={color} />
    </g>
  )
}

/** The span between two things with its measure under it. */
export function Measure({ children, from, to, width, y }: { children: string; from: number; to: number; width: number; y: number }) {
  const middle = kept((from + to) / 2, children, width)
  const half = textWidth(children) / 2 + 6
  // The line stops short of the words; a short span has them below instead.
  const inside = Math.abs(to - from) > half * 2 + 16
  const line = inside ? `M${from} ${y}H${middle - half}M${middle + half} ${y}H${to}` : `M${from} ${y}H${to}`

  return (
    <g>
      <path d={`M${from} ${y - 4}v8M${to} ${y - 4}v8${line}`} fill="none" stroke={MUTED} />
      <Mark ink x={middle} y={y + (inside ? 4 : 18)}>
        {children}
      </Mark>
    </g>
  )
}

/** Part of a circle, angles in degrees counted against the clock from the right, as in school. */
export function arc(cx: number, cy: number, radius: number, from: number, to: number): string {
  const at = (degrees: number) => `${cx + radius * Math.cos((degrees * Math.PI) / 180)} ${cy - radius * Math.sin((degrees * Math.PI) / 180)}`

  return `M${at(from)}A${radius} ${radius} 0 ${Math.abs(to - from) > 180 ? 1 : 0} ${to > from ? 0 : 1} ${at(to)}`
}

export const pathOf = (points: readonly (readonly [number, number])[]) => (points.length > 0 ? `M${points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}` : '')

interface TraceProps {
  height: number
  /** What the middle line and the full swing stand for. */
  high: string
  lines: { color: string; dashed?: boolean; of: (time: number) => number }[]
  low: string
  span: number
  time: number
  timeLabel: string
  title: string
  width: number
  x: number
  y: number
}

/** A swing written down over time: values from −1 to 1, with the present moment on the first line. */
export function Trace({ height, high, lines, low, span, time, timeLabel, title, width, x, y }: TraceProps) {
  const left = x + Math.max(textWidth(high), textWidth(low)) + 8
  const right = x + width - 6
  const top = y + 24
  const bottom = y + height - 20
  const middle = (top + bottom) / 2
  const across = (at: number) => left + (at / span) * (right - left)
  const up = (value: number) => middle - value * (middle - top)
  const count = Math.max(60, Math.round((right - left) / 3))
  const first = lines[0]!

  return (
    <g>
      <Mark anchor="start" x={left} y={y + 11}>
        {title}
      </Mark>
      <path d={`M${left} ${top}H${right}M${left} ${bottom}H${right}`} stroke={GRID} />
      <path d={`M${left} ${middle}H${right}`} stroke={MUTED} />
      <Mark anchor="end" x={left - 6} y={top + 4}>
        {high}
      </Mark>
      <Mark anchor="end" x={left - 6} y={middle + 4}>
        0
      </Mark>
      <Mark anchor="end" x={left - 6} y={bottom + 4}>
        {low}
      </Mark>
      <Mark anchor="start" x={left} y={bottom + 16}>
        0
      </Mark>
      <Mark anchor="end" x={right} y={bottom + 16}>
        {timeLabel}
      </Mark>
      {[...lines].reverse().map((line, index) => (
        <path
          d={pathOf(Array.from({ length: count + 1 }, (_value, step) => [across((step / count) * span), up(line.of((step / count) * span))] as const))}
          fill="none"
          key={index}
          stroke={line.color}
          strokeDasharray={line.dashed ? '5 4' : undefined}
          strokeWidth={line.dashed ? 1.5 : 2}
        />
      ))}
      <circle cx={across(time)} cy={up(first.of(time))} fill={first.color} r={5} stroke={SURFACE} strokeWidth={2} />
    </g>
  )
}
