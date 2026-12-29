import '../play/play.css'

import { useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { pick, roundStep, show, text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { kept, Mark, SURFACE } from '../play/sim/scene'
import { clip, INK, MUTED, PlotFrame, seriesColor, textWidth, type Tip } from '../plot'

import { describeSet, holds, intersect, type NumberSet, type Range, readNumberLine, viewOf } from './numberline-read'

const EDGE = 16
const LANE = 36
const minus = (value: number) => show(value).replace('-', '−')

interface Placed {
  level: number
  text: string
  x: number
}

/** Labels in as many rows as they need so that none touches another. */
export function inRows(labels: { text: string; x: number }[], gap = 8): Placed[] {
  const ends: number[] = []

  return [...labels]
    .sort((a, b) => a.x - b.x)
    .map(label => {
      const half = textWidth(label.text) / 2
      let level = ends.findIndex(end => label.x - half >= end + gap)

      if (level < 0) {
        level = ends.length
      }

      ends[level] = label.x + half

      return { ...label, level }
    })
}

/** Points and stretches on a line, with open and closed ends, and what several conditions have in common. */
export default function NumberLineBoard({ raw }: DrawProps) {
  const ko = useKo()
  const line = useMemo(() => readNumberLine(raw), [raw])
  const [at, setAt] = useState<null | number>(null)
  const { points, ranges, unknown } = line
  const words = { all: say(ko, '모든 수', 'every number'), none: say(ko, '없음', 'none') }
  const tell = (set: NumberSet) => describeSet(set, unknown, say(ko, '또는', 'or'), words)
  const bare = (words: string) => words.replace(/\s+/g, '').replace(/-/g, '−')
  /** "2x + 1 ≤ 9 → x ≤ 4"; a condition that says it already is not repeated. */
  const name = (range: Range) => {
    const found = tell(range.set)
    const lead = range.label || (range.said && bare(range.said) !== bare(found) ? range.said : '')

    return lead ? `${lead}${range.label ? ': ' : ' → '}${found}` : found
  }
  const common = ranges.length > 1 ? ranges.map(range => range.set).reduce(intersect) : null
  const sorted = [...points].sort((a, b) => a.x - b.x)

  const picture = (width: number) => {
    const [from, to] = viewOf(line)
    const x = (value: number) => EDGE + ((Math.min(to, Math.max(from, value)) - from) / (to - from)) * (width - 2 * EDGE)
    const ticks = niceTicks(from, to, Math.max(3, Math.min(12, Math.floor(width / 56)))).filter(tick => tick >= from - 1e-9 && tick <= to + 1e-9)
    const visible = (value: number) => value >= from && value <= to
    const ends = [...new Set(ranges.flatMap(({ set }) => set.flatMap(piece => [piece.low, piece.high])))].filter(value => Number.isFinite(value) && visible(value))
    const inside = points.filter(point => visible(point.x))
    // Values that matter come first; round ticks fill what is left.
    const values = inRows([...new Set([...ends, ...inside.map(point => point.x)])].map(value => ({ text: minus(value), x: kept(x(value), minus(value), width) })), 6)
    const free = ticks.filter(tick => values.every(value => Math.abs(value.x - x(tick)) > (textWidth(value.text) + textWidth(minus(tick))) / 2 + 5))
    const names = inRows(inside.filter(point => point.label).map(point => ({ text: clip(point.label, 130), x: kept(x(point.x), clip(point.label, 130), width) })))
    const above = Math.max(0, ...names.map(name => name.level + 1)) * 16
    const base = 14 + ranges.length * LANE + above + (above ? 14 : 10)
    const under = 1 + Math.max(0, ...values.map(value => value.level))
    const height = base + 14 + under * 15
    const laneY = (index: number) => 26 + index * LANE
    const step = roundStep((to - from) / 100)
    const settle = (value: number) => Number((Math.round(value / step) * step).toPrecision(10))
    const probe = ranges.length > 0 ? at : null

    /** One set along a height: thick where it holds, a hollow end where the end is left out. */
    const stretch = (set: NumberSet, y: number, color: string, wide: number, arrows = true) =>
      set.map((piece, index) => {
        const [left, right] = [x(piece.low), x(piece.high)]
        const [cutLeft, cutRight] = [piece.low < from, piece.high > to]

        if (piece.high < from || piece.low > to) {
          return null
        }

        return (
          <g key={index}>
            {piece.low !== piece.high && <line stroke={color} strokeWidth={wide} x1={left} x2={right} y1={y} y2={y} />}
            {cutLeft && arrows && <path d={`M${left - 9} ${y}l11 -6v12Z`} fill={color} />}
            {cutRight && arrows && <path d={`M${right + 9} ${y}l-11 -6v12Z`} fill={color} />}
            {!cutLeft && <circle cx={left} cy={y} fill={piece.hasLow ? color : SURFACE} r={5} stroke={color} strokeWidth={2} />}
            {!cutRight && piece.low !== piece.high && <circle cx={right} cy={y} fill={piece.hasHigh ? color : SURFACE} r={5} stroke={color} strokeWidth={2} />}
          </g>
        )
      })

    const tip: null | Tip =
      probe === null
        ? null
        : { rows: ranges.map((range, index) => ({ color: seriesColor(index), name: clip(range.label || tell(range.set), 130), value: holds(range.set, probe) ? say(ko, '맞아요', 'yes') : say(ko, '아니에요', 'no') })), title: `${unknown} = ${minus(probe)}`, x: x(probe), y: base - 8 }

    return (
      <PlotFrame
        height={height}
        label={[...ranges.map(range => tell(range.set)), ...inside.map(point => `${point.label} ${minus(point.x)}`.trim())].join(', ')}
        onKey={
          ranges.length > 0
            ? event => {
                const way = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0

                if (way) {
                  event.preventDefault()
                  setAt(settle(Math.min(to, Math.max(from, (at ?? (from + to) / 2) + way * step * 5))))
                } else if (event.key === 'Escape') {
                  setAt(null)
                }
              }
            : undefined
        }
        onLeave={() => setAt(null)}
        onMove={px => setAt(px < EDGE - 6 || px > width - EDGE + 6 ? null : settle(from + ((Math.min(width - EDGE, Math.max(EDGE, px)) - EDGE) / (width - 2 * EDGE)) * (to - from)))}
        tip={tip}
        width={width}
      >
        {ranges.map((range, index) =>
          range.set.flatMap(piece => [piece.low, piece.high]).filter((value, order, all) => Number.isFinite(value) && visible(value) && all.indexOf(value) === order).map(value => <line key={`${index}${value}`} stroke={seriesColor(index)} strokeDasharray="3 4" strokeOpacity={0.7} x1={x(value)} x2={x(value)} y1={laneY(index) + 6} y2={base} />)
        )}
        <line stroke={INK} strokeWidth={1.5} x1={6} x2={width - 6} y1={base} y2={base} />
        <path d={`M0 ${base}l9 -4.5v9ZM${width} ${base}l-9 -4.5v9Z`} fill={INK} />
        {ticks.map(tick => (
          <line key={tick} stroke={INK} strokeWidth={tick === 0 ? 2 : 1} x1={x(tick)} x2={x(tick)} y1={base - (tick === 0 ? 6 : 4)} y2={base + (tick === 0 ? 6 : 4)} />
        ))}
        {free.map(tick => (
          <Mark key={tick} x={kept(x(tick), minus(tick), width)} y={base + 20}>
            {minus(tick)}
          </Mark>
        ))}
        {values.map(value => (
          <Mark ink key={value.text} weight={700} x={value.x} y={base + 20 + value.level * 15}>
            {value.text}
          </Mark>
        ))}
        {common && common.length > 0 && <g>{stretch(common, base, INK, 5, false)}</g>}
        {ranges.map((range, index) => {
          const seen = range.set.filter(piece => piece.high >= from && piece.low <= to)
          const widest = [...seen].sort((a, b) => x(b.high) - x(b.low) - (x(a.high) - x(a.low)))[0]
          const shown = clip(name(range), width - 8)
          const middle = seen.length > 1 ? (x(seen[0]!.low) + x(seen.at(-1)!.high)) / 2 : widest ? (x(widest.low) + x(widest.high)) / 2 : width / 2

          return (
            <g key={index}>
              {stretch(range.set, laneY(index), seriesColor(index), 3)}
              <Mark ink size={12} x={Math.min(width - textWidth(shown) * 0.55 - 4, Math.max(textWidth(shown) * 0.55 + 4, middle))} y={laneY(index) - 11}>
                {shown}
              </Mark>
            </g>
          )
        })}
        {inside.map((point, index) => (
          <circle cx={x(point.x)} cy={base} fill={point.open ? SURFACE : INK} key={index} r={5.5} stroke={point.open ? INK : SURFACE} strokeWidth={2} />
        ))}
        {names.map((name, index) => (
          <Mark ink key={index} size={12} weight={600} x={name.x} y={base - 13 - name.level * 16}>
            {name.text}
          </Mark>
        ))}
        {probe !== null && (
          <>
            <line stroke={MUTED} strokeDasharray="2 3" x1={x(probe)} x2={x(probe)} y1={10} y2={base} />
            <circle cx={x(probe)} cy={base} fill={SURFACE} r={4} stroke={INK} strokeWidth={2} />
          </>
        )}
      </PlotFrame>
    )
  }

  return (
    <DrawFrame
      note={text(pick(raw, 'note', 'text'))}
      summary={
        common ? (
          <span>
            {say(ko, '모두 만족하는 범위', 'Where all hold')} <b>{tell(common)}</b>
          </span>
        ) : ranges.length === 1 ? (
          <span>
            <b>{name(ranges[0]!)}</b>
          </span>
        ) : sorted.length > 1 && sorted.length <= 8 ? (
          <span>
            {say(ko, '작은 것부터', 'In order')} <b>{sorted.map((point, index) => `${index === 0 ? '' : point.x === sorted[index - 1]!.x ? ' = ' : ' < '}${point.label || minus(point.x)}`).join('')}</b>
          </span>
        ) : undefined
      }
      table={() => ({
        head: [say(ko, '항목', 'Item'), say(ko, '값', 'Value')],
        rows: [...ranges.map((range, index) => [range.label || range.said || say(ko, `범위 ${index + 1}`, `Range ${index + 1}`), tell(range.set)]), ...points.map((point, index) => [point.label || say(ko, `점 ${index + 1}`, `Point ${index + 1}`), minus(point.x)])]
      })}
      title={text(raw.title) || say(ko, '수직선', 'Number line')}
    >
      {picture}
    </DrawFrame>
  )
}
