import './play.css'

import { useMemo, useState } from 'react'

import { number, pick, text } from '../fields'
import { DrawFrame, say, StepPlayer, useKo, useSteps } from '../frame'
import type { DrawProps } from '../index'
import { clip, INK, MUTED, textWidth } from '../plot'

import { compareItems, inOrder, type Item, MOST_CELLS, named, readItems, searchSentence, searchSteps, type Way } from './search-steps'

const CELL = 34
const ROW = 74

/** Looking something up in a row of cells, halving it or going one by one. */
export default function Search({ raw, type }: DrawProps) {
  const ko = useKo()
  const given = useMemo(() => readItems(raw), [raw])
  const said = [type, ...['method', 'algorithm', 'algo', 'search', 'name', 'title'].map(name => text(raw[name]))].join(' ')
  const [way, setWay] = useState<Way>(/linear|sequential|순차|선형/i.test(said) ? 'linear' : 'binary')
  const items = useMemo(() => (way === 'binary' && !inOrder(given) ? [...given].sort(compareItems) : given).slice(0, MOST_CELLS), [given, way])
  const numeric = typeof items[0] === 'number'
  const wanted = pick(raw, 'target', 'find', 'key', 'goal', 'query', 'lookfor', 'x', 'value')
  const first: Item = (numeric ? number(wanted) : text(wanted)) || (numeric && number(wanted) === 0 ? 0 : (items[Math.floor(items.length * 0.7)] ?? 0))
  const [target, setTarget] = useState<Item>(first)
  // What is being typed, which may be half a number.
  const [draft, setDraft] = useState(String(first))

  if (items.length === 0) {
    throw new Error('Give the list in "data" and what to find in "target". Example: {"type":"search","data":[3,8,15,22,27],"target":22,"method":"binary"}')
  }

  const looks = useMemo(() => searchSteps(items, target, way), [items, target, way])
  const other = useMemo(() => searchSteps(way === 'binary' ? given.slice(0, MOST_CELLS) : [...given].sort(compareItems).slice(0, MOST_CELLS), target, way === 'binary' ? 'linear' : 'binary').filter(look => look.at !== undefined).length, [given, target, way])
  const steps = useSteps(looks.length, 1500)
  const look = looks[steps.at]!
  const count = looks.slice(0, steps.at + 1).filter(entry => entry.at !== undefined).length
  const ended = steps.at === steps.last
  const sorted = way === 'binary' && !inOrder(given)

  const aim = (next: Item) => {
    steps.go(0)
    setTarget(next)
    setDraft(String(next))
  }

  const picture = (width: number) => {
    const widest = Math.max(...items.map(item => textWidth(named(item)))) + 16
    const cell = Math.min(110, Math.max(CELL, widest))
    const most = Math.max(1, Math.min(items.length, Math.floor(width / cell)))
    const rows = Math.ceil(items.length / most)
    // Rows of about the same length, not one full and one cell left over.
    const across = Math.ceil(items.length / rows)
    const wide = Math.min(Math.max(64, cell), width / across)
    const left = (width - wide * across) / 2
    const height = rows * ROW + 4

    return (
      <div className="chart-plot">
        <svg aria-label={searchSentence(looks, steps.at, items, target, way, ko)} height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
          {items.map((item, index) => {
            const x = left + wide * (index % across)
            const y = Math.floor(index / across) * ROW + 22
            const now = look.at === index
            const hit = now && look.found === 'same'
            const inside = index >= look.low && index <= look.high
            // First, last and middle fall together when the part gets short.
            const ends = way === 'binary' && steps.at > 0 ? [index === look.low && say(ko, '처음', 'low'), index === look.high && say(ko, '끝', 'high')].filter(Boolean).join('·') : ''

            return (
              <g
                className="draw-try-cell"
                key={index}
                onClick={() => aim(item)}
              >
                <rect
                  fill={hit ? 'var(--chart-3)' : now ? 'var(--chart-1)' : 'var(--chart-soft)'}
                  fillOpacity={inside ? 1 : 0.35}
                  height={CELL}
                  rx={8}
                  stroke={now ? 'none' : 'var(--chart-line)'}
                  strokeOpacity={inside ? 1 : 0.4}
                  width={wide - 5}
                  x={x + 2.5}
                  y={y}
                />
                <text fill={now ? '#1d1d1f' : inside ? INK : MUTED} fillOpacity={inside ? 1 : 0.55} fontSize={12} fontWeight={now ? 700 : 400} textAnchor="middle" x={x + wide / 2} y={y + CELL / 2 + 4}>
                  {clip(named(item), wide - 12)}
                </text>
                {now && (
                  <text fill={INK} fontSize={11} fontWeight={600} textAnchor="middle" x={x + wide / 2} y={y - 7}>
                    {hit ? say(ko, '찾음', 'found') : way === 'binary' ? say(ko, '가운데', 'mid') : say(ko, '여기', 'here')}
                  </text>
                )}
                <text fill={MUTED} fontSize={10} textAnchor="middle" x={x + wide / 2} y={y + CELL + 13}>
                  {ends || index + 1}
                </text>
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
          <StepPlayer steps={steps} />
          <div className="draw-try-choices">
            {(['binary', 'linear'] as const).map(entry => (
              <button
                aria-pressed={entry === way}
                className="draw-try-choice"
                key={entry}
                onClick={() => {
                  steps.go(0)
                  setWay(entry)
                }}
                type="button"
              >
                {entry === 'binary' ? say(ko, '이진 탐색', 'Binary') : say(ko, '순차 탐색', 'Linear')}
              </button>
            ))}
            <label className="draw-try-field">
              {say(ko, '찾을 값', 'Find')}
              <input
                onChange={event => {
                  const next = numeric ? number(event.target.value) : event.target.value.trim()

                  if (next !== null && next !== '') {
                    aim(next)
                  }

                  setDraft(event.target.value)
                }}
                type={numeric ? 'number' : 'text'}
                value={draft}
              />
            </label>
          </div>
        </>
      }
      note={[
        text(pick(raw, 'note', 'text')),
        sorted ? say(ko, '이진 탐색은 순서대로 놓인 목록에서만 되기 때문에 먼저 정렬했어요.', 'Binary search needs a sorted list, so it was put in order first.') : '',
        given.length > MOST_CELLS ? say(ko, `${given.length}개 가운데 ${MOST_CELLS}개만 보여 줘요.`, `Showing ${MOST_CELLS} of ${given.length}.`) : ''
      ]
        .filter(Boolean)
        .join(' ')}
      onReset={(steps.at > 0 || target !== first) && (() => aim(first))}
      summary={
        <>
          <span aria-live="polite" className="draw-try-says">
            {searchSentence(looks, steps.at, items, target, way, ko)}
          </span>
          <span>
            {say(ko, '비교', 'Comparisons')} <b>{say(ko, `${count}번`, String(count))}</b>
          </span>
          {ended && (
            <span>
              {way === 'binary' ? say(ko, '순차 탐색이라면', 'Linear search would take') : say(ko, '정렬하고 이진 탐색을 하면', 'Binary search on the sorted list would take')} <b>{say(ko, `${other}번`, String(other))}</b>
            </span>
          )}
        </>
      }
      title={text(raw.title) || (way === 'binary' ? say(ko, '이진 탐색', 'Binary search') : say(ko, '순차 탐색', 'Linear search'))}
    >
      {picture}
    </DrawFrame>
  )
}
