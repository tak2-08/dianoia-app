import { isRaw, number, pick, type Raw, text } from '../fields'

import { squash } from './read-table'
import { dateOf, dayOf, readWhen, showClock, showDay, showMinutes, type When } from './read-time'
import { roundTicks } from './spread'
import { lines, NAMES, teach, tidyText } from './words'

const MOST = 80
const EXAMPLE = '{"type":"schedule","tasks":[["설계",0,3],["개발",3,10]],"unit":"일"} or with dates ["설계","2026-01-05","2026-01-09"]'

/** Whether the axis counts days on the calendar, minutes of a day, numbered periods ("3주차") or plain numbers. */
export type Axis = 'clock' | 'count' | 'date' | 'number'

export interface Task {
  /** 0 to 1, or null when nothing is said about it. */
  done: null | number
  from: number
  group: string
  name: string
  /** The end itself: the morning after the last day of a task given in dates. */
  to: number
}

export interface Schedule {
  axis: Axis
  groups: string[]
  tasks: Task[]
  /** "일", or the counted word of numbered periods: "주차". */
  unit: string
}

const STARTS = ['start', 'from', 'begin', 'startdate', 'startson', 'starttime', 'date', '시작', '시작일', '부터']
const ENDS = ['end', 'to', 'until', 'finish', 'enddate', 'endson', 'endtime', 'due', 'deadline', '끝', '종료', '종료일', '마감', '까지']
const LENGTHS = ['duration', 'length', 'days', 'hours', 'weeks', 'period', '기간', '소요']
const COUNTED = /^(\d{1,3})\s*(월|주차|주|일차|차시|교시|분기|단계)$/
const COUNTED_EN = /^(month|week|day|sprint|quarter|q)\s*(\d{1,3})$/i

interface Rough {
  after: string
  done: null | number
  end: unknown
  group: string
  length: unknown
  name: string
  start: unknown
}

/** "0-3", "2026-01-05 ~ 2026-01-09", "09:00-10:30" in two. */
function ends(value: string): [string, string] | null {
  const match = /^(.+?)\s*(?:~|–|—|\.\.+|→|->|부터|\sto\s|\s-\s)\s*(.+?)(?:까지)?$/.exec(value) ?? /^([\d.]+(?::\d\d)?)\s*-\s*([\d.]+(?::\d\d)?)$/.exec(value)

  return match ? [match[1]!, match[2]!] : null
}

function rough(value: unknown): Rough | null {
  const base: Rough = { after: '', done: null, end: undefined, group: '', length: undefined, name: '', start: undefined }

  if (Array.isArray(value)) {
    const [name, second, third, ...rest] = value

    if (Array.isArray(second)) {
      return { ...base, end: second[1], group: tidyText(third), name: tidyText(name), start: second[0] }
    }

    const pair = third === undefined && typeof second === 'string' ? ends(second) : null
    const word = rest.map(tidyText).find(entry => entry && number(entry) === null) ?? ''

    return pair ? { ...base, end: pair[1], name: tidyText(name), start: pair[0] } : third === undefined ? { ...base, length: second, name: tidyText(name) } : { ...base, end: third, group: word, name: tidyText(name), start: second }
  }

  if (isRaw(value)) {
    const range = pick(value, 'range', 'time', 'when', 'dates', '일정')
    const pair = Array.isArray(range) ? range : typeof range === 'string' ? ends(range) : null
    const done = number(pick(value, 'done', 'progress', 'complete', 'completion', 'percent', '진행', '진행률'))

    return {
      after: tidyText(pick(value, 'after', 'dependson', 'depends', 'dependencies', '선행')),
      done: done === null ? null : Math.min(1, Math.max(0, done > 1 || /%/.test(text(pick(value, 'done', 'progress', 'complete', 'completion', 'percent', '진행', '진행률'))) ? done / 100 : done)),
      end: pick(value, ...ENDS) ?? pair?.[1],
      group: tidyText(pick(value, 'group', 'phase', 'section', 'category', 'team', 'owner', 'assignee', '그룹', '담당', '분류')),
      length: pick(value, ...LENGTHS),
      name: tidyText(pick(value, ...NAMES)),
      start: pick(value, ...STARTS) ?? pair?.[0]
    }
  }

  const match = /^(.+?)\s*[:：,]\s*(.+)$/.exec(tidyText(value))
  const pair = match && ends(match[2]!)

  return match ? { ...base, end: pair?.[1], length: pair ? undefined : match[2], name: match[1]!, start: pair?.[0] } : null
}

const spanOf = (value: unknown): null | { days: number; minutes: number } => {
  const match = /^(\d+(?:\.\d+)?)\s*(일|days?|d|주|weeks?|w|개월|달|months?|시간|hours?|h|분|minutes?|min|m)$/i.exec(text(value))

  if (!match) {
    return null
  }

  const unit = match[2]!.toLowerCase()
  const amount = Number(match[1])
  const minutes = /^(?:시간|h)/.test(unit) ? 60 : /^(?:분|m$|min)/.test(unit) ? 1 : 0

  return { days: amount * (/^(?:주|w)/.test(unit) ? 7 : /^(?:개월|달|month)/.test(unit) ? 30 : 1), minutes: amount * minutes }
}

function counted(value: unknown): null | { at: number; unit: string } {
  const plain = text(value)
  const match = COUNTED.exec(plain)

  if (match) {
    return { at: Number(match[1]), unit: match[2]! }
  }

  const english = COUNTED_EN.exec(plain)

  return english ? { at: Number(english[2]), unit: english[1]! } : null
}

/** A month of the year put into a later year until it is not before `least`: 12월 to 2월 goes on, not back. */
const later = (month: null | number, least: number): null | number => (month === null || month >= least || !Number.isFinite(least) ? month : month + Math.ceil((least - month) / 12) * 12)

/** Both ends of a task in dates. Where a year was left out it is the one that keeps the plan going forward. */
function acrossYears({ end, start }: Rough, before: number): [null | When, null | When] {
  let begun = readWhen(start)
  let ended = readWhen(end)

  if (begun?.noYear && begun.kind === 'day') {
    if (ended && !ended.noYear) {
      const year = Math.floor(ended.year)
      begun = readWhen(start, year)
      begun = begun && begun.at > ended.at ? readWhen(start, year - 1) : begun
    } else if (begun.at < before - 183) {
      begun = readWhen(start, dateOf(before).getUTCFullYear() + (readWhen(start, dateOf(before).getUTCFullYear())!.at < before - 183 ? 1 : 0)) ?? begun
    }
  }

  if (begun && ended?.noYear && ended.kind === 'day') {
    const year = Math.floor(begun.year)
    ended = readWhen(end, year) ?? ended
    ended = ended.at < begun.at ? (readWhen(end, year + 1) ?? ended) : ended
  }

  return begun && ended && ended.at < begun.at ? [ended, begun] : [begun, ended]
}

export function readSchedule(raw: Raw): Schedule {
  const given = pick(raw, 'tasks', 'items', 'schedule', 'rows', 'data', 'events', 'steps', 'values', '작업', '일정', '할일')
  const flat: unknown[] = []

  for (const value of isRaw(given) ? Object.entries(given).map(([name, entry]) => (isRaw(entry) ? { name, ...entry } : [name, entry])) : lines(given)) {
    // Groups that hold their own tasks.
    const inner = isRaw(value) ? pick(value, 'tasks', 'items', 'children') : undefined

    if (isRaw(value) && Array.isArray(inner)) {
      const group = tidyText(pick(value, ...NAMES, 'group', 'phase', 'section'))
      flat.push(...inner.map(entry => (isRaw(entry) ? { group, ...entry } : Array.isArray(entry) ? [...entry.slice(0, 3), group] : entry)))
    } else {
      flat.push(value)
    }
  }

  const read = flat.slice(0, MOST).map(rough).filter((entry): entry is Rough => entry !== null && entry.name !== '')
  const marks = read.flatMap(entry => [entry.start, entry.end]).filter(value => value !== undefined && value !== null && value !== '')
  const whens = marks.map(value => (typeof value === 'number' ? null : readWhen(value)))
  const counts = marks.map(counted)
  const clock = whens.length > 0 && whens.every(when => when?.kind === 'clock')
  // One end may be a length: ["개발", "2026-01-05", "5일"].
  const dated = !clock && whens.some(when => when && when.kind !== 'clock') && marks.every((value, at) => (whens[at] && whens[at].kind !== 'clock') || spanOf(value))
  const axis: Axis = clock ? 'clock' : dated ? 'date' : counts.length > 0 && counts.every(Boolean) ? 'count' : 'number'
  const tasks: Task[] = []
  const monthly = axis === 'count' && counts[0]?.unit === '월'
  let last = 0
  let before = -Infinity

  for (const entry of read) {
    const [begun, ended] = axis === 'date' ? acrossYears(entry, before) : axis === 'clock' ? [readWhen(entry.start), readWhen(entry.end)] : [null, null]
    const length = spanOf(entry.length)
    const awaited = entry.after ? tasks.find(task => squash(task.name) === squash(entry.after)) : undefined
    const start = axis === 'number' ? number(entry.start) : axis === 'count' ? later(counted(entry.start)?.at ?? null, monthly ? before - 6 : -Infinity) : (begun?.at ?? null)
    const from: number = start ?? awaited?.to ?? last
    let to: null | number

    if (axis === 'number') {
      const long = number(entry.length)
      to = number(entry.end) ?? (long === null ? null : from + long)
    } else if (axis === 'count') {
      // "1주차" to "3주차" takes in the third week.
      const end = later(counted(entry.end)?.at ?? null, monthly ? from : -Infinity)
      to = end === null ? (number(entry.length) === null ? from + 1 : from + number(entry.length)!) : end + 1
    } else {
      const long = length ?? spanOf(entry.end)
      const plain = number(entry.length)
      to = ended?.until ?? (long ? from + (axis === 'clock' ? long.minutes || long.days * 60 : long.days + long.minutes / 1440) : plain === null ? null : from + (axis === 'clock' ? plain : Math.round(plain)))
    }

    // A single day in dates is that whole day; any other lone moment is a milestone.
    to ??= axis === 'date' ? (begun?.until ?? from) : from

    if (start === null && to === from && tasks.length === 0) {
      continue
    }

    const [low, high] = to < from ? [axis === 'clock' ? from : to, axis === 'clock' ? to + 1440 : from] : [from, to]
    tasks.push({ done: entry.done, from: low, group: entry.group, name: entry.name, to: high })
    last = high
    before = start === null ? before : low
  }

  if (tasks.length === 0 || Math.max(...tasks.map(task => task.to)) <= Math.min(...tasks.map(task => task.from))) {
    throw teach('A schedule needs "tasks", each with a name, a start and an end', EXAMPLE)
  }

  const groups = [...new Set(tasks.map(task => task.group).filter(Boolean))]

  return {
    axis,
    groups,
    // Tasks of one group stand together, in the order the groups first come up.
    tasks: groups.length > 0 ? ['', ...groups].flatMap(group => tasks.filter(task => task.group === group)) : tasks,
    unit: axis === 'count' ? (counts[0]?.unit ?? '') : tidyText(raw.unit)
  }
}

const LONG: Record<string, string> = { 분기: '개 분기', 월: '개월', 일차: '일', 주차: '주' }

/** How long a task takes, in words. */
export function showLength({ axis, unit }: Pick<Schedule, 'axis' | 'unit'>, task: Pick<Task, 'from' | 'to'>, ko: boolean): string {
  const length = task.to - task.from
  const plain = Number(length.toPrecision(6)).toLocaleString()

  if (length === 0) {
    return ''
  }

  if (axis === 'clock') {
    return showMinutes(length, ko)
  }

  if (axis === 'date') {
    return length < 1 ? showMinutes(length * 1440, ko) : ko ? `${Math.round(length)}일` : `${Math.round(length)} day${Math.round(length) === 1 ? '' : 's'}`
  }

  return axis === 'count' ? (/^[a-z]+$/i.test(unit) ? `${plain} ${unit}${length === 1 ? '' : 's'}` : `${plain}${LONG[unit] ?? unit}`) : unit ? `${plain}${/^[a-z]/i.test(unit) ? ' ' : ''}${unit}` : plain
}

/** Where a task begins and ends, in words; the last day itself, not the morning after. */
export function showSpan({ axis, unit }: Pick<Schedule, 'axis' | 'unit'>, task: Pick<Task, 'from' | 'to'>, ko: boolean, year = false): [string, string] {
  if (axis === 'clock') {
    return [showClock(task.from), showClock(task.to % 1440 || (task.to ? 1440 : 0))]
  }

  if (axis === 'date') {
    const last = task.to > task.from ? Math.ceil(task.to) - 1 : task.to

    return [showDay(task.from, ko, year), showDay(last, ko, year)]
  }

  const latin = /^[a-z]/i.test(unit)
  const named = (value: number) => (axis === 'count' ? (latin ? `${unit} ${value}` : `${unit === '월' ? ((value - 1) % 12) + 1 : value}${unit}`) : `${Number(value.toPrecision(8)).toLocaleString()}${latin ? ' ' : ''}${unit}`)

  return axis === 'count' ? [named(task.from), named(Math.max(task.from, task.to - 1))] : [named(task.from), named(task.to)]
}

export interface AxisTick {
  at: number
  label: string
  /** Numbered periods and months are named in their middle, not at their edge. */
  middle: null | number
}

/** The marks of the time axis, no closer than `room` pixels allows. */
export function scheduleTicks({ axis, unit }: Pick<Schedule, 'axis' | 'unit'>, from: number, to: number, width: number, ko: boolean): AxisTick[] {
  const reach = to - from
  const fits = Math.max(2, Math.floor(width / 58))

  if (axis === 'clock') {
    const step = [15, 30, 60, 120, 180, 240, 360].find(minutes => reach / minutes <= fits) ?? 720
    const first = Math.ceil(from / step)

    return Array.from({ length: Math.floor(to / step) - first + 1 }, (_none, at) => ({ at: (first + at) * step, label: showClock(((first + at) * step) % 1440 || ((first + at) * step ? 1440 : 0)), middle: null }))
  }

  if (axis === 'count') {
    const step = [1, 2, 5, 10, 20, 50].find(size => reach / size <= Math.max(3, Math.floor(width / 40))) ?? 100

    return Array.from({ length: Math.min(80, Math.ceil(reach / step)) }, (_none, at) => ({ at: from + at * step, label: showSpan({ axis, unit }, { from: from + at * step, to: from + at * step + 1 }, ko)[0], middle: from + at * step + 0.5 }))
  }

  if (axis === 'number') {
    return roundTicks(from, to, fits).map(at => ({ at, label: at.toLocaleString(), middle: null }))
  }

  const days = [1, 2, 7, 14].find(size => reach / size <= fits)

  if (days) {
    // Weeks start on a Monday; 1970 began on a Thursday.
    const first = days >= 7 ? Math.ceil((from - 4) / 7) * 7 + 4 : Math.ceil(from)

    return Array.from({ length: Math.min(80, Math.floor((to - first) / days) + 1) }, (_none, at) => {
      const date = dateOf(first + at * days)

      return { at: first + at * days, label: `${date.getUTCMonth() + 1}/${date.getUTCDate()}`, middle: null }
    }).filter(tick => tick.at < to)
  }

  const months = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600, 1200].find(size => reach / (size * 30.44) <= fits) ?? 2400
  const begun = dateOf(Math.ceil(from))
  let count = Math.ceil((begun.getUTCFullYear() * 12 + begun.getUTCMonth() + (begun.getUTCDate() > 1 ? 1 : 0)) / months) * months
  const ticks: AxisTick[] = []

  while (ticks.length < 80) {
    const year = Math.floor(count / 12)
    const month = count - year * 12
    const at = dayOf(year, month + 1)

    if (at >= to) {
      break
    }

    ticks.push({ at, label: month === 0 ? (ko ? `${year}년` : String(year)) : ko ? `${month + 1}월` : dateOf(at).toLocaleDateString('en', { month: 'short', timeZone: 'UTC' }), middle: null })
    count += months
  }

  return ticks
}

/** Today as a place on the axis of dates. */
export function today(now = new Date()): number {
  return dayOf(now.getFullYear(), now.getMonth() + 1, now.getDate()) + (now.getHours() * 60 + now.getMinutes()) / 1440
}
