import '../play/play.css'

import { useMemo, useState } from 'react'

import { pick, show, text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { josa } from '../play/words'
import { INK, MUTED, textWidth } from '../plot'

import { compareFractions, divisor, type Fraction, lcm, mixedParts, readFractions } from './fraction-read'

const BAR = 30
const ROW = 62
const LEFT = 58
/** More parts than this are thinner than the lines between them. */
const MOST_PARTS = 60
const MOST_WHOLES = 12
const FILL = 'var(--chart-1)'
const REST = 'var(--chart-soft)'

/** A fraction with its line, as it is written by hand. */
function Stacked({ bottom, size = 15, top, x, y }: { bottom: number; size?: number; top: number; x: number; y: number }) {
  const [above, below] = [show(Math.abs(top)), show(bottom)]
  const wide = (Math.max(textWidth(above), textWidth(below)) * size) / 11 + 6

  return bottom === 1 ? (
    <text fill={INK} fontSize={size + 2} fontWeight={600} textAnchor="middle" x={x} y={y + 6}>
      {top < 0 ? `−${above}` : above}
    </text>
  ) : (
    <g fill={INK} fontSize={size} fontWeight={600} textAnchor="middle">
      {top < 0 && (
        <text textAnchor="end" x={x - wide / 2 - 3} y={y + 5}>
          −
        </text>
      )}
      <text x={x} y={y - 5}>
        {above}
      </text>
      <line stroke={INK} strokeWidth={1.5} x1={x - wide / 2} x2={x + wide / 2} y1={y} y2={y} />
      <text x={x} y={y + size + 1}>
        {below}
      </text>
    </g>
  )
}

interface PartsProps {
  /** Parts filled, and parts in one whole. */
  bottom: number
  top: number
  wholes: number
}

/** Bars of one whole each, cut into equal parts. */
function BarParts({ bottom, thick, top, whole, wholes, x, y }: PartsProps & { thick: number; whole: number; x: number; y: number }) {
  return Array.from({ length: wholes }, (_value, index) => {
    const left = x + index * whole
    const wide = whole - (wholes > 1 ? 6 : 0)
    const full = Math.min(bottom, Math.max(0, top - index * bottom)) / bottom

    return (
      <g key={index}>
        <rect fill={REST} height={thick} rx={6} stroke="var(--chart-line)" width={wide} x={left} y={y} />
        {full > 0 && <path d={bar(left, y, wide * full, thick, full === 1)} fill={FILL} />}
        {bottom <= MOST_PARTS &&
          wide / bottom >= 3 &&
          Array.from({ length: bottom - 1 }, (_part, part) => {
            const at = left + (wide * (part + 1)) / bottom

            return <line key={part} stroke={(part + 1) / bottom < full ? 'var(--chart-surface)' : MUTED} strokeOpacity={(part + 1) / bottom < full ? 1 : 0.5} strokeWidth={wide / bottom < 8 ? 1 : 1.5} x1={at} x2={at} y1={y} y2={y + thick} />
          })}
      </g>
    )
  })
}

/** A bar round at the left, and at the right too when it is full. */
const bar = (x: number, y: number, wide: number, high: number, whole: boolean) => {
  const round = Math.min(6, wide)
  const end = whole ? round : 0

  return `M${x + round} ${y}H${x + wide - end}q${end} 0 ${end} ${end}v${high - 2 * end}q0 ${end} ${-end} ${end}H${x + round}q${-round} 0 ${-round} ${-round}v${2 * round - high}q0 ${-round} ${round} ${-round}Z`
}

function CircleParts({ bottom, radius, top, wholes, x, y }: PartsProps & { radius: number; x: number; y: number }) {
  return Array.from({ length: wholes }, (_value, index) => {
    const cx = x + radius + index * (radius * 2 + 10)
    const full = Math.min(bottom, Math.max(0, top - index * bottom)) / bottom
    const at = (part: number) => `${cx + radius * Math.sin(part * 2 * Math.PI)} ${y - radius * Math.cos(part * 2 * Math.PI)}`

    return (
      <g key={index}>
        <circle cx={cx} cy={y} fill={full === 1 ? FILL : REST} r={radius} stroke="var(--chart-line)" />
        {full > 0 && full < 1 && <path d={`M${cx} ${y}L${at(0)}A${radius} ${radius} 0 ${full > 0.5 ? 1 : 0} 1 ${at(full)}Z`} fill={FILL} />}
        {bottom > 1 &&
          bottom <= MOST_PARTS &&
          Array.from({ length: bottom }, (_part, part) => {
            const inside = part / bottom <= full

            return <path d={`M${cx} ${y}L${at(part / bottom)}`} key={part} stroke={inside && full > 0 ? 'var(--chart-surface)' : MUTED} strokeOpacity={inside && full > 0 ? 1 : 0.5} strokeWidth={bottom > 24 ? 1 : 1.5} />
          })}
      </g>
    )
  })
}

const written = ({ bottom, top }: Fraction) => (bottom === 1 ? show(top) : `${top < 0 ? '−' : ''}${show(Math.abs(top))}/${show(bottom)}`)

/** "1/2 = 0.5", but "1/3 ≈ 0.333". */
function decimal(entry: Fraction): [string, string] {
  const value = entry.top / entry.bottom
  const short = Number(value.toFixed(3))

  return [entry.about || (!entry.said && Math.abs(short - value) > 1e-12) ? '≈' : '=', entry.said || show(short)]
}

/** Fractions as bars or circles, one below the other, and what they are over a common denominator. */
export default function FractionBoard({ raw }: DrawProps) {
  const ko = useKo()
  const given = useMemo(() => readFractions(raw), [raw])
  const circles = /circle|pie|원|파이/i.test(text(pick(raw, 'as', 'shape', 'style', 'form', 'view', 'display')))
  const [round, setRound] = useState(circles)
  const [common, setCommon] = useState(false)
  const [sorted, setSorted] = useState(false)
  const shared = lcm(given.map(entry => entry.bottom))
  const apart = given.some(entry => entry.bottom !== given[0]!.bottom)
  // A common denominator in the millions helps nobody.
  const useful = apart && shared <= 100_000
  const rows = sorted ? [...given].sort(compareFractions) : given
  const ordered = [...given].sort(compareFractions)
  const wholes = Math.max(1, ...given.map(entry => Math.ceil(entry.top / entry.bottom)))
  const tooMany = wholes > MOST_WHOLES
  const said = rows.map(entry => ({ entry, top: common ? (entry.top * shared) / entry.bottom : entry.top, bottom: common ? shared : entry.bottom }))

  const picture = (width: number) => {
    const radius = round ? Math.min(34, ((width - LEFT - 70) / Math.max(1, Math.min(wholes, 4)) - 10) / 2) : 0
    const perLine = round ? Math.max(1, Math.floor((width - LEFT - 60) / (radius * 2 + 10))) : 1
    const lines = round && !tooMany ? Math.ceil(wholes / perLine) : 1
    const row = round ? Math.max(ROW, lines * (radius * 2 + 10) + 12) : ROW
    const right = 62

    return (
      <div className="chart-plot">
        <svg aria-label={rows.map(written).join(', ')} height={row * rows.length + 4} role="img" viewBox={`0 0 ${width} ${row * rows.length + 4}`} width={width}>
          {said.map(({ bottom, entry, top }, index) => {
            const middle = row * index + row / 2 + 2
            const value = entry.top / entry.bottom
            const own = entry.said && !common ? `${entry.about ? '≈ ' : ''}${entry.said}` : show(Number(value.toFixed(3)))

            return (
              <g key={index}>
                <Stacked bottom={bottom} top={top} x={LEFT / 2 - 4} y={middle} />
                {entry.top < 0 || tooMany ? (
                  <text fill={MUTED} fontSize={12} x={LEFT} y={middle + 4}>
                    {entry.top < 0 ? say(ko, '0보다 작아서 조각으로 나타낼 수 없어요', 'Below zero: there are no such parts') : say(ko, '너무 커서 조각으로 나타내지 않았어요', 'Too large to show as parts')}
                  </text>
                ) : round ? (
                  Array.from({ length: lines }, (_line, line) => (
                    <CircleParts
                      bottom={bottom}
                      key={line}
                      radius={radius}
                      top={top - line * perLine * bottom}
                      wholes={Math.min(perLine, Math.max(line === 0 ? 1 : 0, Math.ceil(entry.top / entry.bottom) - line * perLine))}
                      x={LEFT}
                      y={middle + (line - (lines - 1) / 2) * (radius * 2 + 10)}
                    />
                  ))
                ) : (
                  <BarParts bottom={bottom} thick={BAR} top={top} whole={(width - LEFT - right) / wholes} wholes={Math.max(1, Math.ceil(entry.top / entry.bottom))} x={LEFT} y={middle - BAR / 2} />
                )}
                <text fill={MUTED} fontSize={12} textAnchor="end" x={width - 2} y={middle + 4}>
                  {own}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    )
  }

  const toggle = (label: string, on: boolean, act: () => void) => (
    <button aria-pressed={on} className="draw-try-choice" onClick={act} type="button">
      {label}
    </button>
  )
  const chain = ordered.map((entry, index) => `${index === 0 ? '' : compareFractions(ordered[index - 1]!, entry) === 0 ? ' = ' : ' < '}${written(entry)}`).join('')
  const mixed = given.length <= 6 ? given.flatMap(entry => (mixedParts(entry) ? [`${written(entry)} = ${mixedParts(entry)![0]}${say(ko, '과 ', ' ')}${mixedParts(entry)![1]}/${entry.bottom}`] : [])) : []
  const reduced = given.flatMap(entry => {
    const shorter = divisor(entry.top, entry.bottom)

    return shorter > 1 && !entry.said ? [`${written(entry)} = ${written({ ...entry, bottom: entry.bottom / shorter, top: entry.top / shorter })}`] : []
  })

  return (
    <DrawFrame
      controls={
        <div className="draw-try-choices">
          {useful && toggle(say(ko, `분모를 ${josa(show(shared), '으로/로')} 같게`, `Over ${show(shared)}`), common, () => setCommon(!common))}
          {given.length > 1 && toggle(say(ko, '작은 것부터', 'Smallest first'), sorted, () => setSorted(!sorted))}
          {toggle(say(ko, '원으로 보기', 'As circles'), round, () => setRound(!round))}
        </div>
      }
      note={text(pick(raw, 'note', 'text'))}
      onReset={(common || sorted || round !== circles) && (() => (setCommon(false), setSorted(false), setRound(circles)))}
      summary={
        <>
          {given.length > 1 && (
            <span>
              {say(ko, '크기 순서', 'In order')} <b>{chain}</b>
            </span>
          )}
          {given.length > 1 && useful && (
            <span>
              {say(ko, '공통분모', 'Common denominator')} <b>{show(shared)}</b> · {given.map(entry => written({ ...entry, bottom: shared, top: (entry.top * shared) / entry.bottom })).join(', ')}
            </span>
          )}
          {[...reduced, ...mixed].map(entry => (
            <span key={entry}>{entry}</span>
          ))}
          {given.length === 1 && reduced.length + mixed.length === 0 && (
            <span>
              {written(given[0]!)} {decimal(given[0]!)[0]} <b>{decimal(given[0]!)[1]}</b>
            </span>
          )}
        </>
      }
      table={() => ({
        head: [say(ko, '분수', 'Fraction'), say(ko, '소수', 'Decimal'), ...(useful ? [say(ko, '통분', 'Common')] : [])],
        rows: given.map(entry => [written(entry), String(Number((entry.top / entry.bottom).toFixed(6))), ...(useful ? [written({ ...entry, bottom: shared, top: (entry.top * shared) / entry.bottom })] : [])])
      })}
      title={text(raw.title) || (given.length > 1 ? say(ko, '분수의 크기', 'Comparing fractions') : say(ko, '분수', 'Fraction'))}
    >
      {picture}
    </DrawFrame>
  )
}
