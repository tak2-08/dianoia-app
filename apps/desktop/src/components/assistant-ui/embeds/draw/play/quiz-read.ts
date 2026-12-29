import { isRaw, list, number, pick, type Raw, text, tidy } from '../fields'

export interface Question {
  /** Positions of the right options; empty when the key names none of them. */
  correct: number[]
  /** Accepted answers of a question without options. */
  expected: string[]
  /** The answer as it was written, to show when the key is unclear. */
  key: string
  options: string[]
  q: string
  /** Yes or no: the options are ours, in the reader's language. */
  truth?: boolean
  why: string
}

const YES = /^(?:true|t|yes|y|o|참|맞음|맞다|맞아요|예|네|그렇다|옳다|✓|correct|right)$/i
const NO = /^(?:false|f|no|n|x|거짓|틀림|틀리다|틀려요|아니오|아니요|그렇지 않다|옳지 않다|✗|incorrect|wrong)$/i

/** What two answers are compared by: no case, spaces or marks. */
export const bare = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[\s.,!?'"“”‘’·~()[\]{}:;_-]+/g, '')

const LETTERED = /^\s*[([]?\s*([a-hA-H]|[가나다라마바사아]|\d{1,2}|[①-⑧])\s*[.):\]]\s+(?=\S)/

/** "A) 파리", "1. 파리" → "파리", only when every option is numbered that way. */
function plainOptions(options: string[]): string[] {
  return options.length > 1 && options.every(option => LETTERED.test(option)) ? options.map(option => option.replace(LETTERED, '')) : options
}

const HANGUL = '가나다라마바사아'
const CIRCLED = '①②③④⑤⑥⑦⑧'

/** The option an answer means: by its text, then by letter, then by place. `fromZero` when the block counts from 0. */
export function placeOf(answer: unknown, options: readonly string[], written: readonly string[], fromZero: boolean): number {
  const said = text(answer)

  if (!said) {
    return -1
  }

  const same = (value: string) => [options, written].map(entries => entries.findIndex(entry => entry === value || (bare(entry) !== '' && bare(entry) === bare(value)))).find(at => at >= 0) ?? -1
  const exact = same(said)

  if (exact >= 0) {
    return exact
  }

  // "B) 리옹", "B. 리옹", "(B)", "정답: B", "option 2", "2번"
  const plain = said.replace(/^(?:정답|답|answer|option|choice|보기)\s*[:은는]?\s*/i, '')
  const lettered = LETTERED.exec(`${plain} `)
  const rest = lettered ? same(plain.replace(LETTERED, '')) : same(plain)

  if (rest >= 0) {
    return rest
  }

  const mark = /^[([]?\s*([a-hA-H]|[가-힣]|[①-⑧]|\d{1,2})\s*(?:번|[)\].:])?/.exec(plain)
  const alone = mark && (mark[0].length === plain.length || lettered)

  if (!mark || !alone) {
    return -1
  }

  const char = mark[1]!
  const place = /\d/.test(char)
    ? Number(char) - (fromZero ? 0 : 1)
    : /[a-h]/i.test(char)
      ? char.toLowerCase().charCodeAt(0) - 97
      : HANGUL.includes(char)
        ? HANGUL.indexOf(char)
        : CIRCLED.indexOf(char)

  return place >= 0 && place < options.length ? place : -1
}

const ANSWER = ['answer', 'correct', 'correctanswer', 'answers', 'correctoption', 'solution', 'key', 'a', '정답', '답'] as const
const INDEX = ['answerindex', 'correctindex', 'correctanswerindex'] as const

interface Half {
  answer: unknown
  chosen: number[]
  counted: boolean
  options: string[]
  q: string
  why: string
}

function half(given: unknown): Half | null {
  const nothing = { answer: undefined, chosen: [], counted: false, options: [], why: '' }

  if (typeof given === 'string') {
    // "1+1? = 2"
    const split = /^(.+?\?)\s*(?:[=:→-]+>?\s*)?(.+)$/.exec(given) ?? /^(.+?)\s*[=:→]\s*(.+)$/.exec(given)

    return split ? { ...nothing, answer: split[2], q: split[1]!.trim() } : null
  }

  if (Array.isArray(given)) {
    // ["프랑스의 수도는?", ["파리", "리옹"], "파리", "why"] or ["1+1?", "2"]
    const [q, second, third, fourth] = given

    return Array.isArray(second)
      ? { ...nothing, answer: third, options: second.map(text), q: text(q), why: text(fourth) }
      : text(q)
        ? { ...nothing, answer: second, q: text(q), why: text(third) }
        : null
  }

  if (!isRaw(given)) {
    return null
  }

  const raw = tidy(given) as Raw
  const q = text(pick(raw, 'q', 'question', 'prompt', 'ask', 'statement', 'problem', '문제', '질문', 'title', 'text', 'name'))

  if (!q) {
    return null
  }

  const answers = pick(raw, ...ANSWER)
  const choices = pick(raw, 'options', 'choices', 'choice', '보기', '선택지') ?? (Array.isArray(raw.answers) && raw.answers.length > 1 && pick(raw, 'answer', 'correct', 'correctanswer') !== undefined ? raw.answers : undefined)
  // {"a": "파리", "b": "리옹"} keeps its order.
  const entries = isRaw(choices) ? Object.values(choices) : list(choices)
  const options = entries.map(entry => (isRaw(entry) ? text(pick(entry, 'text', 'label', 'option', 'value', 'name', 'title', 'answer')) : text(entry)))
  const chosen = entries.flatMap((entry, index) => (isRaw(entry) && [entry.correct, entry.iscorrect, entry.right, entry.isanswer].some(value => value === true || YES.test(text(value))) ? [index] : []))
  const index = pick(raw, ...INDEX)

  return {
    answer: index ?? answers,
    chosen,
    counted: index !== undefined,
    options,
    q,
    why: text(pick(raw, 'why', 'explanation', 'explain', 'reason', 'note', 'hint', 'comment', 'feedback', '해설', '이유')) || (raw.q || raw.question ? text(raw.text) : '')
  }
}

export function readQuiz(raw: Raw): Question[] {
  const given = pick(raw, 'questions', 'items', 'quiz', 'question', 'data', 'q', 'problems')
  const several = Array.isArray(given) && !(typeof given[0] === 'string' && Array.isArray(given[1]))
  const halves = (several ? (given as unknown[]) : typeof given === 'string' || !given ? [raw] : [given])
    .slice(0, 50)
    .map(half)
    .filter(entry => entry !== null)

  // A 0 anywhere among the numbers means that this block counts its options from 0.
  const fromZero = halves.some(entry => entry.options.length > 0 && Number(text(entry.answer)) === 0 && text(entry.answer) !== '' && !entry.options.some(option => bare(option) === '0'))

  const questions = halves.map(({ answer, chosen, counted, options: written, q, why }): Question => {
    const options = plainOptions(written.filter(Boolean)).slice(0, 10)
    const said = (Array.isArray(answer) ? answer : [answer]).map(text).filter(Boolean)
    const key = said.join(', ')
    const base = { correct: [], expected: [], key, options, q, why }

    if (options.length === 0) {
      const yes = typeof answer === 'boolean' ? answer : said.length === 1 && YES.test(said[0]!) ? true : said.length === 1 && NO.test(said[0]!) ? false : null

      return yes === null
        ? { ...base, expected: said.flatMap(entry => [entry, ...entry.split(/\s*(?:\/|\||또는|\bor\b)\s*/)]).filter(Boolean) }
        : { ...base, correct: [yes ? 0 : 1], options: ['O', 'X'], truth: true }
    }

    // ["참", "거짓"] with a plain true.
    if (typeof answer === 'boolean') {
      const place = options.findIndex(option => (answer ? YES : NO).test(option.trim()))

      return { ...base, correct: place >= 0 ? [place] : chosen, key: String(answer) }
    }

    const joined = said.length === 1 && placeOf(said[0], options, written, counted || fromZero) < 0 ? said[0]!.split(/\s*[,&]\s*|\s+and\s+/) : said
    const places = joined.map(entry => placeOf(entry, options, written, counted || fromZero))
    const correct = places.length > 0 && places.every(place => place >= 0) ? [...new Set(places)].sort((a, b) => a - b) : chosen

    return { ...base, correct }
  })

  if (questions.length === 0) {
    throw new Error('Give a list in "questions". Example: {"type":"quiz","questions":[{"q":"Capital of France?","options":["Paris","Lyon"],"answer":"Paris","why":"It is the seat of government."}]}')
  }

  return questions
}

/** Whether a typed answer is one of the accepted ones: same letters, or the same number. */
export function accepts(expected: readonly string[], given: string): boolean {
  const value = number(given)

  return bare(given) !== '' && expected.some(entry => bare(entry) === bare(given) || (value !== null && number(entry) !== null && Math.abs(number(entry)! - value) <= Math.abs(value) * 1e-9 && !/\d\s*[a-z가-힣]/i.test(entry + given)))
}
