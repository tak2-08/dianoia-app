import { useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

import { list, number, type Param, pick, type Raw, show, text } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { clip, FONT, GRID, INK, Label, MUTED, PAD, PlotFrame, stepKeys, textWidth } from '../plot'

import { countTicks, measure, plain, tickText } from './parts'
import { type Group, heading, readGroups } from './read'
import { type Bins, binsOf, mean, quantile, sampleDeviation, usualCount } from './stats'

/** "50-60", "10대", "30 이상", "<5" or a bare number: the name of a bin, not of a person or a thing. */
const STRETCH = /^\s*(?:[<>≤≥~]?\s*-?\d[\d.,]*\s*(?:[-~–]|to\b|대|이상|이하|미만|초과|$)|[<>≤≥~])/

export interface HistogramSpec {
  /** Counted already: names of the bins and how many in each. */
  counted: null | { counts: number[]; names: string[] }
  groups: { name: string; values: number[] }[]
  note: string
  title: string
  unit: string
  wanted: null | number
  xLabel: string
}

export function readHistogram(raw: Raw): HistogramSpec {
  const edges = list(raw.bins).map(number)
  const ranged = Array.isArray(raw.bins) && raw.bins.length > 1
  const asCounts = pick(raw, 'counts', 'frequency', 'frequencies', 'freq')
  const read = readGroups(asCounts === undefined ? raw : { ...raw, data: asCounts, series: undefined })
  const names = read.names.length > 0 || !ranged ? read.names : (raw.bins as unknown[]).map(text)
  const clean = (entry: Group) => entry.data.filter(value => value !== null)
  const first = read.groups[0]
  const between = ranged && edges.every(edge => edge !== null) && first && edges.length === first.data.length + 1
  const spans = between ? edges.slice(1).map((edge, index) => `${edges[index]}–${edge}`) : names
  const counts = first?.data ?? []
  const looksCounted = counts.length > 1 && spans.length === counts.length && spans.every(name => STRETCH.test(name)) && counts.every(value => value === null || (value >= 0 && Number.isInteger(value)))
  const counted = read.groups.length === 1 && (looksCounted || (asCounts !== undefined && spans.length === counts.length))
  const groups = read.groups.map(entry => ({ name: entry.name, values: clean(entry) })).filter(entry => entry.values.length > 0).slice(0, 12)

  if (groups.length === 0) {
    throw new Error('A histogram needs a list of numbers: {"type":"histogram","data":[55,62,68,71,73,88],"bins":5}')
  }

  const bins = ranged ? edges.length - 1 : number(pick(raw, 'bins', 'bincount', 'nbins', 'count'))

  return {
    ...heading(raw),
    counted: counted ? { counts: counts.map(value => value ?? 0), names: spans } : null,
    groups,
    wanted: bins !== null && bins >= 1 ? Math.min(30, Math.round(bins)) : null,
    xLabel: text(pick(raw, 'xlabel', 'xtitle')) || (typeof raw.x === 'string' && !/[,|]/.test(raw.x) ? raw.x : '')
  }
}

export default function Histogram({ raw, type }: DrawProps) {
  const spec = useMemo(() => readHistogram(raw), [raw])

  return spec.counted ? <Counted spec={spec} type={type} /> : <Values spec={spec} type={type} />
}

function Counted({ spec, type }: { spec: HistogramSpec; type: string }) {
  const ko = useKo()
  const { counts, names } = spec.counted!
  const total = counts.reduce((sum, count) => sum + count, 0)
  const most = counts.indexOf(Math.max(...counts))

  return (
    <DrawFrame
      note={spec.note}
      summary={
        <>
          <span>
            {say(ko, '전체', 'Total')} <b>{show(total)}</b>
          </span>
          <span>
            {say(ko, '가장 많은 구간', 'Most in')} <b>{names[most]}</b> ({show(counts[most]!)})
          </span>
        </>
      }
      table={() => ({ head: [say(ko, '구간', 'Range'), say(ko, '개수', 'Count')], rows: names.map((name, index) => [name, plain(counts[index])]) })}
      title={spec.title}
    >
      {width => <Columns counts={counts} label={spec.title || type} names={names} spec={spec} width={width} />}
    </DrawFrame>
  )
}

function Values({ spec, type }: { spec: HistogramSpec; type: string }) {
  const ko = useKo()
  const [chosen, setChosen] = useState(0)
  const { values } = spec.groups[chosen]!

  const params = useMemo((): Param[] => {
    const [low, high] = [Math.min(...values), Math.max(...values)]
    const start = low === high ? 1 : (spec.wanted ?? usualCount(values))
    // Whole numbers have no more bins than there are numbers.
    const limit = values.every(Number.isInteger) ? high - low + 1 : Infinity
    const value = Math.min(start, limit)

    return [{ label: say(ko, '구간 수', 'Bins'), max: Math.min(limit, 30, Math.max(12, value * 2)), min: 1, name: 'bins', step: 1, unit: '', value }]
  }, [ko, spec.wanted, values])

  const sliders = useSliders(params)
  const bins = useMemo(() => binsOf(values, Math.min(params[0]!.max, sliders.values.bins ?? params[0]!.value)), [params, sliders.values.bins, values])
  const sorted = useMemo(() => [...values].sort((a, b) => a - b), [values])
  const middle = mean(values)
  const deviation = sampleDeviation(values)

  const figures: [string, string][] = [
    [say(ko, '개수', 'n'), show(values.length)],
    [say(ko, '평균', 'Mean'), measure(middle, spec.unit)],
    [say(ko, '중앙값', 'Median'), measure(quantile(sorted, 0.5), spec.unit)],
    [say(ko, '표준편차(표본)', 'SD (sample)'), deviation === null ? '–' : measure(deviation, spec.unit)]
  ]

  return (
    <DrawFrame
      controls={params[0]!.max > 1 && <Sliders onChange={sliders.set} params={params} values={sliders.values} />}
      legend={
        spec.groups.length > 1 && (
          <div className="chart-legend">
            {spec.groups.map((entry, index) => (
              <button aria-pressed={index === chosen} className={cn('draw-choice', index === chosen && 'draw-chosen')} key={index} onClick={() => setChosen(index)} type="button">
                {entry.name}
              </button>
            ))}
          </div>
        )
      }
      note={spec.note}
      onReset={sliders.onReset}
      summary={figures.map(([name, value]) => (
        <span key={name}>
          {name} <b>{value}</b>
        </span>
      ))}
      table={() => ({ head: [say(ko, '구간', 'Range'), say(ko, '개수', 'Count'), '%'], rows: bins.counts.map((count, index) => [stretch(bins, index, ko), String(count), plain((count / values.length) * 100)]) })}
      title={spec.title}
    >
      {width => <Columns bins={bins} counts={bins.counts} label={spec.title || type} middle={middle} names={bins.counts.map((_count, index) => stretch(bins, index, ko))} spec={spec} width={width} />}
    </DrawFrame>
  )
}

/** "60 이상 70 미만"; the last bin holds its upper edge too. */
export function stretch({ counts, each, edges }: Bins, index: number, ko: boolean): string {
  const [from, to] = [show(edges[index]!), show(edges[index + 1]!)]
  const last = index === counts.length - 1

  return each ? show(counts.length === 1 ? (edges[0]! + edges[1]!) / 2 : edges[index]!) : ko ? `${from} 이상 ${to} ${last ? '이하' : '미만'}` : `${from} ≤ x ${last ? '≤' : '<'} ${to}`
}

function Columns({ bins, counts, label, middle, names, spec, width }: { bins?: Bins; counts: number[]; label: string; middle?: number; names: string[]; spec: HistogramSpec; width: number }) {
  const ko = useKo()
  const [at, setAt] = useState<null | number>(null)
  const total = counts.reduce((sum, count) => sum + count, 0)
  const ticks = countTicks(Math.max(...counts))
  const left = Math.max(...ticks.map(tick => textWidth(tickText(tick)))) + PAD * 1.5
  const right = width - Math.max(PAD, bins ? 14 : 0)
  const height = 264
  const axis = spec.xLabel || (spec.unit ? `(${spec.unit})` : '')
  const top = 30
  const bottom = height - (axis ? 40 : 24)
  const band = (right - left) / counts.length
  const y = (count: number) => bottom - (count / ticks.at(-1)!) * (bottom - top)
  const edges = bins && !bins.each ? bins.edges : null
  const marks = edges ? edges.map(show0) : bins ? names : names.map(name => clip(name, Math.max(44, band * 2)))
  const every = Math.max(1, Math.ceil((Math.max(...marks.map(textWidth)) + 10) / band))
  const spot = middle === undefined || !bins ? null : left + ((middle - bins.edges[0]!) / (bins.edges.at(-1)! - bins.edges[0]!)) * (right - left)
  const shift = bins?.each && counts.length > 1 ? band / 2 : 0
  const said = middle === undefined ? '' : `${say(ko, '평균', 'Mean')} ${measure(middle, spec.unit)}`
  const half = textWidth(said) / 2

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={stepKeys(counts.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={x => setAt(x < left || x > right ? null : Math.min(counts.length - 1, Math.floor((x - left) / band)))}
      tip={
        at === null || counts[at] === undefined
          ? null
          : {
              gap: band / 2 + 8,
              rows: [
                { name: say(ko, '개수', 'Count'), value: show(counts[at]) },
                { name: say(ko, '비율', 'Share'), value: `${show((counts[at] / (total || 1)) * 100)}%` }
              ],
              title: names[at] ?? '',
              x: left + band * (at + 0.5),
              y: y(counts[at])
            }
      }
      width={width}
    >
      {ticks.map(tick => (
        <g key={tick}>
          <line stroke={GRID} strokeWidth={tick === 0 ? 1.5 : 1} x1={left} x2={right} y1={y(tick)} y2={y(tick)} />
          <Label anchor="end" x={left - PAD} y={y(tick) + 4}>
            {tickText(tick)}
          </Label>
        </g>
      ))}
      {/* Bars of a histogram stand side by side: only a hairline of surface between them. */}
      {counts.map((count, index) => (
        <rect
          fill="var(--chart-1)"
          fillOpacity={at === null || at === index ? 1 : 0.45}
          height={Math.max(0, bottom - y(count))}
          key={index}
          rx={Math.min(3, band / 4, (bottom - y(count)) / 2)}
          width={counts.length === 1 ? Math.min(160, band) : Math.max(1, band - (band > 6 ? 2 : 0.5))}
          x={counts.length === 1 ? left + Math.max(0, band - 160) / 2 : left + band * index + (band > 6 ? 1 : 0.25)}
          y={y(count)}
        />
      ))}
      {marks.map((mark, index) =>
        index % every === 0 ? (
          <Label key={index} x={left + band * (index + (edges ? 0 : 0.5))} y={bottom + 16}>
            {mark}
          </Label>
        ) : null
      )}
      {axis && (
        <Label x={(left + right) / 2} y={height - 4}>
          {axis}
        </Label>
      )}
      <Label anchor="start" x={0} y={11}>
        {say(ko, '개수', 'Count')}
      </Label>
      {spot !== null && (
        <g>
          <line stroke={INK} strokeDasharray="4 3" strokeWidth={1.5} x1={spot + shift} x2={spot + shift} y1={top - 10} y2={bottom} />
          <text fill={INK} fontSize={FONT} fontWeight={600} textAnchor="middle" x={Math.min(width - half - 4, Math.max(left + half + 20, spot + shift))} y={top - 16}>
            {said}
          </text>
        </g>
      )}
      {at !== null && <line stroke={MUTED} x1={left + band * at} x2={left + band * (at + 1)} y1={bottom} y2={bottom} />}
    </PlotFrame>
  )
}

const show0 = (value: number) => (Math.abs(value) >= 1e5 ? tickText(value) : show(value))
