import { list, number, type Raw, show, text } from '../fields'
import { say } from '../frame'

import { josa } from './words'

export type Item = number | string
export type Way = 'binary' | 'linear'

export interface Look {
  /** The position compared now; none before the start and after the list is used up. */
  at?: number
  /** How the item compares with what is looked for. */
  found?: 'after' | 'before' | 'same'
  /** What can still hold it, first and last position; empty when high < low. */
  high: number
  low: number
}

const collator = new Intl.Collator('ko', { numeric: true })

export const compareItems = (a: Item, b: Item) => (typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b)))

export const inOrder = (items: readonly Item[]) => items.every((item, index) => index === 0 || compareItems(items[index - 1]!, item) <= 0)

/** Every look of a search. In each, `low` and `high` are the part searched before that look. */
export function searchSteps(items: readonly Item[], target: Item, way: Way): Look[] {
  const looks: Look[] = [{ high: items.length - 1, low: 0 }]
  const judge = (item: Item) => (compareItems(item, target) === 0 ? 'same' : compareItems(item, target) < 0 ? 'before' : 'after') as NonNullable<Look['found']>

  if (way === 'linear') {
    for (let at = 0; at < items.length; at += 1) {
      const found = judge(items[at]!)
      looks.push({ at, found, high: items.length - 1, low: at })

      if (found === 'same') {
        return looks
      }
    }
  } else {
    let [low, high] = [0, items.length - 1]

    while (low <= high) {
      const at = Math.floor((low + high) / 2)
      const found = judge(items[at]!)
      looks.push({ at, found, high, low })

      if (found === 'same') {
        return looks
      }

      if (found === 'before') {
        low = at + 1
      } else {
        high = at - 1
      }
    }
  }

  looks.push({ high: -1, low: 0 })

  return looks
}

export const named = (item: Item) => (typeof item === 'number' ? show(item) : item)

export function searchSentence(looks: readonly Look[], step: number, items: readonly Item[], target: Item, way: Way, ko: boolean): string {
  const look = looks[step]!
  const wanted = named(target)

  if (step === 0) {
    return way === 'binary'
      ? say(ko, `${josa(wanted, '을/를')} 찾아요. 매번 가운데를 보고 절반을 버려요.`, `Looking for ${wanted}: check the middle each time and drop one half.`)
      : say(ko, `${josa(wanted, '을/를')} 찾아요. 맨 앞부터 하나씩 봐요.`, `Looking for ${wanted}: check one after another from the front.`)
  }

  if (look.at === undefined) {
    return say(ko, `남은 칸이 없어요. ${josa(wanted, '은/는')} 이 목록에 없어요.`, `Nothing is left. ${wanted} is not in the list.`)
  }

  const item = named(items[look.at]!)

  if (look.found === 'same') {
    return say(ko, `찾았어요! ${josa(wanted, '은/는')} ${look.at + 1}번째에 있어요.`, `Found: ${wanted} is number ${look.at + 1} in the list.`)
  }

  if (way === 'linear') {
    return say(ko, `${look.at + 1}번째는 ${item}. ${josa(wanted, '이/가')} 아니니 다음 칸으로 가요.`, `Number ${look.at + 1} is ${item}, not ${wanted}. On to the next.`)
  }

  const words = typeof items[look.at] !== 'number' || typeof target !== 'number'
  const smaller = look.found === 'before'
  const last = smaller ? look.at === look.high : look.at === look.low
  const compared = words
    ? say(ko, `가운데 ${josa(item, '은/는')} ${wanted}보다 ${smaller ? '앞' : '뒤'}이에요.`, `The middle one, ${item}, comes ${smaller ? 'before' : 'after'} ${wanted}.`)
    : say(ko, `가운데 ${josa(item, '은/는')} ${wanted}보다 ${smaller ? '작아요' : '커요'}.`, `The middle one, ${item}, is ${smaller ? 'smaller' : 'larger'} than ${wanted}.`)

  return `${compared} ${last ? '' : smaller ? say(ko, '오른쪽만 남겨요.', 'Keep only the right side.') : say(ko, '왼쪽만 남겨요.', 'Keep only the left side.')}`.trim()
}

export const MOST_CELLS = 60

/** The items of a block: numbers when all are, words otherwise. */
export function readItems(raw: Raw): Item[] {
  for (const name of ['data', 'values', 'numbers', 'array', 'list', 'items', 'input', 'arr', 'nums']) {
    const given = raw[name]
    const entries = (typeof given === 'string' ? list(given.replace(/[[\]]/g, '').replace(/(\d)\s+(?=[-\d])/g, '$1, ')) : list(given)).filter(entry => text(entry) !== '')

    if (entries.length > 0) {
      const figures = entries.map(number)

      return figures.every(figure => figure !== null) ? figures : entries.map(text)
    }
  }

  return []
}
