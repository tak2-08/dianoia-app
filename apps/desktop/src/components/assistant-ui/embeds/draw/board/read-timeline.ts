import { isRaw, pick, type Raw, text } from '../fields'

import { readWhen, showYear, type When } from './read-time'
import { type Entry, halves, readEntry, teach, tidyText } from './words'

export interface Moment {
  about: string
  name: string
  when: null | When
  whenText: string
}

const DATES = ['date', 'year', 'when', 'time', 'at', 'day', 'period', 'x', '날짜', '연도', '년도', '시기', '때', '시간', '언제']

function moment(value: unknown): Moment | null {
  let whenText = ''
  let entry: Entry | null

  if (Array.isArray(value)) {
    whenText = tidyText(value[0])
    entry = value.length > 1 ? readEntry(value.slice(1)) : null
  } else if (isRaw(value) && pick(value, ...DATES) !== undefined) {
    whenText = tidyText(pick(value, ...DATES))
    entry = readEntry(Object.fromEntries(Object.entries(value).filter(([key]) => !DATES.includes(key))))
  } else if (isRaw(value) && Object.keys(value).length === 1) {
    const [when, about] = Object.entries(value)[0]!
    whenText = tidyText(when)
    entry = readEntry(about)
  } else {
    // "1392: 조선 건국", "1392년 - 조선 건국", "1392 조선 건국", "09:30 회의"
    const line = isRaw(value) ? '' : tidyText(value)
    const match = /^((?:기원전|BC)?\s*[\d~][\d\s:~./년월일-]*?)(?:\s*[:：](?!\d)\s*|\s+[-–—]\s+|\s+(?=[^\d\s]))(.+)$/.exec(line)
    const [name, about] = match ? [match[1]!, match[2]!] : halves(line)
    whenText = about ? name.trim() : ''
    entry = isRaw(value) ? readEntry(value) : readEntry(about || name)
  }

  if (!entry) {
    // A date alone, or one entry that is only words.
    return whenText ? { about: '', name: whenText, when: null, whenText: '' } : null
  }

  return { about: [entry.text, entry.extra].filter(Boolean).join(' · '), name: entry.name, when: readWhen(whenText), whenText }
}

export type Scale = 'clock' | 'year' | null

/** The events in the order they happened when every one of them has a date that can be read, else as written. */
export function readTimeline(raw: Raw): { moments: Moment[]; scale: Scale } {
  const given = pick(raw, 'events', 'items', 'timeline', 'points', 'moments', 'milestones', 'steps', 'data', 'values', 'text', '사건', '연표')
  const listed = Array.isArray(given) ? given : isRaw(given) ? Object.entries(given).map(([when, about]) => (isRaw(about) ? { date: when, ...about } : [when, about])) : text(given).split(/\n|;/)
  const moments = listed.slice(0, 80).map(moment).filter(entry => entry !== null)

  if (moments.length === 0) {
    throw teach('There are no "events"', '{"type":"timeline","events":[["1392","조선 건국","이성계"],["1443","훈민정음 창제"]]}')
  }

  const kinds = new Set(moments.map(({ when }) => (when ? (when.kind === 'clock' ? 'clock' : 'year') : '')))
  const scale: Scale = kinds.size === 1 && !kinds.has('') ? (kinds.has('clock') ? 'clock' : 'year') : null

  return { moments: scale ? moments.map((entry, at) => ({ at, entry })).sort((a, b) => placeOf(a.entry, scale) - placeOf(b.entry, scale) || a.at - b.at).map(({ entry }) => entry) : moments, scale }
}

export const placeOf = (entry: Moment, scale: Scale): number => (scale === 'clock' ? entry.when!.at : entry.when!.year)

/** The date as read, so "1392" and "1392년" look alike. */
export const whenLabel = ({ when, whenText }: Moment, ko: boolean): string => (when?.kind === 'year' ? showYear(when.year, ko) : whenText)
