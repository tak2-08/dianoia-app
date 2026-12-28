/** What a finished turn used, read from its tool calls: the chat shows it under "Worked for" (work-trail.tsx). */
import type { TrailPointer, TrailRecord } from '@/api/work-trail'
import { browserActTitle } from '@/components/assistant-ui/tool/fallback-model/browser-act-title'
import { effectiveToolCall, type ToolCallLike } from '@/lib/tool-media-renderers'

export type TrailKind = 'app' | 'browser' | 'command' | 'file' | 'sandbox' | 'search' | 'user'

export interface TrailCall {
  id: string
  kind: TrailKind
  /** What the step was, in the agent's words, or the command, query or file itself. */
  text: string
  /** Page the call names, when it does. */
  url?: string
}

export interface TrailStep extends TrailCall {
  key: string
  title?: string
  shot?: string
  pointer?: TrailPointer
  body?: string
  view?: TrailRecord['view']
  /** The command or file path the body belongs to. */
  subject?: string
  /** A picture from the moment before a press: the words on what was pressed (may be empty). */
  press?: string
  ok: boolean
  at?: number
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const oneLine = (value: unknown, max = 160): string => str(value).replace(/\s+/g, ' ').slice(0, max)

const URL_IN_CODE = /(?:new_tab|goto_url)\(\s*[rf]?["'](https?:\/\/[^"']+)/

export function hostOf(url?: string): string {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

/** The part's place in the trail; null for tools that say nothing about what was used (memory, skills, ...). */
export function trailCall(raw: ToolCallLike): null | TrailCall {
  const id = raw.toolCallId ?? ''
  const part = effectiveToolCall(raw)
  const args = (part.args && typeof part.args === 'object' ? part.args : {}) as Record<string, unknown>
  const name = part.toolName ?? ''

  if (!id) {
    return null
  }

  if (name === 'browser_exec') {
    const code = str(args.code)
    const comment = code.startsWith('#') ? code.split('\n', 1)[0].replace(/^#+/, '').trim() : ''

    return { id, kind: 'browser', text: comment, url: URL_IN_CODE.exec(code)?.[1] }
  }

  if (name === 'browser_act') {
    // The step in the agent's words; never what it types.
    return { id, kind: 'browser', text: oneLine(args.step) || browserActTitle(args), url: str(args.url) || undefined }
  }

  if (name === 'web_search') {
    return { id, kind: 'search', text: oneLine(args.query) }
  }

  if (name === 'web_extract') {
    const urls = Array.isArray(args.urls) ? args.urls.map(str).filter(Boolean) : []

    return { id, kind: 'search', text: urls.map(hostOf).join(', '), url: urls[0] }
  }

  if (name === 'terminal' || name === 'execute_code') {
    return { id, kind: 'command', text: oneLine(args.command ?? args.code) }
  }

  if (name === 'read_file' || name === 'write_file' || name === 'patch' || name === 'edit_file') {
    return { id, kind: 'file', text: str(args.path) }
  }

  if (name === 'sandbox') {
    return { id, kind: 'sandbox', text: oneLine(args.cmd ?? args.path) || str(args.action) }
  }

  if (name === 'desktop' || name === 'computer_use') {
    return { id, kind: 'app', text: [str(args.app), str(args.action)].filter(Boolean).join(' · ') }
  }

  return null
}

/** Calls and their saved records as one list of steps, in the order the agent took them. */
export function trailSteps(calls: readonly TrailCall[], records: Record<string, TrailRecord[]> = {}): TrailStep[] {
  // Two calls run through the bridge can share an id: the records go to the first.
  const placed = new Set<string>()

  return calls.flatMap((call): TrailStep[] => {
    const rows = placed.has(call.id) ? undefined : records[call.id]
    placed.add(call.id)

    if (!rows?.length) {
      return [{ ...call, key: call.id, ok: true }]
    }

    return rows.map((row, index) => ({
      id: call.id,
      // The user stepped in here instead of the agent's planned step.
      kind: row.kind === 'user' ? 'user' : call.kind,
      key: `${call.id}:${index}`,
      text: row.kind === 'user' ? row.step : row.step === 'press' ? call.text : call.text || row.target,
      url: row.kind === 'user' ? undefined : row.url || call.url,
      title: row.title,
      shot: row.shot,
      pointer: row.pointer,
      body: row.body,
      view: row.view,
      subject: row.body ? row.target : undefined,
      press: row.step === 'press' ? row.target : undefined,
      ok: row.ok,
      at: row.at
    }))
  })
}

export interface TrailSummary {
  sites: { host: string; url: string }[]
  counts: Partial<Record<TrailKind, number>>
  shots: TrailStep[]
}

export function trailSummary(steps: readonly TrailStep[]): TrailSummary {
  const sites = new Map<string, string>()
  const counts: TrailSummary['counts'] = {}
  const files = new Set<string>()
  const shots: TrailStep[] = []

  for (const step of steps) {
    const host = step.kind === 'browser' ? hostOf(step.url) : ''

    if (host && !sites.has(host)) {
      sites.set(host, step.url!)
    }

    if (step.kind === 'file' ? !files.has(step.text) : true) {
      counts[step.kind] = (counts[step.kind] ?? 0) + 1
    }

    if (step.kind === 'file') {
      files.add(step.text)
    }

    // The same page looked at again and again is one picture in the strip: the last one, with the page fully loaded.
    if (step.shot) {
      const last = shots.at(-1)

      if (last && last.kind === step.kind && last.url === step.url && step.url) {
        shots[shots.length - 1] = step
      } else {
        shots.push(step)
      }
    }
  }

  return { sites: [...sites].map(([host, url]) => ({ host, url })), counts, shots }
}
