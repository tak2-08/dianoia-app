import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'

import {
  getMemoryBriefing,
  getMemoryFiles,
  getMemorySwitches,
  makeMemoryBriefing,
  type MemoryFile,
  saveMemoryFile,
  setMemorySwitches
} from '@/api/local-manage'
import { startChatWith } from '@/app/local-manage/start-chat'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { revealDesktopPath } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { type AgentCenterCopy, useAgentCenterCopy } from './copy'
import { Card, Row } from './ui'

type FileId = 'memory' | 'user'
interface Item {
  file: FileId
  index: number
  text: string
}
interface Group {
  key: string
  note: string
  items: Item[]
  title: string
}

const DELIMITER = '\n§\n'
const split = (content: string) => content.split(/\r?\n§\r?\n/).map(part => part.trim()).filter(Boolean)
const join = (entries: string[]) => entries.join(DELIMITER)

const ago = (seconds: null | number, locale: string) => {
  if (!seconds) {
    return ''
  }

  const diff = Math.round(seconds - Date.now() / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const [value, unit] =
    Math.abs(diff) < 3600 ? [Math.round(diff / 60), 'minute'] : Math.abs(diff) < 86_400 ? [Math.round(diff / 3600), 'hour'] : [Math.round(diff / 86_400), 'day']

  return rtf.format(value, unit as Intl.RelativeTimeFormatUnit)
}

/** One remembered fact. Edit and delete appear on hover (always on touch screens). */
function Entry({
  busy,
  copy,
  item,
  onChange,
  onRemove
}: {
  busy: boolean
  copy: AgentCenterCopy
  item: Item
  onChange: (next: string) => void
  onRemove: () => void
}) {
  const [draft, setDraft] = useState<null | string>(null)

  if (draft !== null) {
    return (
      <li className="grid gap-2 py-2.5">
        <Textarea autoFocus className="min-h-16 text-sm max-sm:text-base" onChange={event => setDraft(event.target.value)} value={draft} />
        <div className="flex gap-2">
          <Button
            className="max-sm:h-10"
            disabled={busy || !draft.trim()}
            onClick={() => {
              onChange(draft.trim())
              setDraft(null)
            }}
            size="sm"
          >
            {copy.save}
          </Button>
          <Button className="max-sm:h-10" onClick={() => setDraft(null)} size="sm" variant="ghost">
            {copy.cancel}
          </Button>
        </div>
      </li>
    )
  }

  return (
    <li className="group flex items-start gap-2 py-2">
      <p className="min-w-0 flex-1 text-sm leading-relaxed break-words whitespace-pre-wrap text-(--ui-text-secondary)">{item.text}</p>
      <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100 [@media(hover:none)]:opacity-100">
        <Button aria-label={copy.edit} className="max-sm:size-10" disabled={busy} onClick={() => setDraft(item.text)} size="icon-sm" variant="ghost">
          <Codicon name="edit" size="0.9rem" />
        </Button>
        <Button aria-label={copy.remove} className="max-sm:size-10" disabled={busy} onClick={onRemove} size="icon-sm" variant="ghost">
          <Codicon name="trash" size="0.9rem" />
        </Button>
      </div>
    </li>
  )
}

/** A topic: title + one gray line, opens to show its facts. */
function Topic({
  busy,
  copy,
  group,
  onChange,
  onRemove,
  startOpen
}: {
  busy: boolean
  copy: AgentCenterCopy
  group: Group
  onChange: (item: Item, next: string) => void
  onRemove: (item: Item) => void
  startOpen: boolean
}) {
  const [open, setOpen] = useState(startOpen)

  return (
    <li>
      <button
        aria-expanded={open}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-lg border-0 bg-transparent px-1 py-2 text-left hover:bg-(--ui-bg-tertiary)/50"
        onClick={() => setOpen(!open)}
        type="button"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-(--ui-text-primary)">{group.title}</span>
          {group.note && <span className="block truncate text-[0.8125rem] text-(--ui-text-tertiary)">{group.note}</span>}
        </span>
        <span className="shrink-0 text-xs text-(--ui-text-tertiary)">{copy.count(group.items.length)}</span>
        <Codicon className={cn('shrink-0 text-(--ui-text-tertiary) transition-transform', open && 'rotate-90')} name="chevron-right" size="0.9rem" />
      </button>
      {open && (
        <ul className="mb-2 ml-1 grid divide-y divide-(--ui-stroke-tertiary) border-l border-(--ui-stroke-tertiary) pl-3">
          {group.items.map(item => (
            <Entry
              busy={busy}
              copy={copy}
              item={item}
              key={`${item.file}:${item.index}:${item.text}`}
              onChange={next => onChange(item, next)}
              onRemove={() => onRemove(item)}
            />
          ))}
        </ul>
      )}
    </li>
  )
}

function AddForm({ copy, onAdd, onClose }: { copy: AgentCenterCopy; onAdd: (file: FileId, text: string) => void; onClose: () => void }) {
  const [file, setFile] = useState<FileId>('user')
  const [text, setText] = useState('')

  const submit = () => {
    if (text.trim()) {
      onAdd(file, text.trim())
      onClose()
    }
  }

  return (
    <form
      className="grid gap-2 pt-1"
      onSubmit={event => {
        event.preventDefault()
        submit()
      }}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs text-(--ui-text-tertiary)">
        {copy.addTo}
        <SegmentedControl
          onChange={setFile}
          options={[
            { id: 'user', label: copy.aboutMe },
            { id: 'memory', label: copy.notes }
          ]}
          sizing="content"
          value={file}
        />
      </div>
      <Textarea
        autoFocus
        className="min-h-16 text-sm max-sm:text-base"
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            submit()
          }
        }}
        placeholder={copy.addMemory}
        value={text}
      />
      <div className="flex gap-2">
        <Button className="max-sm:h-10" disabled={!text.trim()} size="sm" type="submit">
          {copy.add}
        </Button>
        <Button className="max-sm:h-10" onClick={onClose} size="sm" type="button" variant="ghost">
          {copy.cancel}
        </Button>
      </div>
    </form>
  )
}

function ImportDialog({ copy, onClose, open }: { copy: AgentCenterCopy; onClose: () => void; open: boolean }) {
  const [pasted, setPasted] = useState('')
  const [copied, setCopied] = useState(false)

  return (
    <Dialog onOpenChange={next => !next && onClose()} open={open}>
      <DialogContent className="min-w-[min(36rem,92vw)] max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{copy.importTitle}</DialogTitle>
        <DialogDescription className="text-xs">{copy.importStep1}</DialogDescription>
        <div className="grid gap-3">
          <p className="rounded-lg bg-(--ui-bg-tertiary) p-3 text-sm leading-relaxed">{copy.importAsk}</p>
          <div>
            <Button
              onClick={() => {
                void navigator.clipboard?.writeText(copy.importAsk).then(() => setCopied(true))
              }}
              size="sm"
              variant="secondary"
            >
              {copied ? copy.importCopied : copy.importCopy}
            </Button>
          </div>
          <p className="text-xs text-(--ui-text-tertiary)">{copy.importStep2}</p>
          <Textarea className="min-h-32 text-sm max-sm:text-base" onChange={event => setPasted(event.target.value)} value={pasted} />
          <div>
            <Button
              className="max-sm:h-11 max-sm:w-full"
              disabled={!pasted.trim()}
              onClick={() => {
                startChatWith(copy.importPrompt(pasted.trim()))
                setPasted('')
                onClose()
              }}
              size="sm"
            >
              {copy.importGo}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Soul({ copy, file }: { copy: AgentCenterCopy; file: MemoryFile }) {
  const client = useQueryClient()
  const [draft, setDraft] = useState(file.content)

  const save = useMutation({
    mutationFn: () => saveMemoryFile('soul', draft),
    onError: error => notifyError(error, copy.failed),
    onSuccess: () => client.invalidateQueries({ queryKey: ['ac-memory'] })
  })

  return (
    <details className="group border-t border-(--ui-stroke-tertiary)">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block">{copy.soulTitle}</span>
          <span className="block text-xs text-(--ui-text-tertiary)">{copy.soulHint}</span>
        </span>
        <Codicon className="text-(--ui-text-tertiary) transition-transform group-open:rotate-90" name="chevron-right" size="0.9rem" />
      </summary>
      <div className="grid gap-2 pb-3">
        <Textarea className="min-h-32 text-sm max-sm:text-base" onChange={event => setDraft(event.target.value)} value={draft} />
        <div>
          <Button className="max-sm:h-11 max-sm:w-full" disabled={draft === file.content || save.isPending} onClick={() => save.mutate()} size="sm" variant="secondary">
            {copy.save}
          </Button>
        </div>
      </div>
    </details>
  )
}

export function MemoryTab({ locale }: { locale: string }) {
  const copy = useAgentCenterCopy()
  const client = useQueryClient()
  const files = useQuery({ queryKey: ['ac-memory'], queryFn: () => getMemoryFiles(), staleTime: 0 })
  const switches = useQuery({ queryKey: ['ac-memory-switches'], queryFn: getMemorySwitches })
  const briefing = useQuery({ queryKey: ['ac-memory-briefing'], queryFn: getMemoryBriefing, staleTime: 0 })
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [talk, setTalk] = useState('')

  const flip = useMutation({
    mutationFn: setMemorySwitches,
    onError: error => notifyError(error, copy.failed),
    onSuccess: data => client.setQueryData(['ac-memory-switches'], data)
  })

  const save = useMutation({
    mutationFn: ({ entries, file }: { entries: string[]; file: FileId }) => saveMemoryFile(file, join(entries)),
    onError: error => notifyError(error, copy.failed),
    onSuccess: () => client.invalidateQueries({ queryKey: ['ac-memory'] })
  })

  const summarize = useMutation({
    mutationFn: () => makeMemoryBriefing(String(locale).startsWith('ko') ? 'ko' : 'en'),
    onError: error => notifyError(error, copy.briefFailed),
    onSuccess: data => {
      client.setQueryData(['ac-memory-briefing'], data)

      if (data.error) {
        notifyError(new Error(data.error), copy.briefFailed)
      }
    }
  })

  const user = files.data?.files.find(row => row.id === 'user')
  const memory = files.data?.files.find(row => row.id === 'memory')
  const soul = files.data?.files.find(row => row.id === 'soul')
  const entries = useMemo<Record<FileId, string[]>>(() => ({ memory: split(memory?.content ?? ''), user: split(user?.content ?? '') }), [memory?.content, user?.content])
  const summary = briefing.data?.briefing ?? null

  const groups = useMemo<Group[]>(() => {
    const all: Item[] = (['user', 'memory'] as const).flatMap(file => entries[file].map((text, index) => ({ file, index, text })))

    if (!summary) {
      return [
        { items: all.filter(item => item.file === 'user'), key: 'user', note: copy.aboutMeHint, title: copy.aboutMe },
        { items: all.filter(item => item.file === 'memory'), key: 'memory', note: copy.notesHint, title: copy.notes }
      ].filter(group => group.items.length > 0)
    }

    const left = [...all]
    const made: Group[] = []

    summary.groups.forEach((group, number) => {
      const items: Item[] = []

      for (const text of group.items) {
        const at = left.findIndex(item => item.text === text)

        if (at >= 0) {
          items.push(left.splice(at, 1)[0]!)
        }
      }

      if (items.length) {
        made.push({ items, key: `g${number}`, note: group.note, title: group.title || copy.otherGroup })
      }
    })

    if (left.length) {
      made.push({ items: left, key: 'rest', note: '', title: copy.otherGroup })
    }

    return made
  }, [copy, entries, summary])

  if (!user || !memory) {
    return null
  }

  const replace = (item: Item, next: null | string) =>
    save.mutate({
      entries: entries[item.file].flatMap((text, index) => (index === item.index ? (next === null ? [] : [next]) : [text])),
      file: item.file
    })

  const fullness = Math.max(
    user.limit ? join(entries.user).length / user.limit : 0,
    memory.limit ? join(entries.memory).length / memory.limit : 0
  )

  const empty = groups.length === 0
  const working = summarize.isPending

  const ask = () => {
    const value = talk.trim()

    if (value) {
      startChatWith(copy.talkPrompt(value))
      setTalk('')
    }
  }

  return (
    <div className="grid gap-4">
      <Card
        action={
          <Button
            className="max-sm:h-10"
            disabled={working || empty}
            onClick={() => summarize.mutate()}
            size="sm"
            variant={summary ? 'secondary' : 'default'}
          >
            {summary ? copy.briefRedo : copy.briefMake}
          </Button>
        }
        title={copy.briefTitle}
      >
        {working ? (
          <p className="flex items-center gap-2 text-sm text-(--ui-text-secondary)">
            <Codicon className="animate-spin" name="loading" size="0.9rem" />
            {copy.briefWorking}
          </p>
        ) : summary?.summary ? (
          <>
            <p className="text-sm leading-relaxed text-(--ui-text-primary)">{summary.summary}</p>
            {briefing.data?.stale && <p className="text-xs text-amber-500">{copy.briefStale}</p>}
          </>
        ) : (
          <p className="text-sm text-(--ui-text-tertiary)">{empty ? copy.emptyAboutMe : copy.briefIntro}</p>
        )}
      </Card>

      <Card title={copy.listTitle}>
        {empty ? (
          <p className="text-sm text-(--ui-text-tertiary)">{copy.emptyAboutMe}</p>
        ) : (
          <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
            {groups.map(group => (
              <Topic
                busy={save.isPending}
                copy={copy}
                group={group}
                key={group.key + group.items.length}
                onChange={(item, next) => replace(item, next)}
                onRemove={item => replace(item, null)}
                startOpen={!summary || groups.length === 1}
              />
            ))}
          </ul>
        )}
        {adding ? (
          <AddForm
            copy={copy}
            onAdd={(file, text) => save.mutate({ entries: [...entries[file], text], file })}
            onClose={() => setAdding(false)}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button className="max-sm:h-10" onClick={() => setAdding(true)} size="sm" variant="secondary">
              <Codicon name="add" size="0.85rem" />
              {copy.addButton}
            </Button>
            {fullness > 0.85 && (
              <span className="flex flex-wrap items-center gap-2 text-xs text-amber-500">
                {copy.nearlyFull(Math.round(fullness * 100))}
                <Button onClick={() => startChatWith(copy.tidyPrompt)} size="xs" variant="text">
                  {copy.tidyAsk}
                </Button>
              </span>
            )}
          </div>
        )}
        {user.modified && (
          <p className="text-xs text-(--ui-text-tertiary)">{copy.updated(ago(Math.max(user.modified, memory.modified ?? 0), locale))}</p>
        )}
      </Card>

      <form
        className="flex items-center gap-2 rounded-xl bg-(--ui-bg-card) p-2 pl-4 max-sm:pl-3"
        onSubmit={event => {
          event.preventDefault()
          ask()
        }}
      >
        <Input
          className="h-10 flex-1 border-0 bg-transparent px-0 text-sm shadow-none max-sm:text-base"
          onChange={event => setTalk(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && event.nativeEvent.isComposing) {
              event.preventDefault()
            }
          }}
          placeholder={copy.talkPlaceholder}
          value={talk}
        />
        <Button aria-label={copy.send} className="size-10 shrink-0" disabled={!talk.trim()} size="icon" type="submit">
          <Codicon name="arrow-up" size="1rem" />
        </Button>
      </form>

      <Card title={copy.settingsTitle}>
        <div className="grid">
          {switches.data && (
            <>
              <Row hint={copy.aboutMeOnHint} label={copy.aboutMeOn}>
                <Switch checked={switches.data.user_profile_enabled} onCheckedChange={checked => flip.mutate({ user_profile_enabled: checked })} />
              </Row>
              <Row hint={copy.memoryOnHint} label={copy.memoryOn}>
                <Switch checked={switches.data.memory_enabled} onCheckedChange={checked => flip.mutate({ memory_enabled: checked })} />
              </Row>
            </>
          )}
          {soul && <Soul copy={copy} file={soul} key={soul.modified ?? 0} />}
          <div className="flex flex-wrap gap-2 border-t border-(--ui-stroke-tertiary) pt-3">
            <Button onClick={() => setImporting(true)} size="sm" variant="secondary">
              {copy.importButton}
            </Button>
            <Button onClick={() => void revealDesktopPath(user.path).catch(error => notifyError(error, copy.failed))} size="sm" variant="ghost">
              {copy.openMemFolder}
            </Button>
          </div>
        </div>
      </Card>
      <ImportDialog copy={copy} onClose={() => setImporting(false)} open={importing} />
    </div>
  )
}
