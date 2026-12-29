import { useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { isRaw, list, number, type Param, pick, type Raw, readParams, roundStep, show, text, tidy } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { FONT, GRID, INK, Label, MUTED, PAD, PlotFrame, textWidth } from '../plot'

import { tickText } from './parts'
import { heading } from './read'
import { normalArea, normalDensity, probability } from './stats'

/** Which end of the shaded part is held, and which runs on for ever. */
export interface NormalSpec {
  a: null | number
  b: null | number
  mean: Param
  sd: Param
}

const ENDLESS = /^[-+−]?\s*(?:inf(?:inity|ty)?|∞|무한(?:대)?)$/i

function bound(value: unknown): null | number {
  return typeof value === 'string' && ENDLESS.test(value.trim()) ? null : number(value)
}

/** [-1, 1], "X > 1.96", "-1 < X < 1", {from, to} or a single number (everything up to it). */
export function readArea(value: unknown): [null | number, null | number] | null {
  const ordered = (a: null | number, b: null | number): [null | number, null | number] | null => (a === null && b === null) || a === b ? null : a !== null && b !== null && a > b ? [b, a] : [a, b]

  if (isRaw(value)) {
    return ordered(bound(pick(value, 'from', 'min', 'lower', 'a', 'left', 'start')), bound(pick(value, 'to', 'max', 'upper', 'b', 'right', 'end')))
  }

  if (typeof value === 'number') {
    return [null, value]
  }

  if (typeof value === 'string') {
    const words = value.replace(/[−–](?=\s*[\d.])/g, '-').replace(/≤/g, '<').replace(/≥/g, '>').replace(/[<>]=/g, sign => sign[0]!)
    const both = /([-+\d.]+)\s*([<>])\s*[a-zA-Z]\s*\2\s*([-+\d.]+)/.exec(words)
    const right = /[a-zA-Z]\s*([<>])\s*([-+\d.]+)/.exec(words)
    const left = /([-+\d.]+)\s*([<>])\s*[a-zA-Z]/.exec(words)

    if (both) {
      return ordered(number(both[1]), number(both[3]))
    }

    if (right) {
      return right[1] === '<' ? [null, number(right[2])] : [number(right[2]), null]
    }

    if (left) {
      return left[2] === '>' ? [null, number(left[1])] : [number(left[1]), null]
    }

    const parts = words.replace(/[()[\]]/g, '').split(/\s*(?:~|\.\.|,|\bto\b)\s*/)

    return parts.length === 2 ? ordered(bound(parts[0]), bound(parts[1])) : number(value) === null ? null : [null, number(value)]
  }

  const entries = list(value)

  return entries.length >= 2 ? ordered(bound(entries[0]), bound(entries[1])) : entries.length === 1 ? readArea(entries[0]) : null
}

/** A slider from [start, min, max] or an object; a plain number gets the range handed in. */
export function slider(value: unknown, name: string, label: string, around: (start: number) => [number, number], fallback: number): Param {
  const entries = Array.isArray(value) && value.length === 1 ? value[0] : value
  const start = number(entries)
  const read = start === null && (Array.isArray(entries) || isRaw(entries)) ? readParams({ v: Array.isArray(entries) ? entries.map(entry => number(entry)).filter(entry => entry !== null) : entries }, [])[0] : undefined

  if (read && (Array.isArray(entries) || ['max', 'min', 'range'].some(key => (entries as Raw)[key] !== undefined))) {
    return { ...read, label, name }
  }

  const middle = start ?? read?.value ?? fallback
  const [min, max] = around(middle)

  return { label, max, min, name, step: roundStep((max - min) / 100), unit: '', value: middle }
}

/** The block's own fields, then those of its params. */
export function fields(raw: Raw): Raw {
  const params = Array.isArray(raw.params) ? Object.fromEntries(raw.params.filter(isRaw).map(entry => [text(pick(entry, 'name', 'symbol', 'id')), entry])) : raw.params
  const first = Array.isArray(raw.series) && isRaw(raw.series[0]) ? raw.series[0] : {}

  return { ...first, ...(isRaw(params) ? (tidy(params) as Raw) : {}), ...raw }
}

export function readNormal(raw: Raw, ko = true): NormalSpec {
  const given = fields(raw)
  const variance = number(pick(given, 'variance', 'var', 'σ²'))
  const spread = pick(given, 'sd', 'std', 'stdev', 'stddev', 'sigma', 'σ', 'deviation', 'standarddeviation', '표준편차') ?? (variance !== null && variance > 0 ? Math.sqrt(variance) : undefined)
  const sd = slider(spread, 'sd', say(ko, '표준편차 σ', 'SD σ'), start => [start / 4, start * 3], 1)

  if (!(sd.value > 0)) {
    throw new Error('A normal distribution needs a standard deviation above 0: {"type":"normal","mean":[0,-5,5],"sd":[1,0.2,3],"area":[-1,1]}')
  }

  sd.min = sd.min > 0 ? sd.min : Math.min(sd.value, sd.step)
  const mean = slider(pick(given, 'mean', 'mu', 'μ', 'm', 'average', 'avg', '평균'), 'mean', say(ko, '평균 μ', 'Mean μ'), start => [start - sd.value * 3, start + sd.value * 3], 0)
  const area = readArea(pick(given, 'area', 'between', 'shade', 'shaded', 'region', 'interval', 'probability', 'p')) ?? readArea({ from: pick(given, 'a', 'lower', 'from'), to: pick(given, 'b', 'upper', 'to') }) ?? (number(given.x) === null ? null : readArea(number(given.x)))
  const [a, b] = area ?? [mean.value - sd.value, mean.value + sd.value]

  return { a, b, mean, sd }
}

/** P(a < X < b); an end left open is null. */
export const areaBetween = (a: null | number, b: null | number, mean: number, sd: number) => (b === null ? 1 : normalArea((b - mean) / sd)) - (a === null ? 0 : normalArea((a - mean) / sd))

const SAMPLES = 240

export default function Normal({ raw, type }: DrawProps) {
  const ko = useKo()
  const words = useMemo(() => heading(raw), [raw])
  const spec = useMemo(() => readNormal(raw, ko), [ko, raw])
  const [start, deviation] = [spec.mean.value, spec.sd.value]

  const params = useMemo((): Param[] => {
    const ends = [spec.a, spec.b].filter(value => value !== null)
    const reach: [number, number] = [Math.min(start - deviation * 4, ...ends), Math.max(start + deviation * 4, ...ends)]
    const edge = (name: string, label: string, value: number): Param => ({ label, max: reach[1], min: reach[0], name, step: roundStep((reach[1] - reach[0]) / 400), unit: '', value })

    return [
      spec.mean,
      spec.sd,
      ...(spec.a === null ? [] : [edge('a', say(ko, spec.b === null ? '경계' : '왼쪽 경계', spec.b === null ? 'Bound' : 'Left bound'), spec.a)]),
      ...(spec.b === null ? [] : [edge('b', say(ko, spec.a === null ? '경계' : '오른쪽 경계', spec.a === null ? 'Bound' : 'Right bound'), spec.b)])
    ]
  }, [deviation, ko, spec, start])

  const { onReset, set, values } = useSliders(params)
  const [mean, sd] = [values.mean!, values.sd!]
  // Two bounds pushed past each other still enclose the same stretch.
  const [a, b] = spec.a !== null && spec.b !== null ? [Math.min(values.a!, values.b!), Math.max(values.a!, values.b!)] : [values.a ?? null, values.b ?? null]
  const chance = Math.max(0, areaBetween(a, b, mean, sd))
  const zed = (value: number) => show(Number(((value - mean) / sd).toFixed(2)))
  const stretch = a === null ? `X ≤ ${show(b!)}` : b === null ? `X ≥ ${show(a)}` : `${show(a)} ≤ X ≤ ${show(b)}`

  return (
    <DrawFrame
      controls={<Sliders onChange={set} params={params} values={values} />}
      note={words.note}
      onReset={onReset}
      summary={
        <>
          <span>
            P({stretch}) = <b>{probability(chance)}</b> ({show(Number((chance * 100).toFixed(2)), '%')})
          </span>
          <span>
            z <b>{[a, b].filter(value => value !== null).map(zed).join(' ~ ')}</b>
          </span>
        </>
      }
      table={() => ({
        head: ['x', 'z', say(ko, '밀도', 'Density'), 'P(X ≤ x)'],
        rows: Array.from({ length: 13 }, (_value, index) => {
          const z = (index - 6) / 2
          const x = Number((mean + z * sd).toPrecision(10))

          return [String(x), String(z), normalDensity(x, mean, sd).toPrecision(4), normalArea(z).toFixed(4)]
        })
      })}
      title={words.title}
    >
      {width => <Bell a={a} b={b} chance={chance} ko={ko} label={words.title || type} mean={mean} params={params} sd={sd} set={set} start={[start, deviation]} unit={words.unit} values={values} width={width} />}
    </DrawFrame>
  )
}

interface BellProps {
  a: null | number
  b: null | number
  chance: number
  ko: boolean
  label: string
  mean: number
  params: Param[]
  sd: number
  set: (name: string, value: number) => void
  start: [number, number]
  unit: string
  values: Readonly<Record<string, number>>
  width: number
}

function Bell({ a, b, chance, ko, label, mean, params, sd, set, start, unit, values, width }: BellProps) {
  const [hover, setHover] = useState<null | number>(null)
  const [held, setHeld] = useState('')
  const height = 256
  const [top, bottom] = [30, height - (unit ? 40 : 24)]
  const edges = [a, b].filter(value => value !== null)
  // The view stays put while the curve moves inside it, and widens only when the curve would leave.
  const low = Math.min(start[0] - start[1] * 4, mean - sd * 3.6, ...edges)
  const high = Math.max(start[0] + start[1] * 4, mean + sd * 3.6, ...edges)
  const peak = Math.max(normalDensity(0, 0, start[1]) * 1.12, normalDensity(0, 0, sd))
  const [left, right] = [PAD, width - PAD]
  const x = (value: number) => left + ((value - low) / (high - low)) * (right - left)
  const back = (px: number) => low + ((px - left) / (right - left)) * (high - low)
  const y = (density: number) => bottom - (density / peak) * (bottom - top)
  const ticks = niceTicks(low, high, width < 480 ? 5 : 9).filter(tick => tick >= low && tick <= high)

  const curve = (middle: number, deviation: number, from = low, to = high) =>
    Array.from({ length: SAMPLES + 1 }, (_value, index) => {
      const at = from + ((to - from) * index) / SAMPLES

      return `${x(at).toFixed(2)} ${y(normalDensity(at, middle, deviation)).toFixed(2)}`
    }).join('L')

  const [from, to] = [Math.max(low, a ?? low), Math.min(high, b ?? high)]
  const moved = mean !== start[0] || sd !== start[1]
  const said = `${(chance * 100).toFixed(chance > 0.9995 || chance < 0.0005 ? 2 : 1)}%`
  // Where the shaded part is highest there is room for its figure.
  const spot = Math.min(to, Math.max(from, mean))
  const inner = (from + to) / 2
  const seat = Math.abs(inner - mean) < sd ? inner : (spot * 2 + inner) / 3
  const roomy = x(to) - x(from) > textWidth(said) * 1.3 + 12 && bottom - y(normalDensity(seat, mean, sd)) > 44

  return (
    <PlotFrame
      height={height}
      label={label}
      onLeave={() => setHover(null)}
      onMove={px => {
        const value = Math.min(high, Math.max(low, back(px)))

        if (!held) {
          setHover(value)

          return
        }

        const param = params.find(entry => entry.name === held)!
        set(held, Math.min(param.max, Math.max(param.min, Number((param.min + Math.round((value - param.min) / param.step) * param.step).toPrecision(8)))))
      }}
      onPointerDown={event => {
        const box = event.currentTarget.getBoundingClientRect()
        const px = ((event.clientX - box.left) * width) / (box.width || width)
        const near = ['a', 'b'].filter(name => values[name] !== undefined).sort((one, other) => Math.abs(x(values[one]!) - px) - Math.abs(x(values[other]!) - px))[0]

        if (near && Math.abs(x(values[near]!) - px) <= 16) {
          setHover(null)
          setHeld(near)
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }
      }}
      onPointerUp={() => setHeld('')}
      tip={
        hover === null || held
          ? null
          : {
              rows: [
                { name: 'z', value: show(Number(((hover - mean) / sd).toFixed(2))) },
                { name: 'P(X ≤ x)', value: probability(normalArea((hover - mean) / sd)) }
              ],
              title: `x = ${show(Number(hover.toPrecision(4)), unit)}`,
              x: x(hover),
              y: y(normalDensity(hover, mean, sd))
            }
      }
      width={width}
    >
      {ticks.map(tick => (
        <g key={tick}>
          <line stroke={GRID} x1={x(tick)} x2={x(tick)} y1={bottom} y2={bottom + 5} />
          <Label x={Math.min(width - textWidth(tickText(tick)) / 2, Math.max(textWidth(tickText(tick)) / 2, x(tick)))} y={bottom + 18}>
            {tickText(tick)}
          </Label>
        </g>
      ))}
      {unit && (
        <Label x={width / 2} y={height - 4}>
          ({unit})
        </Label>
      )}
      {to > from && <path d={`M${x(from)} ${bottom}L${curve(mean, sd, from, to)}L${x(to)} ${bottom}Z`} fill="var(--chart-1)" fillOpacity={0.24} />}
      {moved && <path d={`M${curve(start[0], start[1])}`} fill="none" stroke={MUTED} strokeDasharray="3 4" strokeWidth={1.25} />}
      <line stroke={MUTED} strokeWidth={0.75} x1={left} x2={right} y1={bottom} y2={bottom} />
      <line stroke={INK} strokeDasharray="4 3" x1={x(mean)} x2={x(mean)} y1={y(normalDensity(0, 0, sd))} y2={bottom} />
      <path d={`M${curve(mean, sd)}`} fill="none" stroke="var(--chart-1)" strokeLinejoin="round" strokeWidth={2} />
      <text fill={INK} fontSize={FONT} fontWeight={600} textAnchor="middle" x={Math.min(width - 40, Math.max(40, x(mean)))} y={y(normalDensity(0, 0, sd)) - 9}>
        {`${say(ko, '평균', 'Mean')} ${show(mean)}`}
      </text>
      {['a', 'b'].map(name => {
        const value = values[name]

        return value === undefined ? null : (
          <g key={name} style={{ cursor: 'ew-resize' }}>
            <line stroke="transparent" strokeWidth={26} x1={x(value)} x2={x(value)} y1={top} y2={bottom} />
            <line stroke="var(--chart-1)" strokeWidth={1.5} x1={x(value)} x2={x(value)} y1={Math.min(y(normalDensity(value, mean, sd)), bottom - 18)} y2={bottom} />
            <circle cx={x(value)} cy={bottom} fill="var(--chart-1)" r={5.5} stroke="var(--chart-surface)" strokeWidth={2} />
          </g>
        )
      })}
      {roomy && (
        <text fill={INK} fontSize={13} fontWeight={600} paintOrder="stroke" stroke="color-mix(in srgb, var(--chart-1) 24%, var(--chart-surface))" strokeWidth={6} textAnchor="middle" x={x(seat)} y={bottom - Math.min(40, (bottom - y(normalDensity(seat, mean, sd))) * 0.35)}>
          {said}
        </text>
      )}
    </PlotFrame>
  )
}
