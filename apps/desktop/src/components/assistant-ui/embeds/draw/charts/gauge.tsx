import './data.css'

import { useMemo } from 'react'

import { niceTicks } from '../../chart/spec'
import { isRaw, list, pick, type Raw, show, span, text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { clip, FONT, INK, Label, MUTED, seriesColor, textWidth } from '../plot'

import { measure, plain } from './parts'
import { heading, signed } from './read'

export interface Meter {
  max: number
  min: number
  name: string
  target: null | number
  unit: string
  value: number
}

/** "72%", "72/100", "3.5 점": the value with what is said along with it. */
function measured(value: unknown): { max: null | number; unit: string; value: null | number } {
  const words = typeof value === 'string' ? value.trim() : ''
  const parts = /^([-+]?[\d.,]+)\s*([^\d\s/]{0,6})\s*(?:\/|of|중)\s*([\d.,]+)\s*([^\d\s/]{0,6})$/.exec(words)

  if (parts) {
    return { max: signed(parts[3]), unit: parts[4] || parts[2]!, value: signed(parts[1]) }
  }

  return { max: null, unit: /^[-+]?[\d.,]+\s*(%|°C|°|[a-zA-Z가-힣]{1,4})$/.exec(words)?.[1]?.replace(/^(?:[만억천조]|[kKMB](?![a-zA-Z]))/, '') ?? '', value: signed(value) }
}

function meter(value: unknown, raw: Raw, name: string, shared: Raw, percent: boolean, shares: boolean): Meter | null {
  const read = measured(value)
  const field = (...names: string[]) => pick(raw, ...names) ?? pick(shared, ...names)
  const bounds = span(field('domain', 'range'))
  const unit = text(field('unit')) || read.unit

  if (read.value === null) {
    return null
  }

  let size = read.value
  const least = signed(field('min', 'from')) ?? bounds?.[0] ?? 0
  let most = signed(field('max', 'to', 'total', 'outof')) ?? bounds?.[1] ?? read.max ?? null
  let said = unit

  if (most === null && unit === '' && shares) {
    // Shares of one, as a program would give them.
    size = Number((size * 100).toPrecision(12))
    said = '%'
  }

  if (most === null && unit === '' && percent && size >= 0 && size <= 100) {
    said = '%'
  }

  most ??= Math.abs(size) <= 100 ? 100 : niceTicks(0, Math.abs(size) * 1.1, 4).at(-1)!
  const low = Math.min(least, size < 0 && least === 0 ? -most : least)

  return { max: most > low ? most : low + 1, min: low, name, target: signed(field('target', 'goal')), unit: said, value: size }
}

export function readMeters(raw: Raw, type = ''): Meter[] {
  const single = pick(raw, 'value', 'percent', 'progress', 'score', 'current')
  const lists = [raw.items, raw.series, raw.data, raw.values, raw.bars, single].find(entry => Array.isArray(entry) || (isRaw(entry) && Object.keys(entry).length > 0) || (typeof entry === 'string' && /[^\s:：]\s*[:：]\s*\d/.test(entry)))
  const labels = [raw.x, raw.labels, raw.names, raw.categories].map(entry => (Array.isArray(entry) ? entry.map(text) : [])).find(entries => entries.length > 0) ?? []
  const entries: [string, unknown, Raw][] = []

  if (lists !== undefined) {
    const rows = isRaw(lists) ? Object.entries(lists) : list(lists)

    rows.slice(0, 60).forEach((entry, index) => {
      if (Array.isArray(entry)) {
        const named = typeof entry[0] === 'string' && signed(entry[0]) === null
        const [value, max] = named ? entry.slice(1) : entry
        entries.push([named ? text(entry[0]) : (labels[index] ?? ''), isRaw(value) ? pick(value, 'value', 'percent') : value, isRaw(value) ? value : { max }])
      } else if (isRaw(entry)) {
        const value = pick(entry, 'value', 'percent', 'progress', 'score', 'data', 'current', 'y')
        const loose = value === undefined ? Object.entries(entry).find(([, own]) => signed(own) !== null) : undefined
        entries.push([text(pick(entry, 'name', 'label', 'title', 'text', 'x')) || loose?.[0] || (labels[index] ?? ''), Array.isArray(value) ? value[0] : (value ?? loose?.[1]), entry])
      } else {
        const pair = typeof entry === 'string' ? /^(.+?)\s*[:=：]\s*(.+)$/.exec(entry) : null
        entries.push([pair?.[1] ?? labels[index] ?? '', pair?.[2] ?? entry, {}])
      }
    })
  } else if (single !== undefined) {
    entries.push([text(pick(raw, 'name', 'label')), single, {}])
  }

  // One list has one scale: 0.8 beside 48.5 is 0.8%, not 80%.
  const bare = entries.map(([, value]) => measured(value)).flatMap(read => (read.value !== null && read.unit === '' && read.max === null ? [read.value] : []))
  const shares = bare.every(value => value >= 0 && value <= 1) && bare.some(value => value > 0 && value < 1)
  const meters = entries.flatMap(([name, value, own]) => meter(value, own, name, raw, type.includes('progress'), shares) ?? [])

  if (meters.length === 0) {
    throw new Error('A gauge needs a number: {"type":"gauge","value":72,"max":100,"unit":"점"}, or several: {"type":"progress","items":[["독해",80],["문법",55]]}')
  }

  return meters
}

const partOf = ({ max, min, value }: Pick<Meter, 'max' | 'min' | 'value'>) => Math.min(1, Math.max(0, (value - min) / (max - min)))

/** "80%" stands alone; "3 권" says out of how many. */
const full = (entry: Meter) => (entry.unit === '%' && entry.max === 100 ? measure(entry.value, '%') : `${show(entry.value)} / ${measure(entry.max, entry.unit)}`)

export default function Gauge({ raw, type }: DrawProps) {
  const ko = useKo()
  const words = useMemo(() => heading(raw), [raw])
  const meters = useMemo(() => readMeters(raw, type), [raw, type])
  const alone = meters.length === 1 && !/progress/.test(type) ? meters[0]! : null

  return (
    <DrawFrame
      note={words.note}
      table={
        alone
          ? undefined
          : () => ({
              head: ['', say(ko, '값', 'Value'), say(ko, '최대', 'Max'), '%'],
              rows: meters.map(entry => [entry.name, plain(entry.value), plain(entry.max), plain(partOf(entry) * 100)])
            })
      }
      title={words.title}
    >
      {alone ? width => <Dial ko={ko} label={words.title || alone.name || type} meter={alone} width={width} /> : <Rows ko={ko} meters={meters} />}
    </DrawFrame>
  )
}

const FROM = 150
const SWEEP = 240

function Dial({ ko, label, meter: entry, width }: { ko: boolean; label: string; meter: Meter; width: number }) {
  const radius = Math.min(104, width / 2 - 44)
  const thick = 14
  const cx = width / 2
  const cy = radius + thick + 14
  const height = cy + radius * Math.sin((30 * Math.PI) / 180) + 34

  const place = (part: number, size: number): [number, number] => {
    const angle = ((FROM + SWEEP * part) * Math.PI) / 180

    return [cx + Math.cos(angle) * size, cy + Math.sin(angle) * size]
  }

  const arc = (from: number, to: number) => `M${place(from, radius).join(' ')}A${radius} ${radius} 0 ${(to - from) * SWEEP > 180 ? 1 : 0} 1 ${place(to, radius).join(' ')}`
  const part = partOf(entry)
  // With numbers below zero the bar grows from zero, not from the far end.
  const zero = entry.min < 0 && entry.max > 0 ? partOf({ ...entry, value: 0 }) : 0
  const goal = entry.target === null ? null : partOf({ ...entry, value: entry.target })
  const written = show(entry.value)
  const money = /^[$€£¥₩]/.test(entry.unit)
  const big = Math.min(40, (radius * 1.3 * FONT) / textWidth(written))
  const bound = (value: number) => show(value)
  // "20%" of a scale that starts below zero says nothing.
  const percent = entry.min !== 0 || (entry.unit === '%' && entry.max === 100) ? '' : `${show(Number(((entry.value / entry.max) * 100).toFixed(1)))}%`

  return (
    <div className="chart-plot">
      <svg aria-label={`${label}: ${measure(entry.value, entry.unit)}`} height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
        <path d={arc(0, 1)} fill="none" stroke="var(--chart-grid)" strokeLinecap="round" strokeWidth={thick} />
        {Math.abs(part - zero) > 0.002 && <path d={arc(Math.min(zero, part), Math.max(zero, part))} fill="none" stroke="var(--chart-1)" strokeLinecap="round" strokeWidth={thick} />}
        {goal !== null && (
          <g>
            <path d={`M${place(goal, radius - thick / 2 - 3).join(' ')}L${place(goal, radius + thick / 2 + 3).join(' ')}`} stroke={INK} strokeLinecap="round" strokeWidth={3} />
            <Label anchor={goal < 0.4 ? 'end' : goal > 0.6 ? 'start' : 'middle'} x={place(goal, radius + thick / 2 + 8)[0]} y={place(goal, radius + thick / 2 + 8)[1] + 2}>
              {`${say(ko, '목표', 'Goal')} ${show(entry.target!)}`}
            </Label>
          </g>
        )}
        <text dominantBaseline="alphabetic" fill={INK} fontSize={big} fontWeight={600} textAnchor="middle" x={cx} y={cy + big * 0.3}>
          {money ? measure(entry.value, entry.unit) : written}
          {entry.unit && !money && (
            <tspan dx={/^[a-zA-Z]/.test(entry.unit) ? 0 : 2} fill={MUTED} fontSize={Math.max(12, big * 0.4)} fontWeight={500}>
              {/^[a-zA-Z]/.test(entry.unit) ? ` ${clip(entry.unit, 60)}` : clip(entry.unit, 60)}
            </tspan>
          )}
        </text>
        {(entry.name || percent) && (
          <text fill={MUTED} fontSize={12} textAnchor="middle" x={cx} y={cy + big * 0.3 + 24}>
            {[clip(entry.name, radius * 1.2 - (percent ? 40 : 0)), percent].filter(Boolean).join(' · ')}
          </text>
        )}
        <Label x={place(0, radius)[0]} y={place(0, radius)[1] + 24}>
          {bound(entry.min)}
        </Label>
        <Label x={place(1, radius)[0]} y={place(1, radius)[1] + 24}>
          {bound(entry.max)}
        </Label>
      </svg>
    </div>
  )
}

function Rows({ ko, meters }: { ko: boolean; meters: Meter[] }) {
  return (
    <div className="draw-meters">
      <div className="draw-meter-rows">
        {meters.map((entry, index) => (
          <div className="draw-meter" key={index}>
            <span className="draw-meter-name">{entry.name || (meters.length > 1 ? index + 1 : '')}</span>
            <span
              aria-label={entry.name || String(index + 1)}
              aria-valuemax={entry.max}
              aria-valuemin={entry.min}
              aria-valuenow={Math.min(entry.max, Math.max(entry.min, entry.value))}
              aria-valuetext={full(entry)}
              className="draw-meter-track"
              role="meter"
            >
              <span style={{ background: seriesColor(0), width: `${Number((partOf(entry) * 100).toFixed(2))}%` }} />
              {entry.target !== null && <i aria-hidden="true" style={{ insetInlineStart: `${Number((partOf({ ...entry, value: entry.target }) * 100).toFixed(2))}%` }} />}
            </span>
            <span className="draw-meter-value">
              {full(entry)}
              {entry.target !== null && <small>{` ${say(ko, '목표', 'goal')} ${show(entry.target)}`}</small>}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
