import './board.css'

import { useId, useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { INK, MUTED, seriesColor } from '../plot'

import { boxIn, type Circle, circlesFor, heartOf, readVenn, type Venn as Sets } from './read-regions'
import { BODY, cut, LINE, measure, SMALL, tidyText, wrap } from './words'

/** What things have in common, and what they do not. */
export default function Venn({ raw }: DrawProps) {
  const ko = useKo()
  const sets = useMemo(() => readVenn(raw), [raw])
  const order = (sets.names.length === 2 ? [1, 3, 2] : [1, 2, 4, 3, 5, 6, 7]).filter(part => sets.parts[part])
  const [at, setAt] = useState<null | number>(null)

  return (
    <DrawFrame
      note={tidyText(raw.note)}
      table={() => ({ head: [say(ko, '부분', 'Part'), say(ko, '내용', 'Items')], rows: order.map(part => [partName(sets.names, part, ko), sets.parts[part]!.join(', ')]) })}
      title={tidyText(raw.title)}
    >
      {width => <Picture at={at} ko={ko} order={order} setAt={setAt} sets={sets} width={width} />}
    </DrawFrame>
  )
}

/** "포유류만", "포유류와 바다 동물 모두". */
export function partName(names: readonly string[], part: number, ko: boolean): string {
  const within = names.filter((_name, at) => part & (1 << at))

  if (within.length === 1) {
    return ko ? `${within[0]}만` : `Only ${within[0]}`
  }

  return within.length === names.length ? (ko ? (names.length === 2 ? '둘 다' : '셋 모두') : names.length === 2 ? 'Both' : 'All three') : within.join(' + ')
}

interface Row {
  size: number
  text: string
  y: number
}

/** The items of a part as rows that fit in it: a line each, else wrapped with air between items, else run together; null when nothing does. */
function fill(circles: readonly Circle[], part: number, items: readonly string[]): { rows: Row[]; x: number } | null {
  const heart = heartOf(circles, part)

  const tries = [
    { size: BODY, widths: [400] },
    { size: SMALL, widths: [400] },
    { size: BODY, widths: [150, 120, 96, 76] },
    { size: SMALL, widths: [130, 100, 76, 60] },
    { size: SMALL, together: true, widths: [150, 120, 96, 76] }
  ]

  for (const { size, together, widths } of tries) {
    for (const width of widths) {
      const blocks = (together ? [items.join(', ')] : items).map(item => wrap(item, width, { most: 9, size }))
      const said = blocks.flatMap(block => block.lines)
      const spaced = !together && said.length > items.length
      const whole = said.join(' ') === (together ? items.join(', ') : items.join(' ')).replace(/\s+/g, ' ')

      if (said.length > 10 || !whole) {
        continue
      }

      const step = size * LINE
      let y = 0

      const rows = blocks.flatMap((block, at) => {
        y += at > 0 && spaced ? 6 : 0

        return block.lines.map(text => {
          y += step

          return { size, text, y: y - step / 2 }
        })
      })

      for (const lift of [0, -0.12, 0.12, -0.24, 0.24]) {
        const top = heart.y + lift * circles[0]!.r - y / 2

        if (rows.every(row => boxIn(circles, part, heart.x, top + row.y, measure(row.text, size), step))) {
          return { rows: rows.map(row => ({ ...row, y: top + row.y + size * 0.36 })), x: heart.x }
        }
      }
    }
  }

  return null
}

function Picture({ at, ko, order, setAt, sets, width }: { at: null | number; ko: boolean; order: number[]; setAt: (part: null | number) => void; sets: Sets; width: number }) {
  const id = useId()
  const { names, parts } = sets
  const { circles, height } = useMemo(() => circlesFor(names.length, width), [names.length, width])
  const placed = useMemo(() => new Map(order.map(part => [part, fill(circles, part, parts[part]!)])), [circles, order, parts])
  const below = order.filter(part => !placed.get(part))
  const shape = (circle: Circle) => `M${circle.x - circle.r} ${circle.y}a${circle.r} ${circle.r} 0 1 0 ${circle.r * 2} 0a${circle.r} ${circle.r} 0 1 0 ${-circle.r * 2} 0Z`
  const page = `M-10 -10H${width + 10}V${height + 10}H-10Z`

  const partAt = (x: number, y: number) => circles.reduce((bits, circle, index) => ((circle.x - x) ** 2 + (circle.y - y) ** 2 <= circle.r ** 2 ? bits | (1 << index) : bits), 0)

  // A name stands over its own side of the picture; the third one under its circle.
  const nameAt = (index: number) => {
    const circle = circles[index]!

    return index === 2 ? { x: circle.x, y: circle.y + circle.r + 18 } : { x: circle.x + (index === 0 ? -1 : 1) * circle.r * 0.36, y: names.length === 2 ? 14 : 12 }
  }

  return (
    <>
      <svg
        aria-label={order.map(part => `${partName(names, part, ko)}: ${parts[part]!.join(', ')}`).join('. ')}
        height={height}
        onPointerLeave={() => setAt(null)}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect()
          const scale = box.width / width || 1
          setAt(partAt((event.clientX - box.left) / scale, (event.clientY - box.top) / scale) || null)
        }}
        role="img"
        style={{ display: 'block', margin: '0 auto' }}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
      >
        <defs>
          {circles.map((circle, index) => (
            <g key={index}>
              <clipPath id={`${id}in${index}`}>
                <path d={shape(circle)} />
              </clipPath>
              <clipPath id={`${id}out${index}`}>
                <path clipRule="evenodd" d={page + shape(circle)} />
              </clipPath>
            </g>
          ))}
        </defs>
        {circles.map((circle, index) => (
          <circle cx={circle.x} cy={circle.y} fill={seriesColor(index)} fillOpacity="0.13" key={index} r={circle.r} />
        ))}
        {at !== null && circles.reduce((inner, _circle, index) => <g clipPath={`url(#${id}${at & (1 << index) ? 'in' : 'out'}${index})`}>{inner}</g>, <rect fill={INK} fillOpacity="0.1" height={height} width={width} />)}
        {circles.map((circle, index) => (
          <circle cx={circle.x} cy={circle.y} fill="none" key={index} r={circle.r} stroke={seriesColor(index)} strokeWidth="2" />
        ))}
        {names.map((name, index) => {
          const spot = nameAt(index)
          const room = index === 2 ? width : Math.min(circles[index]!.r * 1.5, width / 2 - 4)

          return (
            <text fill={INK} fontSize={BODY} fontWeight="600" key={index} textAnchor="middle" x={Math.min(width - measure(cut(name, room, BODY, 600), BODY, 600) / 2, Math.max(measure(cut(name, room, BODY, 600), BODY, 600) / 2, spot.x))} y={spot.y}>
              {cut(name, room, BODY, 600)}
            </text>
          )
        })}
        {order.map(part => {
          const text = placed.get(part)

          if (text) {
            return (
              <g key={part}>
                {text.rows.map((row, index) => (
                  <text fill={INK} fontSize={row.size} key={index} textAnchor="middle" x={text.x} y={row.y}>
                    {row.text}
                  </text>
                ))}
              </g>
            )
          }

          const heart = heartOf(circles, part)

          return (
            <text fill={INK} fontSize="22" fontWeight="600" key={part} textAnchor="middle" x={heart.x} y={heart.y + 8}>
              {parts[part]!.length}
            </text>
          )
        })}
        {order.length === 0 && (
          <text fill={MUTED} fontSize={SMALL} textAnchor="middle" x={width / 2} y={height / 2}>
            {say(ko, '들어 있는 것이 없습니다', 'Nothing in it')}
          </text>
        )}
      </svg>
      {below.length > 0 && (
        <dl className="draw-parts">
          {below.map(part => (
            <div className={cn(at === part && 'draw-now')} key={part} onPointerEnter={() => setAt(part)} onPointerLeave={() => setAt(null)}>
              <dt>
                {partName(names, part, ko)} <span className="draw-count">{parts[part]!.length}</span>
              </dt>
              <dd>{parts[part]!.join(', ')}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}
