import './code-mode.css'

import { useStore } from '@nanostores/react'
import { useEffect, useMemo } from 'react'

import { deriveChangedFiles } from '@/components/assistant-ui/thread/changed-files'
import { Codicon } from '@/components/ui/codicon'
import { DiffCount } from '@/components/ui/diff-count'
import { Tip, TipKeybindLabel } from '@/components/ui/tooltip'
import { useStoresSelector } from '@/lib/use-session-slice'
import { registerRepoStatusCwd, repoStatusForCwd } from '@/store/coding-status'
import { $currentCwd, $selectedStoredSessionId, $sessions } from '@/store/session'
import { TILE_PANE_PREFIX } from '@/store/session-focus'
import { $sessionStates, $sessionTiles, storedSessionCwd } from '@/store/session-states'

import { useChatMode } from './code-chat-mode'
import { useCodeCopy } from './code-copy'
import { $openCodeTools, CODE_TOOLS, type CodeTool, toggleCodeTool } from './code-tool-panes'

const ICON: Record<CodeTool, string> = {
  files: 'files',
  preview: 'globe',
  review: 'git-compare',
  terminal: 'terminal'
}

const ACTION: Record<CodeTool, string> = {
  files: 'view.showFiles',
  preview: 'view.showBrowser',
  review: 'view.toggleReview',
  terminal: 'view.showTerminal'
}

/** The stored id of the chat a pane shows: a split's own, else the main one (null while it is a new chat). */
export function usePaneChat(paneId: string): null | string {
  const selected = useStore($selectedStoredSessionId)

  return paneId.startsWith(TILE_PANE_PREFIX) ? paneId.slice(TILE_PANE_PREFIX.length) : selected
}

/** The coding side's header buttons: changes, files, terminal and preview, each beside the chat. */
export function CodeTools({ paneId }: { paneId: string }) {
  const chat = usePaneChat(paneId)

  return useChatMode(chat) === 'code' ? <CodeToolButtons chat={chat} tile={paneId.startsWith(TILE_PANE_PREFIX)} /> : null
}

function CodeToolButtons({ chat, tile }: { chat: null | string; tile: boolean }) {
  const copy = useCodeCopy()
  const open = useStore($openCodeTools).split(' ')

  const cwd = useStoresSelector([$currentCwd, $sessions, $sessionStates, $sessionTiles], () => {
    if (!tile || !chat) {
      return $currentCwd.get().trim()
    }

    const runtime = $sessionTiles.get().find(candidate => candidate.storedSessionId === chat)?.runtimeId

    return storedSessionCwd(chat, runtime ? $sessionStates.get()[runtime]?.cwd : undefined)
  })

  const status = useStore(repoStatusForCwd(cwd))

  useEffect(() => registerRepoStatusCwd(cwd), [cwd])

  const own = useOwnChanges(chat, !status)
  const changed = status ? status.changed : own

  const label: Record<CodeTool, string> = {
    files: copy.files,
    preview: copy.preview,
    review: copy.changes,
    terminal: copy.terminal
  }

  return (
    <div aria-label={copy.tools} className="code-tools" data-slot="code-tools" role="group">
      {CODE_TOOLS.map(tool => {
        // Files and changes are about a folder; without one their panes have nothing to show.
        const missing = !cwd && (tool === 'files' || tool === 'review')
        const counted = tool === 'review' && changed > 0
        const text = counted ? `${label.review} (${copy.changesCount(changed)})` : label[tool]
        const lines = counted && status && status.added + status.removed > 0 ? status : null

        return (
          <Tip
            key={tool}
            label={missing ? `${label[tool]}: ${copy.needsFolder}` : <TipKeybindLabel actionId={ACTION[tool]} text={text} />}
            placement="toolbar"
          >
            <button
              aria-disabled={missing || undefined}
              aria-label={missing ? `${label[tool]}: ${copy.needsFolder}` : text}
              aria-pressed={open.includes(tool)}
              className="code-tool"
              data-slot={`code-tool-${tool}`}
              onClick={() => {
                if (!missing) {
                  toggleCodeTool(tool, tile && chat && cwd ? { cwd, target: `tile:${chat}` } : undefined)
                }
              }}
              onPointerDown={event => event.stopPropagation()}
              type="button"
            >
              <Codicon name={ICON[tool]} size="1rem" />
              {lines ? (
                <DiffCount added={lines.added} className="text-[0.72rem] leading-none" removed={lines.removed} />
              ) : counted ? (
                <span className="text-[0.72rem] leading-none tabular-nums">{changed}</span>
              ) : null}
            </button>
          </Tip>
        )
      })}
    </div>
  )
}

/** How many files the agent changed in this chat, for a folder git does not track. Read when a turn ends, not per word. */
function useOwnChanges(chat: null | string, wanted: boolean): number {
  const key = useStoresSelector([$sessionStates, $selectedStoredSessionId], () => {
    const found = wanted && chat ? Object.entries($sessionStates.get()).find(([, state]) => state.storedSessionId === chat) : null

    return found && !found[1].busy ? `${found[0]} ${found[1].messages.length}` : ''
  })

  return useMemo(() => {
    const messages = key ? ($sessionStates.get()[key.split(' ')[0]!]?.messages ?? []) : []

    return new Set(deriveChangedFiles(messages.flatMap(message => message.parts)).map(file => file.path)).size
  }, [key])
}
