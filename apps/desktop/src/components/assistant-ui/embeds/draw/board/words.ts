import { isRaw, list, pick, type Raw, text } from '../fields'

/** What the boards share: reading entries of text the way models write them, and measuring and wrapping that text. */

export const BODY = 13
export const SMALL = 12
export const LINE = 1.42

let pen: CanvasRenderingContext2D | null | undefined

/** The browser's own measure; jsdom has none, and there a rough one does. */
function ruler(): CanvasRenderingContext2D | null {
  if (pen === undefined) {
    pen = typeof CanvasRenderingContext2D === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  }

  return pen
}

const roughly = (char: string) => (char.charCodeAt(0) > 0x2e80 ? 0.95 : /[MWmw@%]/.test(char) ? 0.85 : /[iIl.,:;' |!]/.test(char) ? 0.32 : 0.57)

/** How wide a run of text is in pixels, with a little air for fonts that load late. */
export function measure(line: string, size = BODY, weight = 400): number {
  const found = ruler()

  if (!found) {
    return [...line].reduce((sum, char) => sum + roughly(char) * size, 0)
  }

  found.font = `${weight} ${size}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`

  return found.measureText(line).width * 1.02
}

export interface Block {
  height: number
  lines: string[]
  size: number
  width: number
}

/** The start of a line that still fits, with an ellipsis when something is cut. */
export function cut(line: string, width: number, size = BODY, weight = 400): string {
  if (measure(line, size, weight) <= width) {
    return line
  }

  const chars = [...line]
  let low = 1
  let high = chars.length

  while (low < high) {
    const middle = Math.ceil((low + high) / 2)

    if (measure(`${chars.slice(0, middle).join('').trimEnd()}…`, size, weight) <= width) {
      low = middle
    } else {
      high = middle - 1
    }
  }

  return `${chars.slice(0, low).join('').trimEnd()}…`
}

function breakLines(words: string, width: number, size: number, weight: number): string[] {
  const lines: string[] = []

  for (const paragraph of words.split('\n')) {
    let line = ''

    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const longer = line ? `${line} ${word}` : word

      if (measure(longer, size, weight) <= width) {
        line = longer
        continue
      }

      if (line) {
        lines.push(line)
      }

      line = word

      // One word wider than the box: broken where it must be.
      while (measure(line, size, weight) > width && [...line].length > 1) {
        const chars = [...line]
        let end = chars.length - 1

        while (end > 1 && measure(chars.slice(0, end).join(''), size, weight) > width) {
          end -= 1
        }

        lines.push(chars.slice(0, end).join(''))
        line = chars.slice(end).join('')
      }
    }

    if (line) {
      lines.push(line)
    }
  }

  return lines
}

/** Text in lines no wider than `width`, evenly filled, at most `most` of them. */
export function wrap(words: string, width: number, { most = 4, size = BODY, weight = 400 } = {}): Block {
  const given = words.slice(0, 600)
  let lines = breakLines(given, width, size, weight)

  if (lines.length > most) {
    lines = [...lines.slice(0, most - 1), cut(lines.slice(most - 1).join(' '), width, size, weight)]
  } else if (lines.length > 1) {
    // The narrowest box with as many lines: no last line of one lonely syllable.
    let low = width / 2
    let high = width

    for (let turn = 0; turn < 6; turn += 1) {
      const middle = (low + high) / 2

      if (breakLines(given, middle, size, weight).length > lines.length) {
        low = middle
      } else {
        high = middle
      }
    }

    const even = breakLines(given, high, size, weight)
    // Splitting a word to look even is worse than an uneven line.
    const whole = (tried: string[]) => tried.join(' ') === given.trim().replace(/\s+/g, ' ')
    lines = whole(even) || !whole(lines) ? even : lines
  }

  return { height: lines.length * size * LINE, lines, size, width: Math.max(0, ...lines.map(line => measure(line, size, weight))) }
}

/** Text without the marks models put in from habit: **bold**, `code`, "- ". */
export const tidyText = (value: unknown): string =>
  text(value)
    .replace(/\*\*|__|`/g, '')
    .replace(/^[-•*]\s+/, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .trim()

export interface Entry {
  /** A third thing: a time, a number, a label. */
  extra: string
  name: string
  raw: null | Raw
  text: string
}

export const NAMES = ['title', 'name', 'label', 'step', 'item', 'event', 'task', 'point', 'action', 'heading', 'term', '단계', '사건', '할일', '작업', '과정']
export const TEXTS = ['text', 'description', 'desc', 'detail', 'details', 'content', 'contents', 'body', 'explanation', 'info', 'reason', 'why', 'subtitle', 'note', 'value', '세부', '이유', '상세']

const words = (value: unknown): string => (Array.isArray(value) ? value.map(tidyText).filter(Boolean).join(', ') : tidyText(value))

/** "a: b" or "a - b" in two; a clock time or ratio is left whole. */
export function halves(value: string): [string, string] {
  const match = /^(.{1,80}?)(?:\s*[:：](?!\d|\/\/)\s*|\s+[-–—]\s+)([\s\S]+)$/.exec(value)

  return match ? [match[1]!.trim(), match[2]!.trim()] : [value, '']
}

const COUNTED = /^(?:step|단계|stage|phase|no\.?|#)?\s*\d{1,2}\s*(?:단계|번째|번|step)?$/i
const COUNT = /^\s*(?:(?:step|단계|stage)\s*\d{1,2}\s*[.):：-]?|\d{1,2}\s*(?:단계\s*[.):：-]?|[.)](?!\d)))\s+/i

/** One entry of a list of steps, points or events, whatever its shape. */
export function readEntry(value: unknown): Entry | null {
  let found: Entry

  if (Array.isArray(value)) {
    const [name, about, ...rest] = value.map(words)
    found = { extra: rest.filter(Boolean).join(' '), name: name ?? '', raw: null, text: about ?? '' }
  } else if (isRaw(value)) {
    const keys = Object.keys(value)
    const name = words(pick(value, ...NAMES))
    const about = words(pick(value, ...TEXTS))
    // {"물 끓이기": "냄비에 물"}
    found = name || about || keys.length !== 1 ? { extra: '', name, raw: value, text: about } : { extra: '', name: keys[0]!, raw: null, text: words(value[keys[0]!]) }
  } else {
    const [name, about] = halves(tidyText(value))
    found = { extra: '', name, raw: null, text: about }
  }

  // The drawing numbers its entries itself: "1단계: 물 끓이기" is "물 끓이기".
  if (found.text && COUNTED.test(found.name)) {
    const [name, about] = halves(found.text)
    found = found.extra ? { ...found, extra: '', name: found.text, text: found.extra } : { ...found, name, text: about }
  } else if (COUNT.test(found.name)) {
    found = { ...found, name: found.name.replace(COUNT, '') }
  }

  if (!found.name) {
    found = { ...found, name: found.text, text: '' }
  }

  return found.name ? found : null
}

/** A list of entries, also when written as one string or as {name: text}. */
export function readEntries(value: unknown, most = 60): Entry[] {
  const given = isRaw(value) && !pick(value, ...NAMES, ...TEXTS) ? Object.entries(value).map(([name, about]) => (isRaw(about) ? { name, ...about } : [name, about])) : isRaw(value) ? [value] : lines(value)

  return given.slice(0, most).map(readEntry).filter(entry => entry !== null)
}

/** A list; a string is split at line ends before commas, so a sentence stays whole. */
export function lines(value: unknown): unknown[] {
  return typeof value === 'string' && value.includes('\n') ? value.split('\n').map(line => line.trim()).filter(Boolean) : list(value)
}

const YES = new Set(['✓', '✔', '✅', '○', '◯', '⭕', 'o', 'y', 'yes', 'true', '가능', '가능함', '네', '예', '있다', '있음', '지원', '지원함', '참', '포함'])
const NO = new Set(['✗', '✘', '❌', '×', 'x', 'n', 'no', 'false', '거짓', '미지원', '미포함', '불가', '불가능', '아니오', '아니요', '없다', '없음'])

/** Whether a word says yes or no; null when it says something else. */
export function yesNo(value: string): boolean | null {
  const word = value.trim().toLowerCase()

  return YES.has(word) ? true : NO.has(word) ? false : null
}

/** The word to show beside a mark: the writer's own when it is one, else yes or no. */
export const yesNoWord = (value: string, ko: boolean): string => (/[가-힣]/.test(value) ? value : yesNo(value) ? (ko ? '예' : 'Yes') : ko ? '아니요' : 'No')

export const isBlank = (value: string): boolean => /^(?:|[-–—.?]|n\/?a|null|none|nan|해당\s*없음)$/i.test(value.trim())

/** Units that measure the same thing, so 900 m sorts under 1.2 km. */
const SCALES: Record<string, readonly [string, number]> = {
  mm: ['length', 0.001], cm: ['length', 0.01], m: ['length', 1], km: ['length', 1000],
  mg: ['mass', 0.001], g: ['mass', 1], kg: ['mass', 1000], t: ['mass', 1e6], 톤: ['mass', 1e6],
  ml: ['volume', 0.001], l: ['volume', 1], 리터: ['volume', 1],
  kb: ['bytes', 1e3], mb: ['bytes', 1e6], gb: ['bytes', 1e9], tb: ['bytes', 1e12],
  초: ['time', 1], 분: ['time', 60], 시간: ['time', 3600], 일: ['time', 86400], 주: ['time', 604800], 개월: ['time', 2629800], 년: ['time', 31557600],
  sec: ['time', 1], min: ['time', 60], h: ['time', 3600], hours: ['time', 3600], days: ['time', 86400]
}

const TIMES: Record<string, number> = { B: 1e9, K: 1e3, M: 1e6, k: 1e3, 만: 1e4, 백만: 1e6, 억: 1e8, 조: 1e12, 천: 1e3, 천만: 1e7 }

export interface Figure {
  /** Units that can be compared share one. */
  family: string
  value: number
}

/** A figure written with its unit: "4,879 km", "1.2억", "3억 5천만 원", "약 30%". A date or a range is not one. */
export function figure(value: unknown): Figure | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { family: '', value } : null
  }

  const plain = text(value).replace(/−/g, '-').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(/^(?:약|대략|about|~|≈)\s*/i, '')
  const match = /^([-+]?)\s*([₩$€£¥]?)\s*([-+]?)(\d*\.?\d+(?:e[-+]?\d+)?)\s*(.*)$/i.exec(plain)

  if (!match) {
    return null
  }

  const scale = /^(백만|천만|조|억|만|천)\s*/.exec(match[5]!) ?? /^([KkMB])(?![A-Za-z])\s*/.exec(match[5]!)
  let rest = match[5]!.slice(scale?.[0].length ?? 0)
  let total = Number(match[4]) * (scale ? TIMES[scale[1]!]! : 1)

  // 3억 5천만: smaller parts follow.
  for (let part = scale && /^(\d+(?:\.\d+)?)\s*(천만|백만|억|만|천)?\s*/.exec(rest); part; part = /^(\d+(?:\.\d+)?)\s*(천만|백만|억|만|천)?\s*/.exec(rest)) {
    total += Number(part[1]) * (part[2] ? TIMES[part[2]]! : 1)
    rest = rest.slice(part[0].length)
  }

  if (/\d/.test(rest.replace(/[²³]|m2|m3|CO2/g, '')) || rest.length > 12 || /^[-~:.]/.test(rest) || /\s\S+\s\S/.test(rest)) {
    return null
  }

  const unit = (match[2]! + rest).trim()
  const known = SCALES[unit.toLowerCase()]
  const sign = (match[1] || match[3]) === '-' ? -1 : 1

  return Number.isFinite(total) ? { family: known?.[0] ?? unit, value: sign * total * (known?.[1] ?? 1) } : null
}

/** The figures of a column or row when every filled cell is one and all can be compared; null otherwise. */
export function figures(cells: readonly string[]): (null | number)[] | null {
  const read = cells.map(cell => (isBlank(cell) ? undefined : figure(cell)))
  const filled = read.filter(entry => entry !== undefined)

  if (filled.length === 0 || filled.some(entry => entry === null)) {
    return null
  }

  // 0 needs no unit, and neither does a column where only some carry it.
  const families = new Set(filled.flatMap(entry => (entry && entry.family !== '' ? [entry.family] : [])))

  return families.size > 1 ? null : read.map(entry => entry?.value ?? null)
}

/** What a model is told when nothing could be read. */
export const teach = (problem: string, example: string): Error => new Error(`${problem}. Write it like ${example}`)
