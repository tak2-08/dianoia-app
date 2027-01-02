import { useEffect, useRef, useState } from 'react'

import { useProjectsCopy } from '@/app/local-manage/projects-copy'
import { ActionsMenu } from '@/components/ui/actions-menu'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Input } from '@/components/ui/input'
import { hostHas } from '@/lib/host-capabilities'
import { isSubmitEnter } from '@/lib/ime'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { confirm } from '@/store/confirm'
import { notify } from '@/store/notifications'
import {
  $portalAgentProjects,
  agentPortalProjectsFor,
  PORTAL_PROJECT_NAME_MAX,
  type PortalProject
} from '@/store/portal-projects'
import {
  deletePortalProjectSynced,
  renamePortalProjectSynced,
  setPortalProjectArchivedSynced
} from '@/store/portal-projects-sync'
import { revealPath } from '@/store/projects'

interface ProjectMenuProps {
  /** After the project was archived or deleted. */
  onGone?: () => void
  onRename: () => void
  owner: AgentSidebarOwner
  project: PortalProject
}

export function ProjectMenu({ onGone, onRename, owner, project }: ProjectMenuProps) {
  const copy = useProjectsCopy()
  // The rename field takes the focus; the closing menu must not pull it back to its button.
  const renaming = useRef(false)

  const archive = async () => {
    if (!(await setPortalProjectArchivedSynced(owner, project, true))) {
      return
    }

    onGone?.()
    notify({
      action: { label: copy.undo, onClick: () => void setPortalProjectArchivedSynced(owner, project, false) },
      kind: 'info',
      message: copy.archivedToast(project.name)
    })
  }

  const remove = async () => {
    const sure = await confirm({
      cancelLabel: copy.cancel,
      confirmLabel: copy.removeConfirm,
      description: copy.removeLine,
      destructive: true,
      title: copy.removeTitle(project.name)
    })

    if (sure) {
      deletePortalProjectSynced(owner, project)
      onGone?.()
      notify({ kind: 'info', message: copy.removed(project.name) })
    }
  }

  return (
    <ActionsMenu
      align="end"
      ariaLabel={copy.actions(project.name)}
      items={kit => (
        <>
          <kit.Item
            onSelect={() => {
              renaming.current = true
              onRename()
            }}
          >
            <Codicon aria-hidden name="edit" size="0.875rem" />
            {copy.rename}
          </kit.Item>
          {project.path && hostHas('nativeHostFiles') && (
            <kit.Item onSelect={() => void revealPath(project.path ?? null)}>
              <Codicon aria-hidden name="folder-opened" size="0.875rem" />
              {copy.openFolder}
            </kit.Item>
          )}
          {project.backend && (
            <kit.Item onSelect={() => void archive()}>
              <Codicon aria-hidden name="archive" size="0.875rem" />
              {copy.archive}
            </kit.Item>
          )}
          <kit.Separator />
          <kit.Item onSelect={() => void remove()} variant="destructive">
            <Codicon aria-hidden name="trash" size="0.875rem" />
            {copy.remove}
          </kit.Item>
        </>
      )}
      onCloseAutoFocus={event => {
        if (renaming.current) {
          renaming.current = false
          event.preventDefault()
        }
      }}
    >
      <Button aria-label={copy.actions(project.name)} size="icon-compact" variant="ghost">
        <Codicon aria-hidden name="ellipsis" size="1rem" />
      </Button>
    </ActionsMenu>
  )
}

/** The name as a field: Enter or leaving it saves, Escape keeps the old name. */
export function RenameField({
  className,
  onDone,
  owner,
  project
}: {
  className?: string
  onDone: () => void
  owner: AgentSidebarOwner
  project: PortalProject
}) {
  const copy = useProjectsCopy()
  const [value, setValue] = useState(project.name)
  const [error, setError] = useState<null | string>(null)
  const input = useRef<HTMLInputElement>(null)
  const done = useRef(false)

  useEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const problemWith = (name: string): null | string => {
    const taken = agentPortalProjectsFor($portalAgentProjects.get(), owner).projects.some(
      item => item.id !== project.id && item.name.trim().toLowerCase() === name.toLowerCase()
    )

    return name.length > PORTAL_PROJECT_NAME_MAX ? copy.nameTooLong(PORTAL_PROJECT_NAME_MAX) : taken ? copy.nameTaken : null
  }

  const close = () => {
    done.current = true
    onDone()
  }

  const commit = (leaving: boolean) => {
    const name = value.trim()

    if (done.current) {
      return
    }

    if (!name || name === project.name) {
      close()

      return
    }

    const problem = problemWith(name)

    if (!problem) {
      renamePortalProjectSynced(owner, project, name)
      close()
    } else if (leaving) {
      close()
    } else {
      setError(problem)
    }
  }

  return (
    <div className={className}>
      <Input
        aria-invalid={error ? true : undefined}
        aria-label={copy.renameLabel}
        onBlur={() => commit(true)}
        onChange={event => {
          setValue(event.target.value)
          setError(null)
        }}
        onKeyDown={event => {
          if (isSubmitEnter(event)) {
            event.preventDefault()
            commit(false)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}
        ref={input}
        value={value}
      />
      {error && (
        <p className="mt-1 text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
