/** A project's instructions, reference files and notes (the Claude "Projects" idea, kept as plain files in the project folder). */
import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { atom } from 'nanostores'
import { type DragEvent, type ReactNode, useRef, useState } from 'react'

import {
  deleteProjectKnowledge,
  getProjectKit,
  getProjectKnowledge,
  type ProjectKit,
  saveProjectInstructions,
  saveProjectKnowledge,
  saveProjectMemory
} from '@/api/local-manage'
import { CompactMarkdown } from '@/components/chat/compact-markdown'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { hostHas } from '@/lib/host-capabilities'
import { cn } from '@/lib/utils'
import { confirm } from '@/store/confirm'
import { notify, notifyError } from '@/store/notifications'
import { revealPath } from '@/store/projects'

import { NewProjectHost } from './new-project-dialog'
import { startChatWith } from './start-chat'

export const $projectKitTarget = atom<null | { name: string; path: string }>(null)

export const openProjectKit = (project: { name: string; path: string }) => $projectKitTarget.set(project)

const en = {
  menu: 'Instructions, files and notes…',
  title: (name: string) => `${name} · instructions and files`,
  intro: 'Every chat in this project follows the instructions. Files and notes are read when needed.',
  instructions: 'Instructions',
  files: 'Files',
  notes: 'Notes',
  instructionsEmpty: 'How to work in this project. Every chat reads this first.',
  instructionsPlaceholder: 'e.g. Answer in Korean. Follow the style guide in the files. Ask before deleting anything.',
  notesEmpty: 'Things to remember about this project. The agent can add to them too.',
  notesPlaceholder: 'e.g. - The deadline is Friday',
  filesEmpty: 'Drop files here, or add them.',
  filesHint: 'Text, markdown, csv, json or code, up to 2 MB each',
  write: 'Write',
  edit: 'Edit',
  save: 'Save',
  saving: 'Saving…',
  cancel: 'Cancel',
  add: 'Add',
  addFiles: 'Add files',
  adding: 'Adding…',
  drop: 'Drop to add',
  undo: 'Undo',
  remove: (name: string) => `Delete ${name}`,
  removed: (name: string) => `${name} was deleted.`,
  replaced: (name: string) => `${name} was replaced.`,
  tooBig: (name: string) => `${name} is larger than 2 MB.`,
  notAdded: (name: string) => `Could not add ${name}`,
  loading: 'Loading…',
  unreadable: 'This file cannot be shown as text.',
  failed: 'Could not save',
  removeFailed: 'Could not delete the file',
  readFailed: 'Could not read the project folder.',
  retry: 'Try again',
  showInFolder: 'Show in folder',
  changedTitle: 'This text changed while you were editing',
  changedLine: 'The agent or another window wrote to it. Saving replaces that version.',
  overwrite: 'Replace',
  analyze: 'Make an index',
  reanalyze: 'Update the index',
  indexReady: 'Index ready',
  indexNone: 'No index yet',
  indexOld: 'Files changed since the index',
  showIndex: 'View',
  indexTitle: 'File index',
  usage: (pct: string) => `${pct} of what the model can read at once`,
  usageLabel: 'Space the files take',
  usageHigh: 'Too much to read at once. With an index the agent opens only what it needs.',
  size: (size: string, tokens: string) => `${size} · ${tokens} tokens`,
  noFolder: 'This project has no folder yet. Open its page to add one.',
  analyzePrompt: (files: string) =>
    `Analyze this project's reference files in .hermes/knowledge/. Read them one at a time (split big files into parts) and, for each file, add to .hermes/analysis.md a section "## <file name>" with: a one-line summary, 3-7 key points as bullets, and how it relates to the other files. Write only what the file says. If .hermes/analysis.md already exists, update only new or changed files. When done, tell me briefly what the set contains and anything missing or contradictory.\n\nFiles: ${files}`
}

const ko: typeof en = {
  menu: '지침·파일·메모 관리…',
  title: name => `${name} · 지침과 파일`,
  intro: '이 프로젝트의 모든 대화는 지침을 따라요. 파일과 메모는 필요할 때 읽어요.',
  instructions: '지침',
  files: '파일',
  notes: '메모',
  instructionsEmpty: '이 프로젝트에서 일하는 방식을 적어 두세요. 모든 대화가 먼저 읽어요.',
  instructionsPlaceholder: '예: 한국어로 답해요. 파일의 스타일 가이드를 따라요. 지우기 전에 먼저 물어봐요.',
  notesEmpty: '이 프로젝트에 대해 기억해 둘 내용이에요. 에이전트도 여기에 적을 수 있어요.',
  notesPlaceholder: '예: - 마감은 금요일',
  filesEmpty: '파일을 끌어다 놓거나 추가하세요.',
  filesHint: '텍스트, 마크다운, csv, json, 코드 파일. 하나에 2MB까지',
  write: '쓰기',
  edit: '편집',
  save: '저장',
  saving: '저장하는 중…',
  cancel: '취소',
  add: '추가',
  addFiles: '파일 추가',
  adding: '추가하는 중…',
  drop: '놓으면 추가돼요',
  undo: '실행 취소',
  remove: name => `${name} 삭제`,
  removed: name => `${name} 파일을 삭제했어요.`,
  replaced: name => `${name} 파일을 새 파일로 바꿨어요.`,
  tooBig: name => `${name} 파일이 2MB보다 커요.`,
  notAdded: name => `${name} 파일을 추가하지 못했어요`,
  loading: '불러오는 중…',
  unreadable: '글로 보여 줄 수 없는 파일이에요.',
  failed: '저장하지 못했어요',
  removeFailed: '파일을 삭제하지 못했어요',
  readFailed: '프로젝트 폴더를 읽지 못했어요.',
  retry: '다시 시도',
  showInFolder: '폴더에서 보기',
  changedTitle: '편집하는 동안 내용이 바뀌었어요',
  changedLine: '에이전트나 다른 창에서 고쳤어요. 저장하면 그 내용이 지금 쓴 글로 바뀌어요.',
  overwrite: '바꾸기',
  analyze: '색인 만들기',
  reanalyze: '색인 새로 만들기',
  indexReady: '색인 있음',
  indexNone: '색인 없음',
  indexOld: '색인을 만든 뒤 파일이 바뀌었어요',
  showIndex: '보기',
  indexTitle: '파일 색인',
  usage: pct => `모델이 한 번에 읽을 수 있는 양의 ${pct}`,
  usageLabel: '파일이 차지하는 양',
  usageHigh: '한 번에 읽기에는 많아요. 색인이 있으면 필요한 파일만 열어요.',
  size: (size, tokens) => `${size} · ${tokens} 토큰`,
  noFolder: '아직 폴더가 없는 프로젝트예요. 프로젝트 페이지에서 폴더를 추가해 주세요.',
  analyzePrompt: files =>
    `이 프로젝트의 참고 자료(.hermes/knowledge/)를 분석해 주세요. 파일을 하나씩 읽고(큰 파일은 나눠서), 파일마다 .hermes/analysis.md에 "## <파일 이름>" 섹션을 추가하세요: 한 줄 요약, 핵심 내용 3~7개(글머리표), 다른 파일과의 관계. 파일에 있는 내용만 쓰세요. .hermes/analysis.md가 이미 있으면 새로 생겼거나 바뀐 파일만 갱신하세요. 끝나면 이 자료가 무엇을 담고 있는지, 빠진 것이나 서로 모순되는 부분이 있는지 짧게 알려 주세요.\n\n파일: ${files}`
}

export const useProjectKitCopy = () => {
  const { locale } = useI18n()

  return String(locale).startsWith('ko') ? ko : en
}

const fileSize = (bytes: number): string =>
  bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

const percent = (part: number, whole: number): string => {
  const value = (part / Math.max(whole, 1)) * 100

  return value > 0 && value < 1 ? '<1%' : `${Math.round(value)}%`
}

function KitSection({ action, children, title, ...props }: { action?: ReactNode; title: string } & React.ComponentProps<'section'>) {
  return (
    <section aria-label={title} {...props} className={cn('grid gap-2 rounded-xl bg-(--ui-bg-card) p-4', props.className)}>
      <div className="flex min-h-7 items-center justify-between gap-2">
        <h2 className="text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** One text of the project, read first and edited in place. */
function KitText({
  content,
  empty,
  onSave,
  placeholder,
  title
}: {
  content: string
  empty: string
  /** Saves `value`, written over `base`; false when the person chose not to. */
  onSave: (value: string, base: string) => Promise<boolean>
  placeholder: string
  title: string
}) {
  const copy = useProjectKitCopy()
  const [draft, setDraft] = useState<null | { base: string; value: string }>(null)
  const [busy, setBusy] = useState(false)
  const text = content.trim()

  const save = async () => {
    if (!draft || busy) {
      return
    }

    setBusy(true)

    try {
      if (draft.value === draft.base || (await onSave(draft.value, draft.base))) {
        setDraft(null)
      }
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(false)
    }
  }

  if (draft) {
    return (
      <KitSection title={title}>
        <Textarea
          aria-label={title}
          autoFocus
          className="field-sizing-content max-h-96 min-h-36 text-sm"
          onChange={event => setDraft({ ...draft, value: event.target.value })}
          onKeyDown={event => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              void save()
            } else if (event.key === 'Escape' && !event.nativeEvent.isComposing && draft.value === draft.base) {
              event.stopPropagation()
              setDraft(null)
            }
          }}
          placeholder={placeholder}
          value={draft.value}
        />
        <div className="flex justify-end gap-1.5">
          <Button disabled={busy} onClick={() => setDraft(null)} size="sm" variant="ghost">
            {copy.cancel}
          </Button>
          <Button disabled={busy} onClick={() => void save()} size="sm">
            {busy ? copy.saving : copy.save}
          </Button>
        </div>
      </KitSection>
    )
  }

  return (
    <KitSection
      action={
        <Button
          aria-label={`${title}: ${text ? copy.edit : copy.write}`}
          onClick={() => setDraft({ base: content, value: content })}
          size="sm"
          variant="ghost"
        >
          {text ? copy.edit : copy.write}
        </Button>
      }
      title={title}
    >
      {text ? (
        <p className="max-h-48 overflow-y-auto text-sm leading-relaxed break-words whitespace-pre-wrap text-(--ui-text-secondary)">
          {text}
        </p>
      ) : (
        <p className="text-sm text-(--ui-text-tertiary)">{empty}</p>
      )}
    </KitSection>
  )
}

function FilePreview({ kit, name, onClose }: { kit: ProjectKit; name: string; onClose: () => void }) {
  const copy = useProjectKitCopy()
  const query = useQuery({
    queryFn: () => getProjectKnowledge(kit.path, name),
    queryKey: ['project-kit-file', kit.path, name],
    staleTime: 0
  })

  return (
    <Dialog onOpenChange={next => !next && onClose()} open>
      <DialogContent className="max-h-[85dvh] sm:max-w-2xl">
        <DialogTitle className="truncate pe-6">{name}</DialogTitle>
        <DialogDescription className="sr-only">{copy.files}</DialogDescription>
        <div className="max-h-[60dvh] min-h-24 overflow-auto text-sm">
          {query.isPending ? (
            <p className="text-(--ui-text-tertiary)">{copy.loading}</p>
          ) : typeof query.data?.content !== 'string' ? (
            <p className="text-(--ui-text-tertiary)">{copy.unreadable}</p>
          ) : /\.(md|markdown)$/i.test(name) ? (
            <CompactMarkdown text={query.data.content} />
          ) : (
            <pre className="font-mono text-xs break-words whitespace-pre-wrap">{query.data.content}</pre>
          )}
        </div>
        {hostHas('nativeHostFiles') && (
          <div>
            <Button onClick={() => void revealPath(`${kit.path}/.hermes/knowledge/${name}`)} size="sm" variant="outline">
              {copy.showInFolder}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function KitFiles({ kit, onAnalyze, onKit }: { kit: ProjectKit; onAnalyze: (prompt: string) => void; onKit: (kit: ProjectKit) => void }) {
  const copy = useProjectKitCopy()
  const input = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  const [open, setOpen] = useState<null | string>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [showIndex, setShowIndex] = useState(false)
  const heavy = kit.usage.tokens > kit.usage.context_length / 2

  const undo = (name: string, content: string) => ({
    label: copy.undo,
    onClick: () =>
      void saveProjectKnowledge(kit.path, name, content)
        .then(onKit)
        .catch(error => notifyError(error, copy.failed))
  })

  const contentOf = async (name: string): Promise<null | string> =>
    (await getProjectKnowledge(kit.path, name).catch(() => null))?.content ?? null

  const upload = async (files: FileList | null) => {
    if (!files?.length || busy) {
      return
    }

    setBusy(true)

    for (const file of Array.from(files)) {
      if (file.size > kit.limits.file_bytes) {
        notify({ kind: 'warning', message: copy.tooBig(file.name) })

        continue
      }

      try {
        const before = kit.knowledge.some(item => item.name === file.name) ? await contentOf(file.name) : null
        onKit(await saveProjectKnowledge(kit.path, file.name, await file.text()))

        if (before !== null) {
          notify({ action: undo(file.name, before), kind: 'info', message: copy.replaced(file.name) })
        }
      } catch (error) {
        notifyError(error, copy.notAdded(file.name))
      }
    }

    setBusy(false)

    if (input.current) {
      input.current.value = ''
    }
  }

  const remove = async (name: string) => {
    const before = await contentOf(name)

    try {
      onKit(await deleteProjectKnowledge(kit.path, name))
      notify({ ...(before === null ? {} : { action: undo(name, before) }), kind: 'info', message: copy.removed(name) })
    } catch (error) {
      notifyError(error, copy.removeFailed)
    }
  }

  const drag = (event: DragEvent, step: number) => {
    event.preventDefault()
    event.stopPropagation()
    depth.current = Math.max(0, depth.current + step)
    setDragging(depth.current > 0)
  }

  return (
    <KitSection
      action={
        <Button aria-label={copy.addFiles} disabled={busy} onClick={() => input.current?.click()} size="sm" variant="ghost">
          {busy ? copy.adding : copy.add}
        </Button>
      }
      className={dragging ? 'outline-2 -outline-offset-2 outline-(--ui-stroke-primary) outline-dashed' : undefined}
      onDragEnter={event => drag(event, 1)}
      onDragLeave={event => drag(event, -1)}
      onDragOver={event => drag(event, 0)}
      onDrop={event => {
        event.preventDefault()
        event.stopPropagation()
        depth.current = 0
        setDragging(false)
        void upload(event.dataTransfer.files)
      }}
      title={copy.files}
    >
      <input
        aria-label={copy.addFiles}
        className="hidden"
        multiple
        onChange={event => void upload(event.target.files)}
        ref={input}
        type="file"
      />
      {kit.knowledge.length === 0 ? (
        <div className="grid gap-0.5 text-sm text-(--ui-text-tertiary)">
          <p>{dragging ? copy.drop : copy.filesEmpty}</p>
          <p className="text-xs">{copy.filesHint}</p>
        </div>
      ) : (
        <>
          <ul className="-mx-2 grid max-h-80 overflow-y-auto">
            {kit.knowledge.map(file => (
              <li className="group flex items-center rounded-lg hover:bg-(--chrome-action-hover)" key={file.name}>
                <button
                  className="grid min-w-0 flex-1 rounded-lg px-2 py-1.5 text-start outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50"
                  onClick={() => setOpen(file.name)}
                  type="button"
                >
                  <span className="truncate text-sm">{file.name}</span>
                  <span className="text-xs text-(--ui-text-tertiary)">
                    {copy.size(fileSize(file.size), file.tokens.toLocaleString())}
                  </span>
                </button>
                <Button
                  aria-label={copy.remove(file.name)}
                  className="me-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
                  onClick={() => void remove(file.name)}
                  size="icon-compact"
                  variant="ghost"
                >
                  <Codicon aria-hidden name="trash" size="0.875rem" />
                </Button>
              </li>
            ))}
          </ul>
          <div className="grid gap-1.5">
            <div
              aria-label={copy.usageLabel}
              aria-valuemax={kit.usage.context_length}
              aria-valuemin={0}
              aria-valuenow={Math.min(kit.usage.tokens, kit.usage.context_length)}
              aria-valuetext={copy.usage(percent(kit.usage.tokens, kit.usage.context_length))}
              className="h-1 overflow-hidden rounded-full bg-(--ui-bg-tertiary)"
              role="meter"
            >
              <div
                className={cn('h-full min-w-1 rounded-full', heavy ? 'bg-(--ui-yellow)' : 'bg-(--ui-text-tertiary)')}
                style={{ width: `${Math.min((kit.usage.tokens / Math.max(kit.usage.context_length, 1)) * 100, 100)}%` }}
              />
            </div>
            <p className="text-xs text-(--ui-text-tertiary)">
              {copy.usage(percent(kit.usage.tokens, kit.usage.context_length))}
              {heavy && ` · ${copy.usageHigh}`}
            </p>
          </div>
          {(heavy || kit.analysis.exists) && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 flex-1 text-xs text-(--ui-text-secondary)">
                {!kit.analysis.exists ? copy.indexNone : kit.analysis.stale ? copy.indexOld : copy.indexReady}
              </span>
              {kit.analysis.exists && (
                <Button onClick={() => setShowIndex(true)} size="sm" variant="ghost">
                  {copy.showIndex}
                </Button>
              )}
              {(!kit.analysis.exists || kit.analysis.stale) && (
                <Button
                  onClick={() => onAnalyze(copy.analyzePrompt(kit.knowledge.map(file => file.name).join(', ')))}
                  size="sm"
                  variant="outline"
                >
                  {kit.analysis.exists ? copy.reanalyze : copy.analyze}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      {open && <FilePreview kit={kit} name={open} onClose={() => setOpen(null)} />}
      {showIndex && (
        <Dialog onOpenChange={setShowIndex} open>
          <DialogContent className="max-h-[85dvh] sm:max-w-2xl">
            <DialogTitle>{copy.indexTitle}</DialogTitle>
            <DialogDescription className="sr-only">{copy.files}</DialogDescription>
            <div className="max-h-[65dvh] overflow-auto text-sm">
              <CompactMarkdown text={kit.analysis.content} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </KitSection>
  )
}

/** Instructions, files and notes of the project in `path`: the side column of its page, and the window below. */
export function ProjectKitPanels({ onAnalyze, path }: { onAnalyze?: (prompt: string) => void; path: string }) {
  const copy = useProjectKitCopy()
  const client = useQueryClient()
  const key = ['project-kit', path]
  const query = useQuery({ queryFn: () => getProjectKit(path), queryKey: key, retry: 1, staleTime: 0 })
  const kit = query.data
  const setKit = (next: ProjectKit) => client.setQueryData(key, next)

  if (!kit) {
    return query.error ? (
      <KitSection
        action={
          <Button onClick={() => void query.refetch()} size="sm" variant="ghost">
            {copy.retry}
          </Button>
        }
        title={copy.instructions}
      >
        <p className="text-sm text-(--ui-text-tertiary)" role="alert">
          {copy.readFailed}
        </p>
      </KitSection>
    ) : (
      <p className="text-sm text-(--ui-text-tertiary)" role="status">
        {copy.loading}
      </p>
    )
  }

  const save =
    (read: (kit: ProjectKit) => string, write: (path: string, value: string) => Promise<ProjectKit>) =>
    async (value: string, base: string) => {
      const now = read(await getProjectKit(path))

      if (
        now.trim() !== base.trim() &&
        !(await confirm({ confirmLabel: copy.overwrite, description: copy.changedLine, title: copy.changedTitle }))
      ) {
        return false
      }

      setKit(await write(path, value))

      return true
    }

  return (
    <div className="grid gap-3">
      <KitText
        content={kit.instructions.content}
        empty={copy.instructionsEmpty}
        onSave={save(now => now.instructions.content, saveProjectInstructions)}
        placeholder={copy.instructionsPlaceholder}
        title={copy.instructions}
      />
      <KitFiles
        kit={kit}
        onAnalyze={
          onAnalyze ??
          (prompt => {
            $projectKitTarget.set(null)
            startChatWith(prompt, { path })
          })
        }
        onKit={setKit}
      />
      <KitText
        content={kit.memory.content}
        empty={copy.notesEmpty}
        onSave={save(now => now.memory.content, saveProjectMemory)}
        placeholder={copy.notesPlaceholder}
        title={copy.notes}
      />
    </div>
  )
}

/** The project windows, mounted once for the whole app. */
export function ProjectKitHost() {
  const target = useStore($projectKitTarget)
  const copy = useProjectKitCopy()

  return (
    <>
      <Dialog onOpenChange={next => !next && $projectKitTarget.set(null)} open={target !== null}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
          <DialogTitle>{copy.title(target?.name ?? '')}</DialogTitle>
          <DialogDescription className="text-xs">{copy.intro}</DialogDescription>
          {target && <ProjectKitPanels path={target.path} />}
        </DialogContent>
      </Dialog>
      <NewProjectHost />
    </>
  )
}
