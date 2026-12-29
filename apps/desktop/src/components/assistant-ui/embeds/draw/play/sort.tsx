import './play.css'

import { useMemo, useState } from 'react'

import { pick, show, text } from '../fields'
import { DrawFrame, say, StepPlayer, useKo, useSteps } from '../frame'
import type { DrawProps } from '../index'
import { GRID, INK, MUTED, textWidth } from '../plot'

import { type Method, METHOD_NAMES, methodNamed, METHODS, MOST_BARS, readNumbers, sortSentence, sortSteps } from './sort-steps'

const LOOKING = 'var(--chart-1)'
const DONE = 'var(--chart-3)'
const RESTING = 'color-mix(in srgb, var(--chart-ink) 22%, var(--chart-surface))'
const PIVOT = 'var(--chart-4)'

/** Bars changing places, one comparison at a time. */
export default function Sort({ raw, type }: DrawProps) {
  const ko = useKo()
  const all = useMemo(() => readNumbers(raw), [raw])
  const values = useMemo(() => all.slice(0, MOST_BARS), [all])
  const [method, setMethod] = useState<Method>(() => methodNamed([type, ...['method', 'algorithm', 'algo', 'sort', 'name', 'title'].map(name => text(raw[name]))].join(' ')) ?? 'bubble')
  const down = /desc|down|내림|큰/i.test(text(pick(raw, 'order', 'direction', 'sortorder'))) || raw.descending === true || raw.reverse === true

  if (values.length === 0) {
    throw new Error('Give the numbers to sort in "data". Example: {"type":"sort","data":[5,2,9,1,7],"method":"bubble"}')
  }

  const steps = useMemo(() => sortSteps(values, method, down), [down, method, values])
  // A long run is played faster, a short one slowly enough to read.
  const player = useSteps(steps.length, steps.length > 120 ? 450 : steps.length > 50 ? 800 : 1300)
  const step = steps[player.at]!
  const name = METHOD_NAMES[method][ko ? 0 : 1]
  const start = methodNamed([type, text(raw.method)].join(' '))

  const picture = (width: number) => {
    const height = 210
    const labels = values.map(value => show(value))
    const wide = Math.min(76, width / values.length)
    const left = (width - wide * values.length) / 2
    const bar = Math.max(4, wide - (wide > 20 ? 8 : 4))
    const [low, high] = [Math.min(0, ...values), Math.max(0, ...values)]
    const top = 22
    const bottom = height - (low < 0 ? 22 : 8)
    const y = (value: number) => bottom - ((value - low) / (high - low || 1)) * (bottom - top)

    return (
      <div className="chart-plot">
        <svg aria-label={`${name}: ${step.order.map(index => labels[index]).join(', ')}`} height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
          {step.part && (
            <rect className="draw-try-slide" fill="var(--chart-soft)" height={height} rx={8} width={wide * (step.part[1] - step.part[0] + 1)} x={left + wide * step.part[0]} y={0} />
          )}
          <line stroke={low < 0 ? MUTED : GRID} strokeWidth={1.5} x1={left} x2={left + wide * values.length} y1={y(0)} y2={y(0)} />
          {values.map((value, index) => {
            const position = step.order.indexOf(index)
            const looked = step.look.includes(position)
            const color = looked ? LOOKING : step.pivot === position ? PIVOT : step.done.includes(position) ? DONE : RESTING
            const size = Math.max(3, Math.abs(y(value) - y(0)))

            return (
              <g className="draw-try-slide" key={index} style={{ transform: `translateX(${left + wide * position}px)` }}>
                <rect fill={color} height={size} rx={Math.min(5, bar / 4)} width={bar} x={(wide - bar) / 2} y={value < 0 ? y(0) : y(0) - size} />
                {/* One too long for its bar shows when it is looked at. */}
                {(looked || textWidth(labels[index]!) <= wide) && (
                  <text fill={looked ? INK : MUTED} fontSize={11} fontWeight={looked ? 700 : 400} textAnchor="middle" x={wide / 2} y={value < 0 ? y(0) + size + 14 : y(0) - size - 6}>
                    {labels[index]}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
    )
  }

  return (
    <DrawFrame
      controls={
        <>
          <StepPlayer steps={player} />
          <div aria-label={say(ko, '정렬 방법', 'Method')} className="draw-try-choices" role="group">
            {METHODS.map(entry => (
              <button
                aria-pressed={entry === method}
                className="draw-try-choice"
                key={entry}
                onClick={() => {
                  player.go(0)
                  setMethod(entry)
                }}
                type="button"
              >
                {METHOD_NAMES[entry][ko ? 0 : 1].replace(/ (?:정렬|sort)$/, '')}
              </button>
            ))}
          </div>
        </>
      }
      legend={
        <div className="draw-try-key">
          {(
            [
              [LOOKING, '지금 보는 수', 'Looked at now'],
              ...(method === 'quick' ? [[PIVOT, '기준', 'Pivot']] : []),
              [DONE, '제자리를 찾은 수', 'In place']
            ] as [string, string, string][]
          ).map(([color, korean, english]) => (
            <span key={english}>
              <span className="chart-swatch" style={{ background: color }} /> {say(ko, korean, english)}
            </span>
          ))}
        </div>
      }
      note={[text(pick(raw, 'note', 'text')), all.length > MOST_BARS ? say(ko, `숫자 ${all.length}개 가운데 앞의 ${MOST_BARS}개만 보여 줘요.`, `Showing the first ${MOST_BARS} of ${all.length} numbers.`) : ''].filter(Boolean).join(' ')}
      onReset={player.onReset}
      summary={
        <>
          <span aria-live="polite" className="draw-try-says">
            {sortSentence(step, values.length, ko, down)}
          </span>
          <span>
            {say(ko, '비교', 'Comparisons')} <b>{say(ko, `${step.comparisons}번`, String(step.comparisons))}</b>
          </span>
          <span>
            {method === 'merge' ? say(ko, '옮겨 놓기', 'Placed') : say(ko, '자리 바꿈', 'Swaps')} <b>{say(ko, `${step.moves}번`, String(step.moves))}</b>
          </span>
        </>
      }
      table={() => ({
        head: [say(ko, '단계', 'Step'), say(ko, '숫자', 'Numbers'), say(ko, '비교', 'Comparisons'), method === 'merge' ? say(ko, '옮김', 'Placed') : say(ko, '바꿈', 'Swaps')],
        rows: steps.map((entry, index) => [String(index + 1), entry.order.map(at => show(values[at]!)).join(' '), String(entry.comparisons), String(entry.moves)])
      })}
      title={method === start && text(raw.title) ? text(raw.title) : name}
    >
      {picture}
    </DrawFrame>
  )
}
