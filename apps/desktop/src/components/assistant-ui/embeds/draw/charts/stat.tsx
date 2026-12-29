import './data.css'

import { type CSSProperties, useMemo } from 'react'

import { isRaw, list, number, numbers, pick, type Raw, show, text, withUnit } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'

import { measure } from './parts'
import { heading } from './read'

export interface Stat {
  /** As written, without its sign: "8%". */
  change: string
  /** 1 up, -1 down, 0 unchanged, null when nothing was said. */
  direction: -1 | 0 | 1 | null
  /** Whether that direction is welcome: falling costs are. */
  good: boolean | null
  hint: string
  name: string
  trend: number[]
  value: string
}

/** Things people are glad to see fall. */
const UNWELCOME = /비용|지출|원가|부채|이탈|오류|에러|불량|지연|손실|반품|실업|사고|불만|대기|환불|해지|미납|체중|(?:응답|처리|소요|로딩|배송|통근) ?시간|로딩|취소|결함|위험|cost|expense|churn|error|bug|latency|debt|loss|defect|refund|complaint|downtime|bounce|unemploy|(?:response|load(?:ing)?|processing|delivery|lead|commute) time|\bwait|cancel|\brisk/i
/** Things that may be good or bad when they move: time spent, interest, tax. */
const UNCLEAR = /시간|이자|금리|세금|\btime\b|interest|\btax/i
const DOWN = /^\s*[-−–▼▽↓△]|감소|하락|줄|내려|\b(?:down|decrease|decline|fell|drop)/i
const UP = /^\s*[+▲↑]|증가|상승|늘|올라|\b(?:up|increase|rise|rose|grew|growth)/i

export function readChange(value: unknown): Pick<Stat, 'change' | 'direction'> {
  const written = typeof value === 'number' ? show(value).replace(/^(?=\d)/, value > 0 ? '+' : '') : text(value)

  if (!written) {
    return { change: '', direction: null }
  }

  const size = number(written.replace(/^\s*[-−–+▲△▼▽↑↓]\s*/, '').replace(/\s*(?:증가|감소|상승|하락|up|down)$/i, ''))
  const direction = size === 0 ? 0 : DOWN.test(written) ? -1 : UP.test(written) ? 1 : size === null ? null : 1
  const change = written.replace(/^\s*[-−–+▲△▼▽↑↓]\s*/, '').replace(/\s*(?:증가|감소|상승|하락|\bup|\bdown|increase|decrease)\s*$/i, '')

  return { change, direction }
}

const figure = (value: unknown, unit: string) => (typeof value === 'number' ? measure(value, unit) : /\d$/.test(text(value)) ? withUnit(text(value), unit) : text(value))

function stat(name: string, value: unknown, change: unknown, raw: Raw, shared: Raw): Stat[] {
  // "1.2억 (+8%)" says both at once.
  const both = change === undefined && typeof value === 'string' ? /^(.*\S)\s*\(\s*([-−+▲△▼▽↑↓][^)]*)\)$/.exec(value) : null
  const moved = readChange(both?.[2] ?? change)
  const wanted = text(pick(raw, 'good', 'better', 'goodwhen')).toLowerCase()
  const told = wanted !== '' || raw.inverse === true || raw.inverted === true
  const upIsGood = /down|low|감소|낮/.test(wanted) || raw.inverse === true || raw.inverted === true ? false : /up|high|증가|높/.test(wanted) ? true : !UNWELCOME.test(name)
  const said = figure(both?.[1] ?? value, text(raw.unit) || text(shared.unit))

  // A word without a name or a digit is not a figure.
  return name === '' && !/\d/.test(said)
    ? []
    : [
        {
          ...moved,
          good: moved.direction && (told || UNWELCOME.test(name) || !UNCLEAR.test(name)) ? moved.direction > 0 === upIsGood : null,
          hint: text(pick(raw, 'note', 'text', 'description', 'hint', 'subtitle', 'period')),
          name,
          trend: numbers(pick(raw, 'trend', 'history', 'sparkline')).slice(-60),
          value: said || '–'
        }
      ]
}

const NAMES = ['name', 'label', 'title', 'metric', 'x'] as const
const VALUES = ['value', 'number', 'amount', 'data', 'y'] as const
const CHANGES = ['change', 'delta', 'diff', 'growth', 'changepercent', 'trendvalue'] as const

export function readStats(raw: Raw): Stat[] {
  const source = [raw.items, raw.stats, raw.metrics, raw.kpis, raw.series, raw.data, raw.values, raw.cards].find(entry => (Array.isArray(entry) && entry.length > 0) || (isRaw(entry) && Object.keys(entry).length > 0) || typeof entry === 'string')
  const labels = [raw.x, raw.labels, raw.names].map(entry => (Array.isArray(entry) ? entry.map(text) : [])).find(entries => entries.length > 0) ?? []

  const read = (entry: unknown, index: number): Stat[] => {
    if (Array.isArray(entry)) {
      return stat(text(entry[0]), entry[1], entry[2], {}, raw)
    }

    if (isRaw(entry)) {
      const value = pick(entry, ...VALUES)
      // {매출: "1.2억"} names itself.
      const [own] = value === undefined ? Object.entries(entry).filter(([key]) => !(NAMES as readonly string[]).includes(key)) : []

      return stat(text(pick(entry, ...NAMES)) || own?.[0] || (labels[index] ?? ''), Array.isArray(value) ? value.at(-1) : (value ?? own?.[1]), pick(entry, ...CHANGES), Array.isArray(value) ? { trend: value, ...entry } : entry, raw)
    }

    const pair = typeof entry === 'string' ? /^([^:：=]+?)\s*[:：=]\s*(.+)$/.exec(entry) : null

    return stat(pair?.[1] ?? labels[index] ?? '', pair?.[2] ?? entry, undefined, {}, raw)
  }

  const stats =
    source !== undefined
      ? isRaw(source)
        ? Object.entries(source).flatMap(([name, value]) => (isRaw(value) ? read({ name, ...value }, 0) : Array.isArray(value) ? read([name, ...value], 0) : read([name, value], 0)))
        : list(source).slice(0, 24).flatMap(read)
      : pick(raw, 'value', 'number') !== undefined
        ? stat(text(pick(raw, 'name', 'label')), pick(raw, 'value', 'number'), pick(raw, ...CHANGES), { ...raw, note: undefined, text: undefined }, {})
        : []

  if (stats.length === 0) {
    throw new Error('Stat tiles need a name and a value each: {"type":"stat","items":[{"name":"매출","value":"1.2억","change":"+8%"}]}')
  }

  return stats.slice(0, 24)
}

/** A few key figures, large, each with how it moved. */
export default function Stats({ raw }: DrawProps) {
  const ko = useKo()
  const words = useMemo(() => heading(raw), [raw])
  const stats = useMemo(() => readStats(raw), [raw])
  const moved = (entry: Stat) => (entry.direction === null ? '' : entry.direction === 0 ? say(ko, '변화 없음', 'No change') : `${entry.change} ${entry.direction > 0 ? say(ko, '증가', 'up') : say(ko, '감소', 'down')}`)

  const ems = (words: string) => [...words].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e80 ? 1 : 0.62), 0)

  // One size for all figures: the largest at which the longest still fits its tile.
  const size = { '--draw-ems': Math.min(16, Math.max(3, ...stats.map(entry => ems(entry.value)))).toFixed(2) } as CSSProperties

  return (
    <DrawFrame
      note={words.note}
      table={() => ({
        head: [say(ko, '항목', 'Item'), say(ko, '값', 'Value'), say(ko, '변화', 'Change')],
        rows: stats.map(entry => [entry.name, entry.value, entry.direction === null ? entry.change : moved(entry)])
      })}
      title={words.title}
    >
      <dl className="draw-stats" data-few={stats.length <= 2 || undefined} style={size}>
        {stats.map((entry, index) => (
          <div key={index}>
            <dt>{entry.name}</dt>
            <dd className="draw-stat-value">
              <span>{entry.value}</span>
            </dd>
            {(entry.change || entry.direction !== null) && (
              <dd className="draw-stat-change" data-mood={entry.good === null ? undefined : entry.good ? 'good' : 'bad'}>
                {entry.direction !== null && entry.direction !== 0 && (
                  <svg aria-hidden="true" height="9" viewBox="0 0 10 9" width="10">
                    <path d={entry.direction > 0 ? 'M5 .8 9.4 8.2H.6z' : 'M5 8.2.6.8h8.8z'} fill="currentColor" />
                  </svg>
                )}
                <span>{entry.direction === null ? entry.change : moved(entry)}</span>
              </dd>
            )}
            {entry.hint && <dd className="draw-stat-hint">{entry.hint}</dd>}
            {entry.trend.length > 2 && <Trend values={entry.trend} />}
          </div>
        ))}
      </dl>
    </DrawFrame>
  )
}

/** The way there, small: a shape, not something to read values from. */
function Trend({ values }: { values: number[] }) {
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const points = values.map((value, index) => [2 + (index / (values.length - 1)) * 92, high === low ? 12 : 21 - ((value - low) / (high - low)) * 18] as const)

  return (
    <dd aria-hidden="true">
      <svg height="24" viewBox="0 0 100 24" width="100">
        <path d={`M${points.map(point => point.join(' ')).join('L')}`} fill="none" stroke="var(--chart-1)" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
        <circle cx={points.at(-1)![0]} cy={points.at(-1)![1]} fill="var(--chart-1)" r={3} />
      </svg>
    </dd>
  )
}
