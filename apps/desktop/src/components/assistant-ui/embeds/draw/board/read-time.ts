import { text } from '../fields'

export type TimeKind = 'clock' | 'day' | 'month' | 'year'

/** A moment as it was written. `at` is in minutes of the day for a clock time, in days since 1970 for the rest. */
export interface When {
  at: number
  kind: TimeKind
  /** Whether the year was left out, as in "3월 5일". */
  noYear: boolean
  /** Where the named day, month or year ends; the moment itself for a clock time. */
  until: number
  /** The calendar year with the part of it gone by; 0 is 1 BC. Clock times have none. */
  year: number
}

const DAY = 86_400_000

/** Days since 1970; also right for years below 100, which Date.UTC takes for 1900s. */
export function dayOf(year: number, month = 1, day = 1): number {
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)

  return Math.round(date.getTime() / DAY)
}

export const dateOf = (day: number) => new Date(Math.floor(day) * DAY)

function ofDate(year: number, month: number, day: number, noYear = false, minutes = 0): null | When {
  const at = dayOf(year, month, day)

  // 2026-02-31 is not a day.
  if (dateOf(at).getUTCMonth() !== month - 1) {
    return null
  }

  const start = dayOf(year)
  const exact = at + minutes / 1440

  return { at: exact, kind: 'day', noYear, until: minutes ? exact : at + 1, year: year + (exact - start) / (dayOf(year + 1) - start) }
}

const ofYear = (year: number): When => ({ at: dayOf(year), kind: 'year', noYear: false, until: dayOf(year + 1), year })

function clockOf(value: string): null | number {
  const match = /^(오전|오후|am|pm|a\.m\.|p\.m\.)?\s*(\d{1,2})(?::(\d{2})(?::\d{2})?|시\s*(?:(\d{1,2})분|(반))?)\s*(am|pm|a\.m\.|p\.m\.)?$/i.exec(value) ?? /^(오전|오후|am|pm)?\s*(\d{1,2})()()()\s*(am|pm)$/i.exec(value)

  if (!match) {
    return null
  }

  const half = (match[1] ?? match[6] ?? '').toLowerCase()
  const late = half === '오후' || half.startsWith('p')
  const early = half === '오전' || half.startsWith('a')
  const hour = Number(match[2])
  const minute = match[5] ? 30 : Number(match[3] || match[4] || 0)

  return hour > 24 || minute > 59 ? null : ((late && hour < 12 ? hour + 12 : early && hour === 12 ? 0 : hour) * 60 + minute)
}

/** Reads "1392", "기원전 57년", "2026-01-05", "2026년 3월", "3월 5일", "1/5" or "09:30"; null for other words. */
export function readWhen(value: unknown, thisYear = new Date().getFullYear()): null | When {
  const plain = text(value).replace(/^(?:약|서기|c\.|ca\.|AD)\s*/i, '').replace(/\s*(?:경|무렵|\((?:월|화|수|목|금|토|일)\))$/, '').trim()
  const before = /^(?:기원전|BCE?|B\.C\.)\s*(\d{1,5})\s*년?$/i.exec(plain) ?? /^(\d{1,5})\s*(?:BCE?|B\.C\.)$/i.exec(plain)

  if (before) {
    return ofYear(1 - Number(before[1]))
  }

  const year = /^(-?\d{3,4})\s*(?:년|AD|CE)?$/i.exec(plain) ?? /^(\d{1,2})년$/.exec(plain)

  if (year) {
    return ofYear(Number(year[1]) < 0 ? Number(year[1]) + 1 : Number(year[1]))
  }

  const full = /^(\d{3,4})\s*(?:[-./]|년)\s*(\d{1,2})\s*(?:(?:[-./]|월)\s*(?:(\d{1,2})\s*[일.]?)?)?(?:[T\s]+(\S.*))?$/.exec(plain)

  if (full && Number(full[2]) >= 1 && Number(full[2]) <= 12) {
    const [, of, month] = full.map(Number)

    if (full[3]) {
      const minutes = full[4] ? clockOf(full[4].replace(/(?:Z|[+-]\d\d:?\d\d)$/, '')) : 0

      return ofDate(of!, month!, Number(full[3]), false, minutes ?? 0)
    }

    const start = ofDate(of!, month!, 1)

    return start && { ...start, kind: 'month', until: month === 12 ? dayOf(of! + 1) : dayOf(of!, month! + 1) }
  }

  const short = /^(\d{1,2})\s*(?:월\s*|\/)(\d{1,2})\s*일?$/.exec(plain)

  if (short && Number(short[1]) >= 1 && Number(short[1]) <= 12) {
    return ofDate(thisYear, Number(short[1]), Number(short[2]), true)
  }

  const clock = clockOf(plain)

  return clock === null ? null : { at: clock, kind: 'clock', noYear: true, until: clock, year: Number.NaN }
}

export const showYear = (year: number, ko: boolean): string => (year <= 0 ? (ko ? `기원전 ${1 - year}년` : `${1 - year} BC`) : String(year))

export const showClock = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')}`

export function showDay(day: number, ko: boolean, year: boolean): string {
  const date = dateOf(day)
  const [of, month, on] = [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()]
  const words = ko ? `${month}월 ${on}일` : date.toLocaleDateString('en', { day: 'numeric', month: 'short', timeZone: 'UTC' })

  return year ? (ko ? `${of}년 ${words}` : `${words}, ${of}`) : words
}

/** 90 minutes as "1시간 30분". */
export function showMinutes(minutes: number, ko: boolean): string {
  const hours = Math.floor(minutes / 60)
  const rest = Math.round(minutes % 60)

  return [hours && (ko ? `${hours}시간` : `${hours} h`), (rest || !hours) && (ko ? `${rest}분` : `${rest} min`)].filter(Boolean).join(' ')
}

/** How much of the calendar lies between two days: "51년", "3년 3개월", "18일". Years alone are compared as years. */
export function showReach(from: When, to: When, ko: boolean): string {
  if (from.kind === 'year' || to.kind === 'year') {
    const years = Math.floor(to.year) - Math.floor(from.year)

    return years > 0 ? (ko ? `${years}년` : `${years} year${years === 1 ? '' : 's'}`) : ''
  }

  const [a, b] = [dateOf(from.at), dateOf(to.at)]
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0)

  if (months < 1) {
    const days = Math.floor(to.at) - Math.floor(from.at)

    return days > 0 ? (ko ? `${days}일` : `${days} day${days === 1 ? '' : 's'}`) : ''
  }

  const [years, rest] = [Math.floor(months / 12), months % 12]

  return [years && (ko ? `${years}년` : `${years} y`), rest && (ko ? `${rest}개월` : `${rest} mo`)].filter(Boolean).join(' ')
}
