/** New project: a name, what it is for, and a folder made for the person or one they already have. */
import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'

import { getProjectKit, saveProjectInstructions } from '@/api/local-manage'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Field, FieldHint } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PathText } from '@/components/ui/path-text'
import { Textarea } from '@/components/ui/textarea'
import { isSamePath } from '@/lib/path-compare'
import { cn } from '@/lib/utils'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { notify, notifyError } from '@/store/notifications'
import {
  $portalAgentProjects,
  agentPortalProjectsFor,
  PORTAL_PROJECT_NAME_MAX,
  type PortalProject
} from '@/store/portal-projects'
import { createPortalProjectSynced, scopeForPortalOwner } from '@/store/portal-projects-sync'
import { pickProjectFolder } from '@/store/projects'

import { newProjectFolder, openProjectPage } from './project-actions'
import { useProjectsCopy } from './projects-copy'

const DESCRIPTION_MAX = 160

export interface NewProjectRequest {
  owner: AgentSidebarOwner
  /** A chat that moves into the new project. */
  session?: { id: string; title: string }
  /** Runs instead of opening the project's page. */
  onCreated?: (project: PortalProject) => void
}

export const $newProjectRequest = atom<NewProjectRequest | null>(null)

export const openNewProject = (request: NewProjectRequest): void => $newProjectRequest.set(request)

/** Mounted once with the other windows (project-kit.tsx). */
export function NewProjectHost() {
  const request = useStore($newProjectRequest)

  return request ? <NewProjectDialog onClose={() => $newProjectRequest.set(null)} request={request} /> : null
}

/** The first line of what the person wrote, for the card. */
const describe = (purpose: string): string => {
  const line = purpose.trim().split('\n')[0].trim()

  return line.length > DESCRIPTION_MAX ? `${line.slice(0, DESCRIPTION_MAX - 1).trimEnd()}…` : line
}

export function NewProjectDialog({ onClose, request }: { onClose: () => void; request: NewProjectRequest }) {
  const copy = useProjectsCopy()
  const { owner, session } = request
  const { projects } = agentPortalProjectsFor(useStore($portalAgentProjects), owner)
  const [name, setName] = useState('')
  const [purpose, setPurpose] = useState('')
  const [where, setWhere] = useState<'new' | 'old'>('new')
  const [folder, setFolder] = useState<null | string>(null)
  const [busy, setBusy] = useState(false)
  // A folder made by a try that failed later is used again by the next one.
  const made = useRef<null | { name: string; path: string }>(null)
  const open = useRef(true)
  const nameId = useId()
  const purposeId = useId()

  useEffect(() => {
    open.current = true

    return () => {
      open.current = false
    }
  }, [])

  const trimmed = name.trim()
  const taken = projects.some(project => project.name.trim().toLowerCase() === trimmed.toLowerCase())
  const usedBy = folder ? projects.find(project => project.path && isSamePath(project.path, folder)) : undefined
  const nameError =
    trimmed.length > PORTAL_PROJECT_NAME_MAX ? copy.nameTooLong(PORTAL_PROJECT_NAME_MAX) : trimmed && taken ? copy.nameTaken : null
  const ready = Boolean(trimmed) && !nameError && !busy && (where === 'new' || (Boolean(folder) && !usedBy))

  const pick = async () => {
    const picked = await pickProjectFolder(owner).catch(() => null)

    if (picked && open.current) {
      setFolder(picked)
      setWhere('old')
    }
  }

  const choose = (next: 'new' | 'old') => {
    setWhere(next)

    if (next === 'old' && !folder) {
      void pick()
    }
  }

  const folderForProject = async (): Promise<string> => {
    if (where === 'old' && folder) {
      return folder
    }

    if (made.current?.name !== trimmed) {
      made.current = { name: trimmed, path: await newProjectFolder(owner, trimmed) }
    }

    return made.current.path
  }

  const savePurpose = async (path: string) => {
    const scope = scopeForPortalOwner(owner)
    const existing = (await getProjectKit(path, scope)).instructions.content.trim()
    await saveProjectInstructions(path, [purpose.trim(), existing].filter(Boolean).join('\n\n'), scope)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()

    if (!ready) {
      return
    }

    setBusy(true)

    try {
      const path = await folderForProject()

      const created = await createPortalProjectSynced(owner, trimmed, {
        description: describe(purpose),
        folder: path,
        moveSessionId: session?.id
      })

      if (!created) {
        return
      }

      if (purpose.trim() && created.project.backend) {
        await savePurpose(created.project.path ?? path).catch(error => notifyError(error, copy.purposeFailed))
      }

      onClose()

      if (session && !created.moveRefused) {
        notify({
          action: { label: copy.open, onClick: () => openProjectPage(created.project.id) },
          kind: 'success',
          message: copy.movedInto(created.project.name)
        })
      } else if (request.onCreated) {
        request.onCreated(created.project)
      } else {
        openProjectPage(created.project.id)
      }
    } catch (error) {
      notifyError(error, copy.createFailed)
    } finally {
      if (open.current) {
        setBusy(false)
      }
    }
  }

  return (
    <Dialog onOpenChange={next => !next && !busy && onClose()} open>
      <DialogContent className="sm:max-w-md" data-slot="new-project-dialog">
        <form className="grid gap-4" noValidate onSubmit={event => void submit(event)}>
          <DialogHeader>
            <DialogTitle>{copy.createTitle}</DialogTitle>
            <DialogDescription className={session ? undefined : 'sr-only'}>
              {session ? copy.createMove(session.title || copy.untitled) : copy.emptyLine}
            </DialogDescription>
          </DialogHeader>
          <Field htmlFor={nameId} label={copy.nameLabel}>
            <Input
              aria-describedby={nameError ? `${nameId}-error` : undefined}
              aria-invalid={nameError ? true : undefined}
              autoFocus
              id={nameId}
              onChange={event => setName(event.target.value)}
              placeholder={copy.namePlaceholder}
              value={name}
            />
            {nameError && (
              <div id={`${nameId}-error`} role="alert">
                <FieldHint error>{nameError}</FieldHint>
              </div>
            )}
          </Field>
          <Field htmlFor={purposeId} label={copy.purposeLabel} optional optionalLabel={copy.optional}>
            <Textarea
              aria-describedby={`${purposeId}-hint`}
              className="min-h-20"
              id={purposeId}
              onChange={event => setPurpose(event.target.value)}
              placeholder={copy.purposePlaceholder}
              value={purpose}
            />
            <div id={`${purposeId}-hint`}>
              <FieldHint>{copy.purposeHint}</FieldHint>
            </div>
          </Field>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-foreground">{copy.folderLabel}</legend>
            <FolderChoice
              checked={where === 'new'}
              hint={copy.folderNewHint}
              label={copy.folderNew}
              onSelect={() => choose('new')}
            />
            <FolderChoice
              checked={where === 'old'}
              hint={where === 'old' && folder ? <PathText className="block truncate" path={folder} /> : copy.folderOldHint}
              label={copy.folderOld}
              onSelect={() => choose('old')}
              trailing={
                where === 'old' ? (
                  <Button onClick={() => void pick()} size="sm" type="button" variant="ghost">
                    {folder ? copy.folderChange : copy.pickFolder}
                  </Button>
                ) : null
              }
            />
            {where === 'old' && usedBy && (
              <div role="alert">
                <FieldHint error>{copy.folderUsed(usedBy.name)}</FieldHint>
              </div>
            )}
          </fieldset>
          <DialogFooter>
            <Button disabled={busy} onClick={onClose} type="button" variant="outline">
              {copy.cancel}
            </Button>
            <Button disabled={!ready} type="submit">
              {busy ? copy.creating : copy.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function FolderChoice({
  checked,
  hint,
  label,
  onSelect,
  trailing
}: {
  checked: boolean
  hint: React.ReactNode
  label: string
  onSelect: () => void
  trailing?: React.ReactNode
}) {
  return (
    <div
      className={cn(
        'flex items-center gap-1 rounded-lg border pe-2 has-focus-visible:ring-2 has-focus-visible:ring-ring/50',
        checked ? 'border-(--ui-stroke-secondary) bg-(--ui-bg-tertiary)' : 'border-(--ui-stroke-tertiary)'
      )}
    >
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-3 py-2">
        <input checked={checked} className="sr-only" name="project-folder" onChange={onSelect} type="radio" />
        <Codicon
          aria-hidden
          className={checked ? 'text-foreground' : 'text-(--ui-text-tertiary)'}
          name={checked ? 'circle-filled' : 'circle-large'}
          size="0.875rem"
        />
        <span className="grid min-w-0 flex-1">
          <span className="text-sm">{label}</span>
          <span className="min-w-0 text-xs text-(--ui-text-tertiary)">{hint}</span>
        </span>
      </label>
      {trailing}
    </div>
  )
}
