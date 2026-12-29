import { type Ref, useMemo, useState } from 'react'

import { Lines, wrapText } from '../draw/charts/parts'
import { withUnit } from '../draw/fields'
import { say, useKo } from '../draw/frame'
import { axes, clip, FONT, formatter, formatTick, formatValue, GRID, Grid, INK, Label, MUTED, PAD, PlotFrame, seriesColor, stepKeys, textWidth, type Tip } from '../draw/plot'

import { type ChartSeries, type ChartSpec, niceTicks } from './spec'

interface PlotProps {
  hidden: ReadonlySet<number>
  ref?: Ref<SVGSVGElement>
  spec: ChartSpec
  width: number
}

/** The plot with its pointer and keyboard readout. */
export function ChartPlot(props: PlotProps) {
  const { spec } = props

  return spec.type === 'pie' ? (
    <PiePlot {...props} />
  ) : spec.type === 'scatter' || spec.type === 'bubble' ? (
    <PointPlot {...props} />
  ) : spec.type === 'bar' && (spec.horizontal || !stands(props)) ? (
    <RowPlot {...props} />
  ) : (
    <SeriesPlot {...props} />
  )
}

const shownSeries = (spec: ChartSpec, hidden: ReadonlySet<number>) =>
  spec.series.map((entry, index) => ({ entry, index })).filter(({ index }) => !hidden.has(index))

const gutter = (ticks: number[]) => Math.max(...ticks.map(tick => textWidth(formatTick(tick)))) + PAD * 1.5
const barTicks = (spec: ChartSpec, hidden: ReadonlySet<number>) => {
  const shown = shownSeries(spec, hidden)

  return niceTicks(...valueRange({ ...spec, stacked: spec.stacked && shown.length > 1 }, shown, true))
}

const barNames = (spec: ChartSpec, band: number) => spec.labels.map(label => wrapText(label, band - 6, 3))
const cutOff = (lines: string[], label: string) => Boolean(lines.at(-1)?.endsWith('…')) && !label.endsWith('…')

/** 1월, 2024-03, Q2, 10시, Mar: the places left out between two of these are plain. */
const inOrder = (label: string) => /^\W?(?:(?:[QH]?\d[\d\s./:~–-]*(?:년|월|일|주차?|분기|시|분|초|차|회|세|학년|th|st|nd|rd|s)?\s*){1,3}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*\d{0,4})$/i.test(label.slice(0, 24))

/** Whether every bar can stand over its whole name, or the names may be thinned out; else the bars lie down. */
function stands({ hidden, spec, width }: PlotProps): boolean {
  const band = (width - gutter(barTicks(spec, hidden)) - PAD) / Math.max(1, spec.labels.length)

  return spec.labels.length > MOST_ROWS || spec.labels.every(inOrder) || barNames(spec, band).every((lines, index) => !cutOff(lines, spec.labels[index]!) && lines.every(line => textWidth(line) <= band - 2))
}

/** More bars than this are a shape, not a list to read. */
const MOST_ROWS = 60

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
  const shown = shownSeries(spec, hidden)
  const bars = spec.type === 'bar'
  const stacked = spec.stacked && shown.length > 1
  const ticks = bars ? barTicks(spec, hidden) : niceTicks(...valueRange({ ...spec, stacked }, shown, spec.type === 'area'))
  const [low, high] = [ticks[0]!, ticks.at(-1)!]
  const left = gutter(ticks)
  const top = spec.yLabel ? 24 : 10
  const band = (width - left - PAD) / Math.max(1, spec.labels.length)
  const names = bars ? barNames(spec, band) : []
  // Months are thinned out rather than broken in two (1 / 월).
  const whole = bars && !(spec.labels.every(inOrder) && names.some(lines => lines.length > 1)) && names.every((lines, index) => !cutOff(lines, spec.labels[index]!) && lines.every(line => textWidth(line) <= band - 2))
  const extra = whole ? (Math.max(1, ...names.map(lines => lines.length)) - 1) * 14 : 0
  const height = 260 + extra
  const bottom = height - extra - (spec.xLabel ? 40 : 24)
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
    <PlotFrame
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
        whole ? (
          <Lines ink={at === step} key={step} lines={names[step]!} x={x(step)} y={bottom + 12 + ((names[step]!.length - 1) * 14) / 2} />
        ) : step % every === 0 ? (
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
    </PlotFrame>
  )
}

/** Bars lying down: names of any length, values at the end. */
function RowPlot({ hidden, ref, spec, width }: PlotProps) {
  const [at, setAt] = useState<null | number>(null)
  const shown = shownSeries(spec, hidden)
  const stacked = spec.stacked && shown.length > 1
  const bars = stacked ? 1 : Math.max(1, shown.length)
  const thick = bars > 1 ? 12 : 18
  const names = spec.labels.map(label => wrapText(label, width * 0.38, 3))
  const row = Math.max(thick * bars + 14, Math.max(1, ...names.map(lines => lines.length)) * 14 + 8)
  const height = row * spec.labels.length + PAD * 2
  const left = Math.max(...names.flat().map(textWidth), 0) + PAD * 1.5
  const [low, high] = valueRange({ ...spec, stacked }, shown, true)
  // The figure at the end of each bar; of a stack, the sum.
  const sums = spec.labels.map((_label, step) => shown.reduce((sum, { entry }) => sum + (entry.data[step] ?? 0), 0))
  const room = Math.max(...(stacked ? sums : shown.flatMap(({ entry }) => entry.data)).map(value => (value === null ? 0 : textWidth(formatValue(value, spec.unit)))), 0) + PAD
  const x = (value: number) => left + (low < 0 ? room : 0) + ((value - low) / (high - low || 1)) * (width - left - room * (low < 0 ? 2 : 1))

  const tip: null | Tip =
    stacked && at !== null
      ? { rows: shown.map(({ entry, index }) => ({ color: seriesColor(index), name: entry.name, value: typeof entry.data[at] === 'number' ? formatValue(entry.data[at], spec.unit) : '–' })), title: spec.labels[at] ?? '', x: x((low + high) / 2), y: PAD + row * at }
      : null

  return (
    <PlotFrame
      height={height}
      label={spec.title || 'bar'}
      onKey={stepKeys(spec.labels.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(_px, py) => setAt(Math.min(spec.labels.length - 1, Math.max(0, Math.floor((py - PAD) / row))))}
      svgRef={ref}
      tip={tip}
      width={width}
    >
      <line stroke={GRID} strokeWidth={1.5} x1={x(0)} x2={x(0)} y1={PAD} y2={height - PAD} />
      {spec.labels.map((_label, step) => (
        <g key={step} opacity={at === null || at === step ? 1 : 0.5}>
          <Lines anchor="end" lines={names[step]!} x={left - PAD} y={PAD + row * (step + 0.5)} />
          {stacked && (
            <text fill={INK} fontSize={FONT} x={x(shown.reduce((sum, { entry }) => sum + Math.max(0, entry.data[step] ?? 0), 0)) + 5} y={PAD + row * (step + 0.5) + 4}>
              {formatValue(sums[step]!, spec.unit)}
            </text>
          )}
          {shown.map(({ entry, index }, order) => {
            const value = entry.data[step]

            if (value === null || value === undefined) {
              return null
            }

            const y = PAD + row * (step + 0.5) - (thick * bars) / 2 + (stacked ? 0 : thick * order)

            if (stacked) {
              const under = shown.slice(0, order).reduce((sum, other) => sum + (Math.sign(other.entry.data[step] ?? 0) === Math.sign(value) ? other.entry.data[step]! : 0), 0)
              const [from, to] = [x(under), x(under + value)]

              return <rect fill={seriesColor(index)} height={thick - 2} key={index} rx={Math.min(3, Math.abs(to - from) / 2)} width={Math.max(1, Math.abs(to - from) - 2)} x={Math.min(from, to)} y={y + 1} />
            }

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
    </PlotFrame>
  )
}

function PiePlot({ ref, spec, width }: PlotProps) {
  const ko = useKo()
  const [at, setAt] = useState<null | number>(null)
  // Six colours are told apart safely; the smallest slices past five are one "other".
  const slices = useMemo(() => {
    const rows = (spec.series[0]?.data ?? []).map((value, index) => ({ label: spec.labels[index]!, value: Math.max(0, value ?? 0) })).filter(row => row.value > 0)

    if (rows.length <= 6) {
      return rows
    }

    const sorted = [...rows].sort((a, b) => b.value - a.value)
    const rest = sorted.slice(5)

    return [...sorted.slice(0, 5), { label: say(ko, `그 외 ${rest.length}개`, `${rest.length} others`), value: rest.reduce((sum, row) => sum + row.value, 0) }]
  }, [ko, spec])
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  // Beside the ring the names would be cut short: under it they have the whole width.
  const under = width < 440
  const radius = under ? 80 : Math.min(88, width * 0.22)
  const rows = slices.length * 26
  const height = under ? radius * 2 + 36 + rows : Math.max(200, rows + 20)
  const cx = under ? width / 2 : radius + PAD * 2
  const cy = under ? radius + 12 : height / 2
  const list = under ? 18 : cx + radius + 32
  const first = under ? radius * 2 + 32 : (height - rows) / 2
  // With a part missing the shares of the others are not known.
  const partial = spec.unread.length > 0
  const money = /^[$€£¥₩]/.test(spec.unit)

  const lines = slices.map(slice => {
    const share = `${Math.round((slice.value / total) * 100)}%`
    const amount = formatValue(slice.value, spec.unit)
    // Shares that do not make a hundred were amounts; those that do need saying once.
    const value = partial || (spec.unit === '%' && Math.abs(total - 100) < 1.5) ? amount : `${spec.unit === '%' ? formatValue(slice.value) : amount} · ${share}`
    const name = clip(slice.label, Math.max(40, (width - list - textWidth(value) - 20) * (FONT / 12)))

    return { cut: name !== slice.label, name, value }
  })

  const pointed = at === null ? undefined : lines[at]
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
    <PlotFrame
      height={height}
      label={spec.title || 'pie'}
      onKey={stepKeys(slices.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(px, py) => {
        const distance = Math.hypot(px - cx, py - cy)

        if (under ? py >= first : px >= list - 16) {
          const row = Math.floor((py - first) / 26)
          setAt(row >= 0 && row < slices.length ? row : null)
        } else if (distance > radius + 6 || distance < radius * 0.5) {
          setAt(null)
        } else {
          const part = ((Math.atan2(py - cy, px - cx) + Math.PI * 2.5) % (Math.PI * 2)) / (Math.PI * 2)
          setAt(Math.max(0, arcs.findIndex(([from, to]) => part >= from && part < to)))
        }
      }}
      svgRef={ref}
      tip={pointed?.cut ? { rows: [{ name: '', value: pointed.value }], title: slices[at!]!.label, x: under ? width / 2 : width - 120, y: first + 26 * at! } : null}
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
      {!partial && (
        <text fill={INK} fontSize={15} fontWeight={600} textAnchor="middle" x={cx} y={cy + 5 - (at === null && spec.unit && !money && spec.unit !== '%' ? 6 : 0)}>
          {at !== null ? `${formatter.format((slices[at]!.value / total) * 100)}%` : money || spec.unit === '%' ? withUnit(formatTick(total), spec.unit) : formatTick(total)}
          {at === null && spec.unit && !money && spec.unit !== '%' && (
            <tspan dy={15} fill={MUTED} fontSize={FONT} fontWeight={400} x={cx}>
              {clip(spec.unit, radius)}
            </tspan>
          )}
        </text>
      )}
      {lines.map(({ name, value }, index) => {
        const y = first + index * 26 + 17

        return (
          <g key={index} opacity={at === null || at === index ? 1 : 0.5}>
            <rect fill={seriesColor(index)} height={10} rx={3} width={10} x={list - 16} y={y - 9} />
            <text fill={INK} fontSize={12} x={list} y={y}>
              {name}
            </text>
            <Label anchor="end" x={width - PAD} y={y}>
              {value}
            </Label>
          </g>
        )
      })}
    </PlotFrame>
  )
}

function PointPlot({ hidden, ref, spec, width }: PlotProps) {
  const [near, setNear] = useState<null | { index: number; order: number }>(null)
  const height = 300
  const shown = shownSeries(spec, hidden)
  const all = shown.flatMap(({ entry }) => entry.points)
  const largest = Math.max(...all.map(dot => dot.size), 0) || 1
  // Area, not radius, stands for the size.
  const radius = (size: number) => (spec.type === 'bubble' ? 4 + 18 * Math.sqrt(size / largest) : 4)
  // Room for a point at the edge.
  const margin = spec.type === 'bubble' ? 0.08 : 0.03

  const reach = (values: number[]): number[] => {
    const [low, high] = [Math.min(...values), Math.max(...values)]
    const air = (high - low) * margin

    return Number.isFinite(low) ? niceTicks(low === high ? low - 1 : low - air, low === high ? high + 1 : high + air) : [0, 1]
  }

  const xTicks = reach(all.map(dot => dot.x))
  const yTicks = reach(all.map(dot => dot.y))
  const at = axes(spec, width, height, xTicks, yTicks, [xTicks[0]!, xTicks.at(-1)!], [yTicks[0]!, yTicks.at(-1)!])
  const found = near && spec.series[near.index]?.points[near.order]
  const inLine = useMemo(
    () => spec.series.flatMap((entry, index) => (hidden.has(index) ? [] : entry.points.map(({ x, y }, order) => ({ index, order, x, y })))).sort((a, b) => a.x - b.x || a.y - b.y),
    [hidden, spec]
  )
  const step = near ? inLine.findIndex(dot => dot.index === near.index && dot.order === near.order) : -1

  return (
    <PlotFrame
      height={height}
      label={spec.title || spec.type}
      onKey={stepKeys(inLine.length, step < 0 ? null : step, next => setNear(next === null ? null : inLine[next]!))}
      onLeave={() => setNear(null)}
      onMove={(px, py) => {
        let best: typeof near = null
        let distance = 24

        for (const { entry, index } of shown) {
          entry.points.forEach((dot, order) => {
            const gap = Math.hypot(at.x(dot.x) - px, at.y(dot.y) - py) - radius(dot.size) + 4

            if (gap < distance) {
              distance = gap
              best = { index, order }
            }
          })
        }

        setNear(best)
      }}
      svgRef={ref}
      tip={
        found
          ? {
              gap: radius(found.size) + 8,
              rows: [
                { name: spec.xLabel || 'x', value: formatter.format(found.x) },
                { name: spec.yLabel || 'y', value: formatValue(found.y, spec.unit) },
                ...(spec.type === 'bubble' ? [{ name: '●', value: formatter.format(found.size) }] : [])
              ],
              title: found.label || spec.series[near!.index]!.name,
              x: at.x(found.x),
              y: at.y(found.y) - radius(found.size) + 4
            }
          : null
      }
      width={width}
    >
      <Grid at={at} spec={spec} width={width} />
      {shown.map(({ entry, index }) =>
        entry.points.map((dot, order) => (
          <g key={`${index}-${order}`}>
            <circle
              cx={at.x(dot.x)}
              cy={at.y(dot.y)}
              fill={seriesColor(index)}
              fillOpacity={spec.type === 'bubble' ? 0.6 : 0.8}
              r={radius(dot.size) + (near?.index === index && near.order === order ? 2 : 0)}
              stroke="var(--chart-surface)"
              strokeWidth={1.5}
            />
            {dot.label && all.length <= 24 && (
              <Label x={at.x(dot.x)} y={at.y(dot.y) - radius(dot.size) - 5}>
                {clip(dot.label, 96)}
              </Label>
            )}
          </g>
        ))
      )}
    </PlotFrame>
  )
}
