import { type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, useMemo, useRef, useState } from 'react'

import { type ChartSeries, type ChartSpec, niceTicks } from './spec'

export const seriesColor = (index: number) => `var(--chart-${index + 1})`

const INK = 'var(--chart-ink)'
const MUTED = 'var(--chart-muted)'
const GRID = 'var(--chart-grid)'
const FONT = 11
const PAD = 8

interface PlotProps {
  hidden: ReadonlySet<number>
  ref?: Ref<SVGSVGElement>
  spec: ChartSpec
  /** Slider values of a function chart. */
  values: Readonly<Record<string, number>>
  width: number
}

interface TipRow {
  color?: string
  name: string
  value: string
}

interface Tip {
  /** Half the width of the mark, plus air. */
  gap?: number
  rows: TipRow[]
  title: string
  x: number
  y: number
}

const formatter = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 })
const compact = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, notation: 'compact' })

export const formatValue = (value: number, unit = '') => `${formatter.format(value)}${unit ? (unit === '%' ? unit : ` ${unit}`) : ''}`
const formatTick = (value: number) => (Math.abs(value) >= 10_000 ? compact.format(value) : formatter.format(value))

/** Roughly how wide a label is; Hangul is about twice as wide as a digit. */
const textWidth = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e80 ? FONT : FONT * 0.58), 0)
const clip = (text: string, width: number) => {
  if (textWidth(text) <= width) {
    return text
  }

  let end = text.length

  while (end > 1 && textWidth(`${text.slice(0, end)}…`) > width) {
    end -= 1
  }

  return `${text.slice(0, end)}…`
}

function Label({ anchor = 'middle', children, x, y }: { anchor?: 'end' | 'middle' | 'start'; children: ReactNode; x: number; y: number }) {
  return (
    <text fill={MUTED} fontSize={FONT} textAnchor={anchor} x={x} y={y}>
      {children}
    </text>
  )
}

/** The plot with its pointer and keyboard readout. */
export function ChartPlot(props: PlotProps) {
  const { spec } = props

  return spec.type === 'pie' ? (
    <PiePlot {...props} />
  ) : spec.type === 'scatter' ? (
    <PointPlot {...props} />
  ) : spec.type === 'function' ? (
    <FunctionPlot {...props} />
  ) : spec.type === 'bar' && spec.horizontal ? (
    <RowPlot {...props} />
  ) : (
    <SeriesPlot {...props} />
  )
}

function Frame({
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
      {tip && (
        <div
          aria-live="polite"
          className="chart-tip"
          style={
            // No room above a tall mark: beside it, never over it.
            tip.y < 90
              ? { left: tip.x, top: Math.max(0, tip.y - 10), transform: tip.x > width / 2 ? `translateX(calc(-100% - ${tip.gap ?? 14}px))` : `translateX(${tip.gap ?? 14}px)` }
              : { left: Math.min(Math.max(tip.x, 70), width - 70), top: tip.y, transform: 'translate(-50%, calc(-100% - 10px))' }
          }
        >
          {tip.title && <div className="chart-tip-title">{tip.title}</div>}
          {tip.rows.map((row, index) => (
            <div className="chart-tip-row" key={index}>
              {row.color && <span className="chart-swatch" style={{ background: row.color }} />}
              <span className="chart-tip-name">{row.name}</span>
              <span className="chart-tip-value">{row.value}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const shownSeries = (spec: ChartSpec, hidden: ReadonlySet<number>) =>
  spec.series.map((entry, index) => ({ entry, index })).filter(({ index }) => !hidden.has(index))

/** Arrow keys walk the same readout the pointer gives. */
const stepKeys = (count: number, at: null | number, go: (next: null | number) => void) => (event: KeyboardEvent) => {
  const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0

  if (step) {
    event.preventDefault()
    go(Math.min(count - 1, Math.max(0, at === null ? (step > 0 ? 0 : count - 1) : at + step)))
  } else if (event.key === 'Escape') {
    go(null)
  }
}

function valueRange(spec: ChartSpec, shown: { entry: ChartSeries }[], fromZero: boolean): [number, number] {
  if (spec.yRange) {
    return spec.yRange
  }

  const values = spec.stacked
    ? spec.labels.flatMap((_label, at) => {
        const column = shown.map(({ entry }) => entry.data[at] ?? 0)

        return [column.filter(v => v > 0).reduce((a, b) => a + b, 0), column.filter(v => v < 0).reduce((a, b) => a + b, 0)]
      })
    : shown.flatMap(({ entry }) => entry.data.filter(value => value !== null))

  const low = Math.min(...values, fromZero ? 0 : Infinity)
  const high = Math.max(...values, fromZero ? 0 : -Infinity)

  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return [0, 1]
  }

  return low === high ? [Math.min(0, low - 1), high + 1] : [low, high]
}

/** Lines, areas and standing bars over named steps. */
function SeriesPlot({ hidden, ref, spec, width }: PlotProps) {
  const [at, setAt] = useState<null | number>(null)
  const height = 260
  const shown = shownSeries(spec, hidden)
  const bars = spec.type === 'bar'
  const stacked = spec.stacked && shown.length > 1
  const ticks = niceTicks(...valueRange({ ...spec, stacked }, shown, bars || spec.type === 'area'))
  const [low, high] = [ticks[0]!, ticks.at(-1)!]
  const left = Math.max(...ticks.map(tick => textWidth(formatTick(tick)))) + PAD * 1.5
  const top = spec.yLabel ? 24 : 10
  const bottom = height - (spec.xLabel ? 40 : 24)
  const band = (width - left - PAD) / Math.max(1, spec.labels.length)
  const x = (index: number) => left + band * (index + 0.5)
  const y = (value: number) => bottom - ((value - low) / (high - low || 1)) * (bottom - top)
  const every = Math.max(1, Math.ceil(Math.min(90, Math.max(...spec.labels.map(textWidth)) + 10) / band))
  const group = Math.min(band * 0.72, stacked ? 44 : 34 * Math.max(1, shown.length))
  const bar = stacked ? group : group / Math.max(1, shown.length)
  const zero = y(Math.min(high, Math.max(low, 0)))

  const marks = shown.map(({ entry, index }, order) => {
    if (bars) {
      return entry.data.map((value, step) => {
        if (value === null) {
          return null
        }

        const under = stacked
          ? shown.slice(0, order).reduce((sum, other) => {
              const below = other.entry.data[step] ?? 0

              return Math.sign(below) === Math.sign(value) ? sum + below : sum
            }, 0)
          : 0
        const [from, to] = [stacked ? y(under) : zero, y(under + value)]
        const size = Math.max(1, Math.abs(from - to) - (stacked ? 2 : 0))

        return (
          <rect
            fill={seriesColor(index)}
            fillOpacity={at === null || at === step ? 1 : 0.45}
            height={size}
            key={`${index}-${step}`}
            rx={Math.min(4, bar / 3, size / 2)}
            width={Math.max(1, bar - 2)}
            x={x(step) - group / 2 + (stacked ? 0 : bar * order) + 1}
            y={Math.min(from, to) + (stacked && value < 0 ? 2 : 0)}
          />
        )
      })
    }

    // A gap in the data is a gap in the line.
    const runs: [number, number][][] = [[]]
    entry.data.forEach((value, step) => (value === null ? runs.push([]) : runs.at(-1)!.push([x(step), y(value)])))
    const path = runs.filter(run => run.length > 0).map(run => `M${run.map(point => point.join(' ')).join('L')}`)

    return (
      <g key={index}>
        {spec.type === 'area' &&
          runs
            .filter(run => run.length > 1)
            .map((run, part) => (
              <path
                d={`M${run[0]![0]} ${zero}L${run.map(point => point.join(' ')).join('L')}L${run.at(-1)![0]} ${zero}Z`}
                fill={seriesColor(index)}
                fillOpacity={0.14}
                key={part}
              />
            ))}
        <path d={path.join('')} fill="none" stroke={seriesColor(index)} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
        {entry.data.map((value, step) =>
          value !== null && (at === step || spec.labels.length === 1) ? (
            <circle cx={x(step)} cy={y(value)} fill={seriesColor(index)} key={step} r={4.5} stroke="var(--chart-surface)" strokeWidth={2} />
          ) : null
        )}
      </g>
    )
  })

  const tip: null | Tip =
    at === null
      ? null
      : {
          rows: shown.map(({ entry, index }) => ({
            color: shown.length > 1 ? seriesColor(index) : undefined,
            name: entry.name,
            value: entry.data[at] === null || entry.data[at] === undefined ? '–' : formatValue(entry.data[at], spec.unit)
          })),
          gap: bars ? group / 2 + 10 : undefined,
          title: spec.labels[at] ?? '',
          x: x(at),
          y: Math.min(...shown.map(({ entry }) => y(entry.data[at] ?? low)), bottom)
        }

  return (
    <Frame
      height={height}
      label={spec.title || spec.type}
      onKey={stepKeys(spec.labels.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={px => setAt(px < left ? null : Math.min(spec.labels.length - 1, Math.max(0, Math.floor((px - left) / band))))}
      svgRef={ref}
      tip={tip}
      width={width}
    >
      {ticks.map(tick => (
        <g key={tick}>
          <line stroke={GRID} strokeWidth={tick === 0 ? 1.5 : 1} x1={left} x2={width - PAD} y1={y(tick)} y2={y(tick)} />
          <Label anchor="end" x={left - PAD} y={y(tick) + 4}>
            {formatTick(tick)}
          </Label>
        </g>
      ))}
      {spec.labels.map((label, step) =>
        step % every === 0 ? (
          <Label key={step} x={x(step)} y={bottom + 16}>
            {clip(label, Math.min(90, band * every - 6))}
          </Label>
        ) : null
      )}
      {spec.xLabel && (
        <Label x={(left + width) / 2} y={height - 4}>
          {spec.xLabel}
        </Label>
      )}
      {spec.yLabel && (
        <Label anchor="start" x={0} y={12}>
          {spec.yLabel}
        </Label>
      )}
      {!bars && at !== null && <line stroke={MUTED} strokeDasharray="3 3" x1={x(at)} x2={x(at)} y1={top} y2={bottom} />}
      {marks}
    </Frame>
  )
}

/** Bars lying down: names of any length, values at the end. */
function RowPlot({ hidden, ref, spec, width }: PlotProps) {
  const [at, setAt] = useState<null | number>(null)
  const shown = shownSeries(spec, hidden)
  const thick = shown.length > 1 ? 12 : 18
  const row = thick * Math.max(1, shown.length) + 14
  const height = row * spec.labels.length + PAD * 2
  const left = Math.min(width * 0.38, Math.max(...spec.labels.map(textWidth))) + PAD * 1.5
  const [low, high] = valueRange({ ...spec, stacked: false }, shown, true)
  const room = Math.max(...shown.flatMap(({ entry }) => entry.data.map(value => textWidth(value === null ? '' : formatValue(value, spec.unit)))), 0) + PAD
  const x = (value: number) => left + (low < 0 ? room : 0) + ((value - low) / (high - low || 1)) * (width - left - room * (low < 0 ? 2 : 1))

  return (
    <Frame
      height={height}
      label={spec.title || 'bar'}
      onKey={stepKeys(spec.labels.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(_px, py) => setAt(Math.min(spec.labels.length - 1, Math.max(0, Math.floor((py - PAD) / row))))}
      svgRef={ref}
      tip={null}
      width={width}
    >
      <line stroke={GRID} strokeWidth={1.5} x1={x(0)} x2={x(0)} y1={PAD} y2={height - PAD} />
      {spec.labels.map((label, step) => (
        <g key={step} opacity={at === null || at === step ? 1 : 0.5}>
          <Label anchor="end" x={left - PAD} y={PAD + row * (step + 0.5) + 4}>
            {clip(label, left - PAD * 1.5)}
          </Label>
          {shown.map(({ entry, index }, order) => {
            const value = entry.data[step]

            if (value === null || value === undefined) {
              return null
            }

            const y = PAD + row * step + 7 + thick * order

            return (
              <g key={index}>
                <rect fill={seriesColor(index)} height={thick - 2} rx={4} width={Math.max(1, Math.abs(x(value) - x(0)))} x={Math.min(x(0), x(value))} y={y} />
                <text fill={INK} fontSize={FONT} textAnchor={value < 0 ? 'end' : 'start'} x={x(value) + (value < 0 ? -5 : 5)} y={y + thick / 2 + 3}>
                  {formatValue(value, spec.unit)}
                </text>
              </g>
            )
          })}
        </g>
      ))}
    </Frame>
  )
}

function PiePlot({ ref, spec, width }: PlotProps) {
  const [at, setAt] = useState<null | number>(null)
  // Six colours are told apart safely; the smallest slices past five are one "other".
  const slices = useMemo(() => {
    const rows = (spec.series[0]?.data ?? []).map((value, index) => ({ label: spec.labels[index]!, value: Math.max(0, value ?? 0) })).filter(row => row.value > 0)

    if (rows.length <= 6) {
      return rows
    }

    const sorted = [...rows].sort((a, b) => b.value - a.value)
    const rest = sorted.slice(5)

    return [...sorted.slice(0, 5), { label: `+${rest.length}`, value: rest.reduce((sum, row) => sum + row.value, 0) }]
  }, [spec])
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const height = Math.max(200, slices.length * 26 + 20)
  const radius = Math.min(88, width * 0.22)
  const cx = radius + PAD * 2
  const cy = height / 2
  const list = cx + radius + 32
  let turned = 0

  const arcs = slices.map(slice => {
    const from = turned
    turned += slice.value / total

    return [from, turned] as const
  })

  const edge = (part: number, size: number) => {
    const angle = part * Math.PI * 2 - Math.PI / 2

    return `${cx + Math.cos(angle) * size} ${cy + Math.sin(angle) * size}`
  }

  return (
    <Frame
      height={height}
      label={spec.title || 'pie'}
      onKey={stepKeys(slices.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(px, py) => {
        const distance = Math.hypot(px - cx, py - cy)

        if (px >= list - 16) {
          const row = Math.floor((py - (height - slices.length * 26) / 2) / 26)
          setAt(row >= 0 && row < slices.length ? row : null)
        } else if (distance > radius + 6 || distance < radius * 0.5) {
          setAt(null)
        } else {
          const part = ((Math.atan2(py - cy, px - cx) + Math.PI * 2.5) % (Math.PI * 2)) / (Math.PI * 2)
          setAt(arcs.findIndex(([from, to]) => part >= from && part < to))
        }
      }}
      svgRef={ref}
      tip={null}
      width={width}
    >
      {arcs.map(([from, to], index) => {
        const outer = radius + (at === index ? 4 : 0)
        const inner = radius * 0.62
        // A full circle has no two ends to draw between.
        const end = Math.min(to, from + 0.9999)
        const large = end - from > 0.5 ? 1 : 0

        return (
          <path
            d={`M${edge(from, outer)}A${outer} ${outer} 0 ${large} 1 ${edge(end, outer)}L${edge(end, inner)}A${inner} ${inner} 0 ${large} 0 ${edge(from, inner)}Z`}
            fill={seriesColor(index)}
            fillOpacity={at === null || at === index ? 1 : 0.45}
            key={index}
            stroke="var(--chart-surface)"
            strokeWidth={2}
          />
        )
      })}
      <text fill={INK} fontSize={15} fontWeight={600} textAnchor="middle" x={cx} y={cy + 5}>
        {at === null || at < 0 ? formatTick(total) : `${formatter.format((slices[at]!.value / total) * 100)}%`}
      </text>
      {slices.map((slice, index) => {
        const y = (height - slices.length * 26) / 2 + index * 26 + 17
        const value = `${formatValue(slice.value, spec.unit)} · ${Math.round((slice.value / total) * 100)}%`

        return (
          <g key={index} opacity={at === null || at === index ? 1 : 0.5}>
            <rect fill={seriesColor(index)} height={10} rx={3} width={10} x={list - 16} y={y - 9} />
            <text fill={INK} fontSize={12} x={list} y={y}>
              {clip(slice.label, Math.max(40, width - list - textWidth(value) - 20))}
            </text>
            <Label anchor="end" x={width - PAD} y={y}>
              {value}
            </Label>
          </g>
        )
      })}
    </Frame>
  )
}

interface Axes {
  bottom: number
  left: number
  top: number
  x: (value: number) => number
  xTicks: number[]
  y: (value: number) => number
  yTicks: number[]
}

function axes(spec: ChartSpec, width: number, height: number, xTicks: number[], yTicks: number[], xSpan: [number, number], ySpan: [number, number]): Axes {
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

function Grid({ at, spec, width }: { at: Axes; spec: ChartSpec; width: number }) {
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

function PointPlot({ hidden, ref, spec, width }: PlotProps) {
  const [near, setNear] = useState<null | { index: number; point: [number, number] }>(null)
  const height = 300
  const shown = shownSeries(spec, hidden)
  const all = shown.flatMap(({ entry }) => entry.points)
  const span = (values: number[]): number[] => {
    const [low, high] = [Math.min(...values), Math.max(...values)]

    return Number.isFinite(low) ? niceTicks(low === high ? low - 1 : low, low === high ? high + 1 : high) : [0, 1]
  }
  const xTicks = span(all.map(point => point[0]))
  const yTicks = span(all.map(point => point[1]))
  const at = axes(spec, width, height, xTicks, yTicks, [xTicks[0]!, xTicks.at(-1)!], [yTicks[0]!, yTicks.at(-1)!])

  return (
    <Frame
      height={height}
      label={spec.title || 'scatter'}
      onLeave={() => setNear(null)}
      onMove={(px, py) => {
        let best: typeof near = null
        let distance = 24

        for (const { entry, index } of shown) {
          for (const point of entry.points) {
            const gap = Math.hypot(at.x(point[0]) - px, at.y(point[1]) - py)

            if (gap < distance) {
              distance = gap
              best = { index, point }
            }
          }
        }

        setNear(best)
      }}
      svgRef={ref}
      tip={
        near && {
          rows: [
            { name: spec.xLabel || 'x', value: formatter.format(near.point[0]) },
            { name: spec.yLabel || 'y', value: formatValue(near.point[1], spec.unit) }
          ],
          title: spec.series[near.index]!.name,
          x: at.x(near.point[0]),
          y: at.y(near.point[1])
        }
      }
      width={width}
    >
      <Grid at={at} spec={spec} width={width} />
      {shown.map(({ entry, index }) =>
        entry.points.map((point, order) => (
          <circle
            cx={at.x(point[0])}
            cy={at.y(point[1])}
            fill={seriesColor(index)}
            fillOpacity={0.8}
            key={`${index}-${order}`}
            r={near?.point === point ? 6 : 4}
            stroke="var(--chart-surface)"
            strokeWidth={1.5}
          />
        ))
      )}
    </Frame>
  )
}

const SAMPLES = 400

/** The middle of what the curves reach, so one pole does not flatten everything else. */
function curveRange(values: number[]): [number, number] {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)

  if (sorted.length === 0) {
    return [-1, 1]
  }

  const pick = (part: number) => sorted[Math.round(part * (sorted.length - 1))]!
  const [low, high, inner, outer] = [sorted[0]!, sorted.at(-1)!, pick(0.04), pick(0.96)]
  const spread = outer - inner || Math.abs(outer) || 1
  const [from, to] = [low < inner - spread * 3 ? inner - spread * 0.5 : low, high > outer + spread * 3 ? outer + spread * 0.5 : high]

  return from === to ? [from - 1, to + 1] : [from - (to - from) * 0.05, to + (to - from) * 0.05]
}

function FunctionPlot({ hidden, ref, spec, values, width }: PlotProps) {
  const [view, setView] = useState(spec.domain)
  const [at, setAt] = useState<null | number>(null)
  const drag = useRef<null | { from: number; view: [number, number] }>(null)
  const height = 300
  const shown = shownSeries(spec, hidden)

  // Measured over the sliders' whole reach, not their present value: an axis that followed the slider would hide
  // exactly what the slider changes.
  const range = useMemo<[number, number]>(() => {
    if (spec.yRange) {
      return spec.yRange
    }

    const start = Object.fromEntries(spec.params.map(param => [param.name, param.value]))
    const settings = [start, ...spec.params.flatMap(({ max, min, name }) => [{ ...start, [name]: min }, { ...start, [name]: max }])]

    return curveRange(
      settings.flatMap(setting =>
        spec.series.flatMap(entry =>
          Array.from({ length: 81 }, (_value, step) => entry.evaluate!({ ...setting, x: view[0] + ((view[1] - view[0]) * step) / 80 }))
        )
      )
    )
  }, [spec, view])

  const yTicks = niceTicks(...range).filter(tick => tick >= range[0] && tick <= range[1])
  const xTicks = niceTicks(...view, 8).filter(tick => tick >= view[0] && tick <= view[1])
  const box = axes(spec, width, height, xTicks, yTicks, view, range)
  const tall = range[1] - range[0]

  const curves = shown.map(({ entry, index }) => {
    let path = ''
    let last: null | number = null

    for (let step = 0; step <= SAMPLES; step += 1) {
      const x = view[0] + ((view[1] - view[0]) * step) / SAMPLES
      const y = entry.evaluate!({ ...values, x })
      const usable = Number.isFinite(y) && Math.abs(y - (range[0] + range[1]) / 2) < tall * 20

      if (usable) {
        // A jump taller than the picture is a pole, not a line.
        const joined: boolean = last !== null && Math.abs(y - last) < tall * 1.5
        path += `${joined ? 'L' : 'M'}${box.x(x).toFixed(2)} ${box.y(y).toFixed(2)}`
      }

      last = usable ? y : null
    }

    return <path d={path} fill="none" key={index} stroke={seriesColor(index)} strokeLinejoin="round" strokeWidth={2} />
  })

  const zoom = (factor: number) => {
    const middle = (view[0] + view[1]) / 2
    const half = ((view[1] - view[0]) / 2) * factor

    if (half > 1e-6 && half < 1e6) {
      setView([middle - half, middle + half])
    }
  }

  const readout = at === null ? [] : shown.map(({ entry, index }) => ({ index, name: entry.name, y: entry.evaluate!({ ...values, x: at }) }))
  const clipId = `chart-clip-${width}-${Math.round(box.left)}`

  return (
    <>
      <Frame
        height={height}
        label={spec.title || shown.map(({ entry }) => entry.name).join(', ')}
        onKey={event => {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault()
            const step = ((view[1] - view[0]) / 100) * (event.key === 'ArrowLeft' ? -1 : 1)
            setAt(Math.min(view[1], Math.max(view[0], (at ?? (view[0] + view[1]) / 2) + step)))
          } else if (event.key === '+' || event.key === '-') {
            zoom(event.key === '+' ? 0.7 : 1 / 0.7)
          }
        }}
        onLeave={() => setAt(null)}
        onMove={px => {
          const perPixel = (view[1] - view[0]) / (width - box.left - PAD)

          if (drag.current) {
            const moved = (drag.current.from - px) * perPixel
            setView([drag.current.view[0] + moved, drag.current.view[1] + moved])
            setAt(null)
          } else {
            setAt(px < box.left || px > width - PAD ? null : view[0] + (px - box.left) * perPixel)
          }
        }}
        onPointerDown={event => {
          const area = event.currentTarget.getBoundingClientRect()
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { from: ((event.clientX - area.left) / area.width) * width, view }
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        svgRef={ref}
        tip={
          at === null
            ? null
            : {
                rows: readout.map(row => ({ color: seriesColor(row.index), name: row.name, value: Number.isFinite(row.y) ? formatValue(row.y, spec.unit) : '–' })),
                title: `x = ${formatter.format(at)}`,
                x: box.x(at),
                y: Math.max(box.top, Math.min(box.bottom, ...readout.filter(row => Number.isFinite(row.y)).map(row => box.y(row.y))))
              }
        }
        width={width}
      >
        <defs>
          <clipPath id={clipId}>
            <rect height={box.bottom - box.top} width={Math.max(0, width - box.left - PAD)} x={box.left} y={box.top} />
          </clipPath>
        </defs>
        <Grid at={box} spec={spec} width={width} />
        <g clipPath={`url(#${clipId})`}>
          {curves}
          {at !== null && <line stroke={MUTED} strokeDasharray="3 3" x1={box.x(at)} x2={box.x(at)} y1={box.top} y2={box.bottom} />}
          {readout.map(row =>
            Number.isFinite(row.y) ? (
              <circle cx={box.x(at!)} cy={box.y(row.y)} fill={seriesColor(row.index)} key={row.index} r={4.5} stroke="var(--chart-surface)" strokeWidth={2} />
            ) : null
          )}
        </g>
      </Frame>
      <div className="chart-zoom">
        <button aria-label="+" onClick={() => zoom(0.7)} type="button">
          +
        </button>
        <button aria-label="−" onClick={() => zoom(1 / 0.7)} type="button">
          −
        </button>
        {(view[0] !== spec.domain[0] || view[1] !== spec.domain[1]) && (
          <button aria-label="reset" onClick={() => setView(spec.domain)} type="button">
            ↺
          </button>
        )}
      </div>
    </>
  )
}
