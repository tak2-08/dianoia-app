import type { SessionInfo } from '@/hermes'
import type { Translations } from '@/i18n'
import { sessionTitle } from '@/lib/chat-runtime'
import { MessageCircle, MoreHorizontal } from '@/lib/icons'
import { isSessionMode, type SessionMode } from '@/store/session-mode'

import { formatRowAge } from '../chat/sidebar/simplified-session-list'

import type { PaletteItem } from './index'

export const RECENT_CHATS = 7
/** Matches listed before the rest folds, so that pages and settings stay within reach. */
const CHATS_SHOWN = 8

type ChatRow = SessionInfo & { mode?: null | string }

/** One row per chat, the newest first. An earlier list wins: it is the one the sidebar shows. */
export function mergeChats(...lists: (readonly SessionInfo[])[]): ChatRow[] {
  const byId = new Map<string, ChatRow>()

  for (const row of lists.flat() as ChatRow[]) {
    const seen = byId.get(row.id)

    if (!seen) {
      if (!row.hidden && !row.archived) {
        byId.set(row.id, row)
      }
    } else if (!seen.mode && row.mode) {
      byId.set(row.id, { ...seen, mode: row.mode })
    }
  }

  return [...byId.values()].sort((a, b) => (b.last_active || b.started_at) - (a.last_active || a.started_at))
}

interface ChatRowLook {
  known: Readonly<Record<string, SessionMode>>
  names: Record<SessionMode, string>
  now: number
  open: (row: ChatRow) => PaletteItem['runWithEvent']
  t: Translations
}

/** `found`: chats the server found by what was said in them; they match `search` whatever their title is. */
export function chatRows(
  rows: readonly ChatRow[],
  { known, names, now, open, t }: ChatRowLook,
  search = '',
  found: readonly SessionInfo[] = []
): PaletteItem[] {
  const foundIds = new Set(found.map(row => row.id))

  return rows.map(row => {
    const side = isSessionMode(row.mode) ? row.mode : known[row.id]

    return {
      icon: MessageCircle,
      id: `chat-${row.id}`,
      keywords: [row.preview, row.git_branch, foundIds.has(row.id) ? search : null].filter(word => word != null),
      label: sessionTitle(row),
      runWithEvent: open(row),
      trailing: [side && names[side], formatRowAge(row, now, t).age].filter(Boolean).join(' · ')
    }
  })
}

export function foldChats(items: PaletteItem[], more: (count: number) => string, showAll: () => void): PaletteItem[] {
  return items.length <= CHATS_SHOWN + 1
    ? items
    : [
        ...items.slice(0, CHATS_SHOWN),
        {
          icon: MoreHorizontal,
          id: 'chats-more',
          keepOpen: true,
          label: more(items.length - CHATS_SHOWN),
          run: showAll
        }
      ]
}
