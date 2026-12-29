import './play.css'

import { useId, useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { type Param, pick, show as plain, pretty, text, withUnit } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders, type Values } from '../frame'
import type { DrawProps } from '../index'
import { axes, clip, formatTick, Grid, INK, MUTED, PlotFrame, textWidth, type Tip } from '../plot'

import { type Calc, computeAll, filled, readCalc, spoken } from './calc-read'
import { byHand, raised } from './words'

const SAMPLES = 240
const show = (value: number, unit = '') => byHand(plain(value, unit))

/** The part of the curve worth showing: near a pole the rest would be pressed flat. */
export function curveRange(values: readonly number[], now: number): [number, number] {
  const real = values.filter(Number.isFinite).sort((a, b) => a - b)

  if (real.length === 0) {
    return [0, 1]
  }

  const at = (part: number) => real[Math.round(part * (real.length - 1))]!
  let [low, high] = [real[0]!, real.at(-1)!]
  const middle = at(0.5)
  const [below, above] = [middle - at(0.05), at(0.95) - middle]

  if (high - middle > 6 * Math.max(above, below)) {
    high = middle + 3 * Math.max(above, below)
  }

  if (middle - low > 6 * Math.max(above, below)) {
    low = middle - 3 * Math.max(above, below)
  }

  if (Number.isFinite(now)) {
    ;[low, high] = [Math.min(low, now), Math.max(high, now)]
  }

  // Heights are compared with zero wherever zero is not far away.
  if (low > 0 && low < high * 0.6) {
    low = 0
  } else if (high < 0 && high > low * 0.6) {
    high = 0
  }

  return low === high ? [low - (Math.abs(low) || 1) * 0.5, high + (Math.abs(high) || 1) * 0.5] : [low, high]
}

interface CurveProps {
  calc: Calc
  chosen: number
  onMove: (value: number) => void
  param: Param
  values: Values
  width: number
}

/** The chosen result against one of the values, with the present place marked; dragging moves the slider. */
function Curve({ calc, chosen, onMove, param, values, width }: CurveProps) {
  const ko = useKo()
  const id = useId()
  const [near, setNear] = useState<null | number>(null)
  const [held, setHeld] = useState(false)
  const result = calc.results[chosen]!
  const height = width < 480 ? 210 : 240
  const real = (value: number) => computeAll(calc.results, { ...values, [param.name]: value })[chosen]!
  const largest = Math.max(Math.abs(real(param.min)) || 0, Math.abs(real((param.min + param.max) / 2)) || 0, Math.abs(real(param.max)) || 0)
  // Very large and very small results are drawn in powers of ten, which the axis names.
  const power = Number.isFinite(largest) && (largest >= 1e13 || (largest > 0 && largest < 1e-3)) ? Math.floor(Math.log10(largest)) : 0
  const of = (value: number) => real(value) / 10 ** power
  const now = values[param.name] ?? param.value
  const here = of(now)
  const points = Array.from({ length: SAMPLES + 1 }, (_value, step) => {
    const x = param.min + ((param.max - param.min) * step) / SAMPLES

    return [x, of(x)] as const
  })
  const range = curveRange(points.map(([, y]) => y), here)
  const yTicks = niceTicks(...range, 4)
  const xTicks = niceTicks(param.min, param.max, width < 480 ? 4 : 6).filter(tick => tick >= param.min - 1e-9 && tick <= param.max + 1e-9 && ((param.max - tick) / (param.max - param.min)) * (width - 60) + 12 >= textWidth(formatTick(tick)) / 2)
  const [low, high] = [yTicks[0]!, yTicks.at(-1)!]
  const symbol = calc.symbols[param.name]!
  const titles = { xLabel: axisName(param.label, symbol, param.unit), yLabel: axisName(result.label || result.name, result.name, power ? `10${raised(power)}${result.unit ? ` ${result.unit}` : ''}` : result.unit) }
  const at = axes(titles, width, height, xTicks, yTicks, [param.min, param.max], [low, high])
  const reach = high - low
  const runs: string[] = []
  let run: string[] = []
  let last: null | number = null

  for (const [x, y] of points) {
    if (!Number.isFinite(y) || (last !== null && Math.abs(y - last) > reach * 4 && Math.sign(y) !== Math.sign(last))) {
      runs.push(run.join('L'))
      run = []
    }

    if (Number.isFinite(y)) {
      run.push(`${at.x(x).toFixed(1)} ${at.y(Math.min(high + reach, Math.max(low - reach, y))).toFixed(1)}`)
    }

    last = Number.isFinite(y) ? y : null
  }

  runs.push(run.join('L'))

  const valueAt = (px: number) => {
    const raw = param.min + ((px - at.left) / (at.x(param.max) - at.left)) * (param.max - param.min)

    return Math.min(param.max, Math.max(param.min, Number((param.min + Math.round((raw - param.min) / param.step) * param.step).toPrecision(8))))
  }

  const shown = near ?? now
  const height2 = near === null ? here : of(near)
  const visible = Number.isFinite(height2) && height2 >= low && height2 <= high
  const tip: null | Tip =
    near === null || held
      ? null
      : { rows: [{ name: result.label || result.name, value: Number.isFinite(height2) ? show(real(near), result.unit) : '–' }], title: `${symbol} = ${show(near, param.unit)}`, x: at.x(near), y: visible ? at.y(height2) : at.top }
  const words = `${symbol} = ${show(now, param.unit)}`
  const label = Math.min(width - 10 - textWidth(words) / 2, Math.max(at.left + textWidth(words) / 2, at.x(now)))

  return (
    <PlotFrame
      height={height}
      label={say(ko, `${titles.xLabel}에 따른 ${titles.yLabel}. 화살표 키로 값을 바꿀 수 있어요.`, `${titles.yLabel} against ${titles.xLabel}. Arrow keys change the value.`)}
      onKey={event => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0

        if (step) {
          event.preventDefault()
          onMove(Math.min(param.max, Math.max(param.min, Number((now + step * param.step).toPrecision(8)))))
        }
      }}
      onLeave={() => {
        setNear(null)
        setHeld(false)
      }}
      onMove={(px, _py, event) => {
        if (held && event.buttons > 0) {
          onMove(valueAt(px))
        } else {
          setHeld(false)
          setNear(px < at.left - 4 ? null : valueAt(px))
        }
      }}
      onPointerDown={event => {
        const box = event.currentTarget.getBoundingClientRect()
        setHeld(true)
        setNear(null)
        onMove(valueAt((event.clientX - box.left) / (box.width / width || 1)))
      }}
      onPointerUp={() => setHeld(false)}
      tip={tip}
      width={width}
    >
      <clipPath id={id}>
        <rect height={at.bottom - at.top + 4} width={width - at.left} x={at.left - 1} y={at.top - 2} />
      </clipPath>
      <Grid at={at} spec={{ xLabel: clip(titles.xLabel, width - at.left - 8), yLabel: clip(titles.yLabel, width - 8) }} width={width} />
      <g clipPath={`url(#${id})`}>
        {runs.filter(Boolean).map((path, index) => (
          <path d={`M${path}`} fill="none" key={index} stroke="var(--chart-1)" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
        ))}
      </g>
      {near !== null && visible && <circle cx={at.x(shown)} cy={at.y(height2)} fill="var(--chart-surface)" r={4} stroke="var(--chart-1)" strokeWidth={2} />}
      {Number.isFinite(here) && (
        <>
          <path d={`M${at.x(now)} ${at.bottom}V${at.y(here)}H${at.left}`} fill="none" stroke={MUTED} strokeDasharray="3 4" />
          <circle cx={at.x(now)} cy={at.y(here)} fill="var(--chart-1)" r={6} stroke="var(--chart-surface)" strokeWidth={2} />
          {near === null && (
            <text fill={INK} fontSize={11} fontWeight={600} paintOrder="stroke" stroke="var(--chart-surface)" strokeWidth={4} textAnchor="middle" x={label} y={at.y(here) < at.top + 22 ? at.y(here) + 22 : at.y(here) - 12}>
              {words}
            </text>
          )}
        </>
      )}
    </PlotFrame>
  )
}

/** Letters stand together as in maths (VI); words are kept apart by signs. */
const written = (formula: string) => (/[가-힣]/.test(formula) ? spoken(formula) : pretty(formula))

const SHORT_UNITS = /^(?:[a-zA-Zμ]{1,2}|atm|bar|cal|cd|deg|kWh|lux|mAh|min|mol|rad|rpm)$/

/** "저항 Ω" as its name and its unit; the last word of "Loan term" is no unit. */
export function apart(label: string): [string, string] {
  const [, name, unit] = /^(.{2,}|[가-힣]) \(?([^\s가-힣()]{1,5})\)?$/.exec(label) ?? []

  return name && unit && ((/[^a-zA-Z]/.test(unit) && !/^\d+$/.test(unit)) || SHORT_UNITS.test(unit)) ? [name, unit] : [label, '']
}

/** Whether the words name the symbol already: "Bill" for bill, "Voltage" for V; but the n in "Loan term" is not the symbol n. */
const holds = (label: string, symbol: string) =>
  symbol.length > 1 ? label.toLowerCase().includes(symbol.toLowerCase()) : label.startsWith(symbol) || label.split(/[^\p{L}\d]+/u).includes(symbol)

/** "전압 V" says its unit already; "I" does not. */
export function axisName(label: string, symbol: string, unit: string): string {
  const [base, measure] = apart(label)

  // A label like "저항 Ω" for R: the last word is the unit.
  if (measure && !unit && measure !== symbol) {
    return `${holds(base, symbol) ? base : `${base} ${symbol}`} (${measure})`
  }

  const name = holds(label, symbol) ? label : `${label} ${symbol}`

  return unit && !name.endsWith(unit) && !name.includes(`(${unit})`) ? `${name} (${unit})` : name
}

/** What a slider is called on a button: its words without the unit, where that tells it from the others. */
function nameOf(param: Param, { params }: Calc): string {
  const name = apart(param.label)[0]

  return params.some(other => other !== param && apart(other.label)[0] === name) ? param.label : name
}

// $57.5, but 57.5 kg.
const MONEY = /^[$€£¥₩]/

/** A small calculator: values to move, what comes out in large figures, and how it runs along one of the values. */
export default function CalcBoard({ raw }: DrawProps) {
  const ko = useKo()
  const calc = useMemo(() => readCalc(raw), [raw])
  const { onReset, set, values } = useSliders(calc.params)
  const [chosen, setChosen] = useState(0)
  const [against, setAgainst] = useState(calc.plot)
  const found = computeAll(calc.results, values)
  const param = calc.params.find(entry => entry.name === against)
  const many = calc.results.length > 1 && Boolean(param)
  const board = calc.results.map((result, index) => {
    const value = found[index]!
    const known = { ...Object.fromEntries(calc.params.map(entry => [calc.symbols[entry.name]!, values[entry.name] ?? entry.value])), ...Object.fromEntries(calc.results.slice(0, index).map((before, order) => [before.name, found[order]!])) }
    const sum = Number.isFinite(value) ? filled(result.formula, known, value, number => show(number), result) : ''
    const anonymous = result.name.startsWith('=')
    const inside = (
      <>
        <span className="draw-try-result-name">
          {many && <span className="draw-try-dot" />}
          {result.label ? (anonymous ? result.label : `${result.label} ${result.label.includes(result.name) ? '' : result.name}`) : anonymous ? say(ko, '결과', 'Result') : result.name}
        </span>
        <span className="draw-try-result-value">
          {!Number.isFinite(value) ? '–' : MONEY.test(result.unit ?? '') ? withUnit(show(value), result.unit) : show(value)}
          {result.unit && Number.isFinite(value) && !MONEY.test(result.unit) && <small>{result.unit}</small>}
        </span>
        <span className="draw-try-result-sum">
          {anonymous ? written(result.formula) : `${result.name} = ${written(result.formula)}`}
          {sum && sum !== result.formula && ` = ${sum}`}
          {!Number.isFinite(value) && ` · ${say(ko, '이 값에서는 계산할 수 없어요', 'cannot be worked out here')}`}
        </span>
      </>
    )

    return many ? (
      <button aria-pressed={index === chosen} className="draw-try-result" key={index} onClick={() => setChosen(index)} type="button">
        {inside}
      </button>
    ) : (
      <div className="draw-try-result" key={index}>
        {inside}
      </div>
    )
  })

  return (
    <DrawFrame
      controls={
        calc.params.length > 0 && (
          <>
            <Sliders onChange={set} params={calc.params} values={values} />
            {param && calc.params.length > 1 && (
              <div className="draw-try-choices draw-try-against">
                <span>{say(ko, '가로축', 'Across')}</span>
                {calc.params.map(entry => (
                  <button aria-pressed={entry.name === against} className="draw-try-choice" key={entry.name} onClick={() => setAgainst(entry.name)} type="button">
                    {nameOf(entry, calc)}
                  </button>
                ))}
              </div>
            )}
          </>
        )
      }
      legend={
        <div aria-live="polite" className="draw-try-results">
          {board}
        </div>
      }
      note={[text(pick(raw, 'note', 'text')), calc.skipped.length > 0 ? say(ko, `읽지 못한 식: ${calc.skipped.join(', ')}`, `Not readable: ${calc.skipped.join(', ')}`) : ''].filter(Boolean).join(' ')}
      onReset={onReset}
      table={
        param &&
        (() => ({
          head: [axisName(param.label, calc.symbols[param.name]!, param.unit), ...calc.results.map(result => axisName(result.label || result.name, result.name, result.unit))],
          rows: Array.from({ length: 11 }, (_value, step) => {
            const at = param.min + ((param.max - param.min) * step) / 10

            return [at, ...computeAll(calc.results, { ...values, [param.name]: at })].map(value => (Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '–'))
          })
        }))
      }
      title={text(raw.title) || say(ko, '계산기', 'Calculator')}
    >
      {width => param && <Curve calc={calc} chosen={Math.min(chosen, calc.results.length - 1)} onMove={value => set(param.name, value)} param={param} values={values} width={width} />}
    </DrawFrame>
  )
}
