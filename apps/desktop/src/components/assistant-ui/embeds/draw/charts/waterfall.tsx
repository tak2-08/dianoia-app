import { useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { isRaw, pick, type Raw, text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { FONT, formatTick, GRID, INK, Label, MUTED, PAD, PlotFrame, stepKeys, textWidth } from '../plot'

import { Lines, measure, plain, tickText, wrapText } from './parts'
import { heading, readGroups, readRows } from './read'

export interface FallStep {
  /** null where a number is missing. */
  change: null | number
  from: number
  name: string
  to: number
  total: boolean
}

const TOTAL = /^(?:최종|총)|(?:합계|총계|총액|소계|누계|순이익|순익|이익|잔액|잔고|결과|기말|최종|남은 ?돈)$|\b(?:total|sum|net|end|ending|final|balance|result|profit|subtotal)\b/i

/** Sums as people write them, without the dust of binary fractions. */
const neat = (value: number) => Number(value.toPrecision(12))

export function readWaterfall(raw: Raw, totalName: string): FallStep[] {
  const rows = readRows(raw)
  const entries = [raw.items, raw.data, raw.steps, raw.series].find(entry => Array.isArray(entry) && entry.some(isRaw)) as undefined | unknown[]

  if (!rows.some(row => row.value !== null)) {
    throw new Error('A waterfall needs a name and a change for each step: {"type":"waterfall","x":["매출","원가","인건비"],"data":[100,-40,-25]}')
  }

  let sum = 0
  const steps: FallStep[] = []

  rows.forEach((row, index) => {
    const entry = entries?.length === rows.length ? entries[index] : undefined
    const flagged = isRaw(entry) && (entry.total === true || entry.issum === true || entry.istotal === true || entry.subtotal === true || /total|sum/i.test(text(pick(entry, 'measure', 'role'))))
    const worded = typeof row.given === 'string' && /^(?:=|total|sum|합계|소계|총계)$/i.test(row.given.trim())
    const same = row.value !== null && Math.abs(row.value - sum) <= 1e-9 * Math.max(1, Math.abs(sum))
    // The sum so far, written out by the model, is a total and not one more change.
    const total = index > 0 && (flagged || worded || (row.value === null && TOTAL.test(row.name)) || (same && TOTAL.test(row.name)) || (same && row.value !== 0 && index > 1 && index === rows.length - 1))

    if (total) {
      steps.push({ change: sum, from: 0, name: row.name, to: sum, total: true })
    } else {
      const to = neat(sum + (row.value ?? 0))
      steps.push({ change: row.value, from: sum, name: row.name, to, total: false })
      sum = to
    }
  })

  return steps.at(-1)!.total ? steps : [...steps, { change: sum, from: 0, name: text(pick(raw, 'totallabel', 'total', 'sumlabel')).replace(/^[-\d.,✓✗]+$/, '') || totalName, to: sum, total: true }]
}

const color = (step: FallStep) => (step.total ? 'var(--chart-muted)' : (step.change ?? 0) >= 0 ? 'var(--chart-2)' : 'var(--chart-1)')

export default function Waterfall({ raw, type }: DrawProps) {
  const ko = useKo()
  const words = useMemo(() => heading(raw), [raw])
  const steps = useMemo(() => readWaterfall(raw, say(ko, '합계', 'Total')), [ko, raw])
  const several = readGroups(raw).groups.filter(entry => entry.data.length > 1).length > 1

  const kinds: [string, string][] = [
    ['var(--chart-2)', say(ko, '늘어남', 'Increase')],
    ['var(--chart-1)', say(ko, '줄어듦', 'Decrease')],
    ['var(--chart-muted)', say(ko, '합계', 'Total')]
  ]

  return (
    <DrawFrame
      legend={
        <div className="chart-legend draw-key">
          {kinds.map(([fill, name]) => (
            <span key={name}>
              <span className="chart-swatch" style={{ background: fill }} />
              {name}
            </span>
          ))}
        </div>
      }
      note={words.note || (several ? say(ko, '첫 번째 자료만 그렸어요.', 'Only the first series is drawn.') : '')}
      table={() => ({
        head: ['', say(ko, '변화', 'Change'), say(ko, '누적', 'Running total')],
        rows: steps.map(step => [step.name, step.total ? '' : plain(step.change), plain(step.to)])
      })}
      title={words.title}
    >
      {width => <Steps ko={ko} label={words.title || type} steps={steps} unit={words.unit} width={width} />}
    </DrawFrame>
  )
}

const sign = (step: FallStep, unit: string) => (step.change === null ? '–' : `${!step.total && step.change > 0 ? '+' : ''}${measure(step.change, unit)}`.replace(/^-/, '−'))

function Steps({ ko, label, steps, unit, width }: { ko: boolean; label: string; steps: FallStep[]; unit: string; width: number }) {
  const [at, setAt] = useState<null | number>(null)
  const ends = steps.flatMap(step => [step.from, step.to])
  const [low, high] = [Math.min(0, ...ends), Math.max(0, ...ends)]
  const ticks = niceTicks(low, high === low ? low + 1 : high)
  const [first, last] = [ticks[0]!, ticks.at(-1)!]
  const gutter = Math.max(...ticks.map(tick => textWidth(tickText(tick)))) + PAD * 1.5
  const band = (width - gutter - PAD) / steps.length
  const said = steps.map(step => sign(step, unit))
  const short = steps.map(step => (step.change === null ? '–' : `${!step.total && step.change > 0 ? '+' : ''}${formatTick(step.change)}`.replace(/^-/, '−')))
  const widest = (entries: string[]) => Math.max(...entries.map(entry => textWidth(entry) * 1.08))
  const stands = band >= 46 && widest(short) <= band - 4 && steps.every(step => textWidth(step.name) <= (band - 8) * 3 - 12)
  const step = at === null ? undefined : steps[at]

  const tip = (x: number, y: number, gap: number) =>
    step
      ? {
          gap,
          rows: [...(step.total ? [] : [{ color: color(step), name: say(ko, '변화', 'Change'), value: said[at!]! }]), { name: say(ko, '누적', 'Running total'), value: measure(step.to, unit).replace(/^-/, '−') }],
          title: step.name,
          x,
          y
        }
      : null

  if (!stands) {
    // Many steps or long names: the same picture lying down.
    const row = 32
    const names = steps.map(entry => wrapText(entry.name, Math.min(190, width * 0.3)))
    const left = Math.max(...names.flat().map(textWidth)) + PAD * 1.5
    const values = widest(said) > width * 0.24 ? short : said
    const right = width - widest(values) - PAD * 1.5
    const x = (value: number) => left + ((value - low) / (high - low || 1)) * (right - left)
    const y = (index: number) => PAD + row * index

    return (
      <PlotFrame
        height={PAD * 2 + row * steps.length}
        label={label}
        onKey={stepKeys(steps.length, at, setAt)}
        onLeave={() => setAt(null)}
        onMove={(_x, py) => setAt(Math.min(steps.length - 1, Math.max(0, Math.floor((py - PAD) / row))))}
        tip={step ? tip((x(step.from) + x(step.to)) / 2, y(at!) + 4, Math.abs(x(step.to) - x(step.from)) / 2 + 10) : null}
        width={width}
      >
        <line stroke={GRID} strokeWidth={1.5} x1={x(0)} x2={x(0)} y1={PAD} y2={PAD + row * steps.length} />
        {steps.map((entry, index) => (
          <g key={index}>
            <Lines anchor="end" ink={entry.total || at === index} lines={names[index]!} x={left - PAD} y={y(index) + row / 2} />
            {index < steps.length - 1 && <line stroke={MUTED} strokeWidth={0.75} x1={x(entry.to)} x2={x(entry.to)} y1={y(index) + 6} y2={y(index + 1) + row - 6} />}
            {entry.change !== null && (
              <rect fill={color(entry)} fillOpacity={at === null || at === index ? 1 : 0.45} height={row - 12} rx={Math.min(4, Math.abs(x(entry.to) - x(entry.from)) / 2)} width={Math.max(1, Math.abs(x(entry.to) - x(entry.from)))} x={Math.min(x(entry.from), x(entry.to))} y={y(index) + 6} />
            )}
            <text fill={INK} fontSize={FONT} fontWeight={entry.total ? 600 : undefined} textAnchor="end" x={width} y={y(index) + row / 2 + 4}>
              {values[index]}
            </text>
          </g>
        ))}
      </PlotFrame>
    )
  }

  const names = steps.map(entry => wrapText(entry.name, band - 8, 3))
  const deep = Math.max(...names.map(lines => lines.length)) * 14 + 12
  const height = 236 + deep
  const [top, bottom] = [22, height - deep - (low < 0 ? 14 : 0)]
  const y = (value: number) => bottom - ((value - first) / (last - first)) * (bottom - top)
  const thick = Math.min(56, band * 0.68)
  const x = (index: number) => gutter + band * (index + 0.5)
  const values = widest(said) <= band - 4 ? said : short

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={stepKeys(steps.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={px => setAt(px < gutter ? null : Math.min(steps.length - 1, Math.max(0, Math.floor((px - gutter) / band))))}
      tip={step ? tip(x(at!), Math.min(y(step.from), y(step.to)) - 14, thick / 2 + 10) : null}
      width={width}
    >
      {ticks.map(tick => (
        <g key={tick}>
          <line stroke={tick === 0 ? MUTED : GRID} x1={gutter} x2={width - PAD} y1={y(tick)} y2={y(tick)} />
          <Label anchor="end" x={gutter - PAD} y={y(tick) + 4}>
            {tickText(tick)}
          </Label>
        </g>
      ))}
      {steps.map((entry, index) => {
        const [a, b] = [y(entry.from), y(entry.to)]
        const below = entry.change !== null && entry.change < 0

        return (
          <g key={index}>
            {index < steps.length - 1 && <line stroke={MUTED} strokeWidth={0.75} x1={x(index) + thick / 2} x2={x(index + 1) - thick / 2} y1={b} y2={b} />}
            {entry.change === null && <line stroke={MUTED} strokeDasharray="2 3" strokeWidth={0.75} x1={x(index) - thick / 2} x2={x(index) + thick / 2} y1={b} y2={b} />}
            {entry.change !== null && <rect fill={color(entry)} fillOpacity={at === null || at === index ? 1 : 0.45} height={Math.max(1, Math.abs(a - b))} rx={Math.min(4, Math.abs(a - b) / 2)} width={thick} x={x(index) - thick / 2} y={Math.min(a, b)} />}
            {/* The change stands where the bar ends: above a rise, below a fall. */}
            <text fill={INK} fontSize={FONT} fontWeight={entry.total ? 600 : undefined} paintOrder="stroke" stroke="var(--chart-surface)" strokeLinejoin="round" strokeWidth={3} textAnchor="middle" x={x(index)} y={below ? Math.max(a, b) + 14 : Math.min(a, b) - 6}>
              {values[index]}
            </text>
            <Lines ink={entry.total || at === index} lines={names[index]!} x={x(index)} y={height - deep + 12 + ((names[index]!.length - 1) * 14) / 2} />
          </g>
        )
      })}
    </PlotFrame>
  )
}
