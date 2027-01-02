import { atom } from 'nanostores'

import { isSlashCommandText } from '@/lib/chat-runtime'

/** The message boxes (composer targets) whose next message asks for a plan. */
export const $planFirst = atom<ReadonlySet<string>>(new Set())

export function setPlanFirst(target: string, on: boolean): void {
  const current = $planFirst.get()

  if (current.has(target) === on) {
    return
  }

  const next = new Set(current)
  on ? next.add(target) : next.delete(target)
  $planFirst.set(next)
}

/** The /plan command for a message about to leave this box, switching the choice off; null when it goes as written. */
export function takePlanFirst(target: string, text: string): null | string {
  if (!$planFirst.get().has(target) || !text.trim() || isSlashCommandText(text)) {
    return null
  }

  setPlanFirst(target, false)

  return `/plan ${text.trim()}`
}

interface Message {
  content: unknown
  role: string
}

interface Part {
  args?: unknown
  argsText?: string
  text?: string
  type: string
}

// The command as the chat shows it, or the prompt it was turned into (agent/plan_prompt.py).
const PLAN_REQUEST = /^\s*(?:\/plan(?:\s|$)|\[\/plan\b)/
const PLAN_PATH = /(?:[a-z]:)?[^\s`'"<>()[\]]*\.hermes[\\/]+plans[\\/]+[^\s`'"<>()[\]\\/]+\.md/gi

const parts = (message: Message): readonly Part[] =>
  typeof message.content === 'string'
    ? [{ text: message.content, type: 'text' }]
    : Array.isArray(message.content)
      ? (message.content as Part[])
      : []

const prose = (message: Message) =>
  parts(message)
    .filter(part => part.type === 'text')
    .map(part => part.text ?? '')
    .join('\n')

/**
 * Whether a finished chat ends on a plan: the saved file's path, '' when the plan is only in the answer, and null when
 * it does not (no plan asked for, nothing said, or the answer is a question back).
 */
export function planAnswer(messages: readonly Message[]): null | string {
  const asked = messages.findLastIndex(message => message.role === 'user')

  if (asked < 0 || !PLAN_REQUEST.test(prose(messages[asked]!))) {
    return null
  }

  const answers = messages.slice(asked + 1).filter(message => message.role === 'assistant')
  const said = answers.map(prose).join('\n').trim()

  const inCalls = answers
    .flatMap(parts)
    .filter(part => part.type === 'tool-call')
    .map(part => (part.args as undefined | { path?: unknown })?.path)
    .filter(path => typeof path === 'string')
    .join('\n')

  const path = (inCalls.match(PLAN_PATH) ?? said.match(PLAN_PATH))?.at(-1)

  if (path) {
    return path
  }

  return !said || /[?？]\s*$/.test(said) ? null : ''
}
