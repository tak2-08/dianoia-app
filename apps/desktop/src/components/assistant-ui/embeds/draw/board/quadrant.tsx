import { useMemo, useState } from 'react'

import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { INK, MUTED, PlotFrame, stepKeys } from '../plot'

import { Lines } from './parts'
import { type AxisWords, placeTags, type Quadrant as Plan, readQuadrant } from './read-regions'
import { cut, measure, SMALL, tidyText, wrap } from './words'

/** Things placed by two qualities, or sorted into four fields. */
export default function Quadrant({ raw }: DrawProps) {
  const ko = useKo()
  const plan = useMemo(() => readQuadrant(raw, ko), [ko, raw])
  const { fields, items, lists, x, y } = plan

  return (
    <DrawFrame
      note={tidyText(raw.note)}
      table={lists ? undefined : () => ({ head: [say(ko, '이름', 'Name'), x.title || `${x.low} → ${x.high}`, y.title || `${y.low} → ${y.high}`], rows: items.map(item => [item.name, ...item.given]) })}
      title={tidyText(raw.title)}
    >
      {width =>
        lists ? (
          <div className="draw-fields" data-two={width >= 420 || undefined}>
            {lists.map((entries, at) => (
              <section key={at}>
                <h5>{fields[at] || at + 1}</h5>
                <ul>
                  {entries.map((entry, index) => (
                    <li key={index}>{entry}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <Field ko={ko} plan={plan} width={width} />
        )
      }
    </DrawFrame>
  )
}

const DOT = 6
const SIDE = 22
const FOOT = 24

function Field({ ko, plan, width }: { ko: boolean; plan: Plan; width: number }) {
  const [at, setAt] = useState<null | number>(null)
  const { fields, items } = plan
  const height = Math.round(Math.min(width * 0.86, Math.max(300, Math.min(440, width * 0.62))))
  const box = { bottom: height - FOOT, left: SIDE, right: width, top: 0 }
  const place = { x: (value: number) => box.left + 14 + value * (box.right - box.left - 28), y: (value: number) => box.bottom - 14 - value * (box.bottom - box.top - 28) }
  const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }
  const dots = apart(items.map(item => ({ rough: item.rough, x: place.x(item.x), y: place.y(item.y) })))

  const corners = [0, 1, 2, 3].map(index => fieldName(fields[index] ?? '', index, box, middle, dots))

  const named = corners.filter(corner => corner.name).map(corner => ({ height: 18, width: corner.width + 6, x: corner.right ? corner.x - corner.width / 2 : corner.x + corner.width / 2, y: corner.y - 4 }))
  const names = items.map(item => wrap(item.name, Math.min(150, width * 0.3), { most: 2, size: SMALL }))
  const sizes = names.map(name => ({ height: name.height, width: name.width }))
  const tags = placeTags(dots, sizes, { bottom: box.bottom - 4, left: box.left + 4, right: box.right - 4, top: box.top + 4 }, DOT, named)
  const unnamed = tags.flatMap((tag, index) => (tag ? [] : [index]))
  const lean = (axis: AxisWords, value: number) => (value > 0.55 ? axis.high : value < 0.45 ? axis.low : say(ko, '가운데', 'In the middle'))
  const focus = at === null ? null : items[at]!

  return (
    <>
      <PlotFrame
        height={height}
        label={items.map(item => `${item.name}: ${lean(plan.x, item.x)}, ${lean(plan.y, item.y)}`).join('. ')}
        onKey={stepKeys(items.length, at, setAt)}
        onLeave={() => setAt(null)}
        onMove={(x, y) => {
          const near = dots.map((dot, index) => ({ away: Math.hypot(dot.x - x, dot.y - y), index })).sort((a, b) => a.away - b.away)[0]
          setAt(near && near.away < 24 ? near.index : null)
        }}
        tip={
          focus && {
            gap: DOT + 8,
            rows: focus.about ? [{ name: focus.about, value: '' }] : [plan.x, plan.y].map((axis, index) => ({ name: axis.title || lean(axis, index ? focus.y : focus.x), value: axis.title ? lean(axis, index ? focus.y : focus.x) : '' })),
            title: focus.name,
            x: dots[at!]!.x,
            y: dots[at!]!.y
          }
        }
        width={width}
      >
        {[0, 1, 2, 3].map(index => (
          <rect
            fill="var(--chart-soft)"
            height={(box.bottom - box.top) / 2 - 1.5}
            key={index}
            rx="10"
            width={(box.right - box.left) / 2 - 1.5}
            x={index % 2 ? middle.x + 1.5 : box.left}
            y={index < 2 ? box.top : middle.y + 1.5}
          />
        ))}
        {corners.map(
          (corner, index) =>
            corner.name && (
              <text fill={MUTED} fontSize={SMALL} fontWeight="600" key={index} textAnchor={corner.right ? 'end' : 'start'} x={corner.x} y={corner.y}>
                {corner.name}
              </text>
            )
        )}
        <AxisLine axis={plan.x} from={box.left} to={box.right} y={height - 5} />
        <g transform={`translate(12 ${box.bottom}) rotate(-90)`}>
          <AxisLine axis={plan.y} from={0} to={box.bottom - box.top} y={0} />
        </g>
        {items.map((_item, index) => {
          const dot = dots[index]!
          const tag = tags[index]
          const dimmed = at !== null && at !== index

          return (
            <g key={index} opacity={dimmed ? 0.4 : 1}>
              <circle cx={dot.x} cy={dot.y} fill="var(--chart-1)" r={tag ? DOT : 9} stroke="var(--chart-surface)" strokeWidth="2" />
              {tag ? (
                <Lines anchor={tag.anchor} block={names[index]!} x={tag.anchor === 'start' ? tag.x - tag.width / 2 : tag.anchor === 'end' ? tag.x + tag.width / 2 : tag.x} y={tag.y} />
              ) : (
                <text fill="#1d1d1f" fontSize="10" fontWeight="700" textAnchor="middle" x={dot.x} y={dot.y + 3.5}>
                  {unnamed.indexOf(index) + 1}
                </text>
              )}
            </g>
          )
        })}
      </PlotFrame>
      {unnamed.length > 0 && (
        <ol className="draw-numbered">
          {unnamed.map((index, order) => (
            <li key={index} onPointerEnter={() => setAt(index)} onPointerLeave={() => setAt(null)}>
              <b>{order + 1}</b> {items[index]!.name}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}

interface FieldName {
  name: string
  right: boolean
  width: number
  x: number
  y: number
}

/** The name of a field sits in its outer corner; when a dot is there already, in the next corner of the field that is free. */
export function fieldName(given: string, index: number, box: { bottom: number; left: number; right: number; top: number }, middle: { x: number; y: number }, dots: readonly { x: number; y: number }[]): FieldName {
  const onRight = index % 2 === 1
  const name = cut(given, (box.right - box.left) / 2 - 24, SMALL, 600)
  const width = measure(name, SMALL, 600)
  const rows = index < 2 ? [box.top + 20, middle.y - 12] : [box.bottom - 12, middle.y + 20]
  const outer = { right: onRight, x: onRight ? box.right - 12 : box.left + 12 }
  const inner = { right: !onRight, x: onRight ? middle.x + 12 : middle.x - 12 }
  const spots = [outer, inner].flatMap(side => rows.map(y => ({ ...side, name, width, y })))

  // How many dots, at their larger numbered size, touch the words.
  const covered = (spot: FieldName) => dots.filter(dot => Math.abs(dot.x - (spot.right ? spot.x - width / 2 : spot.x + width / 2)) < width / 2 + 13 && Math.abs(dot.y - (spot.y - 4)) < 7 + 13).length
  const fewest = Math.min(...spots.map(covered))

  return spots.find(spot => covered(spot) === fewest)!
}

/** Things placed by the same words stand under each other instead of on top of each other. */
function apart(spots: { rough: boolean; x: number; y: number }[]): { x: number; y: number }[] {
  return spots.map((spot, at) => {
    const same = spots.flatMap((other, index) => (spot.rough && other.rough && Math.hypot(other.x - spot.x, other.y - spot.y) < 4 ? [index] : []))

    return { x: spot.x, y: spot.y + (same.length > 1 ? (same.indexOf(at) - (same.length - 1) / 2) * Math.min(24, 130 / same.length) : 0) }
  })
}

/** An axis named at both ends, with an arrow between them. */
function AxisLine({ axis, from, to, y }: { axis: AxisWords; from: number; to: number; y: number }) {
  const room = (to - from) / 2 - 30
  const low = cut(axis.low, room, SMALL)
  const high = cut(axis.high, room, SMALL)
  const start = from + measure(low, SMALL) + 10
  const end = to - measure(high, SMALL) - 10
  const title = axis.title ? cut(axis.title, end - start - 50, SMALL, 600) : ''
  const half = measure(title, SMALL, 600) / 2 + 8
  const middle = (from + to) / 2

  return (
    <>
      <text fill={MUTED} fontSize={SMALL} x={from} y={y}>
        {low}
      </text>
      <text fill={MUTED} fontSize={SMALL} textAnchor="end" x={to} y={y}>
        {high}
      </text>
      <path d={title ? `M${start} ${y - 4}H${middle - half}M${middle + half} ${y - 4}H${end}` : `M${start} ${y - 4}H${end}`} fill="none" stroke="var(--chart-grid)" />
      <path d={`M${end - 4} ${y - 7}l4 3-4 3`} fill="none" stroke={MUTED} strokeLinecap="round" strokeLinejoin="round" />
      {title && (
        <text fill={INK} fontSize={SMALL} fontWeight="600" textAnchor="middle" x={middle} y={y}>
          {title}
        </text>
      )}
    </>
  )
}
