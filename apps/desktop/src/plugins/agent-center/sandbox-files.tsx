import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { getTempFiles, lookAtSandbox, previewSandboxFile, takeSandboxFile, uploadToSandbox } from '@/api/agent-screen'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { revealDesktopPath, selectDesktopPaths } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { notify, notifyError } from '@/store/notifications'

import { useLimitsCopy } from './limits-copy'
import { useScreenCopy } from './screen-copy'
import { fileSize } from './temp-files'

const WORK = '/home/agent/work'
const HOME = '/home/agent'
const PLACES = { work: WORK, home: HOME, root: '/' } as const
const when = (seconds: number) => new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' })

function Preview({ onBack, onSave, path, room }: { onBack: () => void; onSave: () => void; path: string; room: string }) {
  const copy = useLimitsCopy()
  const screen = useScreenCopy()
  const query = useQuery({ queryKey: ['ac-sandbox-preview', path, room], queryFn: () => previewSandboxFile(path, room), retry: false, staleTime: 0 })
  const shown = query.data

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)]">
      <div className="flex items-center gap-2 border-b border-(--ui-stroke-tertiary) px-2 py-1.5">
        <Button onClick={onBack} size="sm" variant="ghost">
          <Codicon name="arrow-left" size="0.9rem" />
          {copy.back}
        </Button>
        <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium" title={path}>
          {path.split('/').at(-1)}
        </span>
        <Button onClick={onSave} size="sm" variant="ghost">
          <Codicon name="desktop-download" size="0.9rem" />
          {screen.saveToPc}
        </Button>
      </div>
      <div className="min-h-0 overflow-auto p-4 select-text">
        {query.isError ? (
          <p className="text-sm text-destructive">{query.error.message}</p>
        ) : !shown ? (
          <p className="text-sm text-(--ui-text-tertiary)">…</p>
        ) : shown.kind === 'text' ? (
          <>
            <pre className="font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">{shown.text}</pre>
            {shown.more && <p className="pt-3 text-xs text-(--ui-text-tertiary)">{copy.cut}</p>}
          </>
        ) : shown.kind === 'picture' ? (
          <img alt={path} className="mx-auto max-h-full max-w-full object-contain" src={shown.image} />
        ) : (
          <p className="text-sm text-(--ui-text-tertiary)">{copy.noPreview}</p>
        )}
      </div>
    </div>
  )
}

/** Everything on the agent's computer: look around, open a file to read it, save it to this PC, copy files in. */
export function SandboxFiles({ startRoom = '' }: { startRoom?: string }) {
  const copy = useLimitsCopy()
  const screen = useScreenCopy()
  const client = useQueryClient()
  const [folder, setFolder] = useState<string>(WORK)
  const [hidden, setHidden] = useState(false)
  const [room, setRoom] = useState(startRoom)
  const [open, setOpen] = useState('')
  const [busy, setBusy] = useState('')
  const query = useQuery({ queryKey: ['ac-sandbox-files', folder, hidden, room], queryFn: () => lookAtSandbox(folder, hidden, room), refetchInterval: 4000, retry: 1 })
  const temp = useQuery({ queryKey: ['ac-temp'], queryFn: getTempFiles, refetchInterval: 15_000 })
  const rooms = temp.data?.rooms ?? []
  const entries = query.data?.entries ?? []
  const parts = folder.split('/').filter(Boolean)
  const inside = (name: string) => `${folder === '/' ? '' : folder}/${name}`
  const canPut = !room && (folder === HOME || folder.startsWith(`${HOME}/`))

  const save = async (path: string) => {
    setBusy(path)

    try {
      const taken = await takeSandboxFile(path, room)
      notify({ kind: 'success', title: screen.savedTo, message: taken.path, action: { label: screen.showInFolder, onClick: () => void revealDesktopPath(taken.path) } })
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy('')
    }
  }

  const upload = async () => {
    try {
      const picked = await selectDesktopPaths({ multiple: true, title: screen.uploadTitle })

      if (picked.length) {
        setBusy('*')
        const { sent } = await uploadToSandbox(folder, picked)
        notify({ kind: 'success', message: screen.uploaded(sent.length) })
        await client.invalidateQueries({ queryKey: ['ac-sandbox-files'] })
      }
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy('')
    }
  }

  if (open) {
    return <Preview onBack={() => setOpen('')} onSave={() => void save(open)} path={open} room={room} />
  }

  const chip = 'h-7 cursor-pointer rounded-full border-0 px-2.5 text-xs whitespace-nowrap max-sm:h-9'

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_auto_minmax(0,1fr)]">
      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2">
        {(Object.keys(PLACES) as (keyof typeof PLACES)[]).map(id => (
          <button
            className={cn(chip, folder === PLACES[id] ? 'bg-(--ui-bg-tertiary) font-medium text-foreground' : 'bg-transparent text-(--ui-text-tertiary) hover:bg-(--ui-bg-tertiary)')}
            key={id}
            onClick={() => setFolder(PLACES[id])}
            type="button"
          >
            {copy.places[id]}
          </button>
        ))}
        <span className="flex-1" />
        {(rooms.length > 0 || room) && (
          <select
            aria-label={copy.tempTitle}
            className="h-7 max-w-52 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-tertiary) px-2 text-xs text-foreground max-sm:h-9"
            onChange={event => setRoom(event.target.value)}
            value={room}
          >
            <option value="">{copy.ordinary}</option>
            {rooms.map(row => (
              <option key={row.id} value={row.id}>{`${copy.tempTitle}: ${row.title || copy.tempUnnamed}`}</option>
            ))}
            {room && !rooms.some(row => row.id === room) && <option value={room}>{copy.tempTitle}</option>}
          </select>
        )}
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-(--ui-text-tertiary)">
          <input checked={hidden} className="accent-primary" onChange={event => setHidden(event.target.checked)} type="checkbox" />
          {copy.hidden}
        </label>
        {canPut && (
          <Button loading={busy === '*'} onClick={() => void upload()} size="sm" variant="ghost">
            <Codicon name="cloud-upload" size="0.9rem" />
            {screen.upload}
          </Button>
        )}
      </div>
      <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto border-b border-(--ui-stroke-tertiary) px-2 py-1.5 text-[0.8125rem]">
        {['/', ...parts].map((name, index, all) => (
          <span className="flex shrink-0 items-center gap-0.5" key={index}>
            {index > 1 && <Codicon className="text-(--ui-text-quaternary)" name="chevron-right" size="0.75rem" />}
            <button
              className={cn(
                'cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-1 hover:bg-(--ui-bg-tertiary)',
                index === all.length - 1 ? 'font-medium text-foreground' : 'text-(--ui-text-tertiary)'
              )}
              onClick={() => setFolder(index === 0 ? '/' : `/${parts.slice(0, index).join('/')}`)}
              type="button"
            >
              {name}
            </button>
          </span>
        ))}
      </nav>
      <ul className="min-h-0 overflow-y-auto p-1.5">
        {entries.length === 0 && (
          <li className="px-2 py-8 text-center text-[0.8125rem] text-(--ui-text-tertiary)">{query.isPending ? '…' : query.isError ? query.error.message : screen.emptyFolder}</li>
        )}
        {entries.map(entry => {
          const path = inside(entry.name)

          return (
            <li className="group flex h-9 items-center gap-2.5 rounded-lg px-2 text-[0.8125rem] hover:bg-(--ui-bg-tertiary) max-sm:h-11" key={entry.name}>
              <Codicon className={cn('shrink-0', entry.dir ? 'text-(--color-primary)' : 'text-(--ui-text-tertiary)')} name={entry.dir ? 'folder' : 'file'} size="1rem" />
              <button
                className="h-full min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-inherit"
                onClick={() => (entry.dir ? setFolder(path) : setOpen(path))}
                type="button"
              >
                {entry.name}
              </button>
              {!entry.dir && (
                <button
                  aria-label={`${screen.saveToPc}: ${entry.name}`}
                  className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-(--ui-bg-card) px-2.5 text-xs font-medium opacity-0 ring-1 ring-(--ui-stroke-tertiary) group-hover:opacity-100 focus-visible:opacity-100 max-sm:opacity-100"
                  disabled={busy === path}
                  onClick={() => void save(path)}
                  type="button"
                >
                  <Codicon className={cn(busy === path && 'animate-spin')} name={busy === path ? 'loading' : 'desktop-download'} size="0.8rem" />
                  {screen.saveToPc}
                </button>
              )}
              <span className="w-32 shrink-0 text-right text-xs text-(--ui-text-tertiary) tabular-nums max-sm:hidden">{when(entry.modified)}</span>
              <span className="w-16 shrink-0 text-right text-xs text-(--ui-text-tertiary) tabular-nums">{entry.dir ? '' : fileSize(entry.size)}</span>
            </li>
          )
        })}
        {(query.data?.more ?? 0) > 0 && <li className="px-2 py-2 text-xs text-(--ui-text-tertiary)">{copy.moreFiles(query.data?.more ?? 0)}</li>}
      </ul>
    </div>
  )
}
