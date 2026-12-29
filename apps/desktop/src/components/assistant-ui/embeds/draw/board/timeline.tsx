import { useMemo, useState } from 'react'

import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { GRID, INK, Label, MUTED } from '../plot'

import { Lines, Switch } from './parts'
import { showClock, showMinutes, showReach, showYear } from './read-time'
import { type Moment, placeOf, readTimeline, type Scale, whenLabel } from './read-timeline'
import { roundTicks, spreadWithin } from './spread'
import { BODY, LINE, measure, SMALL, tidyText, wrap } from './words'

/** What happened when, from top to bottom. */
export default function Timeline({ raw }: DrawProps) {
  const ko = useKo()
  const { moments, scale } = useMemo(() => readTimeline(raw), [raw])
  const [spaced, setSpaced] = useState(false)
  const from = scale ? placeOf(moments[0]!, scale) : 0
  const to = scale ? placeOf(moments.at(-1)!, scale) : 0
  const scaled = spaced && to > from
  const labels = moments.map(entry => whenLabel(entry, ko))

  const ended = (entry: Moment) => `${whenLabel(entry, ko)}${entry.when?.kind === 'year' && entry.when.year > 0 ? '년' : ''}`
  const reach = scale === 'clock' ? showMinutes(to - from, ko) : scale ? showReach(moments[0]!.when!, moments.at(-1)!.when!, ko) : ''

  return (
    <DrawFrame
      controls={
        scale &&
        moments.length > 2 &&
        to > from && (
          <Switch on={spaced} onChange={setSpaced}>
            {say(ko, '실제 시간 간격으로 보기', 'Space by real time')}
          </Switch>
        )
      }
      note={tidyText(raw.note)}
      summary={to > from && reach && say(ko, `${ended(moments[0]!)}부터 ${ended(moments.at(-1)!)}까지 ${reach}`, `${labels[0]} to ${labels.at(-1)}: ${reach}`)}
      table={() => ({ head: [say(ko, '때', 'When'), say(ko, '사건', 'Event'), say(ko, '설명', 'About')], rows: moments.map((entry, at) => [labels[at]!, entry.name, entry.about]) })}
      title={tidyText(raw.title)}
    >
      {width => (scaled ? <ScaledTimeline ko={ko} labels={labels} moments={moments} scale={scale} width={width} /> : <TimelineList labels={labels} moments={moments} width={width} />)}
    </DrawFrame>
  )
}

function TimelineList({ labels, moments, width }: { labels: string[]; moments: Moment[]; width: number }) {
  const widest = Math.max(...labels.map(label => measure(label, BODY, 600)))
  // Long dates go above the event instead of squeezing it.
  const beside = widest > 0 && widest <= width * 0.26

  return (
    <ol className="draw-timeline" style={beside ? { gridTemplateColumns: `${Math.ceil(widest) + 1}px 9px 1fr` } : { gridTemplateColumns: '9px 1fr' }}>
      {moments.map((entry, at) => (
        <li key={at}>
          {beside && <span className="draw-when">{labels[at]}</span>}
          <span aria-hidden="true" className="draw-moment" />
          <div className="draw-event">
            {!beside && labels[at] && <span className="draw-when">{labels[at]}</span>}
            <span className="draw-event-name">{entry.name}</span>
            {entry.about && <p>{entry.about}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

const GAP = 12
const LEADER = 26

function ScaledTimeline({ ko, labels, moments, scale, width }: { ko: boolean; labels: string[]; moments: Moment[]; scale: Scale; width: number }) {
  const places = moments.map(entry => placeOf(entry, scale))
  const from = places[0]!
  const to = places.at(-1)!
  const show = (value: number) => (scale === 'clock' ? showClock(value) : showYear(Math.round(value), ko))
  const roughTicks = scale === 'clock' ? hourTicks(from, to) : roundTicks(from, to, 6, true)
  const left = Math.max(...roughTicks.map(tick => measure(show(tick), 11))) + 14
  const room = width - left - LEADER - 14
  const names = moments.map((entry, at) => wrap(`${labels[at]}  ${entry.name}`, room, { most: 3, size: BODY, weight: 600 }))
  const abouts = moments.map(entry => (entry.about ? wrap(entry.about, room, { most: 3, size: SMALL }) : null))
  const sizes = names.map((name, at) => name.height + (abouts[at] ? abouts[at].height + 1 : 0))
  const needed = sizes.reduce((sum, size) => sum + size + GAP, 0)
  const height = Math.max(needed + 8, Math.min(560, 200 + moments.length * 30))
  const half = (BODY * LINE) / 2
  const top = half
  const bottom = height - sizes.at(-1)! + half
  const y = (place: number) => top + ((place - from) / (to - from)) * (bottom - top)
  const centers = spreadWithin(places.map((place, at) => y(place) + sizes[at]! / 2 - half), sizes, GAP, 0, height)

  return (
    <svg aria-label={moments.map((entry, at) => `${labels[at]} ${entry.name}`).join(', ')} height={height} role="img" style={{ display: 'block', overflow: 'visible' }} viewBox={`0 0 ${width} ${height}`} width={width}>
      {roughTicks.map(tick => (
        <g key={tick}>
          <Label anchor="end" x={left - 10} y={y(tick) + 4}>
            {show(tick)}
          </Label>
          <line stroke={GRID} x1={left - 5} x2={left} y1={y(tick)} y2={y(tick)} />
        </g>
      ))}
      <line stroke={GRID} strokeWidth="2" x1={left} x2={left} y1={top} y2={bottom} />
      {moments.map((entry, at) => {
        const start = centers[at]! - sizes[at]! / 2
        const line = start + half
        const from = y(places[at]!)
        const about = abouts[at]

        return (
          <g key={at}>
            <path d={`M${left + 6} ${from}C${left + 18} ${from} ${left + 10} ${line} ${left + LEADER - 4} ${line}`} fill="none" stroke={MUTED} strokeOpacity="0.55" />
            <Lines anchor="start" block={names[at]!} fill={INK} weight={600} x={left + LEADER} y={start + names[at]!.height / 2} />
            {about && <Lines anchor="start" block={about} fill={MUTED} x={left + LEADER} y={start + names[at]!.height + 1 + about.height / 2} />}
          </g>
        )
      })}
      {moments.map((_entry, at) => (
        <circle cx={left} cy={y(places[at]!)} fill="var(--chart-1)" key={at} r="5" stroke="var(--chart-surface)" strokeWidth="2" />
      ))}
    </svg>
  )
}

function hourTicks(from: number, to: number): number[] {
  const step = [15, 30, 60, 120, 180, 240].find(minutes => (to - from) / minutes <= 8) ?? 360
  const first = Math.ceil(from / step)

  return Array.from({ length: Math.max(0, Math.floor(to / step) - first + 1) }, (_none, at) => (first + at) * step)
}
