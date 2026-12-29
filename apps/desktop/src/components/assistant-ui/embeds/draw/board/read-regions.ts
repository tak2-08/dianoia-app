import { isRaw, number, pick, type Raw, text } from '../fields'

import { squash } from './read-table'
import { lines, NAMES, readEntries, teach, tidyText } from './words'

/* Venn: two or three sets and what is in each part of them. */

/** The parts by which sets a thing is in: 1 = the first only, 3 = the first and the second, 7 = all three. */
export type Parts = Readonly<Record<number, string[]>>

export interface Venn {
  names: string[]
  parts: Parts
}

const VENN = '{"type":"venn","sets":["포유류","바다 동물"],"only":[["개","사자"],["상어"]],"both":["고래","돌고래"]}'

const wordsOf = (value: unknown): string[] =>
  [...new Set((isRaw(value) ? lines(pick(value, 'items', 'values', 'data', 'elements', 'members', 'text')) : lines(value)).flatMap(entry => (Array.isArray(entry) ? entry.map(tidyText) : [isRaw(entry) ? tidyText(pick(entry, ...NAMES, 'value')) : tidyText(entry)])).filter(Boolean))].slice(0, 40)

/** Which sets a name such as "A&B", "AB" or "포유류와 바다 동물" speaks of. */
function placed(name: string, names: readonly string[]): number {
  const plain = squash(name)
  const said = names.reduce((bits, set, at) => (squash(set) && plain.includes(squash(set)) ? bits | (1 << at) : bits), 0)

  if (said) {
    return said
  }

  const letters = plain.replace(/only|and|만|[^a-c1-3]/g, '')

  return [...letters].reduce((bits, letter) => bits | (1 << ('abc'.includes(letter) ? 'abc'.indexOf(letter) : Number(letter) - 1)), 0) & ((1 << names.length) - 1)
}

export function readVenn(raw: Raw): Venn {
  const given = pick(raw, 'sets', 'circles', 'groups', 'names', 'items', 'x', '집합')
  const entries = isRaw(given) ? Object.entries(given) : lines(given).map((entry): [string, unknown] => (isRaw(entry) ? [tidyText(pick(entry, ...NAMES, 'id')), pick(entry, 'items', 'values', 'data', 'elements', 'members', 'only')] : Array.isArray(entry) ? [tidyText(entry[0]), entry.length > 2 ? entry.slice(1) : entry[1]] : [tidyText(entry), undefined]))
  const names = entries.map(([name]) => name).filter(Boolean)

  if (names.length > 3) {
    throw teach('A Venn diagram holds two or three "sets"; for more, use {"type":"compare"}', VENN)
  }

  if (names.length < 2) {
    throw teach('A Venn diagram needs two or three "sets"', VENN)
  }

  const parts: Record<number, string[]> = {}
  const all = (1 << names.length) - 1
  const add = (part: number, value: unknown) => {
    const found = wordsOf(value)

    if (part > 0 && part <= all && found.length > 0) {
      parts[part] = [...new Set([...(parts[part] ?? []), ...found])]
    }
  }

  const whole = entries.slice(0, 3).map(([, items]) => wordsOf(items))

  // Each set with everything in it: what they share is worked out here.
  if (whole.some(items => items.length > 0)) {
    const keys = new Map<string, { bits: number; name: string }>()
    whole.forEach((items, at) => items.forEach(name => keys.set(squash(name), { bits: (keys.get(squash(name))?.bits ?? 0) | (1 << at), name: keys.get(squash(name))?.name ?? name })))
    keys.forEach(({ bits, name }) => add(bits, [name]))
  }

  const only = pick(raw, 'only', 'unique', 'exclusive', 'differences', 'data', 'values', '만')

  if (isRaw(only)) {
    Object.entries(only).forEach(([name, items], at) => add(placed(name, names) || 1 << at, items))
  } else if (Array.isArray(only)) {
    only.slice(0, names.length).forEach((items, at) => add(1 << at, items))
  }

  names.forEach((name, at) => add(1 << at, pick(raw, `only${'abc'[at]}`, `${'abc'[at]}only`, `only${at + 1}`, `${squash(name)}만`, ['left', 'right'][at] ?? '')))

  const both = pick(raw, 'both', 'shared', 'common', 'overlap', 'intersection', 'overlaps', 'intersections', 'regions', 'middle', '공통', '교집합', '둘다')
  const pairs = [3, 5, 6]

  if (isRaw(both)) {
    Object.entries(both).forEach(([name, items], at) => add(/^(?:all|center|모두|셋)/.test(name) ? all : placed(name, names) || pairs[at]!, items))
  } else if (Array.isArray(both) && both.some(isRaw)) {
    both.filter(isRaw).forEach((entry, at) => {
      const which = pick(entry, 'sets', 'of', 'between', 'name', 'names')
      const bits = lines(which).reduce<number>((sum, name) => sum | (number(name) !== null && typeof name === 'number' ? 1 << name : placed(text(name), names)), 0)
      add(bits || (names.length === 2 ? 3 : pairs[at]!), entry)
    })
  } else if (Array.isArray(both) && names.length === 3 && both.some(Array.isArray)) {
    // Three lists stand for first-second, first-third, second-third; a fourth is all three.
    both.slice(0, 4).forEach((items, at) => add([...pairs, 7][at]!, items))
  } else {
    // A block that also speaks of all three means the first two by "both", even when nothing is in all three.
    add(['all', 'center', 'centre', 'abc', 'allthree', '모두', '셋다'].some(key => key in raw) ? 3 : all, both)
  }

  if (names.length === 3) {
    add(3, pick(raw, 'ab', 'a&b', 'aandb', 'a∩b'))
    add(5, pick(raw, 'ac', 'a&c', 'aandc', 'a∩c', 'ca'))
    add(6, pick(raw, 'bc', 'b&c', 'bandc', 'b∩c'))
  }

  add(all, pick(raw, 'all', 'center', 'centre', 'abc', 'allthree', '모두', '셋다'))

  return { names, parts }
}

export interface Circle {
  r: number
  x: number
  y: number
}

/** Two or three equal circles that overlap, in a box `width` wide. */
export function circlesFor(count: number, width: number): { circles: Circle[]; height: number } {
  if (count === 2) {
    const r = Math.min(150, (width - 8) / 3.24)
    const apart = r * 1.24

    return { circles: [-0.5, 0.5].map(side => ({ r, x: width / 2 + side * apart, y: r + 26 })), height: r * 2 + 30 }
  }

  const r = Math.min(126, (width - 8) / 3.16)
  const apart = r * 1.16
  const rise = (apart * Math.sqrt(3)) / 2

  return {
    circles: [
      { r, x: width / 2 - apart / 2, y: r + 30 },
      { r, x: width / 2 + apart / 2, y: r + 30 },
      { r, x: width / 2, y: r + 30 + rise }
    ],
    height: r * 2 + rise + 56
  }
}

const inside = (circle: Circle, x: number, y: number, air: number) => (circle.x - x) ** 2 + (circle.y - y) ** 2 <= (circle.r + air) ** 2

/** Whether a box lies in this part: within every circle it belongs to and clear of the others. */
export function boxIn(circles: readonly Circle[], part: number, x: number, y: number, width: number, height: number, air = 5): boolean {
  const spots = [-1, 0, 1].flatMap(across => [-1, 0, 1].map(down => [x + (across * width) / 2, y + (down * height) / 2] as const))

  return circles.every((circle, at) => spots.every(([a, b]) => (part & (1 << at) ? inside(circle, a, b, -air) : !inside(circle, a, b, air))))
}

/** The point of a part farthest from every edge: where a figure or text sits best. */
export function heartOf(circles: readonly Circle[], part: number): { reach: number; x: number; y: number } {
  const tried: { reach: number; x: number; y: number }[] = []
  const low = { x: Math.min(...circles.map(circle => circle.x - circle.r)), y: Math.min(...circles.map(circle => circle.y - circle.r)) }
  const high = { x: Math.max(...circles.map(circle => circle.x + circle.r)), y: Math.max(...circles.map(circle => circle.y + circle.r)) }

  for (let across = 1; across < 60; across += 1) {
    for (let down = 1; down < 60; down += 1) {
      const x = low.x + ((high.x - low.x) * across) / 60
      const y = low.y + ((high.y - low.y) * down) / 60
      const reach = Math.min(...circles.map((circle, at) => (part & (1 << at) ? 1 : -1) * (circle.r - Math.hypot(circle.x - x, circle.y - y))))
      tried.push({ reach, x, y })
    }
  }

  // The middle of all points that are about as good, so that a symmetric part gets its centre.
  const reach = Math.max(...tried.map(spot => spot.reach))
  const good = tried.filter(spot => spot.reach > reach - 3)

  return { reach, x: good.reduce((sum, spot) => sum + spot.x, 0) / good.length, y: good.reduce((sum, spot) => sum + spot.y, 0) / good.length }
}

/* Quadrant: things placed by two qualities. */

export interface Placed {
  about: string
  /** The two values as they were written. */
  given: [string, string]
  name: string
  /** Placed by a word ("높음"), so its exact spot means nothing. */
  rough: boolean
  x: number
  y: number
}

export interface Quadrant {
  /** Names of the four fields: top left, top right, bottom left, bottom right. */
  fields: string[]
  items: Placed[]
  /** Lists instead of points, when things are sorted into the fields without figures. */
  lists: string[][] | null
  x: AxisWords
  y: AxisWords
}

export interface AxisWords {
  high: string
  low: string
  title: string
}

const QUADRANT = '{"type":"quadrant","x":["쉬움","어려움"],"y":["효과 작음","효과 큼"],"items":[["자동화",0.3,0.9]]}'
const DEGREES: readonly (readonly [RegExp, number])[] = [
  [/^(?:매우|아주)\s*(?:높|크|큼|많|강)|very\s*high/i, 0.92],
  [/^(?:매우|아주)\s*(?:낮|작|적|약)|very\s*low/i, 0.08],
  [/^(?:높|크|큼|많|강|상$|high|large|strong|right|top|오른|위)/i, 0.78],
  [/^(?:중|보통|medium|middle|mid|average)/i, 0.5],
  [/^(?:낮|작|적|약|하$|low|small|weak|left|bottom|왼|아래)/i, 0.22]
]

function axisWords(value: unknown, title: string, ko: boolean): AxisWords {
  const plain = { high: ko ? '높음' : 'High', low: ko ? '낮음' : 'Low', title }

  if (isRaw(value)) {
    const low = tidyText(pick(value, 'low', 'min', 'left', 'bottom', 'start', 'from'))
    const high = tidyText(pick(value, 'high', 'max', 'right', 'top', 'end', 'to'))

    return { high: high && number(high) === null ? high : plain.high, low: low && number(low) === null ? low : plain.low, title: tidyText(pick(value, ...NAMES, 'text')) || title }
  }

  const ends = typeof value === 'string' ? value.split(/\s*(?:->|→|↔|<->|~|\||\/|,)\s*/).filter(Boolean) : lines(value).map(tidyText)

  return ends.length >= 2 ? { high: ends.at(-1)!, low: ends[0]!, title } : { ...plain, title: ends[0] || title }
}

/** 0 to 1 when the figures already are; a familiar scale (10, 100) when they fit one; else their own reach. */
export function scaleOf(values: readonly number[]): [number, number] {
  const low = Math.min(...values)
  const high = Math.max(...values)

  if (low < 0) {
    const most = Math.max(-low, high)
    const round = [1, 5, 10, 50, 100].find(limit => most <= limit) ?? most * 1.1

    return [-round, round]
  }

  const round = [1, 5, 10, 100].find(limit => high <= limit && (limit !== 5 || values.every(Number.isInteger)))

  if (round && (round !== 100 || low <= 50 || values.length === 1)) {
    return [0, round]
  }

  const air = (high - low) * 0.12 || Math.max(1, Math.abs(high) * 0.5)

  return [low - air, high + air]
}

const degree = (value: unknown): null | number => number(value) ?? DEGREES.find(([word]) => word.test(text(value)))?.[1] ?? null

const FIELD_KEYS = [
  ['topleft', 'q2', '왼쪽위'],
  ['topright', 'q1', '오른쪽위'],
  ['bottomleft', 'q3', '왼쪽아래'],
  ['bottomright', 'q4', '오른쪽아래']
]
const SWOT = [
  ['strengths', 'strength', 's', '강점'],
  ['weaknesses', 'weakness', 'w', '약점'],
  ['opportunities', 'opportunity', 'o', '기회'],
  ['threats', 'threat', 't', '위협']
]

export function readQuadrant(raw: Raw, ko = true): Quadrant {
  const x = axisWords(pick(raw, 'x', 'xaxis', 'horizontal', 'xlabels', '가로'), tidyText(pick(raw, 'xlabel', 'xtitle')), ko)
  const y = axisWords(pick(raw, 'y', 'yaxis', 'vertical', 'ylabels', '세로'), tidyText(pick(raw, 'ylabel', 'ytitle')), ko)
  const fieldsGiven = pick(raw, 'fields', 'quadrants', 'labels', 'areas', 'zones', 'names', '영역')
  const swot = SWOT.map(keys => pick(raw, ...keys))

  if (swot.filter(value => value !== undefined).length >= 3) {
    return { fields: ko ? ['강점', '약점', '기회', '위협'] : ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'], items: [], lists: swot.map(wordsOf), x, y }
  }

  const byPlace = FIELD_KEYS.map(keys => (isRaw(fieldsGiven) ? pick(fieldsGiven, ...keys) : undefined) ?? pick(raw, ...keys))
  const four = byPlace.some(value => value !== undefined) ? byPlace : isRaw(fieldsGiven) ? Object.entries(fieldsGiven).map(([name, items]) => ({ items, name })) : lines(fieldsGiven)
  const fields = four.slice(0, 4).map(entry => (isRaw(entry) ? tidyText(pick(entry, ...NAMES)) : Array.isArray(entry) ? tidyText(entry[0]) : tidyText(entry)))

  const given = pick(raw, 'items', 'points', 'data', 'values', 'tasks', '항목')
  const sources: unknown[] = isRaw(given) ? Object.entries(given).map(([name, at]) => (Array.isArray(at) ? [name, ...at] : isRaw(at) ? { name, ...at } : [name, at])) : typeof given === 'string' ? given.split(/\n|;/) : lines(given)

  const read = sources.slice(0, 40).flatMap(entry => {
    if (isRaw(entry)) {
      const at = pick(entry, 'at', 'position', 'point', 'value', 'data', 'coords')
      const [a, b] = Array.isArray(at) ? at : [pick(entry, 'x', 'xvalue', '가로'), pick(entry, 'y', 'yvalue', '세로')]

      return [{ about: tidyText(pick(entry, 'text', 'note', 'description', 'detail')), given: [text(a), text(b)] as [string, string], name: tidyText(pick(entry, ...NAMES)), rough: number(a) === null || number(b) === null, x: degree(a), y: degree(b) }]
    }

    const row = Array.isArray(entry) ? (Array.isArray(entry[1]) ? [entry[0], ...entry[1]] : entry) : text(entry).split(/\s*[:：,|]\s*|\s+\(|\)/).filter(Boolean)

    return row.length >= 3 ? [{ about: tidyText(row[3]), given: [text(row[1]), text(row[2])] as [string, string], name: tidyText(row[0]), rough: number(row[1]) === null || number(row[2]) === null, x: degree(row[1]), y: degree(row[2]) }] : []
  })

  const known = read.filter((entry): entry is Placed => entry.name !== '' && entry.x !== null && entry.y !== null)

  if (known.length > 0) {
    // Words such as "높음" are already between 0 and 1.
    const [left, right] = scaleOf(known.map(entry => entry.x))
    const [bottom, top] = scaleOf(known.map(entry => entry.y))

    return { fields, items: known.map(entry => ({ ...entry, x: (entry.x - left) / (right - left), y: (entry.y - bottom) / (top - bottom) })), lists: null, x, y }
  }

  const lists = four.slice(0, 4).map(entry => (Array.isArray(entry) ? (Array.isArray(entry[1]) ? wordsOf(entry[1]) : entry.slice(1).map(tidyText)) : isRaw(entry) ? readEntries(pick(entry, 'items', 'values', 'data', 'text', 'tasks')).map(one => (one.text ? `${one.name}: ${one.text}` : one.name)) : []))

  if (lists.some(entry => entry.length > 0)) {
    return { fields, items: [], lists, x, y }
  }

  // Four lists in "items": sorted by field without a figure between them.
  if (sources.length === 4 && sources.every(entry => isRaw(entry) && Array.isArray(pick(entry, 'items', 'values', 'data')))) {
    return { fields: sources.map(entry => tidyText(pick(entry as Raw, ...NAMES))), items: [], lists: sources.map(entry => wordsOf(pick(entry as Raw, 'items', 'values', 'data'))), x, y }
  }

  throw teach('A quadrant needs "items", each a name with two numbers', QUADRANT)
}

export interface Tag {
  anchor: 'end' | 'middle' | 'start'
  height: number
  width: number
  /** The middle of its box. */
  x: number
  y: number
}

interface Spot {
  x: number
  y: number
}

/** A place for each name beside its point, clear of points, edges and each other; null when there is none. */
export function placeTags(points: readonly Spot[], sizes: readonly { height: number; width: number }[], box: { bottom: number; left: number; right: number; top: number }, radius = 6, taken: readonly Omit<Tag, 'anchor'>[] = []): (null | Tag)[] {
  const put: Omit<Tag, 'anchor'>[] = [...taken]

  return points.map((point, at) => {
    const { height, width } = sizes[at]!
    const across = radius + 5 + width / 2
    const down = radius + 2 + height / 2

    const tries: Tag[] = [
      { anchor: 'start', x: point.x + across, y: point.y },
      { anchor: 'end', x: point.x - across, y: point.y },
      { anchor: 'middle', x: point.x, y: point.y - down },
      { anchor: 'middle', x: point.x, y: point.y + down },
      { anchor: 'start', x: point.x + across - 4, y: point.y - down + 4 },
      { anchor: 'start', x: point.x + across - 4, y: point.y + down - 4 },
      { anchor: 'end', x: point.x - across + 4, y: point.y - down + 4 },
      { anchor: 'end', x: point.x - across + 4, y: point.y + down - 4 }
    ].map(tag => ({ ...tag, anchor: tag.anchor as Tag['anchor'], height, width }))

    const free = tries.find(
      tag =>
        tag.x - width / 2 >= box.left &&
        tag.x + width / 2 <= box.right &&
        tag.y - height / 2 >= box.top &&
        tag.y + height / 2 <= box.bottom &&
        points.every((other, index) => index === at || Math.abs(other.x - tag.x) > width / 2 + radius + 1 || Math.abs(other.y - tag.y) > height / 2 + radius + 1) &&
        put.every(other => Math.abs(other.x - tag.x) > (other.width + width) / 2 + 3 || Math.abs(other.y - tag.y) > (other.height + height) / 2 + 1)
    )

    if (free) {
      put.push(free)
    }

    return free ?? null
  })
}
