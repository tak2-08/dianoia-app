import { type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from 'react'

import { withUnit } from './fields'

export const seriesColor = (index: number) => `var(--chart-${index + 1})`

export const INK = 'var(--chart-ink)'
export const MUTED = 'var(--chart-muted)'
export const GRID = 'var(--chart-grid)'
export const FONT = 11
export const PAD = 8

export interface TipRow {
  color?: string
  name: string
  value: string
}

export interface Tip {
  /** Half the width of the mark, plus air. */
  gap?: number
  rows: TipRow[]
  title: string
  x: number
  y: number
}

export const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })

const SHORT = { en: new Intl.NumberFormat('en-US', { maximumFractionDigits: 3, notation: 'compact' }), ko: new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 3, notation: 'compact' }) }
let short = SHORT.ko

/** The app speaks one language at a time; set by every drawing before it writes a number. */
export const speak = (ko: boolean) => {
  short = ko ? SHORT.ko : SHORT.en
}

/** 120만 or 1.2M. */
export const compact = (value: number) => short.format(value)

export const formatValue = (value: number, unit = '') => withUnit(formatter.format(value).replace('-', '−'), unit)
export const formatTick = (value: number) => (Math.abs(value) >= 1e15 ? value.toExponential(1) : Math.abs(value) >= 10_000 ? compact(value) : formatter.format(value)).replace(/^-/, '−')

/** Roughly how wide a label is; Hangul is about twice as wide as a digit. */
export const textWidth = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e80 ? FONT : FONT * 0.58), 0)
export const clip = (text: string, width: number) => {
  if (textWidth(text) <= width) {
    return text
  }

  const room = width - textWidth('…')
  const letters = [...text]
  let end = 0

  for (let used = 0; end < letters.length; end += 1) {
    used += textWidth(letters[end]!)

    if (used > room) {
      break
    }
  }

  return `${letters.slice(0, Math.max(1, end)).join('')}…`
}

export function Label({ anchor = 'middle', children, x, y }: { anchor?: 'end' | 'middle' | 'start'; children: ReactNode; x: number; y: number }) {
  return (
    <text fill={MUTED} fontSize={FONT} textAnchor={anchor} x={x} y={y}>
      {children}
    </text>
  )
}

export function PlotFrame({
  children,
  height,
  label,
  onKey,
  onLeave,
  onMove,
  svgRef,
  tip,
  width,
  ...handlers
}: {
  children: ReactNode
  height: number
  label: string
  onKey?: (event: KeyboardEvent) => void
  onLeave: () => void
  onMove: (x: number, y: number, event: PointerEvent<SVGSVGElement>) => void
  onPointerDown?: (event: PointerEvent<SVGSVGElement>) => void
  onPointerUp?: (event: PointerEvent<SVGSVGElement>) => void
  svgRef?: Ref<SVGSVGElement>
  tip: null | Tip
  width: number
}) {
  return (
    <div className="chart-plot">
      <svg
        {...handlers}
        aria-label={label}
        height={height}
        onBlur={onLeave}
        onKeyDown={onKey}
        onPointerLeave={onLeave}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect()
          const scale = box.width / width || 1
          onMove((event.clientX - box.left) / scale, (event.clientY - box.top) / scale, event)
        }}
        ref={svgRef}
        role="img"
        tabIndex={onKey ? 0 : undefined}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
      >
        {children}
      </svg>
      {tip && <TipBox height={height} tip={tip} width={width} />}
    </div>
  )
}

/** Where the note goes for its own size: above the mark, else beside it, else below; never out of the drawing or over the mark. */
export function placeTip({ gap = 14, x, y }: Pick<Tip, 'gap' | 'x' | 'y'>, box: { height: number; width: number }, width: number, height: number): { left: number; top: number } {
  const within = (at: number, size: number, room: number) => Math.max(0, Math.min(at, room - size))

  if (y - 10 - box.height >= 0) {
    return { left: within(x - box.width / 2, box.width, width), top: y - 10 - box.height }
  }

  const right = x + gap + box.width <= width
  const left = x - gap - box.width >= 0

  if (right || left) {
    return { left: right && (x <= width / 2 || !left) ? x + gap : x - gap - box.width, top: within(y - 10, box.height, height) }
  }

  return { left: within(x - box.width / 2, box.width, width), top: y + gap }
}

function TipBox({ height, tip, width }: { height: number; tip: Tip; width: number }) {
  const element = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ height: 0, width: 0 })

  // Known only once it is laid out; placed before it is painted.
  useLayoutEffect(() => {
    const now = { height: element.current!.offsetHeight, width: element.current!.offsetWidth }

    if (now.height !== box.height || now.width !== box.width) {
      setBox(now)
    }
  }, [box, tip])

  return (
    <div aria-live="polite" className="chart-tip" ref={element} style={placeTip(tip, box, width, height)}>
      {tip.title && <div className="chart-tip-title">{tip.title}</div>}
      {tip.rows.map((row, index) => (
        <div className="chart-tip-row" key={index}>
          {row.color && <span className="chart-swatch" style={{ background: row.color }} />}
          <span className="chart-tip-name">{row.name}</span>
          <span className="chart-tip-value">{row.value}</span>
        </div>
      ))}
    </div>
  )
}

/** Arrow keys walk the same readout the pointer gives. */
export const stepKeys = (count: number, at: null | number, go: (next: null | number) => void) => (event: KeyboardEvent) => {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0

  if (step) {
    event.preventDefault()
    go(Math.min(count - 1, Math.max(0, at === null ? (step > 0 ? 0 : count - 1) : at + step)))
  } else if (event.key === 'Escape') {
    go(null)
  }
}

export interface Titles {
  xLabel?: string
  yLabel?: string
}

export interface Axes {
  bottom: number
  left: number
  top: number
  x: (value: number) => number
  xTicks: number[]
  y: (value: number) => number
  yTicks: number[]
}

/** Straight axes inside the frame; the spans are what the edges stand for. */
export function axes(spec: Titles, width: number, height: number, xTicks: number[], yTicks: number[], xSpan: [number, number], ySpan: [number, number]): Axes {
  const left = Math.max(...yTicks.map(tick => textWidth(formatTick(tick)))) + PAD * 1.5
  const top = spec.yLabel ? 24 : 10
  const bottom = height - (spec.xLabel ? 40 : 24)

  return {
    bottom,
    left,
    top,
    x: value => left + ((value - xSpan[0]) / (xSpan[1] - xSpan[0])) * (width - left - PAD),
    xTicks,
    y: value => bottom - ((value - ySpan[0]) / (ySpan[1] - ySpan[0])) * (bottom - top),
    yTicks
  }
}

export function Grid({ at, spec, width }: { at: Axes; spec: Titles; width: number }) {
  return (
    <>
      {at.yTicks.map(tick => (
        <g key={`y${tick}`}>
          <line stroke={tick === 0 ? MUTED : GRID} x1={at.left} x2={width - PAD} y1={at.y(tick)} y2={at.y(tick)} />
          <Label anchor="end" x={at.left - PAD} y={at.y(tick) + 4}>
            {formatTick(tick)}
          </Label>
        </g>
      ))}
      {at.xTicks.map(tick => (
        <g key={`x${tick}`}>
          <line stroke={tick === 0 ? MUTED : GRID} x1={at.x(tick)} x2={at.x(tick)} y1={at.top} y2={at.bottom} />
          <Label x={at.x(tick)} y={at.bottom + 16}>
            {formatTick(tick)}
          </Label>
        </g>
      ))}
      {spec.xLabel && (
        <Label x={(at.left + width) / 2} y={at.bottom + 36}>
          {spec.xLabel}
        </Label>
      )}
      {spec.yLabel && (
        <Label anchor="start" x={0} y={12}>
          {spec.yLabel}
        </Label>
      )}
    </>
  )
}
