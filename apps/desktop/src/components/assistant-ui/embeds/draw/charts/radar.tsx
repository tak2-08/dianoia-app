import { useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { list, pick, type Raw } from '../fields'
import { DrawFrame } from '../frame'
import type { DrawProps } from '../index'
import { clip, FONT, GRID, INK, MUTED, PlotFrame, seriesColor, stepKeys, textWidth, type Tip } from '../plot'

import Bars from './bars'
import { Lines, measure, plain, SeriesLegend, tickText, useHidden, wrapText } from './parts'
import { type Group, heading, readGroups, signed } from './read'

const MAX_AXES = 24
const LINE = 14

export interface RadarSpec {
  axes: { max: number; min: number; name: string }[]
  /** Every axis on the same scale, so the rings can carry its numbers. */
  even: boolean
  groups: Group[]
  note: string
  /** Where the rings are, from 0 at the middle to 1. */
  rings: { at: number; label: string }[]
  title: string
  unit: string
}

export function readRadar(raw: Raw): RadarSpec {
  const { groups, names } = readGroups(raw)
  const shown = groups.filter(entry => entry.data.some(value => value !== null))
  const size = Math.min(MAX_AXES, Math.max(names.length, ...shown.map(entry => entry.data.length)))

  if (shown.length > 6) {
    throw new Error('A radar shows up to 6 series; use type "bar" or "table" for more')
  }

  if (shown.length === 0 || size === 0) {
    throw new Error('A radar needs names and numbers: {"type":"radar","x":["힘","속도","방어"],"series":[{"name":"A","data":[9,5,8]}],"max":10}')
  }

  const values = shown.flatMap(entry => entry.data.slice(0, size).filter(value => value !== null))
  const given = Array.isArray(raw.max) ? raw.max.map(signed) : (Array.isArray(raw.indicator) ? raw.indicator : list(raw.indicators)).map(entry => signed(pick(entry as Raw, 'max') ?? null))
  const own = given.length === size && given.every(entry => entry !== null) && new Set(given).size > 1 ? (given as number[]) : null
  const least = Math.min(...values)
  const top = signed(raw.max) ?? (given.length > 0 && given[0] !== null ? given[0]! : null)
  const bottom = signed(raw.min) ?? 0
  const low = Math.min(bottom, least)
  const high = Math.max(top ?? -Infinity, ...values, low + (values.every(value => value === low) ? 1 : 0))
  const ticks = niceTicks(low, high, 4)
  // A given top is the outer ring, wherever the round numbers fall.
  const inner = low < bottom ? ticks[0]! : low
  const outer = top !== null && top >= high ? top : ticks.at(-1)!
  const marks = [...ticks.filter(tick => tick > inner && tick < outer - (outer - inner) * 0.08), outer]

  return {
    ...heading(raw),
    axes: Array.from({ length: size }, (_value, index) => ({
      max: own ? Math.max(own[index]!, ...shown.map(entry => entry.data[index] ?? -Infinity)) : outer,
      min: own ? Math.min(0, ...shown.map(entry => entry.data[index] ?? 0)) : inner,
      name: names[index] || String(index + 1)
    })),
    even: !own,
    groups: shown,
    rings: own ? [0.25, 0.5, 0.75, 1].map(at => ({ at, label: `${at * 100}%` })) : marks.map(mark => ({ at: (mark - inner) / (outer - inner), label: tickText(mark) }))
  }
}

/** Several qualities of a few things at once, each on its own spoke. */
export default function Radar({ raw, type }: DrawProps) {
  const spec = useMemo(() => readRadar(raw), [raw])
  const { hidden, toggle } = useHidden(spec.groups.length)

  // Two spokes enclose nothing; the same numbers are clearer as bars.
  if (spec.axes.length < 3) {
    return <Bars raw={{ ...raw, series: spec.groups.map(entry => ({ data: entry.data, name: entry.name })), type: 'bar', x: spec.axes.map(axis => axis.name) }} type="bar" />
  }

  return (
    <DrawFrame
      legend={spec.groups.length > 1 && <SeriesLegend hidden={hidden} names={spec.groups.map(entry => entry.name)} toggle={toggle} />}
      note={spec.note}
      table={() => ({
        head: ['', ...spec.groups.map(entry => entry.name || spec.unit)],
        rows: spec.axes.map((axis, at) => [axis.name, ...spec.groups.map(entry => plain(entry.data[at]))])
      })}
      title={spec.title}
    >
      {width => <Web hidden={hidden} label={spec.title || type} spec={spec} width={width} />}
    </DrawFrame>
  )
}

function Web({ hidden, label, spec, width }: { hidden: ReadonlySet<number>; label: string; spec: RadarSpec; width: number }) {
  const [at, setAt] = useState<null | number>(null)
  const { axes } = spec
  const shown = spec.groups.map((entry, index) => ({ entry, index })).filter(({ index }) => !hidden.has(index))
  const only = shown.length === 1 ? shown[0]!.entry : null
  const turn = (index: number) => (index / axes.length) * Math.PI * 2 - Math.PI / 2
  const [cos, sin] = [(index: number) => Math.cos(turn(index)), (index: number) => Math.sin(turn(index))]
  const room = Math.min(150, width * 0.27)
  const names = axes.map(axis => wrapText(axis.name, room, axes.length > 12 ? 1 : 2))
  const wide = names.map(lines => Math.max(...lines.map(textWidth)))
  // As large as the longest side label allows.
  const radius = Math.max(56, Math.min(width > 900 ? 170 : 140, ...axes.map((_axis, index) => (Math.abs(cos(index)) < 0.2 ? Infinity : (width / 2 - wide[index]! - 14) / Math.abs(cos(index))))))
  const tall = (names.some(lines => lines.length > 1) ? 2 : 1) + (only ? 1 : 0)
  const margin = tall * LINE + 14
  const cx = width / 2
  const cy = margin + radius * Math.max(...axes.map((_axis, index) => -sin(index)))
  const height = cy + radius * Math.max(...axes.map((_axis, index) => sin(index))) + margin
  const place = (index: number, part: number): [number, number] => [cx + cos(index) * radius * part, cy + sin(index) * radius * part]
  const part = (index: number, value: number) => (value - axes[index]!.min) / (axes[index]!.max - axes[index]!.min || 1)
  const ring = (size: number) => `M${axes.map((_axis, index) => place(index, size).join(' ')).join('L')}Z`

  // The numbers of the rings stand on the emptier side of the first spoke; one that still meets a line gives way.
  const sides = shown.flatMap(({ entry }) => {
    const [first, next, previous] = [entry.data[0], entry.data[1], entry.data.length === axes.length ? entry.data.at(-1) : null]

    return first === null || first === undefined
      ? []
      : [
          [-1, previous, axes.length - 1] as const,
          [1, next, 1] as const
        ].flatMap(([side, value, spoke]) => (value === null || value === undefined ? [] : [{ from: place(0, part(0, first)), side, to: place(spoke, part(spoke, value)) }]))
  })

  const numbered = spec.rings.map(({ at: size, label: mark }) => {
    const y = cy - radius * size + (size > 0.99 ? 8 : 0)
    const wideMark = textWidth(mark)

    const room = (side: -1 | 1) =>
      Math.min(
        ...sides.filter(entry => entry.side === side).map(({ from, to }) => {
          const x = cx + side * (6 + wideMark / 2)
          const [dx, dy] = [to[0] - from[0], to[1] - from[1]]
          const along = Math.min(1, Math.max(0, ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy || 1)))

          return Math.hypot(x - from[0] - along * dx, y - from[1] - along * dy) - wideMark / 2
        }),
        ...shown.map(({ entry }) => (entry.data[0] === null || entry.data[0] === undefined ? Infinity : Math.abs(place(0, part(0, entry.data[0]))[1] - y) - 6)),
        Infinity
      )

    const side = room(-1) >= Math.min(4, room(1)) ? -1 : 1

    return { label: size > 0.99 || room(side) > 1 ? mark : '', side, size, y: y + 4 }
  })

  const tip: null | Tip =
    at === null
      ? null
      : {
          rows: shown.map(({ entry, index }) => {
            const value = entry.data[at]

            return { color: seriesColor(index), name: entry.name, value: value === null || value === undefined ? '–' : `${measure(value, spec.unit)}${spec.even ? '' : ` / ${tickText(axes[at]!.max)}`}` }
          }),
          title: axes[at]!.name,
          x: place(at, 1)[0],
          y: place(at, 1)[1]
        }

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={stepKeys(axes.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(x, y) => {
        const angle = (Math.atan2(y - cy, x - cx) + Math.PI * 2.5) % (Math.PI * 2)
        setAt(Math.hypot(x - cx, y - cy) > radius + 60 ? null : Math.round((angle / (Math.PI * 2)) * axes.length) % axes.length)
      }}
      tip={tip}
      width={width}
    >
      {spec.rings.map(({ at: size }) => (
        <path d={ring(size)} fill="none" key={size} stroke={GRID} />
      ))}
      {axes.map((_axis, index) => {
        const [x, y] = place(index, 1)

        return <line key={index} stroke={at === index ? MUTED : GRID} x1={cx} x2={x} y1={cy} y2={y} />
      })}
      {shown.map(({ entry, index }) => {
        const points = axes.map((_axis, spoke) => {
          const value = entry.data[spoke]

          return value === null || value === undefined ? null : place(spoke, part(spoke, value))
        })
        const whole = points.every(point => point !== null)

        return (
          <g key={index}>
            {whole && <path d={`M${points.map(point => point!.join(' ')).join('L')}Z`} fill={seriesColor(index)} fillOpacity={shown.length > 3 ? 0.06 : 0.14} />}
            {/* A missing value leaves its two edges out. */}
            {points.map((from, spoke) => {
              const to = points[(spoke + 1) % points.length]

              return from && to ? <line key={spoke} stroke={seriesColor(index)} strokeLinecap="round" strokeWidth={2} x1={from[0]} x2={to[0]} y1={from[1]} y2={to[1]} /> : null
            })}
            {points.map((point, spoke) => point && <circle cx={point[0]} cy={point[1]} fill={seriesColor(index)} key={spoke} r={at === spoke ? 5.5 : 4} stroke="var(--chart-surface)" strokeWidth={2} />)}
          </g>
        )
      })}
      {numbered.map(({ label: mark, side, size, y }) => (
        <text fill={INK} fontSize={FONT - 1} key={size} paintOrder="stroke" stroke="var(--chart-surface)" strokeLinejoin="round" strokeWidth={3} textAnchor={side < 0 ? 'end' : 'start'} x={cx + side * 6} y={y}>
          {mark}
        </text>
      ))}
      {names.map((lines, index) => {
        const [x, y] = place(index, 1)
        const side = Math.abs(cos(index)) < 0.2 ? 'middle' : cos(index) > 0 ? 'start' : 'end'
        const value = only?.data[index]
        const all = lines.length + (only ? 1 : 0)
        // Above the top spoke, below the bottom one, level with the rest.
        const middle = y + sin(index) * (12 + ((all - 1) * LINE) / 2)
        const start = middle - ((all - 1) * LINE) / 2
        const beside = x + cos(index) * 12

        return (
          <g key={index}>
            <Lines anchor={side} ink={at === index} lines={lines} x={beside} y={start + ((lines.length - 1) * LINE) / 2} />
            {only && <Lines anchor={side} bold ink lines={[value === null || value === undefined ? '–' : clip(measure(value, spec.unit), room)]} x={beside} y={start + lines.length * LINE} />}
          </g>
        )
      })}
    </PlotFrame>
  )
}
