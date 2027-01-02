import { QueryClientContext } from '@tanstack/react-query'
import { type ReactNode, use, useEffect, useMemo, useState } from 'react'

import { getTurnFiles, type TurnFile, undoTurnFiles } from '@/api/file-undo'
import { useChatItems } from '@/app/chat/items/use-chat-items'
import type { ChatOwner } from '@/app/chat/use-chat-owner'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { FileTypeIcon } from '@/components/ui/file-type-icon'
import { Tip } from '@/components/ui/tooltip'
import { displayPath } from '@/lib/display-path'
import { localPreviewTarget } from '@/lib/local-preview'
import { downloadGatewayFileWithFeedback, isArtifactFilePath } from '@/lib/media'
import { cn } from '@/lib/utils'
import { artifactPreviewTarget, type ArtifactRecord } from '@/store/artifacts'
import { revealFile } from '@/store/file-actions'
import { notifyError } from '@/store/notifications'
import { openPreview } from '@/store/preview'

import { useThisChatCopy } from './copy'
import { type FileCall, lastTouched, pathKey } from './model'

interface FileRow {
  /** A page or drawing that lives in the answer itself, not on the disk. */
  artifact?: ArtifactRecord
  at: number
  key: string
  name: string
  path: string
  /** What the file tools know of it, when they made or changed it; only those can be put back. */
  turn?: TurnFile
}

interface ChatFiles {
  calls: readonly string[]
  loading: boolean
  refresh: () => void
  rows: readonly FileRow[]
}

const SHOWN = 6

/** The state of the files these calls touched, asked again whenever a call has finished. The last answer stays on
 *  screen meanwhile. */
function useTouched(chat: null | string, calls: readonly string[]) {
  const signature = calls.join('\n')
  const [round, setRound] = useState(0)
  const [known, setKnown] = useState<{ chat: null | string; files: TurnFile[]; signature: string }>({ chat: null, files: [], signature: '' })

  useEffect(() => {
    if (!signature) {
      return
    }

    let current = true

    getTurnFiles(signature.split('\n')).then(
      ({ files }) => current && setKnown({ chat, files, signature }),
      // An older or busy backend: the rest of the panel still stands.
      () => current && setKnown(before => ({ chat, files: before.chat === chat ? before.files : [], signature }))
    )

    return () => {
      current = false
    }
  }, [chat, round, signature])

  return {
    files: known.chat === chat && signature ? known.files : [],
    loading: Boolean(signature) && known.chat !== chat,
    refresh: () => setRound(value => value + 1)
  }
}

/** The files this chat made or changed, newest first: those of the file tools, and those its answers say were made. */
export function useFileRows(chat: null | string, owner: ChatOwner, files: readonly FileCall[]): ChatFiles {
  const calls = useMemo(() => [...new Set(files.map(file => file.id))], [files])
  const touched = useTouched(chat, calls)
  const items = useChatItems(chat, owner)

  const rows = useMemo(() => {
    const found = new Map<string, FileRow>()

    for (const file of touched.files) {
      found.set(pathKey(file.path), {
        at: lastTouched(files, file.path),
        key: pathKey(file.path),
        name: file.name,
        path: file.path,
        turn: file
      })
    }

    for (const item of items.files) {
      const key = pathKey(item.value)

      if (!found.has(key) && isArtifactFilePath(item.value)) {
        found.set(key, { at: item.timestamp, key, name: item.label, path: item.value })
      }
    }

    for (const artifact of items.artifacts) {
      found.set(artifact.id, { artifact, at: artifact.updatedAt, key: artifact.id, name: artifact.title, path: '' })
    }

    return [...found.values()].sort((left, right) => right.at - left.at)
  }, [files, items.artifacts, items.files, touched.files])

  return { calls, loading: touched.loading, refresh: touched.refresh, rows }
}

const ARTIFACT_LANGUAGE: Record<ArtifactRecord['kind'], string> = { code: '', html: 'html', svg: 'svg' }

function RowMenu({ gone, onUndo, row }: { gone: boolean; onUndo?: () => void; row: FileRow }) {
  const copy = useThisChatCopy()
  const revealable = Boolean(window.hermesDesktop?.revealPath)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button aria-label={copy.moreFor(row.name)} className="this-chat-dots" type="button">
          <Codicon aria-hidden name="ellipsis" size="0.875rem" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={4}>
        {revealable && (
          <DropdownMenuItem disabled={gone} onSelect={() => void revealFile(row.path)}>
            <Codicon name="folder-opened" size="0.875rem" />
            {copy.openFolder}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={gone} onSelect={() => void downloadGatewayFileWithFeedback(row.path)}>
          <Codicon name="desktop-download" size="0.875rem" />
          {copy.download}
        </DropdownMenuItem>
        {onUndo && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onUndo}>
              <Codicon name={row.turn?.state === 'undone' ? 'redo' : 'discard'} size="0.875rem" />
              {row.turn?.state === 'undone' ? copy.redo : copy.undo}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function FileRows({ files }: { files: ChatFiles }): ReactNode {
  const copy = useThisChatCopy()
  // The cards under the answers show the same files.
  const client = use(QueryClientContext)
  const [all, setAll] = useState(false)
  const [kept, setKept] = useState('')
  const folds = files.rows.length > SHOWN + 1

  const undo = async (row: FileRow, force = false) => {
    setKept('')

    try {
      const result = await undoTurnFiles([...files.calls], {
        force,
        paths: [row.path],
        redo: row.turn?.state === 'undone' && !force
      })

      setKept(result.skipped.length > 0 ? row.key : '')

      if (result.failed[0]) {
        notifyError(new Error(result.failed[0].error), copy.undoFailed)
      }

      void client?.invalidateQueries({ queryKey: ['turn-files'] })
      files.refresh()
    } catch (error) {
      notifyError(error, copy.undoFailed)
    }
  }

  return (
    <>
      {(all || !folds ? files.rows : files.rows.slice(0, SHOWN)).map(row => {
        const { artifact, turn } = row
        const gone = Boolean(turn && (turn.state === 'undone' ? turn.change === 'created' : turn.change === 'deleted'))
        const target = artifact ? artifactPreviewTarget(artifact) : gone ? null : localPreviewTarget(row.path)

        const state = artifact
          ? artifact.versions.length > 1 && copy.version(artifact.versions.length)
          : turn?.state === 'undone'
            ? copy.undone
            : turn?.state === 'edited'
              ? copy.edited
              : turn?.change === 'deleted' && copy.deleted

        return (
          <div key={row.key}>
            <div className="this-chat-file">
              <Tip label={artifact ? row.name : displayPath(row.path)}>
                <button className="this-chat-row" disabled={!target} onClick={() => target && openPreview(target)} type="button">
                  <FileTypeIcon
                    language={artifact ? ARTIFACT_LANGUAGE[artifact.kind] || artifact.language : undefined}
                    path={artifact ? undefined : row.path}
                    size="1rem"
                  />
                  <span className={cn('this-chat-name', gone && 'line-through opacity-60')}>{row.name}</span>
                  {state && <span className="this-chat-meta">{state}</span>}
                </button>
              </Tip>
              {!artifact && <RowMenu gone={gone} onUndo={turn && (() => void undo(row))} row={row} />}
            </div>
            {kept === row.key && (
              <p className="this-chat-note" role="status">
                {copy.kept}{' '}
                <button onClick={() => void undo(row, true)} type="button">
                  {copy.force}
                </button>
              </p>
            )}
          </div>
        )
      })}
      {folds && (
        <button aria-expanded={all} className="this-chat-more" onClick={() => setAll(!all)} type="button">
          {all ? copy.showLess : copy.more(files.rows.length - SHOWN)}
        </button>
      )}
    </>
  )
}
