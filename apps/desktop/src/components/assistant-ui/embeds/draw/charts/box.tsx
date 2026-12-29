import { useMemo, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { pick, type Raw, show, text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { FONT, GRID, INK, Label, MUTED, PAD, PlotFrame, stepKeys, textWidth } from '../plot'

import { Lines, measure, plain, spread, tickText, wrapText } from './parts'
import { heading, readGroups, signed } from './read'
import { type Box, boxOf } from './stats'

export interface BoxSpec {
  boxes: (Box & { name: string })[]
  note: string
  title: string
  unit: string
  xLabel: string
}

/** {min, q1, median, q3, max} written out instead of the values behind them. */
function summed(raw: Raw | undefined): Box | null {
  if (!raw) {
    return null
  }

  const read = (...names: string[]) => signed(pick(raw, ...names))
  const [low, q1, median, q3, high] = [read('min', 'low', 'minimum'), read('q1', 'Q1', 'lower'), read('median', 'med', 'q2', 'Q2'), read('q3', 'Q3', 'upper'), read('max', 'high', 'maximum')]

  if (low === null || q1 === null || median === null || q3 === null || high === null || !(low <= q1 && q1 <= median && median <= q3 && q3 <= high)) {
    return null
  }

  const outliers = raw.outliers

  return { count: null, high, low, mean: read('mean', 'average', 'avg'), median, outliers: (Array.isArray(outliers) ? outliers.map(signed) : []).filter(value => value !== null), q1, q3 }
}

export function readBoxes(raw: Raw): BoxSpec {
  const { groups, names } = readGroups(raw)
  // One name per list, given beside the lists, is the name of the box.
  const beside = groups.length > 1 && groups.every((entry, index) => entry.name === String(index + 1)) && names.length === groups.length ? names : null
  const alone = summed(raw)

  const boxes = alone
    ? [{ ...alone, name: text(raw.name) }]
    : groups.slice(0, 20).flatMap((entry, index) => {
        const values = entry.data.filter(value => value !== null)
        const box = summed(entry.raw) ?? (values.length > 0 ? boxOf(values) : null)

        return box ? [{ ...box, name: beside?.[index] ?? entry.name }] : []
      })

  if (boxes.length === 0) {
    throw new Error('A box plot needs the values of each group: {"type":"box","series":[{"name":"A반","data":[55,62,70,80]}]}')
  }

  return { ...heading(raw), boxes, xLabel: text(pick(raw, 'xlabel', 'ylabel')) }
}

/** Boxes lying down, so names of any length fit beside them. */
export default function BoxPlot({ raw, type }: DrawProps) {
  const spec = useMemo(() => readBoxes(raw), [raw])
  const ko = useKo()
  const words = wordsOf(ko)

  return (
    <DrawFrame
      note={spec.note}
      summary={
        <>
          <span>{say(ko, '상자: 가운데 50% (Q1 ~ Q3)', 'Box: middle 50% (Q1 to Q3)')}</span>
          <span>{say(ko, '굵은 선: 중앙값', 'Thick line: median')}</span>
          <span>{say(ko, '수염: 상자에서 1.5 × IQR 안의 끝 값', 'Whiskers: last values within 1.5 × IQR')}</span>
          {spec.boxes.some(box => box.outliers.length > 0) && <span>{say(ko, '○: 이상값', '○: outliers')}</span>}
        </>
      }
      table={() => ({
        head: ['', 'n', words.low, 'Q1', words.median, 'Q3', words.high, 'IQR', words.mean, words.outliers],
        rows: spec.boxes.map(box => [box.name, plain(box.count), plain(box.low), plain(box.q1), plain(box.median), plain(box.q3), plain(box.high), plain(box.q3 - box.q1), plain(box.mean), box.outliers.map(plain).join(', ')])
      })}
      title={spec.title}
    >
      {width => <Boxes label={spec.title || type} spec={spec} width={width} />}
    </DrawFrame>
  )
}

const wordsOf = (ko: boolean) => ({
  high: say(ko, '위 수염', 'Upper whisker'),
  low: say(ko, '아래 수염', 'Lower whisker'),
  mean: say(ko, '평균', 'Mean'),
  median: say(ko, '중앙값', 'Median'),
  outliers: say(ko, '이상값', 'Outliers')
})

function Boxes({ label, spec, width }: { label: string; spec: BoxSpec; width: number }) {
  const ko = useKo()
  const words = wordsOf(ko)
  const [at, setAt] = useState<null | number>(null)
  const { boxes } = spec
  const alone = boxes.length === 1
  const named = boxes.some(box => box.name)
  const names = boxes.map(box => wrapText(box.name, Math.min(140, width * 0.26), boxes.length > 8 ? 2 : 3))
  const left = named ? Math.max(...names.flat().map(textWidth), 0) + PAD * 2 : PAD
  const values = boxes.flatMap(box => [box.low, box.high, ...box.outliers])
  const [low, high] = [Math.min(...values), Math.max(...values)]
  const ticks = niceTicks(...(low === high ? [low - 1, high + 1] : [low, high]) as [number, number], width < 480 ? 4 : 6)
  const last = textWidth(tickText(ticks.at(-1)!)) / 2
  const right = width - Math.max(PAD, last)
  const from = left + (named ? 10 : textWidth(tickText(ticks[0]!)) / 2)
  const row = alone ? 110 : boxes.length > 8 ? 36 : 48
  const top = PAD
  const bottom = top + row * boxes.length
  const axis = spec.xLabel || (spec.unit ? `(${spec.unit})` : '')
  const height = bottom + (axis ? 40 : 24)
  const thick = Math.min(alone ? 40 : 24, row * 0.6)
  const x = (value: number) => from + ((value - ticks[0]!) / (ticks.at(-1)! - ticks[0]!)) * (right - from)
  const middle = (index: number) => top + row * (index + 0.5) + (alone ? 10 : 0)
  const box = at === null ? undefined : boxes[at]

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={stepKeys(boxes.length, at, setAt)}
      onLeave={() => setAt(null)}
      onMove={(_x, y) => setAt(y < top || y > bottom ? null : Math.min(boxes.length - 1, Math.floor((y - top) / row)))}
      tip={
        box
          ? {
              gap: (x(box.high) - x(box.low)) / 2 + 12,
              rows: [
                { name: words.high, value: measure(box.high, spec.unit) },
                { name: 'Q3', value: measure(box.q3, spec.unit) },
                { name: words.median, value: measure(box.median, spec.unit) },
                { name: 'Q1', value: measure(box.q1, spec.unit) },
                { name: words.low, value: measure(box.low, spec.unit) },
                ...(box.mean === null ? [] : [{ name: words.mean, value: measure(box.mean, spec.unit) }]),
                ...(box.outliers.length > 0 ? [{ name: words.outliers, value: box.outliers.slice(0, 3).map(value => show(value)).join(', ') + (box.outliers.length > 3 ? ` +${box.outliers.length - 3}` : '') }] : []),
                ...(box.count === null ? [] : [{ name: say(ko, '개수', 'n'), value: show(box.count) }])
              ],
              title: box.name,
              x: (x(box.low) + x(box.high)) / 2,
              y: middle(at!) - thick / 2
            }
          : null
      }
      width={width}
    >
      {ticks.map(tick => (
        <g key={tick}>
          <line stroke={GRID} x1={x(tick)} x2={x(tick)} y1={top} y2={bottom} />
          <Label x={x(tick)} y={bottom + 16}>
            {tickText(tick)}
          </Label>
        </g>
      ))}
      {axis && (
        <Label x={(from + right) / 2} y={height - 4}>
          {axis}
        </Label>
      )}
      {boxes.map((entry, index) => {
        const y = middle(index)
        const [a, b] = [x(entry.q1), x(entry.q3)]

        return (
          <g key={index} opacity={at === null || at === index ? 1 : 0.45}>
            {named && <Lines anchor="end" ink={at === index} lines={names[index]!} x={left - PAD} y={y} />}
            <line stroke="var(--chart-1)" strokeWidth={2} x1={x(entry.low)} x2={a} y1={y} y2={y} />
            <line stroke="var(--chart-1)" strokeWidth={2} x1={b} x2={x(entry.high)} y1={y} y2={y} />
            {[entry.low, entry.high].map((end, side) => (
              <line key={side} stroke="var(--chart-1)" strokeLinecap="round" strokeWidth={2} x1={x(end)} x2={x(end)} y1={y - thick / 4} y2={y + thick / 4} />
            ))}
            {b - a > 0.5 && <rect fill="var(--chart-surface)" height={thick} rx={4} width={b - a} x={a} y={y - thick / 2} />}
            <rect fill="var(--chart-1)" fillOpacity={0.18} height={thick} rx={Math.min(4, (b - a) / 2)} stroke="var(--chart-1)" strokeWidth={2} width={Math.max(0.5, b - a)} x={a} y={y - thick / 2} />
            <line stroke={INK} strokeWidth={3} x1={x(entry.median)} x2={x(entry.median)} y1={y - thick / 2} y2={y + thick / 2} />
            {entry.outliers.slice(0, 200).map((value, order) => (
              <circle cx={x(value)} cy={y} fill="var(--chart-surface)" key={order} r={4} stroke="var(--chart-1)" strokeWidth={2} />
            ))}
          </g>
        )
      })}
      {alone && <Five box={boxes[0]!} right={right} words={words} x={x} y={middle(0) - thick / 2} />}
    </PlotFrame>
  )
}

/** The five numbers of a single box, written above it and moved apart where they would touch. */
function Five({ box, right, words, x, y }: { box: Box; right: number; words: ReturnType<typeof wordsOf>; x: (value: number) => number; y: number }) {
  const marks: [string, number][] = [
    [words.low, box.low],
    ['Q1', box.q1],
    [words.median, box.median],
    ['Q3', box.q3],
    [words.high, box.high]
  ]
  const widths = marks.map(([name, value]) => Math.max(textWidth(name), textWidth(show(value)) * 1.08))
  const spots = spread(marks.map(([, value]) => x(value)), widths, 0, right + PAD, 10)

  return marks.map(([name, value], index) => (
    <g key={index}>
      <path d={`M${spots[index]} ${y - 16}L${x(value)} ${y - 4}`} stroke={MUTED} strokeWidth={0.75} />
      <text fill={MUTED} fontSize={FONT} textAnchor="middle" x={spots[index]} y={y - 34}>
        {name}
      </text>
      <text fill={INK} fontSize={FONT} fontWeight={600} textAnchor="middle" x={spots[index]} y={y - 20}>
        {show(value)}
      </text>
    </g>
  ))
}
