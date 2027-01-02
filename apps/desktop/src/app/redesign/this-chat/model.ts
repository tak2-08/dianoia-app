/** What the "This chat" panel says of a chat, read from its messages. */
import { messageSources, resultSources, unique, webCall, type WebSource } from '@/components/assistant-ui/sources/model'
import { hostOf, trailCall } from '@/components/assistant-ui/thread/work-trail-model'
import { citesIn } from '@/lib/citations'
import { latestSessionTodos, type TodoItem, todoTree } from '@/lib/todos'
import { effectiveToolCall, type ToolCallLike } from '@/lib/tool-media-renderers'

interface Part extends ToolCallLike {
  result?: unknown
  text?: string
  type: string
}

interface MessageLike {
  parts?: readonly unknown[]
  pending?: boolean
  role: string
  timestamp?: number
}

/** A finished call that may have changed files. */
export interface FileCall {
  /** When, in ms; 0 while unknown (a message that has just arrived). */
  at: number
  id: string
  /** The file it named, when it named one. */
  path: string
}

export interface ChatDigest {
  files: FileCall[]
  /** Routines made or changed from this chat. */
  jobs: string[]
  /** Pages the agent opened or the answers name, newest first; when there are none, all the searches found. */
  sources: WebSource[]
  todos: TodoItem[]
}

const FILE_TOOLS = new Set(['patch', 'write_file'])
const MOST_SOURCES = 60

const ms = (timestamp: number | undefined): number => (!timestamp ? 0 : timestamp < 1e10 ? timestamp * 1000 : timestamp)

interface PartsDigest {
  files: Omit<FileCall, 'at'>[]
  found: WebSource[]
  jobs: string[]
  opened: WebSource[]
}

const digests = new WeakMap<object, PartsDigest>()

function jobOf(call: Part): string[] {
  const text = typeof call.result === 'string' ? call.result : JSON.stringify(call.result ?? '')

  return [...text.matchAll(/"job_id"\s*:\s*"([^"]+)"/g)].map(([, id]) => id)
}

/** A settled message's parts never change, so they are read once. */
function partsDigest(parts: readonly unknown[]): PartsDigest {
  const known = digests.get(parts)

  if (known) {
    return known
  }

  const digest: PartsDigest = { files: [], found: [...messageSources(parts)], jobs: [], opened: [] }

  for (const part of parts as readonly Part[]) {
    if (part.type !== 'tool-call' || part.result === undefined) {
      continue
    }

    const call = effectiveToolCall(part) as Part
    const name = call.toolName ?? ''
    const args = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<string, unknown>

    if (part.toolCallId && (FILE_TOOLS.has(name) || name === 'tool_call')) {
      digest.files.push({ id: part.toolCallId, path: typeof args.path === 'string' ? args.path : '' })
    } else if (name.startsWith('cron') && args.action !== 'list') {
      digest.jobs.push(...jobOf(part))
    } else if (webCall(part)) {
      digest.opened.push(...(webCall(part)!.query ? [] : resultSources(part.result)))
    } else {
      const step = trailCall(part)

      if (step?.kind === 'browser' && step.url && /^https?:/i.test(step.url)) {
        digest.opened.push({ cite: 0, snippet: '', title: '', url: step.url })
      }
    }
  }

  digests.set(parts, digest)

  return digest
}

const textOf = (parts: readonly unknown[]) =>
  (parts as readonly Part[]).flatMap(part => (part.type === 'text' && part.text ? [part.text] : [])).join('\n')

export function chatDigest(messages: readonly MessageLike[]): ChatDigest {
  const files: FileCall[] = []
  const jobs = new Set<string>()
  const found: WebSource[] = []
  const used: WebSource[] = []
  const byCite = new Map<number, WebSource>()

  for (const message of messages) {
    if (message.role === 'user' || !Array.isArray(message.parts)) {
      continue
    }

    const digest = partsDigest(message.parts)

    files.push(...digest.files.map(file => ({ ...file, at: ms(message.timestamp) })))
    digest.jobs.forEach(id => jobs.add(id))
    found.push(...digest.found)
    used.push(...digest.opened)
    digest.found.forEach(source => source.cite && byCite.set(source.cite, source))

    // An answer still being written is read once it is whole.
    if (byCite.size > 0 && !message.pending) {
      used.push(...citesIn(textOf(message.parts)).flatMap(cite => byCite.get(cite) ?? []))
    }
  }

  return {
    files,
    jobs: [...jobs],
    sources: unique((used.length > 0 ? used : found).toReversed())
      .slice(0, MOST_SOURCES)
      .map(source => ({ ...source, snippet: '', title: source.title || hostOf(source.url) })),
    todos: latestSessionTodos(messages) ?? []
  }
}

export interface Step {
  depth: number
  id: string
  state: 'done' | 'now' | 'open' | 'skipped'
  text: string
}

/** The steps in their order; one is under way only while the agent works. */
export const stepsOf = (todos: readonly TodoItem[], busy: boolean): Step[] =>
  todoTree(todos).map(([todo, depth]) => ({
    depth,
    id: todo.id,
    state:
      todo.status === 'completed'
        ? 'done'
        : todo.status === 'cancelled'
          ? 'skipped'
          : todo.status === 'in_progress' && busy
            ? 'now'
            : 'open',
    text: todo.content
  }))

/** One file, one key, whichever way its path was written. */
export const pathKey = (path: string): string =>
  path
    .replace(/^file:\/\/\/?/i, '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase()

/** When each file was last touched, for "newest first"; calls with no time yet are the newest, in their order. */
export function lastTouched(files: readonly FileCall[], path: string): number {
  const key = pathKey(path)
  const at = files.findLastIndex(file => file.path && (key === pathKey(file.path) || key.endsWith(`/${pathKey(file.path)}`)))

  return at < 0 ? 0 : files[at]!.at || Number.MAX_SAFE_INTEGER - files.length + at
}
