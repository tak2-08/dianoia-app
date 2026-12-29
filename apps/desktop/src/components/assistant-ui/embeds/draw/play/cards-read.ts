import { isRaw, list, pick, type Raw, text, tidy } from '../fields'

export interface Card {
  back: string
  front: string
  more: string
}

const FRONT = ['front', 'q', 'question', 'term', 'word', 'key', '앞면', '앞', '단어', '문제', '용어', 'name', 'title', 'prompt']
const BACK = ['back', 'a', 'answer', 'definition', 'meaning', 'def', 'translation', 'value', '뒷면', '뒤', '뜻', '답', '정답', 'text', 'description']
const MORE = ['example', 'more', 'hint', 'note', 'why', 'explanation', '예문', '힌트']

function card(given: unknown): Card | null {
  if (Array.isArray(given)) {
    return { back: text(given[1]), front: text(given[0]), more: text(given[2]) }
  }

  if (isRaw(given)) {
    const raw = tidy(given) as Raw
    const front = text(pick(raw, ...FRONT))
    const back = text(pick(raw, ...BACK))
    const entries = Object.entries(given)

    // {"apple": "사과"} on its own.
    return !front && entries.length === 1 ? { back: text(entries[0]![1]), front: entries[0]![0], more: '' } : { back, front, more: text(pick(raw, ...MORE)) }
  }

  const split = /^(.+?)\s*(?::|：|=|→|->|–|\t|\s-\s|\|)\s*(.+)$/.exec(text(given))

  return split ? { back: split[2]!, front: split[1]!, more: '' } : null
}

/** Cards from pairs, objects, a map, or lines like "apple: 사과". */
export function readCards(raw: Raw): Card[] {
  const given = pick(raw, 'cards', 'items', 'data', 'values', 'pairs', 'words', 'flashcards', 'terms', 'questions', 'deck')
  const entries = isRaw(given)
    ? // One card written without its list, or a map from fronts to backs.
      pick(tidy(given) as Raw, 'front', 'term', 'word') === undefined
      ? Object.entries(given)
      : [given]
    : typeof given === 'string'
      ? given.split(/[\n;]+/)
      : given === undefined
        ? [raw]
        : list(given)
  const rows = Array.isArray(entries) && entries.length === 2 && entries.every(entry => typeof entry === 'string' && !card(entry)) ? [entries] : entries

  const cards = rows
    .slice(0, 200)
    .map(card)
    .filter((entry): entry is Card => entry !== null && entry.front !== '' && entry.back !== '')

  if (cards.length === 0) {
    throw new Error('Give pairs of front and back in "cards". Example: {"type":"cards","cards":[["apple","사과"],["book","책"]]}')
  }

  return cards
}
