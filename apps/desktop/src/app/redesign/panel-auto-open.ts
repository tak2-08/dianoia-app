import { $layoutTree, $narrowViewport } from '@/components/pane-shell/tree/store'
import { persistentAtom } from '@/lib/persisted'
import { $sessions, sessionMatchesStoredId } from '@/store/session'
import { $knownSessionModes, modesEnabled, sessionModeOf } from '@/store/session-mode'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $focusedRuntimeId, $focusedSessionState } from '@/store/session-states'
import { $portalShell } from '@/store/shell-variant'
import { $todosBySession } from '@/store/todos'

import { $developerToolShown, showOverviewPanel } from './developer-tool-panel'
import { chatDigest } from './this-chat/model'

/** Narrower, and the chat would lose more than the panel gives. */
const LEAST_WINDOW = 1280
const MAX_CHATS = 256

/** Chats whose panel has been open, by itself or by hand. It opens by itself only in a chat that is not here, so one
 *  the person closed stays closed. */
export const $panelSeenChats = persistentAtom<string[]>('dianoia.panelSeen.v1', [], {
  decode: raw => {
    const value: unknown = JSON.parse(raw)

    return Array.isArray(value) ? value.filter(chat => typeof chat === 'string') : []
  },
  encode: value => JSON.stringify(value)
})

function markSeen(chat: null | string): void {
  const seen = $panelSeenChats.get()

  if (chat && !seen.includes(chat)) {
    $panelSeenChats.set([...seen, chat].slice(-MAX_CHATS))
  }
}

/** Opens the panel the first time the agent lays out steps or changes a file in a work chat on screen. `blocked` says
 *  when the screen is not one chat (a page, or several chats side by side). */
export function bindPanelAutoOpen(blocked: () => boolean): () => void {
  if (!modesEnabled()) {
    return () => {}
  }

  const look = () => {
    const chat = $focusedStoredSessionId.get()
    const state = $focusedSessionState.get()
    const runtimeId = $focusedRuntimeId.get()

    if (!chat || !runtimeId || !state?.busy || $panelSeenChats.get().includes(chat)) {
      return
    }

    // Only what this answer did: an old chat's files are no reason to open.
    const turn = state.messages.slice(state.messages.findLastIndex(message => message.role === 'user') + 1)

    if (!$todosBySession.get()[runtimeId]?.length && chatDigest(turn).files.length === 0) {
      return
    }

    if ($developerToolShown.get()) {
      markSeen(chat)

      return
    }

    const row = $sessions.get().find(session => sessionMatchesStoredId(session, chat))

    if (
      sessionModeOf({ id: chat, mode: (row as { mode?: string } | undefined)?.mode }, $knownSessionModes.get()) !== 'work' ||
      !$portalShell.get() ||
      !$layoutTree.get() ||
      $narrowViewport.get() ||
      window.innerWidth < LEAST_WINDOW ||
      blocked()
    ) {
      return
    }

    markSeen(chat)
    showOverviewPanel()
  }

  const stops = [
    $focusedSessionState.listen(look),
    $todosBySession.listen(look),
    $developerToolShown.listen(shown => {
      if (shown) {
        markSeen($focusedStoredSessionId.get())
      }
    })
  ]

  return () => stops.forEach(stop => stop())
}
