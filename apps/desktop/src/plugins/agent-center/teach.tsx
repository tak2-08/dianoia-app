/** Making a skill by showing (your actions in this browser, or a video), and the notes kept after tasks. */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { getNotes, getTeach, removeNote, setNotesEnabled, startTeach, stepsFromVideo, stopTeach } from '@/api/browser-help'
import { startChatWith } from '@/app/local-manage/start-chat'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { $aiPrefs, chosenModel } from './ai-prefs'
import { useAssistCopy } from './assist-copy'
import { Card, Row } from './ui'

const FIELD = 'w-full rounded-lg border-0 bg-(--ui-bg-tertiary) px-3 py-2 text-xs text-foreground outline-none placeholder:text-(--ui-text-tertiary)'

export function TeachSkill({ className }: { className: string }) {
  const copy = useAssistCopy()
  const { locale } = useI18n()
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [draft, setDraft] = useState<null | string>(null)
  const [busy, setBusy] = useState(false)

  const teach = useQuery({ queryKey: ['browser-teach'], queryFn: getTeach, refetchInterval: query => (query.state.data?.on ? 1500 : false), retry: false })
  const recording = Boolean(teach.data?.on)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)

    try {
      await work()
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(false)
      void client.invalidateQueries({ queryKey: ['browser-teach'] })
    }
  }

  const record = () =>
    run(async () => {
      await startTeach()
      setDraft(null)
      setOpen(false)
    })

  const stop = () => run(async () => setDraft((await stopTeach()).steps.join('\n')))

  const video = () =>
    run(async () => {
      const [path] = await window.hermesDesktop.selectPaths({
        title: copy.teachVideo,
        filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'gif'] }]
      })

      if (path) {
        const made = await stepsFromVideo(path, String(locale).slice(0, 2), chosenModel($aiPrefs.get().pageModel))
        setDraft(made.steps.join('\n'))
      }
    })

  const make = () => {
    startChatWith(copy.teachTask(name.trim(), (draft ?? '').trim()), { model: chosenModel($aiPrefs.get().agentModel) })
    setDraft(null)
    setName('')
    setOpen(false)
  }

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-label={copy.teach}
          className={cn(className, recording && 'w-auto gap-1.5 px-2 text-xs font-semibold text-red-500')}
          title={copy.teach}
          type="button"
        >
          {recording ? (
            <span className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="size-2 animate-pulse rounded-full bg-red-500" />
              {copy.teachRecording(teach.data?.steps.length ?? 0)}
            </span>
          ) : (
            <Codicon name="mortar-board" size="0.95rem" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-80 max-w-[92vw] gap-2 p-3">
        <span className="text-xs font-semibold">{copy.teach}</span>
        {recording ? (
          <>
            <ol className="m-0 max-h-48 list-decimal overflow-auto pl-4 text-[0.6875rem] leading-relaxed text-(--ui-text-secondary)">
              {(teach.data?.steps ?? []).map((step, i) => (
                <li className="break-all" key={i}>
                  {step}
                </li>
              ))}
            </ol>
            <span className="text-[0.6875rem] leading-snug text-(--ui-text-tertiary)">{copy.teachRecordingHint}</span>
            <Button disabled={busy} onClick={() => void stop()} size="sm">
              {copy.teachStop}
            </Button>
          </>
        ) : draft !== null ? (
          <>
            <input aria-label={copy.teachName} className={FIELD} onChange={event => setName(event.target.value)} placeholder={copy.teachName} value={name} />
            <textarea aria-label={copy.teachSteps} className={cn(FIELD, 'h-44 resize-y leading-relaxed')} onChange={event => setDraft(event.target.value)} value={draft} />
            <div className="flex justify-end gap-2">
              <Button onClick={() => setDraft(null)} size="sm" variant="text">
                {copy.teachDiscard}
              </Button>
              <Button disabled={!draft.trim()} onClick={make} size="sm">
                {copy.teach}
              </Button>
            </div>
          </>
        ) : (
          <>
            <span className="text-[0.6875rem] leading-snug text-(--ui-text-tertiary)">{copy.teachHint}</span>
            <Button disabled={busy} onClick={() => void record()} size="sm">
              <Codicon name="record" size="0.85rem" />
              {copy.teachRecord}
            </Button>
            <Button disabled={busy} onClick={() => void video()} size="sm" variant="secondary">
              <Codicon name="device-camera-video" size="0.85rem" />
              {busy ? copy.teachReading : copy.teachVideo}
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** The notes written after tasks: on or off, and each one can be read and deleted. */
export function PlaybookCard() {
  const copy = useAssistCopy()
  const client = useQueryClient()
  const notes = useQuery({ queryKey: ['playbook-notes'], queryFn: getNotes, staleTime: 0, retry: false })

  if (!notes.data) {
    return null
  }

  const change = (work: Promise<unknown>) =>
    void work.then(() => client.invalidateQueries({ queryKey: ['playbook-notes'] })).catch(error => notifyError(error, copy.failed))

  return (
    <Card title={copy.notesTitle}>
      <Row hint={copy.notesHint} label={copy.notesLabel}>
        <Switch aria-label={copy.notesLabel} checked={notes.data.enabled} onCheckedChange={on => change(setNotesEnabled(on))} />
      </Row>
      {notes.data.notes.slice(0, 30).map(note => (
        <details className="rounded-lg bg-(--ui-bg-tertiary) px-3 py-2 text-xs" key={note.id}>
          <summary className="cursor-pointer truncate">{note.title || note.request}</summary>
          <ol className="m-0 mt-1 list-decimal pl-4 leading-relaxed">
            {note.steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          {note.skip.length > 0 && <p className="m-0 mt-1 text-(--ui-text-tertiary)">{`${copy.notesSkip}: ${note.skip.join(' / ')}`}</p>}
          <Button className="mt-1" onClick={() => change(removeNote(note.id))} size="xs" variant="text">
            {copy.notesRemove}
          </Button>
        </details>
      ))}
    </Card>
  )
}
