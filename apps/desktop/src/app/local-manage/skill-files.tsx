/** A skill's folder: its structure, each file's text, editing, and deleting. */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import type { ProfileScope } from '@/api/client'
import { profileScopeKey } from '@/api/client'
import { deleteSkill, deleteSkillFile, getSkillFile, getSkillTree, saveSkillFile } from '@/api/local-manage'
import { CodeEditor } from '@/components/chat/code-editor'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { notify, notifyError } from '@/store/notifications'

import { useLocalCopy } from './copy'

const sizeText = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`)

interface SkillFilesProps {
  name: string
  editable: boolean
  profile?: ProfileScope
}

export function SkillFiles({ name, editable, profile }: SkillFilesProps) {
  const copy = useLocalCopy()
  const [open, setOpen] = useState(false)

  return (
    <section className="grid gap-2">
      <Button aria-expanded={open} className="justify-self-start" onClick={() => setOpen(!open)} size="xs" variant="outline">
        {open ? copy.hideFiles : copy.openFiles}
      </Button>
      {open && <SkillBrowser editable={editable} name={name} profile={profile} />}
    </section>
  )
}

function SkillBrowser({ name, editable, profile }: SkillFilesProps) {
  const copy = useLocalCopy()
  const queryClient = useQueryClient()
  const scope = profileScopeKey(profile)
  const treeKey = ['skill-tree', name, scope]
  const tree = useQuery({ queryKey: treeKey, queryFn: () => getSkillTree(name, profile) })
  const [selected, setSelected] = useState('SKILL.md')
  const [draft, setDraft] = useState<null | string>(null)
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [newPath, setNewPath] = useState<null | string>(null)
  const fileKey = ['skill-file', name, selected, scope]
  const file = useQuery({ queryKey: fileKey, queryFn: () => getSkillFile(name, selected, profile), retry: false })

  const select = (path: string) => {
    setSelected(path)
    setDraft(null)
  }

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: treeKey })
    void queryClient.invalidateQueries({ queryKey: fileKey })
    void queryClient.invalidateQueries({ queryKey: ['skill-content', name, scope] })
  }

  const save = async (path: string, content: string) => {
    setBusy(true)

    try {
      await saveSkillFile(name, path, content, profile)
      notify({ kind: 'success', title: copy.saved, message: path })
      setDraft(null)
      setNewPath(null)
      setSelected(path)
      refresh()
    } catch (err) {
      notifyError(err, path)
    } finally {
      setBusy(false)
    }
  }

  if (!tree.data) {
    return <p className="text-xs text-(--ui-text-tertiary)">{tree.error ? String(tree.error) : copy.loading}</p>
  }

  return (
    <div className="grid gap-3 rounded-xl bg-(--ui-bg-card) p-3">
      <ul className="max-h-48 overflow-auto text-[0.8125rem] leading-relaxed">
        {tree.data.entries.map(entry => {
          const depth = entry.path.split('/').length - 1
          const label = entry.path.split('/').at(-1)

          return (
            <li key={entry.path} style={{ paddingLeft: `${depth * 0.9}rem` }}>
              {entry.dir ? (
                <span className="inline-flex items-center gap-1 py-0.5 text-(--ui-text-tertiary)">
                  <Codicon name="folder" size="0.85rem" />
                  {label}
                </span>
              ) : (
                <button
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-3 rounded-md border-0 bg-transparent px-1.5 py-1 text-left max-sm:min-h-10 text-(--ui-text-secondary) hover:text-foreground',
                    selected === entry.path && 'bg-(--ui-bg-tertiary) text-foreground'
                  )}
                  onClick={() => select(entry.path)}
                  type="button"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                    <Codicon name="file" size="0.85rem" />
                    {label}
                  </span>
                  <span className="shrink-0 text-xs text-(--ui-text-tertiary)">{sizeText(entry.size)}</span>
                </button>
              )}
            </li>
          )
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-2 border-t border-(--ui-stroke-tertiary) pt-2">
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{selected}</span>
        {editable && draft === null && file.data?.content != null && (
          <Button onClick={() => setDraft(file.data?.content ?? '')} size="xs" variant="text">
            {copy.edit}
          </Button>
        )}
        {draft !== null && (
          <>
            <Button disabled={busy} onClick={() => void save(selected, draft)} size="xs">
              {busy ? copy.saving : copy.save}
            </Button>
            <Button disabled={busy} onClick={() => setDraft(null)} size="xs" variant="text">
              {copy.cancel}
            </Button>
          </>
        )}
        {editable && selected !== 'SKILL.md' && (
          <Button className="text-destructive" onClick={() => setDeleting(true)} size="xs" variant="text">
            {copy.deleteFile}
          </Button>
        )}
      </div>

      {draft !== null ? (
        <div className="h-72 overflow-hidden">
          <CodeEditor
            className="h-full"
            filePath={selected}
            framed
            initialValue={file.data?.content ?? ''}
            key={selected}
            onCancel={() => setDraft(null)}
            onChange={setDraft}
            onSave={() => void save(selected, draft)}
          />
        </div>
      ) : file.data ? (
        file.data.content === null ? (
          <p className="text-xs text-(--ui-text-tertiary)">{copy.binary}</p>
        ) : (
          <pre
            className="max-h-72 overflow-auto rounded-lg bg-(--ui-bg-tertiary) p-3 font-mono text-xs leading-relaxed wrap-break-word whitespace-pre-wrap text-(--ui-text-secondary)"
            data-selectable-text="true"
          >
            {file.data.content || copy.empty}
          </pre>
        )
      ) : (
        <p className="text-xs text-(--ui-text-tertiary)">{file.error ? String(file.error) : copy.loading}</p>
      )}

      {editable &&
        (newPath === null ? (
          <Button className="justify-self-start" onClick={() => setNewPath('')} size="xs" variant="text">
            + {copy.newFile}
          </Button>
        ) : (
          <form
            className="flex items-center gap-2"
            onSubmit={event => {
              event.preventDefault()
              const path = newPath.trim().replaceAll('\\', '/')

              if (path && !tree.data.entries.some(entry => entry.path === path)) {
                void save(path, '')
              }
            }}
          >
            <Input
              autoFocus
              onChange={event => setNewPath(event.currentTarget.value)}
              placeholder={copy.newFilePlaceholder}
              size="sm"
              value={newPath}
            />
            <Button disabled={busy || !newPath.trim()} size="xs" type="submit">
              {copy.save}
            </Button>
            <Button onClick={() => setNewPath(null)} size="xs" type="button" variant="text">
              {copy.cancel}
            </Button>
          </form>
        ))}

      <ConfirmDialog
        confirmLabel={copy.deleteFile}
        destructive
        dismissOnConfirm
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          await deleteSkillFile(name, selected, profile)
          select('SKILL.md')
          refresh()
        }}
        open={deleting}
        title={copy.deleteFileConfirm(selected)}
      />
    </div>
  )
}

/** Delete for skills that live in this profile's folder; hub installs are removed from the market. */
export function DeleteSkillButton({
  name,
  profile,
  onDeleted
}: {
  name: string
  profile?: ProfileScope
  onDeleted: () => void
}) {
  const copy = useLocalCopy()
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button className="text-destructive hover:text-destructive" onClick={() => setOpen(true)} size="xs" variant="text">
        {copy.deleteSkill}
      </Button>
      <ConfirmDialog
        confirmLabel={copy.deleteSkill}
        destructive
        dismissOnConfirm
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          await deleteSkill(name, profile)
          onDeleted()
        }}
        open={open}
        title={copy.deleteSkillConfirm(name)}
      />
    </>
  )
}
