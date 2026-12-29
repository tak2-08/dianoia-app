import { useMemo, useState } from 'react'

import { type Raw, withUnit } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { FONT, formatTick, INK, MUTED, PAD, PlotFrame, stepKeys, textWidth } from '../plot'

import { Lines, measure, plain, Unread, wrapText } from './parts'
import { heading, readRows } from './read'

export interface FunnelStep {
  name: string
  /** Of the first step; null when that is not above zero. */
  overall: null | number
  /** Of the step before. */
  step: null | number
  value: number
}

/** Steps whose number could not be read; the rates next to them are not worked out. */
export const unreadSteps = (raw: Raw): string[] => readRows(raw, 20).filter(row => row.value === null || row.value < 0).map(row => row.name)

export function readFunnel(raw: Raw): FunnelStep[] {
  const all = readRows(raw, 20)
  const known = (index: number) => (all[index]?.value ?? -1) >= 0

  if (!all.some((_row, index) => known(index))) {
    throw new Error('A funnel needs a name and a number for each step: {"type":"funnel","x":["방문","장바구니","구매"],"data":[1000,300,90]}')
  }

  const first = known(0) ? all[0]!.value! : 0

  return all.flatMap((row, index) => {
    const before = known(index - 1) ? all[index - 1]!.value! : 0

    return known(index) ? [{ name: row.name, overall: first > 0 ? row.value! / first : null, step: before > 0 ? row.value! / before : null, value: row.value! }] : []
  })
}

const percent = (part: null | number) => {
  if (part === null) {
    return '–'
  }

  const size = part * 100

  // 0.04% is not nothing, and 99.97% is not everything.
  return `${size >= 1000 ? formatTick(Math.round(size)) : size > 0 && size < 0.1 ? Number(size.toPrecision(1)) : Number(size.toFixed(size > 99 && size < 100 ? 2 : 1))}%`
}

export default function Funnel({ raw, type }: DrawProps) {
  const ko = useKo()
  const words = useMemo(() => heading(raw), [raw])
  const steps = useMemo(() => readFunnel(raw), [raw])
  const unread = useMemo(() => unreadSteps(raw), [raw])
  const worst = steps.reduce((found, step, index) => (step.step !== null && step.step < (found < 0 ? 1 : steps[found]!.step!) ? index : found), -1)
  const last = steps.at(-1)!

  return (
    <DrawFrame
      note={words.note}
      summary={
        (steps.length > 1 || unread.length > 0) && (
          <>
            {unread.length > 0 ? (
              <Unread names={unread} />
            ) : (
              <span>
                {say(ko, '처음에서 끝까지', 'Start to end')} <b>{percent(last.overall)}</b>
              </span>
            )}
            {unread.length === 0 && steps.length > 2 && worst > 0 && (
              <span>
                {say(ko, '가장 많이 줄어드는 곳', 'Largest drop')}{' '}
                <b>
                  {steps[worst - 1]!.name} → {steps[worst]!.name}
                </b>{' '}
                ({percent(steps[worst]!.step)}
                {say(ko, '만 남음', ' stay')})
              </span>
            )}
          </>
        )
      }
      table={() => ({
        head: [say(ko, '단계', 'Step'), words.unit || say(ko, '값', 'Value'), say(ko, '앞 단계 대비', 'Of the step before'), say(ko, '처음 대비', 'Of the first')],
        rows: steps.map(step => [step.name, plain(step.value), percent(step.step), percent(step.overall)])
      })}
      title={words.title}
    >
      {width => <Shape ko={ko} label={words.title || type} steps={steps} unit={words.unit} width={width} />}
    </DrawFrame>
  )
}

const BAR = 38
const BETWEEN = 26

function Shape({ ko, label, steps, unit, width }: { ko: boolean; label: string; steps: FunnelStep[]; unit: string; width: number }) {
  const [at, setAt] = useState<null | number>(null)
  const names = steps.map(step => wrapText(step.name, Math.min(170, width * 0.27), 3))
  const values = steps.map(step => (textWidth(measure(step.value, unit)) > width * 0.24 ? withUnit(formatTick(step.value), unit) : measure(step.value, unit)))
  const left = Math.max(...names.flat().map(textWidth)) + PAD * 2
  const right = width - Math.max(...values.map(value => textWidth(value) * 1.08), width >= 480 ? textWidth(say(ko, '처음의 99.9%', '99.9% of first')) : 34) - PAD * 2
  const middle = (left + right) / 2
  const most = Math.max(...steps.map(step => step.value)) || 1
  const half = (value: number) => (value > 0 ? Math.max(1.5, ((value / most) * (right - left)) / 2) : 0)
  const top = (index: number) => 4 + index * (BAR + BETWEEN)
  const height = top(steps.length - 1) + BAR + 6

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={stepKeys(steps.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(_x, y) => setAt(Math.min(steps.length - 1, Math.max(0, Math.floor((y - 4 + BETWEEN / 2) / (BAR + BETWEEN)))))}
      tip={null}
      width={width}
    >
      {steps.map((step, index) => {
        const y = top(index)
        const next = steps[index + 1]
        const [a, b] = [half(step.value), half(next?.value ?? 0)]

        return (
          <g key={index}>
            {next && (
              <>
                <path d={`M${middle - a} ${y + BAR}L${middle + a} ${y + BAR}L${middle + b} ${y + BAR + BETWEEN}L${middle - b} ${y + BAR + BETWEEN}Z`} fill="var(--chart-1)" fillOpacity={0.12} />
                <text fill={at === index + 1 ? INK : MUTED} fontSize={FONT} fontWeight={at === index + 1 ? 600 : undefined} textAnchor="middle" x={middle} y={y + BAR + BETWEEN / 2 + 4}>
                  ↓ {percent(next.step)}
                  {next.step !== null && (next.step <= 1 ? say(ko, ' 남음', ' stay') : say(ko, '로 늘어남', ', a rise'))}
                </text>
              </>
            )}
            <g opacity={at === null || at === index ? 1 : 0.5}>
              <rect fill="var(--chart-1)" height={BAR} rx={Math.min(4, a)} width={a * 2} x={middle - a} y={y} />
              <Lines anchor="start" ink lines={names[index]!} x={0} y={y + BAR / 2} />
              <text fill={INK} fontSize={FONT} fontWeight={600} textAnchor="end" x={width} y={y + BAR / 2 - (index > 0 && step.overall !== null ? 3 : -4)}>
                {values[index]}
              </text>
              {index > 0 && step.overall !== null && (
                <text aria-label={`${say(ko, '처음 대비', 'Of the first')} ${percent(step.overall)}`} fill={MUTED} fontSize={FONT} textAnchor="end" x={width} y={y + BAR / 2 + 12}>
                  {width >= 480 ? say(ko, `처음의 ${percent(step.overall)}`, `${percent(step.overall)} of first`) : percent(step.overall)}
                </text>
              )}
            </g>
          </g>
        )
      })}
    </PlotFrame>
  )
}
