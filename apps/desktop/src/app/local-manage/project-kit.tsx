/** A project's instructions, reference files and notes (the Claude "Projects" idea, kept as plain files in the project folder). */
import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { atom } from 'nanostores'
import { useEffect, useRef, useState } from 'react'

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
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { startChatWith } from './start-chat'
import { confirm } from '@/store/confirm'
import { notify, notifyError } from '@/store/notifications'

export const $projectKitTarget = atom<null | { name: string; path: string }>(null)

export const openProjectKit = (project: { name: string; path: string }) => $projectKitTarget.set(project)

const en = {
  menu: 'Instructions, files and notes…',
  title: (name: string) => `${name} · instructions & files`,
  intro: 'Every chat in this project follows the instructions. Files and notes are read only when needed.',
  tabs: { instructions: 'Instructions', files: 'Files', notes: 'Notes' },
  instructionsHint: (file: string) => `How the agent should work in this project. Saved to ${file} in the project folder.`,
  instructionsPlaceholder: 'e.g. Answer in Korean. Use the style guide in the reference files. Ask before deleting anything.',
  notesHint: 'Facts the agent keeps for this project. The agent can add to it; you can edit it here.',
  filesHint: 'The agent reads these when a task needs them.',
  add: 'Add files',
  dropTitle: 'Drop files here, or click to add',
  dropHint: 'Text, markdown, csv, json or code · up to 2 MB each',
  save: 'Save',
  saved: 'Saved',
  remove: 'Remove',
  removeConfirm: (name: string) => `Remove ${name}? It moves to .hermes/knowledge/.trash.`,
  noFiles: 'No files yet.',
  view: 'View',
  hide: 'Hide',
  tooBig: (name: string) => `${name} is larger than 2 MB.`,
  notText: (name: string) => `${name} is not a text file.`,
  loading: 'Loading…',
  noFolder: 'This project has no folder yet. Add one first.',
  failed: 'Could not save',
  chars: (n: number) => `${n.toLocaleString()} chars`,
  analyze: 'Analyze',
  reanalyze: 'Re-analyze',
  analyzed: 'Analyzed',
  needsAnalysis: 'Not analyzed yet',
  outdated: 'Files changed since the last analysis',
  showAnalysis: 'Show analysis',
  hideAnalysis: 'Hide analysis',
  analyzeHint: 'Opens a chat where the model reads your files and writes a short index of them.',
  usage: (tokens: number, ctx: number, pct: number) =>
    `Your files use ${pct}% of what the model can read at once (≈ ${tokens.toLocaleString()} of ${ctx.toLocaleString()} tokens)`,
  usageHigh: 'Too big to read at once. The agent reads the analysis index and opens only the files it needs.',
  tokens: (n: number) => `${n.toLocaleString()} tok`,
  analyzePrompt: (files: string) =>
    `Analyze this project's reference files in .hermes/knowledge/. Read them one at a time (split big files into parts) and, for each file, add to .hermes/analysis.md a section "## <file name>" with: a one-line summary, 3-7 key points as bullets, and how it relates to the other files. Write only what the file says. If .hermes/analysis.md already exists, update only new or changed files. When done, tell me briefly what the set contains and anything missing or contradictory.\n\nFiles: ${files}`
}

const ko: typeof en = {
  menu: '지침·자료·메모 관리…',
  title: name => `${name} · 지침과 자료`,
  intro: '이 프로젝트의 모든 대화는 지침을 따라요. 자료와 메모는 필요할 때만 읽어요.',
  tabs: { instructions: '지침', files: '자료', notes: '메모' },
  instructionsHint: file => `이 프로젝트에서 에이전트가 일하는 방식입니다. 프로젝트 폴더의 ${file} 파일에 저장됩니다.`,
  instructionsPlaceholder: '예: 한국어로 답한다. 자료의 스타일 가이드를 따른다. 삭제하기 전에 먼저 묻는다.',
  notesHint: '에이전트가 이 프로젝트에 대해 기억해 둘 내용입니다. 에이전트가 추가할 수 있고, 여기서 직접 고칠 수도 있습니다.',
  filesHint: '일에 필요할 때 에이전트가 골라서 읽어요.',
  add: '파일 추가',
  dropTitle: '파일을 여기에 끌어다 놓거나 눌러서 추가하세요',
  dropHint: '텍스트·마크다운·csv·json·코드 · 파일당 2MB 이하',
  save: '저장',
  saved: '저장했습니다',
  remove: '제거',
  removeConfirm: name => `${name} 파일을 제거할까요? .hermes/knowledge/.trash 폴더로 옮겨집니다.`,
  noFiles: '아직 파일이 없습니다.',
  view: '보기',
  hide: '접기',
  tooBig: name => `${name} 파일이 2MB보다 큽니다.`,
  notText: name => `${name} 파일은 텍스트 파일이 아닙니다.`,
  loading: '불러오는 중…',
  noFolder: '이 프로젝트에는 아직 폴더가 없습니다. 먼저 폴더를 추가하세요.',
  failed: '저장하지 못했습니다',
  chars: n => `${n.toLocaleString()}자`,
  analyze: '분석하기',
  reanalyze: '다시 분석',
  analyzed: '분석됨',
  needsAnalysis: '아직 분석하지 않았습니다',
  outdated: '마지막 분석 이후 파일이 바뀌었습니다',
  showAnalysis: '분석 결과 보기',
  hideAnalysis: '분석 결과 접기',
  analyzeHint: '새 대화가 열리고, 모델이 자료를 읽어서 한눈에 볼 수 있는 색인을 만들어요.',
  usage: (tokens, ctx, pct) => `자료가 모델이 한 번에 읽을 수 있는 양의 ${pct}%를 차지해요 (약 ${tokens.toLocaleString()} / ${ctx.toLocaleString()} 토큰)`,
  usageHigh: '한 번에 읽기엔 많아요. 에이전트가 색인을 먼저 보고 필요한 파일만 열어요.',
  tokens: n => `${n.toLocaleString()} 토큰`,
  analyzePrompt: files =>
    `이 프로젝트의 참고 자료(.hermes/knowledge/)를 분석해 주세요. 파일을 하나씩 읽고(큰 파일은 나눠서), 파일마다 .hermes/analysis.md에 "## <파일 이름>" 섹션을 추가하세요: 한 줄 요약, 핵심 내용 3~7개(글머리표), 다른 파일과의 관계. 파일에 있는 내용만 쓰세요. .hermes/analysis.md가 이미 있으면 새로 생겼거나 바뀐 파일만 갱신하세요. 끝나면 이 자료가 무엇을 담고 있는지, 빠진 것이나 서로 모순되는 부분이 있는지 짧게 알려 주세요.\n\n파일: ${files}`
}

export const useProjectKitCopy = () => {
  const { locale } = useI18n()

  return String(locale).startsWith('ko') ? ko : en
}

type Tab = 'files' | 'instructions' | 'notes'

function TextTab({
  hint,
  initial,
  onSave,
  placeholder,
  saveLabel
}: {
  hint: string
  initial: string
  onSave: (value: string) => Promise<unknown>
  placeholder?: string
  saveLabel: string
}) {
  const copy = useProjectKitCopy()
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const dirty = value !== initial

  return (
    <div className="grid gap-2">
      <p className="text-xs text-(--ui-text-tertiary)">{hint}</p>
      <Textarea
        className="min-h-56 font-mono text-xs max-sm:min-h-64 max-sm:text-base"
        onChange={event => setValue(event.target.value)}
        placeholder={placeholder}
        value={value}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-(--ui-text-tertiary)">{copy.chars(value.length)}</span>
        <Button
          className="max-sm:h-11"
          disabled={busy || !dirty}
          onClick={async () => {
            setBusy(true)

            try {
              await onSave(value)
              notify({ kind: 'success', message: copy.saved })
            } catch (error) {
              notifyError(error, copy.failed)
            } finally {
              setBusy(false)
            }
          }}
          size="sm"
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  )
}

function FilesTab({ kit, onKit }: { kit: ProjectKit; onKit: (kit: ProjectKit) => void }) {
  const copy = useProjectKitCopy()
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState<null | string>(null)
  const [preview, setPreview] = useState<null | string>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [showAnalysis, setShowAnalysis] = useState(false)
  const pct = Math.round((kit.usage.tokens / Math.max(kit.usage.context_length, 1)) * 100)

  const analyze = () => {
    const list = kit.knowledge.map(file => `${file.name} (${copy.tokens(file.tokens)})`).join(', ')
    const prompt = copy.analyzePrompt(list)
    $projectKitTarget.set(null)
    startChatWith(prompt, { path: kit.path })
  }

  useEffect(() => {
    if (!open) {
      setPreview(null)

      return
    }

    let live = true
    void getProjectKnowledge(kit.path, open)
      .then(row => live && setPreview(row.content ?? ''))
      .catch(() => live && setPreview(''))

    return () => {
      live = false
    }
  }, [kit.path, open])

  const upload = async (files: FileList | null) => {
    if (!files?.length) {
      return
    }

    setBusy(true)
    let latest = kit

    try {
      for (const file of Array.from(files)) {
        if (file.size > kit.limits.file_bytes) {
          notify({ kind: 'warning', message: copy.tooBig(file.name) })

          continue
        }

        try {
          latest = await saveProjectKnowledge(kit.path, file.name, await file.text())
        } catch (error) {
          notifyError(error, copy.notText(file.name))
        }
      }

      onKit(latest)
    } finally {
      setBusy(false)

      if (input.current) {
        input.current.value = ''
      }
    }
  }

  return (
    <div className="grid gap-3">
      <p className="text-xs text-(--ui-text-tertiary)">{copy.filesHint}</p>
      <input className="sr-only" multiple onChange={event => void upload(event.target.files)} ref={input} type="file" />
      <button
        className={cn(
          'flex min-h-20 w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border border-dashed bg-transparent px-4 py-3 text-center text-sm text-(--ui-text-secondary) transition-colors hover:bg-(--ui-bg-tertiary)/40 max-sm:min-h-16',
          dragging ? 'border-(--ui-accent,#6366f1) bg-(--ui-bg-tertiary)/60' : 'border-(--ui-stroke-secondary,var(--ui-stroke-tertiary))'
        )}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragEnter={event => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDragOver={event => event.preventDefault()}
        onDrop={event => {
          event.preventDefault()
          setDragging(false)
          void upload(event.dataTransfer.files)
        }}
        type="button"
      >
        <span className="font-medium text-(--ui-text-primary)">{busy ? copy.loading : copy.dropTitle}</span>
        <span className="text-xs text-(--ui-text-tertiary)">{copy.dropHint}</span>
      </button>
      {kit.knowledge.length > 0 && (
        <div className="grid gap-2 rounded-xl bg-(--ui-bg-card) p-3">
          <div className="h-1.5 overflow-hidden rounded bg-(--ui-bg-tertiary)">
            <div
              className={pct > 50 ? 'h-full bg-amber-500' : 'h-full bg-(--ui-accent,#6366f1)'}
              style={{ width: `${Math.min(pct, 100)}%` }}
            />
          </div>
          <p className="text-xs text-(--ui-text-secondary)">{copy.usage(kit.usage.tokens, kit.usage.context_length, pct)}</p>
          {pct > 50 && <p className="text-xs text-(--ui-text-tertiary)">{copy.usageHigh}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button className="max-sm:h-11 max-sm:flex-1" onClick={analyze} size="sm">
              {kit.analysis.exists && !kit.analysis.stale ? copy.reanalyze : copy.analyze}
            </Button>
            <span className="text-xs text-(--ui-text-tertiary)">
              {!kit.analysis.exists ? copy.needsAnalysis : kit.analysis.stale ? copy.outdated : copy.analyzed}
            </span>
            {kit.analysis.exists && (
              <Button onClick={() => setShowAnalysis(value => !value)} size="xs" variant="text">
                {showAnalysis ? copy.hideAnalysis : copy.showAnalysis}
              </Button>
            )}
          </div>
          <p className="text-[0.7rem] text-(--ui-text-tertiary)">{copy.analyzeHint}</p>
          {showAnalysis && (
            <div className="max-h-72 overflow-auto rounded bg-(--ui-bg-tertiary) p-2 text-sm">
              <CompactMarkdown text={kit.analysis.content} />
            </div>
          )}
        </div>
      )}
      {kit.knowledge.length === 0 ? (
        <p className="text-xs text-(--ui-text-tertiary)">{copy.noFiles}</p>
      ) : (
        <ul className="grid gap-1">
          {kit.knowledge.map(file => (
            <li className="grid gap-1 rounded-xl bg-(--ui-bg-card) px-3 py-2" key={file.name}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
                <span className="text-xs text-(--ui-text-tertiary)">
                  {file.size < 1024 ? '<1' : Math.round(file.size / 1024)} KB · {copy.tokens(file.tokens)}
                </span>
                <Button onClick={() => setOpen(open === file.name ? null : file.name)} size="xs" variant="text">
                  {open === file.name ? copy.hide : copy.view}
                </Button>
                <Button
                  className="text-destructive"
                  onClick={async () => {
                    if (!(await confirm({ title: copy.removeConfirm(file.name) }))) {
                      return
                    }

                    try {
                      onKit(await deleteProjectKnowledge(kit.path, file.name))
                    } catch (error) {
                      notifyError(error, copy.failed)
                    }
                  }}
                  size="xs"
                  variant="text"
                >
                  {copy.remove}
                </Button>
              </div>
              {open === file.name && (
                <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words rounded bg-(--ui-bg-tertiary) p-2 font-mono text-[0.7rem]">
                  {preview ?? copy.loading}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function KitBody({ path }: { path: string }) {
  const copy = useProjectKitCopy()
  const client = useQueryClient()
  const [tab, setTab] = useState<Tab>('instructions')
  const query = useQuery({ queryKey: ['project-kit', path], queryFn: () => getProjectKit(path), staleTime: 0, gcTime: 0 })
  const kit = query.data
  const setKit = (next: ProjectKit) => client.setQueryData(['project-kit', path], next)

  if (!kit) {
    return <p className="text-xs text-(--ui-text-tertiary)">{query.error ? String(query.error) : copy.loading}</p>
  }

  return (
    <div className="grid gap-3">
      <SegmentedControl<Tab>
        onChange={setTab}
        options={[
          { id: 'instructions', label: copy.tabs.instructions },
          { id: 'files', label: `${copy.tabs.files}${kit.knowledge.length ? ` ${kit.knowledge.length}` : ''}` },
          { id: 'notes', label: copy.tabs.notes }
        ]}
        value={tab}
      />
      {tab === 'instructions' && (
        <TextTab
          hint={copy.instructionsHint(kit.instructions.file)}
          initial={kit.instructions.content}
          key={`i:${kit.instructions.content.length}`}
          onSave={async value => setKit(await saveProjectInstructions(path, value))}
          placeholder={copy.instructionsPlaceholder}
          saveLabel={copy.save}
        />
      )}
      {tab === 'files' && <FilesTab kit={kit} onKit={setKit} />}
      {tab === 'notes' && (
        <TextTab
          hint={copy.notesHint}
          initial={kit.memory.content}
          key={`m:${kit.memory.content.length}`}
          onSave={async value => setKit(await saveProjectMemory(path, value))}
          saveLabel={copy.save}
        />
      )}
    </div>
  )
}

/** Mounted once beside the project dialog; opens from the project menu. */
export function ProjectKitHost() {
  const target = useStore($projectKitTarget)
  const copy = useProjectKitCopy()

  return (
    <Dialog onOpenChange={next => !next && $projectKitTarget.set(null)} open={target !== null}>
      <DialogContent className="min-w-[min(40rem,92vw)] max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{copy.title(target?.name ?? '')}</DialogTitle>
        <DialogDescription className="text-xs">{copy.intro}</DialogDescription>
        {target && <KitBody path={target.path} />}
      </DialogContent>
    </Dialog>
  )
}
