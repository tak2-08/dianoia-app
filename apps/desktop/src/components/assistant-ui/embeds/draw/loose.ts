/**
 * Reads the text of a drawn block the way small models write it. Proper JSON is taken as it is; otherwise a forgiving
 * reader accepts what is usually wrong with it: single or curly quotes, bare keys and words, missing or doubled commas,
 * comments, Python words, and brackets left open at the end. Plain `key: value` lines work too. Nothing is ever run.
 */

const MAX_LENGTH = 60_000
const MAX_DEPTH = 30

const CLOSERS: Record<string, string> = { '"': '"', "'": "'", '`': '`', '“': '””"', '”': '”"', '‘': '’\'', '’': '’\'', '「': '」' }
const WORDS: Record<string, unknown> = { False: false, None: null, True: true, false: false, nan: null, null: null, true: true, undefined: null }

export type Raw = Record<string, unknown>

export const isRaw = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** A bare word as the value it stands for. */
function word(text: string): unknown {
  const trimmed = text.trim()

  if (Object.hasOwn(WORDS, trimmed)) {
    return WORDS[trimmed]
  }

  return trimmed !== '' && /^[-+]?(?:\d[\d_]*\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(trimmed) ? Number(trimmed.replace(/_/g, '')) : trimmed
}

/** A field name with its colon. */
const KEY = /^["'][^"'\n]{1,40}["']\s*:/

class Reader {
  private at = 0

  constructor(private readonly text: string) {}

  value(depth = 0): unknown {
    if (depth > MAX_DEPTH) {
      throw new Error('Nested too deep')
    }

    this.gap()

    // "["a", "b"]: a quote that strayed in front of a list.
    if (/^["'][[{]\s*["'][^\s,;:\]}]/.test(this.text.slice(this.at, this.at + 12))) {
      this.at += 1
    }

    const char = this.text[this.at]

    if (char === '{') {
      return this.object(depth)
    }

    if (char === '[' || char === '(') {
      return this.array(depth, char === '(' ? ')' : ']')
    }

    return char !== undefined && Object.hasOwn(CLOSERS, char) ? this.quoted() : this.bare()
  }

  /** Spaces, commas and comments between things. */
  private gap() {
    for (;;) {
      const rest = this.text.slice(this.at, this.at + 2)

      if (rest === '//' || /^#[\s!]/.test(rest)) {
        const end = this.text.indexOf('\n', this.at)
        this.at = end < 0 ? this.text.length : end
      } else if (rest === '/*') {
        const end = this.text.indexOf('*/', this.at)
        this.at = end < 0 ? this.text.length : end + 2
      } else if (/^[\s,;]/.test(rest)) {
        this.at += 1
      } else {
        return
      }
    }
  }

  private object(depth: number): Raw {
    const found: Raw = {}
    this.at += 1

    for (;;) {
      this.gap()
      const char = this.text[this.at]

      if (char === undefined || char === ']') {
        return found
      }

      if (char === '}') {
        this.at += 1

        return found
      }

      const start = this.at
      const key = Object.hasOwn(CLOSERS, char) ? this.quoted() : this.key()

      while (/\s/.test(this.text[this.at] ?? '')) {
        this.at += 1
      }

      if (/[:=：]/.test(this.text[this.at] ?? '')) {
        this.at += this.text.startsWith('=>', this.at) ? 2 : 1
        found[key] = this.value(depth + 1)
      } else if (key) {
        found[key] = true
      }

      if (this.at === start) {
        this.at += 1
      }
    }
  }

  private array(depth: number, closer: string): unknown[] {
    const found: unknown[] = []
    this.at += 1

    for (;;) {
      this.gap()
      const char = this.text[this.at]

      if (char === undefined || char === '}') {
        return found
      }

      if (char === closer || char === ']') {
        this.at += 1

        return found
      }

      const start = this.at

      // …, "both": [ inside a list: the list was never closed, and this is the next field.
      if (found.length > 0 && KEY.test(this.text.slice(this.at, this.at + 48))) {
        return found
      }

      // [["a", 1], "b", 2], "c", 3]] : small models drop the bracket that opens a row.
      if (found.length > 0 && !/[[({]/.test(char) && found.every(entry => Array.isArray(entry) && entry.length > 1)) {
        found.push(...this.openRows(depth, (found[0] as unknown[]).length))
        continue
      }

      const value = this.value(depth + 1)
      // Numbers with only spaces between them.
      const run = typeof value === 'string' && /^[-+\d.]+(?:\s+[-+\d.]+)+$/.test(value) ? value.split(/\s+/).map(word) : [value]
      found.push(...run)

      // ["name": 3] written for [{"name": 3}].
      if (this.text[this.at] === ':' && typeof found.at(-1) === 'string') {
        this.at += 1
        found.push({ [String(found.pop())]: this.value(depth + 1) })
      }

      if (this.at === start) {
        this.at += 1
      }
    }
  }

  /** Loose cells up to the bracket that closes their row, cut into rows as long as the first one. */
  private openRows(depth: number, size: number): unknown[][] {
    const cells: unknown[] = []

    for (;;) {
      this.gap()
      const char = this.text[this.at]

      if (char === undefined || /[[({}]/.test(char) || KEY.test(this.text.slice(this.at, this.at + 48))) {
        break
      }

      if (char === ']') {
        // The row's own bracket, unless it is the one that ends the list.
        const more = /^\]\s*(?:,\s*(?!["'][^"']{1,40}["']\s*:)["'[\d-]|,?\s*\])/.test(this.text.slice(this.at, this.at + 60))
        this.at += more ? 1 : 0
        break
      }

      const start = this.at
      cells.push(this.value(depth + 1))
      this.at += this.at === start ? 1 : 0
    }

    return Array.from({ length: Math.ceil(cells.length / size) }, (_row, index) => cells.slice(index * size, (index + 1) * size))
  }

  private key(): string {
    const match = /^[^:=：,{}[\]\n]+/.exec(this.text.slice(this.at, this.at + 200))
    this.at += match?.[0].length ?? 0

    return match?.[0].trim() ?? ''
  }

  private quoted(): string {
    const closers = CLOSERS[this.text[this.at]!]!
    const start = this.at + 1
    let found = ''

    for (let at = start; at < this.text.length; at += 1) {
      const char = this.text[at]!

      if (char === '\\') {
        const next = this.text[at + 1] ?? ''

        if (next === 'u' && /^[0-9a-f]{4}$/i.test(this.text.slice(at + 2, at + 6))) {
          found += String.fromCharCode(Number.parseInt(this.text.slice(at + 2, at + 6), 16))
          at += 5
        } else {
          // A lone backslash before a letter is LaTeX, not an escape.
          found += next === 'n' ? '\n' : next === 't' ? ' ' : /["'\\/`]/.test(next) ? next : `\\${next}`
          at += 1
        }
      } else if (closers.includes(char) && /^\s*(?:$|[,;:\]}=)：]|\/\/|["'“‘\n])/.test(this.text.slice(at + 1, at + 40))) {
        this.at = at + 1

        return found
      } else {
        found += char
      }
    }

    // Never closed: it ends where the line, or else the item, does.
    const stop = /[\n]|,\s*["'{[]|[\]}]/.exec(this.text.slice(start))
    this.at = stop ? start + stop.index : this.text.length

    return this.text.slice(start, this.at).trim()
  }

  /** An unquoted value up to the next separator; one inside brackets, as in sin(x, y), belongs to it. */
  private bare(): unknown {
    const start = this.at
    let open = 0

    for (; this.at < this.text.length; this.at += 1) {
      const char = this.text[this.at]!

      if (char === '(') {
        open += 1
      } else if (char === ')' && open > 0) {
        open -= 1
      } else if (char === '\n' || (open === 0 && /[,\]}]/.test(char))) {
        break
      }
    }

    const text = this.text.slice(start, this.at)

    return word((text.includes('*/') ? text.replace(/\/\*[\s\S]*?\*\//g, '') : text).replace(/(?<=\s)\/\/.*$/, '').replace(LATEX_DOUBLED, '\\'))
  }
}

interface Line {
  indent: number
  text: string
}

/** `key: value` lines, with `- item` lists and nesting by indentation. */
function readLines(lines: Line[], from: number, indent: number, depth = 0): [unknown, number] {
  const items: unknown[] = []
  const map: Raw = {}
  let at = from

  while (at < lines.length && lines[at]!.indent >= indent && depth < MAX_DEPTH) {
    const { text } = lines[at]!
    const item = /^[-*•]\s+(.*)$/.exec(text)

    if (item) {
      const pair = /^([^:：{}[\]"']{1,40})[:：]\s*(.*)$/.exec(item[1]!)
      const inside = lines[at + 1]?.indent ?? -1

      const deeper = inside > lines[at]!.indent && !/^[-*•]\s/.test(lines[at + 1]!.text)

      // "- q: x" is an entry of its own; "- 증발: 물이 …" is a list line with a colon in it.
      if (pair && !deeper && /^[a-z_]{1,16}$/i.test(pair[1]!.trim())) {
        items.push({ [pair[1]!.trim()]: inline(pair[2]!) })
        at += 1
      } else if (pair && deeper) {
        const [rest, next] = readLines(lines, at + 1, inside, depth + 1)
        items.push({ [pair[1]!.trim()]: inline(pair[2]!), ...(isRaw(rest) ? rest : {}) })
        at = next
      } else {
        items.push(inline(item[1]!))
        at += 1
      }

      continue
    }

    const pair = /^["']?([^:：{}[\]"']{1,60})["']?\s*[:：]\s*(.*)$/.exec(text)

    if (!pair) {
      at += 1
      continue
    }

    const inside = lines[at + 1]
    const nested = !pair[2] && inside && (inside.indent > lines[at]!.indent || /^[-*•]\s/.test(inside.text))

    if (nested) {
      const [value, next] = readLines(lines, at + 1, inside.indent, depth + 1)
      map[pair[1]!.trim()] = value
      at = next
    } else {
      map[pair[1]!.trim()] = inline(pair[2]!)
      at += 1
    }
  }

  return [items.length > 0 ? items : map, at]
}

const inline = (text: string): unknown => (/^\s*["'“‘{[]/.test(text) ? new Reader(text).value() : word(text))

/** Cells lying loose between rows, put back into rows as long as the first: valid JSON can hold them too. */
function regroup(value: unknown): unknown {
  if (isRaw(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, regroup(entry)]))
  }

  if (!Array.isArray(value)) {
    return typeof value === 'string' ? calm(value) : value
  }

  const size = Array.isArray(value[0]) ? value[0].length : 0
  const loose = (entry: unknown) => typeof entry === 'string' || typeof entry === 'number'

  const spare = value.filter(loose)

  // Whole rows' worth of loose cells that begin as the rows do; [[3, 1, 20], 4, 5] is meant as it stands.
  if (size < 2 || spare.length === 0 || (spare.length < size && !(typeof (value[0] as unknown[])[0] === 'string' && typeof spare[0] === 'string')) || typeof (value[0] as unknown[])[0] !== typeof spare[0] || !value.every(entry => Array.isArray(entry) || loose(entry))) {
    return value.map(regroup)
  }

  const rows: unknown[][] = []
  let open: null | unknown[] = null

  for (const entry of value) {
    if (Array.isArray(entry)) {
      rows.push(entry)
      open = null
    } else if (open && open.length < size) {
      open.push(entry)
    } else {
      open = [entry]
      rows.push(open)
    }
  }

  return rows
}

/** Runs of blanks a model got caught in: every pattern after this would crawl over them. */
const calm = (text: string) => text.replace(/\s{40,}/g, run => (run.includes('\n') ? '\n' : ' '))

/** \theta, \times, \frac, \beta, \rho with one backslash: JSON would read a tab, a page break or the like. */
const LATEX = '(?:theta|times|tanh?|tau|text(?:bf|rm)?|tfrac|triangle|frac|forall|beta|bar|binom|rho|right|rightarrow)(?![a-zA-Z])'
const LATEX_ALONE = new RegExp(String.raw`(?<!\\)\\(?=${LATEX})`, 'g')
const LATEX_DOUBLED = new RegExp(String.raw`\\\\(?=${LATEX})`, 'g')

const NAMES_KIND = /["'“]?(?:type|kind|종류|유형)["'”]?\s*[:=：]/

/** Where the block begins: at its first letter, or after a sentence or a stray "json" in front of it. */
function begin(text: string): number {
  const start = /^\s*(?:\w+\s*=\s*|json5?\s+)?(?=[{[])/i.exec(text)

  if (start) {
    return start[0].length
  }

  const line = /^[^\S\n]*[{[]/m.exec(text)
  const before = line ? text.slice(0, line.index) : ''

  // "title: A" or "data:" in front: these are lines with fields, and the bracket belongs to one of them.
  return line && !NAMES_KIND.test(before) && (NAMES_KIND.test(text.slice(line.index)) || !/^\s*["']?(?:\w{1,16}|데이터|값|항목|계열|시리즈)["']?\s*[:：=]/m.test(before)) ? line.index : -1
}

export const readLoose = (source: string): unknown => regroup(readText(source))

function readText(source: string): unknown {
  const text = calm(source.replace(/^\uFEFF/, '').trim().slice(0, MAX_LENGTH))
  const start = begin(text)
  const block = start < 0 ? text : text.slice(start).replace(LATEX_ALONE, '\\\\')

  try {
    return JSON.parse(block)
  } catch {
    if (start >= 0) {
      return new Reader(block).value()
    }

    const lines = text
      .split('\n')
      .filter(line => line.trim() && !/^\s*(?:#|\/\/|---)/.test(line))
      .map(line => ({ indent: line.length - line.trimStart().length, text: line.trim() }))

    return readLines(lines, 0, lines[0]?.indent ?? 0)[0]
  }
}

/** Whether the text is whole already, so it can be drawn while the rest of the answer is still being written. */
export function isWhole(source: string): boolean {
  try {
    // Several in a row, with or without the brackets and commas of a list.
    const found = [JSON.parse(source.trim().startsWith('{') ? `[${source.replace(/\}\s*(?=\{)/g, '},')}]` : source)].flat()

    return found.length > 0 && found.every(isRaw)
  } catch {
    return false
  }
}
