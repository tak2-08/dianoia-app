import { useAuiState } from '@assistant-ui/react'
import { useStore } from '@nanostores/react'
import { QueryClientContext, useQuery } from '@tanstack/react-query'
import { type ReactNode, use, useMemo, useState } from 'react'

import { getTurnFiles, type TurnFile, undoTurnFiles, zipTurnFiles } from '@/api/file-undo'
import { useComposerScope } from '@/app/chat/composer/scope'
import { useSessionView } from '@/app/chat/session-view'
import { useViewMode } from '@/app/mode/code-chat-mode'
import { useCodeCopy } from '@/app/mode/code-copy'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { FileTypeIcon } from '@/components/ui/file-type-icon'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { displayPath } from '@/lib/display-path'
import { Download } from '@/lib/icons'
import { localPreviewTarget } from '@/lib/local-preview'
import { downloadGatewayFileWithFeedback } from '@/lib/media'
import { cn } from '@/lib/utils'
import { repoStatusForCwd } from '@/store/coding-status'
import { notifyError } from '@/store/notifications'
import { openPreview } from '@/store/preview'
import { openReviewForPath, revealReview } from '@/store/review'

const KOREAN = {
  title: (n: number) => `파일 ${n}개`,
  created: '새 파일',
  changed: '수정됨',
  deleted: '삭제됨',
  undone: '되돌림',
  edited: '이후 직접 고침',
  undo: '되돌리기',
  redo: '다시 적용',
  undoHint: '이 답변이 바꾼 파일을 전으로 돌려요. 터미널 명령이 바꾼 파일은 빠져요.',
  kept: (n: number) => `직접 고친 파일 ${n}개는 그대로 뒀어요.`,
  force: '그래도 되돌리기',
  failed: '되돌리지 못한 파일이 있어요',
  download: '받기',
  downloadAll: '모두 받기',
  downloadHint: '파일을 압축 파일 하나로 받아요.',
  downloadFailed: '파일을 받지 못했어요',
  more: (n: number) => `${n}개 더 보기`
}

const ENGLISH: typeof KOREAN = {
  title: n => (n === 1 ? '1 file' : `${n} files`),
  created: 'New',
  changed: 'Changed',
  deleted: 'Deleted',
  undone: 'Undone',
  edited: 'Edited since',
  undo: 'Undo',
  redo: 'Redo',
  undoHint: 'Puts the files this answer changed back. Files changed by terminal commands are not included.',
  kept: n => `${n} edited since: left as is.`,
  force: 'Undo anyway',
  failed: 'Some files could not be put back',
  download: 'Download',
  downloadAll: 'Download all',
  downloadHint: 'Saves the files as one zip.',
  downloadFailed: 'Could not download the files',
  more: n => `${n} more`
}

const SHOWN = 4

interface Part {
  toolCallId?: string
  toolName?: string
  type: string
}

const FILE_TOOLS = new Set(['patch', 'write_file'])

/** Calls that may have changed files: the file tools, and the bridge a deferred one is called through. */
const fileCall = (part: Part) =>
  part.type === 'tool-call' && Boolean(part.toolCallId) && (FILE_TOOLS.has(part.toolName ?? '') || part.toolName === 'tool_call')

/**
 * What a finished answer left on the disk: each file opens in the side panel, and one button puts all of them back
 * to how they were before the answer (and forward again).
 */
export function TurnFiles({ ids }: { ids: readonly string[] }): ReactNode {
  const client = use(QueryClientContext)

  const signature = useAuiState(s =>
    s.thread.isRunning && ids.includes(s.thread.messages.at(-1)?.id ?? '')
      ? ''
      : ids
          .flatMap(id => (s.thread.messages.find(message => message.id === id)?.content ?? []) as readonly Part[])
          .filter(fileCall)
          .map(part => part.toolCallId)
          .join('\n')
  )

  return client && signature ? <TurnFilesCard signature={signature} /> : null
}

/** In a code chat whose folder git tracks: opens the changes beside the chat, at one file or at the list. */
function useShowChanges(): ((path?: string) => void) | null {
  const view = useSessionView()
  const cwd = useStore(view.$cwd)
  const { target } = useComposerScope()
  const tracked = Boolean(useStore(repoStatusForCwd(cwd)))

  if (useViewMode() !== 'code' || !tracked) {
    return null
  }

  const scope = view.kind === 'primary' ? null : cwd || null

  return path => (path ? void openReviewForPath(path, scope, target) : revealReview(scope, target))
}

function TurnFilesCard({ signature }: { signature: string }) {
  const { locale } = useI18n()
  const copy = locale.startsWith('ko') ? KOREAN : ENGLISH
  const codeCopy = useCodeCopy()
  const showChanges = useShowChanges()
  const calls = useMemo(() => signature.split('\n'), [signature])
  const [busy, setBusy] = useState(false)
  const [skipped, setSkipped] = useState(0)
  const [all, setAll] = useState(false)

  const { data, refetch } = useQuery({
    queryKey: ['turn-files', signature],
    queryFn: () => getTurnFiles(calls),
    retry: 1,
    staleTime: 15_000
  })

  const files = data?.files ?? []

  if (files.length === 0) {
    return null
  }

  // Forward once nothing is left to put back, even when a file edited since was left alone.
  const undone = files.some(file => file.state === 'undone') && !files.some(file => file.state === 'changed')

  const run = async (force = false) => {
    // "Undo anyway" is always an undo, whatever the button now offers.
    const redo = undone && !force

    setBusy(true)

    try {
      const result = await undoTurnFiles(calls, { force, redo })
      setSkipped(redo ? 0 : result.skipped.length)

      if (result.failed.length > 0) {
        notifyError(new Error(result.failed.map(file => `${file.path}: ${file.error}`).join('\n')), copy.failed)
      }

      await refetch()
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(false)
    }
  }

  const there = (file: TurnFile) => (file.state === 'undone' ? file.change !== 'created' : file.change !== 'deleted')

  const downloadAll = async () => {
    setBusy(true)

    try {
      const { path } = await zipTurnFiles(calls)
      await downloadGatewayFileWithFeedback(path)
    } catch (error) {
      notifyError(error, copy.downloadFailed)
    } finally {
      setBusy(false)
    }
  }

  const label = (file: TurnFile) => (file.state === 'changed' ? copy[file.change] : copy[file.state])

  return (
    <div className="turn-files" data-slot="aui_turn-files">
      <div className="turn-files-head">
        <span className="flex-1">{copy.title(files.length)}</span>
        {showChanges && !undone && (
          <Button onClick={() => showChanges(files.length === 1 ? files[0]!.path : undefined)} size="xs" type="button" variant="ghost">
            {codeCopy.viewChanges}
          </Button>
        )}
        {files.filter(there).length > 1 && (
          <Tip label={copy.downloadHint}>
            <Button disabled={busy} onClick={() => void downloadAll()} size="xs" type="button" variant="ghost">
              {copy.downloadAll}
            </Button>
          </Tip>
        )}
        <Tip label={copy.undoHint}>
          <Button disabled={busy} onClick={() => void run()} size="xs" type="button" variant="ghost">
            {undone ? copy.redo : copy.undo}
          </Button>
        </Tip>
      </div>
      {(all ? files : files.slice(0, SHOWN)).map(file => {
        const target = file.change === 'deleted' && file.state !== 'undone' ? null : localPreviewTarget(file.path)
        const gone = file.change === 'created' && file.state === 'undone'

        return (
          <div className="turn-files-line" key={file.path}>
            <Tip label={displayPath(file.path)}>
              <button
                className={cn('turn-files-row', gone && 'line-through opacity-60')}
                disabled={!target || gone}
                onClick={() => target && openPreview(target)}
                type="button"
              >
                <FileTypeIcon className="shrink-0" path={file.path} size="1rem" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="turn-files-state">{label(file)}</span>
              </button>
            </Tip>
            {showChanges && file.state !== 'undone' && (
              <Tip label={codeCopy.viewChanges}>
                <button
                  aria-label={codeCopy.viewChangesOf(file.name)}
                  className="turn-files-get"
                  onClick={() => showChanges(file.path)}
                  type="button"
                >
                  <Codicon name="git-compare" size="0.9375rem" />
                </button>
              </Tip>
            )}
            {there(file) && (
              <Tip label={copy.download}>
                <button
                  aria-label={`${copy.download}: ${file.name}`}
                  className="turn-files-get"
                  onClick={() => void downloadGatewayFileWithFeedback(file.path)}
                  type="button"
                >
                  <Download />
                </button>
              </Tip>
            )}
          </div>
        )
      })}
      {!all && files.length > SHOWN && (
        <button className="turn-files-row turn-files-more" onClick={() => setAll(true)} type="button">
          {copy.more(files.length - SHOWN)}
        </button>
      )}
      {skipped > 0 && (
        <p className="turn-files-note" role="status">
          {copy.kept(skipped)}{' '}
          <button className="underline underline-offset-4" onClick={() => void run(true)} type="button">
            {copy.force}
          </button>
        </p>
      )}
    </div>
  )
}
