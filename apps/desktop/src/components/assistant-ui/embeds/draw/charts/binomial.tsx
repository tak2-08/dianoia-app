import { useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { number, type Param, pick, type Raw, roundStep, show } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { FONT, GRID, INK, Label, PAD, PlotFrame, stepKeys, textWidth } from '../plot'

import { fields, slider } from './normal'
import { tickText } from './parts'
import { heading } from './read'
import { binomialAll, probability } from './stats'

const MOST = 500

export interface BinomialSpec {
  k: null | number
  n: Param
  p: Param
}

export function readBinomial(raw: Raw, ko = true): BinomialSpec {
  const given = fields(raw)
  const [tries, chance] = [pick(given, 'n', 'trials', 'tries', '시행횟수', '시행'), pick(given, 'p', 'probability', 'prob', 'chance', '확률')]

  if (tries === undefined && chance === undefined) {
    throw new Error('A binomial distribution needs n and p: {"type":"binomial","n":[10,1,50],"p":[0.5,0,1]}')
  }

  const whole = (value: number) => Math.min(MOST, Math.max(1, Math.round(value)))
  const n = slider(tries, 'n', say(ko, '시행 횟수 n', 'Trials n'), start => [1, Math.max(30, start * 2)], 10)
  // 30 and "30%" mean 0.3.
  const share = (value: unknown): unknown => (Array.isArray(value) ? value.map(share) : typeof value === 'string' && value.includes('%') ? (number(value) ?? 0) / 100 : value)
  const p = slider(share(chance), 'p', say(ko, '성공 확률 p', 'Chance p'), () => [0, 1], 0.5)
  const scale = p.value > 1 || p.max > 1 ? 100 : 1
  const part = (value: number) => Math.min(1, Math.max(0, Number((value / scale).toPrecision(10))))
  const [low, high] = [scale === 100 && p.max <= 1 ? 0 : part(p.min), scale === 100 && p.max <= 1 ? 1 : part(p.max)]
  const k = number(pick(given, 'k', 'x', 'successes'))
  const size = whole(n.value)

  return {
    k: k !== null && k >= 0 && k <= size ? Math.round(k) : null,
    n: { ...n, max: Math.max(size, whole(n.max), 2), min: Math.min(size, whole(n.min)), step: 1, value: size },
    p: { ...p, max: high > low ? high : 1, min: high > low ? low : 0, step: Math.min(0.01, roundStep((high > low ? high - low : 1) / 100)), value: part(p.value) }
  }
}

export default function Binomial({ raw, type }: DrawProps) {
  const ko = useKo()
  const words = useMemo(() => heading(raw), [raw])
  const spec = useMemo(() => readBinomial(raw, ko), [ko, raw])
  const params = useMemo(() => [spec.n, spec.p], [spec])
  const { onReset, set, values } = useSliders(params)
  const [picked, setPicked] = useState(spec.k)
  const [n, p] = [Math.round(values.n!), values.p!]
  const chances = useMemo(() => binomialAll(n, p), [n, p])

  const upTo = useMemo(() => {
    let sum = 0

    return chances.map(chance => Math.min(1, (sum += chance)))
  }, [chances])

  const k = picked !== null && picked <= n ? picked : null

  return (
    <DrawFrame
      controls={<Sliders onChange={set} params={params} values={values} />}
      note={words.note}
      onReset={onReset}
      summary={
        <>
          <span>
            {say(ko, '평균', 'Mean')} np = <b>{show(n * p)}</b>
          </span>
          <span>
            {say(ko, '표준편차', 'SD')} √(np(1−p)) = <b>{show(Math.sqrt(n * p * (1 - p)))}</b>
          </span>
          {k !== null && (
            <>
              <span>
                P(X = {k}) = <b>{probability(chances[k]!)}</b>
              </span>
              <span>
                P(X ≤ {k}) = <b>{probability(upTo[k]!)}</b>
              </span>
            </>
          )}
        </>
      }
      table={() => ({ head: ['k', 'P(X = k)', 'P(X ≤ k)'], rows: chances.map((chance, index) => [String(index), chance < 1e-4 && chance > 0 ? chance.toExponential(2) : chance.toFixed(4), upTo[index]!.toFixed(4)]) })}
      title={words.title}
    >
      {width => <Sticks chances={chances} k={k} ko={ko} label={words.title || type} mean={n * p} pick={setPicked} sd={Math.sqrt(n * p * (1 - p))} upTo={upTo} width={width} />}
    </DrawFrame>
  )
}

interface SticksProps {
  chances: number[]
  k: null | number
  ko: boolean
  label: string
  mean: number
  pick: (k: null | number) => void
  sd: number
  upTo: number[]
  width: number
}

function Sticks({ chances, k, ko, label, mean, pick: choose, sd, upTo, width }: SticksProps) {
  const [hover, setHover] = useState<null | number>(null)
  const n = chances.length - 1
  // Of hundreds of bars only those that can be seen.
  const first = n <= 50 ? 0 : Math.max(0, Math.floor(mean - 4.5 * sd) - 1)
  const last = n <= 50 ? n : Math.min(n, Math.ceil(mean + 4.5 * sd) + 1)
  const shown = chances.slice(first, last + 1)
  const ticks = niceTicks(0, Math.max(...chances), 4)
  const left = Math.max(...ticks.map(tick => textWidth(tickText(tick)))) + PAD * 1.5
  const height = 268
  const [top, bottom] = [44, height - 40]
  const band = (width - left - PAD) / shown.length
  const x = (value: number) => left + band * (value - first + 0.5)
  const y = (chance: number) => bottom - (chance / ticks.at(-1)!) * (bottom - top)
  const at = hover ?? k
  const every = Math.max(1, [1, 2, 5, 10, 20, 50, 100].find(step => step * band >= textWidth(String(last)) + 8) ?? 100)
  const said = `${say(ko, '평균', 'Mean')} ${show(mean)}`
  const half = textWidth(said) / 2 + 4

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={stepKeys(shown.length, at === null ? null : at - first, next => setHover(next === null ? null : next + first))}
      onLeave={() => setHover(null)}
      onMove={px => setHover(px < left || px > width - PAD ? null : Math.min(last, first + Math.floor((px - left) / band)))}
      onPointerDown={event => {
        const box = event.currentTarget.getBoundingClientRect()
        const px = ((event.clientX - box.left) * width) / (box.width || width)
        const next = first + Math.floor((px - left) / band)

        if (px >= left && next <= last) {
          choose(next === k ? null : next)
        }
      }}
      tip={
        hover !== null && chances[hover] !== undefined
          ? {
              gap: band / 2 + 8,
              rows: [
                { name: `P(X = ${hover})`, value: probability(chances[hover]) },
                { name: `P(X ≤ ${hover})`, value: probability(upTo[hover]!) }
              ],
              title: `k = ${hover}`,
              x: x(hover),
              y: y(chances[hover])
            }
          : null
      }
      width={width}
    >
      {ticks.map(tick => (
        <g key={tick}>
          <line stroke={GRID} strokeWidth={tick === 0 ? 1.5 : 1} x1={left} x2={width - PAD} y1={y(tick)} y2={y(tick)} />
          <Label anchor="end" x={left - PAD} y={y(tick) + 4}>
            {tickText(tick)}
          </Label>
        </g>
      ))}
      <Label anchor="start" x={0} y={12}>
        P(X = k)
      </Label>
      {shown.map((chance, index) => {
        const value = first + index

        return (
          <rect
            fill="var(--chart-1)"
            // Everything up to the chosen bar stays: that is what P(X ≤ k) adds up.
            fillOpacity={at === null || at === value ? 1 : value < at ? 0.55 : 0.2}
            height={Math.max(chance > 0 ? 0.75 : 0, bottom - y(chance))}
            key={value}
            rx={Math.min(4, band / 4, (bottom - y(chance)) / 2)}
            width={Math.min(44, Math.max(1, band - (band > 5 ? 2 : 0.5)))}
            x={x(value) - Math.min(44, Math.max(1, band - (band > 5 ? 2 : 0.5))) / 2}
            y={Math.min(bottom - (chance > 0 ? 0.75 : 0), y(chance))}
          />
        )
      })}
      {shown.map((_chance, index) =>
        (first + index) % every === 0 ? (
          <Label key={index} x={x(first + index)} y={bottom + 16}>
            {first + index}
          </Label>
        ) : null
      )}
      <Label x={(left + width) / 2} y={height - 4}>
        {say(ko, '성공 횟수 k', 'Successes k')}
      </Label>
      <line stroke={INK} strokeDasharray="4 3" strokeWidth={1.25} x1={x(mean)} x2={x(mean)} y1={top - 12} y2={bottom} />
      {sd > 0 && (
        <g>
          <line stroke={INK} strokeWidth={1.25} x1={Math.max(left, x(mean - sd))} x2={Math.min(width - PAD, x(mean + sd))} y1={top - 12} y2={top - 12} />
          {[mean - sd, mean + sd].filter(end => x(end) >= left && x(end) <= width - PAD).map(end => (
            <line key={end} stroke={INK} strokeWidth={1.25} x1={x(end)} x2={x(end)} y1={top - 16} y2={top - 8} />
          ))}
        </g>
      )}
      <text fill={INK} fontSize={FONT} textAnchor="middle" x={Math.min(width - half, Math.max(left + half + 32, x(mean)))} y={top - 24}>
        <tspan fontWeight={600}>{said}</tspan>
        {sd > 0 && ' ± σ'}
      </text>
    </PlotFrame>
  )
}
