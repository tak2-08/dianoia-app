/** The web pages an answer rests on, read from the turn's own search calls. */
import { hostOf } from '@/components/assistant-ui/thread/work-trail-model'
import type { CitedPage } from '@/lib/citations'
import { effectiveToolCall, type ToolCallLike } from '@/lib/tool-media-renderers'

export interface WebSource {
  /** The number the answer cites it by; 0 when the search gave none. */
  cite: number
  snippet: string
  title: string
  url: string
}

const WEB_TOOLS = new Set(['web_extract', 'web_search'])
const isWeb = (url: unknown): url is string => typeof url === 'string' && /^https?:\/\/[^\s/]/i.test(url)
const line = (value: unknown, longest: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, longest) : '')

/** Page text as a reader would quote it: no Markdown signs, no menu crumbs of a word each. */
function gist(value: unknown): string {
  if (typeof value !== 'string') {
    return ''
  }

  const rows = value
    .slice(0, 6000)
    .replace(/!\[[^\]]*\]\([^)]*\)|\[IMAGE:[^\]]*\]/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .split('\n')
    .map(row => row.replace(/^[\s#>*+|-]+|[*_`|]+/g, ' ').replace(/\s+/g, ' ').trim())

  return line(rows.filter(row => row.length > 40).join(' ') || rows.join(' '), 400)
}

function fromRow(row: Record<string, unknown>): WebSource | null {
  const url = row.url ?? row.link ?? row.href

  return isWeb(url) && !row.error
    ? { cite: Number(row.cite) || 0, snippet: line(typeof (row.description ?? row.snippet) === 'string' ? String(row.description ?? row.snippet).replace(/(^|\s)(?:#{1,6}|[*_`]{1,3}|\|)(?=\s|$)|\*\*|\[\d{1,3}\]/g, '$1') : '', 400) || gist(row.content), title: line(row.title ?? row.name, 200), url }
    : null
}

/** Rows of a result whose end was cut off for the transcript: each finished {…} still reads by itself. */
function fromPieces(text: string): Record<string, unknown>[] {
  return [...text.slice(0, 200_000).matchAll(/\{[^{}]*"url"[^{}]*\}/g)].flatMap(([piece]) => {
    try {
      return [JSON.parse(piece) as Record<string, unknown>]
    } catch {
      return []
    }
  })
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  let data = result

  if (typeof result === 'string') {
    try {
      // A stored result stands inside the lines that mark it as outside text.
      data = JSON.parse(result.slice(Math.max(0, result.indexOf('{')), result.lastIndexOf('}') + 1))
    } catch {
      return fromPieces(result)
    }
  }

  const holder = (data && typeof data === 'object' ? data : {}) as { data?: unknown; results?: unknown }
  const inner = (holder.data && typeof holder.data === 'object' ? holder.data : {}) as { web?: unknown }
  const rows = [holder.results, inner.web, holder.data].find(Array.isArray) ?? []

  return (rows as unknown[]).filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
}

export const resultSources = (result: unknown): WebSource[] => unique(rowsOf(result).flatMap(row => fromRow(row) ?? []))

interface Part extends ToolCallLike {
  result?: unknown
  type: string
}

/** The searches behind an answer: those of its own message and of the ones before it, back to the user's. */
export function turnSearches(messages: readonly { content?: unknown; id: string; role?: string }[], messageId: string): Part[] {
  const found: Part[] = []

  for (let at = messages.findIndex(message => message.id === messageId); at >= 0 && messages[at]!.role !== 'user'; at -= 1) {
    const { content } = messages[at]!
    found.unshift(...(Array.isArray(content) ? (content as Part[]).filter(part => part.type === 'tool-call' && part.result !== undefined && webCall(part)) : []))
  }

  return found
}

/** What those searches said of each page, all of it, to hold an answer against. */
export function searchedPages(searches: readonly Part[]): CitedPage[] {
  const pages = new Map<number, string>()

  for (const row of searches.flatMap(part => rowsOf(part.result))) {
    const cite = fromRow(row)?.cite

    if (cite) {
      pages.set(cite, [pages.get(cite), row.title, row.description, row.content].filter(value => typeof value === 'string').join('\n').slice(0, 30_000))
    }
  }

  return [...pages].map(([cite, text]) => ({ cite, text }))
}

const sameUrl = (url: string) => url.replace(/#.*$/, '').replace(/\/$/, '')

/** One entry per page, with the best of what each search said about it. */
export function unique(sources: readonly WebSource[]): WebSource[] {
  const found = new Map<string, WebSource>()

  for (const source of sources) {
    const key = sameUrl(source.url)
    const known = found.get(key)
    found.set(key, known ? { cite: known.cite || source.cite, snippet: known.snippet || source.snippet, title: known.title || source.title, url: known.url } : source)
  }

  return [...found.values()]
}

export interface WebCall {
  /** What was searched for, or '' for pages read. */
  query: string
  urls: string[]
}

/** A search or a page read, or null for every other tool. */
export function webCall(raw: ToolCallLike): null | WebCall {
  const part = effectiveToolCall(raw)

  if (!WEB_TOOLS.has(part.toolName ?? '')) {
    return null
  }

  const args = (part.args && typeof part.args === 'object' ? part.args : {}) as Record<string, unknown>

  return { query: line(args.query ?? args.search_term, 200), urls: Array.isArray(args.urls) ? args.urls.filter(isWeb) : [] }
}

const partsOf = new WeakMap<object, WebSource[]>()

/** The pages one message's calls found. A settled message's parts never change, so they are read once. */
export function messageSources(content: unknown): WebSource[] {
  if (!Array.isArray(content)) {
    return []
  }

  let sources = partsOf.get(content)

  if (!sources) {
    sources = unique((content as (ToolCallLike & { result?: unknown; type: string })[]).flatMap(part => (part.type === 'tool-call' && part.result !== undefined && webCall(part) ? resultSources(part.result) : [])))
    partsOf.set(content, sources)
  }

  return sources
}

interface MessageLike {
  content?: unknown
  id: string
}

/** The pages behind these numbers, looked for from this message back: a later search's number wins over an older one. */
export function citedSources(messages: readonly MessageLike[], messageId: string, cites: readonly number[]): WebSource[] {
  const from = messages.findIndex(message => message.id === messageId)
  const left = new Set(cites)
  const found = new Map<number, WebSource>()

  for (let at = from < 0 ? messages.length - 1 : from; at >= 0 && left.size > 0; at -= 1) {
    for (const source of messageSources(messages[at]!.content)) {
      if (left.delete(source.cite)) {
        found.set(source.cite, source)
      }
    }
  }

  return cites.flatMap(cite => found.get(cite) ?? [])
}

/** The page of this address among those found up to this message. */
export function sourceAt(messages: readonly MessageLike[], messageId: string, url: string, sameSite = false): undefined | WebSource {
  const from = messages.findIndex(message => message.id === messageId)
  const wanted = sameSite ? hostOf(url) : sameUrl(url)

  for (let at = from < 0 ? messages.length - 1 : from; at >= 0; at -= 1) {
    const hit = messageSources(messages[at]!.content).find(source => (sameSite ? hostOf(source.url) : sameUrl(source.url)) === wanted)

    if (hit) {
      return hit
    }
  }
}
