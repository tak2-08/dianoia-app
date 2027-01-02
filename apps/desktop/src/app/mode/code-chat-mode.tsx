import { useStore } from '@nanostores/react'

import { useSessionView } from '@/app/chat/session-view'
import { useStoresSelector } from '@/lib/use-session-slice'
import { $projectTree } from '@/store/project-tree'
import { $cronSessions, $messagingSessions, $sessions } from '@/store/session'
import { $appMode, $knownSessionModes, modesEnabled, type SessionMode, sessionModeOf } from '@/store/session-mode'
import { loadedSessionRow } from '@/store/session-states'

/** The mode of one chat on screen (a split shows several at once); a chat not started yet has the app's side. */
export function useChatMode(storedId: null | string): null | SessionMode {
  return useStoresSelector(
    [$appMode, $knownSessionModes, $sessions, $cronSessions, $messagingSessions, $projectTree],
    () => {
      if (!modesEnabled()) {
        return null
      }

      if (!storedId) {
        return $appMode.get()
      }

      const row = loadedSessionRow(storedId)

      return sessionModeOf({ id: storedId, mode: row?.mode ?? (row && $knownSessionModes.get()[row.id]) })
    }
  )
}

/** The mode of the chat this component is drawn in. */
export const useViewMode = (): null | SessionMode => useChatMode(useStore(useSessionView().$storedId))
