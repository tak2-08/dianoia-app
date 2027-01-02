import { useEffect, useEffectEvent } from 'react'

import { noteActiveTreeGroup, revealTreePane } from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { type KeybindContribution, KEYBINDS_AREA } from '@/lib/keybinds/actions'
import { comboFromEvent, isEditableTarget } from '@/lib/keybinds/combo'
import { useStoresSelector } from '@/lib/use-session-slice'
import { bindingsFor } from '@/store/keybinds'
import {
  $cronSessions,
  $messagingSessions,
  $sessions,
  $unlistedSessionOwnerRows,
  sessionMatchesStoredId
} from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import {
  $appMode,
  $knownSessionModes,
  isSessionMode,
  SESSION_MODES,
  type SessionMode,
  sessionModeOf
} from '@/store/session-mode'
import { noteUserSessionOpen } from '@/store/session-open-intent'
import { $taskBoard, type TaskBoard } from '@/store/task-board'

import { requestComposerFocus } from '../chat/composer/focus'
import { isNewChatRoute, NEW_CHAT_ROUTE } from '../routes'

import { modeCopy } from './copy'

export const SIDE_ICONS: Record<SessionMode, string> = { chat: 'comment', code: 'code', work: 'briefcase' }

export const sideActionId = (mode: SessionMode): string => `mode.${mode}`

/** Goes to a side's empty chat. The route alone is changed: unlike New chat, that brings back the unsent draft with
 *  what was typed in it. */
export function openSide(mode: SessionMode): void {
  noteUserSessionOpen()
  $appMode.set(mode)

  if (!isNewChatRoute(window.location.hash.replace(/^#/, '') || NEW_CHAT_ROUTE)) {
    window.location.hash = `#${NEW_CHAT_ROUTE}`
  }

  revealTreePane('workspace')
  noteActiveTreeGroup(null)
  requestComposerFocus('main')
}

/** A chat without a side is from before sides, unless it has only just been made and its side is still on the way. */
const SIDE_ARRIVES_S = 120

/** The side an opened chat takes the app to; null while it is not known. */
export function sideOfOpenChat(
  id: null | string,
  rows: readonly SessionInfo[],
  known: Readonly<Record<string, SessionMode>>,
  nowSeconds: number
): null | SessionMode {
  if (!id) {
    return null
  }

  const row = rows.find(session => sessionMatchesStoredId(session, id))
  const sided: { id?: string; mode?: null | string } | undefined = row

  if (isSessionMode(sided?.mode)) {
    return sided.mode
  }

  const remembered = known[id] ?? (row && known[row.id])

  if (remembered) {
    return remembered
  }

  return row && nowSeconds - row.started_at > SIDE_ARRIVES_S ? 'work' : null
}

/** Opening a chat from anywhere (search, a notification, a link) moves the app to that chat's side. */
export function useFollowOpenChat(): void {
  const opened = useStoresSelector(
    [
      $focusedStoredSessionId,
      $sessions,
      $messagingSessions,
      $cronSessions,
      $unlistedSessionOwnerRows,
      $knownSessionModes
    ],
    () => {
      const id = $focusedStoredSessionId.get()

      const side = sideOfOpenChat(
        id,
        [...$sessions.get(), ...$messagingSessions.get(), ...$cronSessions.get(), ...$unlistedSessionOwnerRows.get()],
        $knownSessionModes.get(),
        Date.now() / 1000
      )

      return side && `${side} ${id}`
    }
  )

  useEffect(() => {
    const side = opened?.split(' ')[0]

    if (isSessionMode(side)) {
      $appMode.set(side)
    }
  }, [opened])
}

export type SideSignal = 'running' | 'waiting'

/** What goes on in each side: a chat that waits for an answer counts before one that runs. */
export function sideSignals(
  board: Pick<TaskBoard, 'running' | 'waiting'>,
  known: Readonly<Record<string, SessionMode>>
): Partial<Record<SessionMode, SideSignal>> {
  const signals: Partial<Record<SessionMode, SideSignal>> = {}

  for (const row of board.running) {
    signals[sessionModeOf(row, known)] = 'running'
  }

  for (const row of board.waiting) {
    signals[sessionModeOf(row, known)] = 'waiting'
  }

  return signals
}

/** The signals of the sides the person is not on. */
export function useOtherSideSignals(): Partial<Record<SessionMode, SideSignal>> {
  const key = useStoresSelector([$taskBoard, $knownSessionModes, $appMode], () => {
    const signals = sideSignals($taskBoard.get(), $knownSessionModes.get())

    return SESSION_MODES.map(mode => (mode === $appMode.get() ? '' : (signals[mode] ?? ''))).join(',')
  })

  const parts = key.split(',')

  return Object.fromEntries(SESSION_MODES.flatMap((mode, index) => (parts[index] ? [[mode, parts[index]]] : [])))
}

/** Alt+1, 2, 3 (Ctrl+1 to 9 already belong to tabs and profiles), listed and changeable under Keyboard shortcuts. */
export function useSideShortcuts(): void {
  const { locale } = useI18n()

  useEffect(() => {
    const copy = modeCopy(locale)

    return registry.registerMany(
      SESSION_MODES.map((mode, index) => ({
        area: KEYBINDS_AREA,
        data: {
          category: 'navigation',
          defaults: [`alt+${index + 1}`],
          id: sideActionId(mode),
          label: `${copy.switcher}: ${copy.names[mode]}`,
          run: () => openSide(mode)
        } satisfies KeybindContribution,
        id: sideActionId(mode)
      }))
    )
  }, [locale])

  // The app's own dispatcher leaves Alt combinations to a focused text box, and on the home page the box has the focus.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !isEditableTarget(event.target)) {
      return
    }

    const combo = comboFromEvent(event)

    const mode =
      combo?.startsWith('alt+') ? SESSION_MODES.find(side => bindingsFor(sideActionId(side)).includes(combo)) : undefined

    if (mode) {
      event.preventDefault()
      openSide(mode)
    }
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)

    return () => window.removeEventListener('keydown', listener)
  }, [])
}
