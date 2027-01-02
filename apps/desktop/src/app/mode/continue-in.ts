import { useStore } from '@nanostores/react'
import { computed } from 'nanostores'

import { $sessions, sessionMatchesStoredId } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $appMode, $knownSessionModes, type SessionMode, sessionModeOf } from '@/store/session-mode'

/** The mode of the chat being worked in; null on a new chat, which has none until its first message. */
export const $focusedSessionMode = computed(
  [$focusedStoredSessionId, $sessions, $knownSessionModes],
  (id, sessions, known): null | SessionMode => {
    if (!id) {
      return null
    }

    const row = sessions.find(session => sessionMatchesStoredId(session, id))

    return sessionModeOf({ id, mode: row?.mode ?? (row && known[row.id]) }, known)
  }
)

export const useFocusedSessionMode = (): null | SessionMode => useStore($focusedSessionMode)

type ContinueHandler = (target: SessionMode) => Promise<boolean>

let handler: ContinueHandler | null = null
let running: null | Promise<boolean> = null

/** The window's session actions make the copy (use-session-actions), since they own opening a chat. */
export function registerContinueHandler(next: ContinueHandler): () => void {
  handler = next

  return () => {
    if (handler === next) {
      handler = null
    }
  }
}

/**
 * Goes on with the chat being worked in on another side of the app: a copy of the whole chat with that side's tools and
 * instructions. The first chat stays as it is, since a chat's mode is fixed. False when it could not be made (the person
 * has been told why).
 */
export function continueChatIn(target: SessionMode): Promise<boolean> {
  const mode = $focusedSessionMode.get()

  // A new chat takes the side it is sent from, so changing the side is all it needs.
  if (mode === null || mode === target) {
    $appMode.set(target)

    return Promise.resolve(true)
  }

  running ??= (handler?.(target) ?? Promise.resolve(false)).finally(() => {
    running = null
  })

  return running
}
