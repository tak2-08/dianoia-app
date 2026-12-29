import { isRaw, pick, type Raw } from '../fields'

import { type Entry, NAMES, readEntries, teach, tidyText } from './words'

const PROS = ['pros', 'pro', 'advantages', 'advantage', 'benefits', 'strengths', 'good', 'plus', 'positives', 'positive', 'for', '장점', '찬성', '좋은점', '긍정']
const CONS = ['cons', 'con', 'disadvantages', 'disadvantage', 'drawbacks', 'weaknesses', 'bad', 'minus', 'negatives', 'negative', 'against', 'risks', '단점', '반대', '나쁜점', '아쉬운점', '부정']

export interface Weighing {
  cons: Entry[]
  name: string
  pros: Entry[]
}

const weigh = (raw: Raw, name: string): Weighing => ({ cons: readEntries(pick(raw, ...CONS), 30), name, pros: readEntries(pick(raw, ...PROS), 30) })

/** One weighing, or one per option when the block holds several. */
export function readProsCons(raw: Raw): Weighing[] {
  const inner = pick(raw, 'items', 'options', 'data')
  const options = Array.isArray(inner) ? inner.filter(isRaw) : isRaw(inner) ? [inner] : []
  const found = [weigh(raw, ''), ...options.map(option => weigh(option, tidyText(pick(option, ...NAMES))))].filter(entry => entry.pros.length + entry.cons.length > 0)

  if (found.length === 0) {
    throw teach('Pros and cons need two lists, "pros" and "cons"', '{"type":"proscons","pros":["통근 시간 절약"],"cons":["소통이 줄어듦"]}')
  }

  return found.slice(0, 8)
}
