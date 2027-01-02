import { atom } from 'nanostores'

import { isOwnBuild } from '@/lib/brand'
import { Codecs, persistentAtom } from '@/lib/persisted'

/**
 * What a chat is for. Chosen before the first message and fixed for the life of the chat:
 *  - chat: questions and writing. Few tools and a short instruction text, so a model on this PC starts answering sooner.
 *  - work: everything the agent can do (files, browser, its computer, apps).
 *  - code: coding tools in one folder, with the changes, files and terminal at hand.
 * Chats from before modes existed have none; they could do everything, so they count as "work".
 */
export type SessionMode = 'chat' | 'work' | 'code'

export const SESSION_MODES: readonly SessionMode[] = ['chat', 'work', 'code']

export const isSessionMode = (value: unknown): value is SessionMode =>
  typeof value === 'string' && (SESSION_MODES as readonly string[]).includes(value)

/** The side of the app the person is on: the sidebar lists its chats, and a new chat gets this mode. */
export const $appMode = persistentAtom<SessionMode>(
  'dianoia.mode.v1',
  'work',
  Codecs.json<SessionMode>(value => (isSessionMode(value) ? value : 'work'))
)

/** Modes by stored session id, known to this window before the session list carries them (a chat just created). */
export const $knownSessionModes = atom<Readonly<Record<string, SessionMode>>>({})

export function rememberSessionMode(storedSessionId: null | string | undefined, mode: null | string | undefined): void {
  if (!storedSessionId || !isSessionMode(mode) || $knownSessionModes.get()[storedSessionId] === mode) {
    return
  }

  $knownSessionModes.set({ ...$knownSessionModes.get(), [storedSessionId]: mode })
}

interface ModeRow {
  id?: null | string
  mode?: null | string
}

/** The mode of a chat in a list. */
export function sessionModeOf(row: ModeRow | null | undefined, known = $knownSessionModes.get()): SessionMode {
  if (isSessionMode(row?.mode)) {
    return row.mode
  }

  return (row?.id && known[row.id]) || 'work'
}

/** True when the app shows its three sides (our build only; upstream screens stay as they are). */
export const modesEnabled = (): boolean => isOwnBuild()
