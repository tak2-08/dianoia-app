import { useMemo, useState } from 'react'

import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { GRID, INK, Label, MUTED, PlotFrame, seriesColor, stepKeys } from '../plot'

import { Lines } from './parts'
import { type Schedule as Plan, readSchedule, scheduleTicks, showLength, showSpan, today } from './read-schedule'
import { dateOf } from './read-time'
import { BODY, cut, measure, SMALL, tidyText, wrap } from './words'

/** Tasks as bars along one line of time. */
export default function Schedule({ raw }: DrawProps) {
  const ko = useKo()
  const plan = useMemo(() => readSchedule(raw), [raw])
  const years = plan.axis === 'date' && dateOf(Math.min(...plan.tasks.map(task => task.from))).getUTCFullYear() !== dateOf(Math.max(...plan.tasks.map(task => task.to)) - 1).getUTCFullYear()
  const whole = { from: Math.min(...plan.tasks.map(task => task.from)), to: Math.max(...plan.tasks.map(task => task.to)) }
  const [first, last] = showSpan(plan, whole, ko, plan.axis === 'date')

  return (
    <DrawFrame
      note={tidyText(raw.note)}
      summary={
        <span>
          {say(ko, '전체 ', 'Overall ')}
          <b>{showLength(plan, whole, ko)}</b>
          {` · ${first} – ${last}`}
        </span>
      }
      table={() => ({
        head: [say(ko, '작업', 'Task'), say(ko, '시작', 'Start'), say(ko, '끝', 'End'), say(ko, '기간', 'Length'), ...(plan.groups.length > 0 ? [say(ko, '그룹', 'Group')] : [])],
        rows: plan.tasks.map(task => [task.name, ...showSpan(plan, task, ko, years), showLength(plan, task, ko), ...(plan.groups.length > 0 ? [task.group] : [])])
      })}
      title={tidyText(raw.title)}
    >
      {width => <Bars ko={ko} plan={plan} whole={whole} width={width} years={years} />}
    </DrawFrame>
  )
}

const BAR = 16
const HEAD = 24

function Bars({ ko, plan, whole, width, years }: { ko: boolean; plan: Plan; whole: { from: number; to: number }; width: number; years: boolean }) {
  const [at, setAt] = useState<null | number>(null)
  const { groups, tasks } = plan
  const narrow = width < 460
  const widest = Math.max(...tasks.map(task => measure(task.name, BODY)))
  const left = narrow ? 0 : Math.min(widest, width * 0.3) + 16
  const names = tasks.map(task => wrap(task.name, narrow ? width - 84 : left - 16, { most: 2 }))
  // The last date and the length beside a bar at the edge need a little room.
  const edge = narrow ? 1 : 8
  const x = (value: number) => left + ((value - whole.from) / (whole.to - whole.from)) * (width - left - edge)
  const ticks = scheduleTicks(plan, whole.from, whole.to, width - left, ko)
  const rows: { bar: number; bottom: number; head: null | number; top: number }[] = []
  let y = HEAD

  tasks.forEach((task, index) => {
    const headed = task.group && task.group !== tasks[index - 1]?.group
    const head = headed ? y + (index > 0 ? 16 : 10) : null
    y += headed ? (index > 0 ? 28 : 22) : 0
    const tall = narrow ? names[index]!.height + 4 + BAR + 12 : Math.max(30, names[index]!.height + 10)
    rows.push({ bar: narrow ? y + names[index]!.height + 6 : y + (tall - BAR) / 2, bottom: y + tall, head, top: y })
    y += tall
  })

  const height = y + 4
  const now = plan.axis === 'date' ? today() : Number.NaN
  const current = now > whole.from && now < whole.to
  const focus = at === null ? null : tasks[at]!
  const colored = groups.length > 1 && groups.length <= 6
  const color = (group: string) => seriesColor(colored && group ? groups.indexOf(group) : 0)

  // Under its row, so that it covers neither the bar nor the name; over it on the last rows.
  const below = at !== null && rows[at]!.bottom + 64 < height
  const middleOf = focus ? (x(focus.from) + x(focus.to)) / 2 : 0
  const said = focus ? [...new Set(showSpan(plan, focus, ko, years))].join(' – ') : ''
  const half = focus ? Math.min(width / 2, (measure(said + showLength(plan, focus, ko), SMALL, 600) + 34) / 2) : 0

  return (
    <div className="chart-plot">
      <PlotFrame
        height={height}
        label={tasks.map(task => `${task.name} ${showSpan(plan, task, ko, years).join(' – ')}`).join(', ')}
        onKey={stepKeys(tasks.length, at, setAt)}
        onLeave={() => setAt(null)}
        onMove={(_x, pointer) => {
          const found = rows.findIndex(row => pointer >= row.top && pointer < row.bottom)
          setAt(found < 0 ? null : found)
        }}
        tip={null}
        width={width}
      >
        {ticks.map((tick, index) => {
          const place = x(tick.middle ?? tick.at)
          const half = measure(tick.label, 11) / 2
          const next = ticks[index + 1]
          // A name that would leave the picture or touch the next one is left out; its line stays.
          const edged = tick.middle === null && place - half < left - 4
          const shown = place + half <= width + 6 && (!next || x(next.middle ?? next.at) - place > half * 2 + 4) && (!current || Math.abs(place + (edged ? half : 0) - x(now)) > half + 20)

          return (
            <g key={tick.at}>
              <line stroke={GRID} x1={x(tick.at)} x2={x(tick.at)} y1={HEAD - 4} y2={height} />
              {shown && (
                <Label anchor={edged ? 'start' : 'middle'} x={place} y={12}>
                  {tick.label}
                </Label>
              )}
            </g>
          )
        })}
        {tasks.map((task, index) => {
          const row = rows[index]!
          const start = x(task.from)
          const long = Math.max(3, x(task.to) - start)
          const middle = row.bar + BAR / 2
          const said = showLength(plan, task, ko)
          const wide = measure(said, 11) + 8
          const beside = start + long + wide <= width ? start + long + 6 : start - left > wide ? start - 6 : null

          return (
            <g key={index}>
              {row.head !== null && (
                <text fill={INK} fontSize={SMALL} fontWeight="600" x="0" y={row.head + 4}>
                  {cut(task.group, narrow ? width : left + 200, SMALL, 600)}
                </text>
              )}
              {at === index && <rect fill="var(--chart-soft)" height={row.bottom - row.top} rx="6" width={width + 12} x="-6" y={row.top} />}
              <Lines anchor="start" block={names[index]!} halo={narrow && at !== index} x={0} y={narrow ? row.top + 3 + names[index]!.height / 2 : middle} />
              {task.to === task.from ? (
                <path d={`M${start} ${middle - 8}l8 8-8 8-8-8z`} fill={color(task.group)} stroke="var(--chart-surface)" strokeLinejoin="round" strokeWidth="2" />
              ) : (
                <>
                  <rect fill={color(task.group)} fillOpacity={task.done === null ? 1 : 0.28} height={BAR} rx={Math.min(5, long / 2)} width={long} x={start} y={row.bar} />
                  {task.done !== null && task.done > 0 && <rect fill={color(task.group)} height={BAR} rx={Math.min(5, (long * task.done) / 2)} width={long * task.done} x={start} y={row.bar} />}
                </>
              )}
              {narrow ? (
                <Label anchor="end" x={width} y={row.top + 3 + 13}>
                  {said}
                </Label>
              ) : (
                beside !== null && (
                  <Label anchor={beside > start ? 'start' : 'end'} x={beside} y={middle + 4}>
                    {said}
                  </Label>
                )
              )}
            </g>
          )
        })}
        {current && (
          <g>
            <line stroke={MUTED} strokeDasharray="3 3" strokeWidth="1.5" x1={x(now)} x2={x(now)} y1={HEAD - 4} y2={height} />
            <text fill={INK} fontSize="11" fontWeight="600" stroke="var(--chart-surface)" strokeWidth="6" style={{ paintOrder: 'stroke' }} textAnchor="middle" x={Math.min(width - 14, Math.max(14, x(now)))} y="12">
              {say(ko, '오늘', 'Today')}
            </text>
          </g>
        )}
      </PlotFrame>
      {focus && (
        <div
          aria-live="polite"
          className="chart-tip"
          style={{ left: Math.min(width - half, Math.max(half, middleOf)), top: below ? rows[at!]!.bottom + 4 : rows[at!]!.top - 4, transform: `translate(-50%, ${below ? '0' : '-100%'})` }}
        >
          <div className="chart-tip-title">{cut(focus.name, 190, SMALL)}</div>
          <TipRow name={said} value={showLength(plan, focus, ko)} />
          {focus.done !== null && <TipRow name={say(ko, '진행', 'Done')} value={`${Math.round(focus.done * 100)}%`} />}
        </div>
      )}
    </div>
  )
}

function TipRow({ name, value }: { name: string; value: string }) {
  return (
    <div className="chart-tip-row">
      <span className="chart-tip-name">{name}</span>
      <span className="chart-tip-value">{value}</span>
    </div>
  )
}
