import { useStore } from '@nanostores/react'
import { type FormEvent, useEffect, useId, useState } from 'react'
import { useNavigate } from 'react-router'

import { SessionActionsMenu } from '@/app/chat/sidebar/session-actions-menu'
import {
  connectProjectFolder,
  newProjectFolder,
  openProjectPage,
  startProjectChat,
  toMillis,
  useProjectChats
} from '@/app/local-manage/project-actions'
import { ProjectKitPanels } from '@/app/local-manage/project-kit'
import { useProjectsCopy } from '@/app/local-manage/projects-copy'
import { openSession } from '@/app/open-session'
import { PageBreadcrumb } from '@/app/redesign/page-breadcrumb'
import { PageHeader } from '@/app/redesign/page-header'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { EmptyState } from '@/components/ui/empty-state'
import { GlyphSpinner } from '@/components/ui/glyph-spinner'
import { PathText } from '@/components/ui/path-text'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { SessionInfo } from '@/hermes'
import { useI18n } from '@/i18n'
import { hostHas } from '@/lib/host-capabilities'
import { ArrowUp } from '@/lib/icons'
import { isSubmitEnter } from '@/lib/ime'
import { relativeTime } from '@/lib/time'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { $pinnedSessionIds, pinSession, unpinSession } from '@/store/layout'
import { notify, notifyError } from '@/store/notifications'
import { $portalProjectSessions, type PortalProject, portalProjectCacheKey } from '@/store/portal-projects'
import {
  fetchPortalProjectSessions,
  loadMorePortalProjectSessions,
  moveSessionToPortalProjectSynced,
  setPortalProjectArchivedSynced
} from '@/store/portal-projects-sync'
import { pickProjectFolder, revealPath } from '@/store/projects'
import { $gatewayState, sessionOwnerRouteFromRow, sessionPinId } from '@/store/session'
import { $sessionDotStateById, hasLiveTurn } from '@/store/session-dot-state'
import { $appMode, $knownSessionModes, SESSION_MODES, type SessionMode, sessionModeOf } from '@/store/session-mode'
import { sessionTileDelegate } from '@/store/session-states'

import { ProjectMenu, RenameField } from './parts'

export function ProjectDetail({ owner, project }: { owner: AgentSidebarOwner; project: PortalProject | undefined }) {
  const copy = useProjectsCopy()
  const [renaming, setRenaming] = useState(false)
  const breadcrumb = (name: string) => (
    <PageBreadcrumb items={[{ label: copy.back, onClick: () => openProjectPage() }, { label: name }]} label={copy.title} />
  )

  if (!project) {
    return (
      <div className="project-detail">
        <PageHeader breadcrumb={breadcrumb(copy.missingTitle)} title={copy.title} />
        <EmptyState
          action={<Button onClick={() => openProjectPage()}>{copy.missingBack}</Button>}
          description={copy.missingLine}
          title={copy.missingTitle}
        />
      </div>
    )
  }

  const folder = project.path

  return (
    <div className="project-detail">
      <PageHeader
        actions={<ProjectMenu onGone={() => openProjectPage()} onRename={() => setRenaming(true)} owner={owner} project={project} />}
        breadcrumb={breadcrumb(project.name)}
        description={
          folder ? (
            hostHas('nativeHostFiles') ? (
              <Button
                aria-label={`${copy.openFolder}: ${folder}`}
                className="max-w-full min-w-0 justify-start"
                onClick={() => void revealPath(folder)}
                size="inline"
                variant="text"
              >
                <Codicon aria-hidden name="folder-opened" size="0.875rem" />
                <PathText className="truncate" path={folder} />
              </Button>
            ) : (
              <PathText className="block truncate" path={folder} />
            )
          ) : undefined
        }
        title={
          renaming ? (
            <RenameField className="max-w-96" onDone={() => setRenaming(false)} owner={owner} project={project} />
          ) : (
            project.name
          )
        }
      />
      {project.archived && (
        <div className="mb-6 flex items-center gap-3 rounded-xl bg-(--ui-bg-card) px-4 py-2.5" role="status">
          <p className="min-w-0 flex-1 text-sm text-(--ui-text-secondary)">{copy.archivedLine}</p>
          <Button onClick={() => void setPortalProjectArchivedSynced(owner, project, false)} size="sm" variant="outline">
            {copy.restore}
          </Button>
        </div>
      )}
      <div className="project-columns">
        <div className="grid min-w-0 gap-6">
          {!project.archived && <ProjectAsk owner={owner} project={project} />}
          <ProjectChatList owner={owner} project={project} />
        </div>
        <div className="grid min-w-0 gap-3">
          {folder && project.backend ? (
            <ProjectKitPanels onAnalyze={prompt => startProjectChat(owner, project, prompt, 'work')} path={folder} />
          ) : (
            <ProjectNeedsFolder owner={owner} project={project} />
          )}
        </div>
      </div>
    </div>
  )
}

/** The message that starts a new chat in the project. */
function ProjectAsk({ owner, project }: { owner: AgentSidebarOwner; project: PortalProject }) {
  const copy = useProjectsCopy()
  const [text, setText] = useState('')
  const [mode, setMode] = useState<SessionMode>(useStore($appMode))
  const fieldId = useId()
  const ready = text.trim().length > 0

  const send = (event?: FormEvent) => {
    event?.preventDefault()

    if (ready) {
      startProjectChat(owner, project, text.trim(), mode)
    }
  }

  return (
    <form
      className="grid gap-2 rounded-2xl border border-(--ui-stroke-tertiary) bg-(--ui-bg-card) p-3 focus-within:border-(--ui-stroke-secondary)"
      onSubmit={send}
    >
      <label className="sr-only" htmlFor={fieldId}>
        {copy.ask(project.name)}
      </label>
      <textarea
        autoFocus
        className="field-sizing-content max-h-60 min-h-14 w-full resize-none bg-transparent px-1.5 pt-1 text-sm leading-relaxed text-foreground outline-none placeholder:text-(--ui-text-tertiary)"
        data-field="bare"
        id={fieldId}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (isSubmitEnter(event) && !event.shiftKey) {
            send(event)
          }
        }}
        placeholder={copy.ask(project.name)}
        value={text}
      />
      <div className="flex items-center justify-between gap-2">
        <div aria-label={copy.modeLabel} role="group">
          <SegmentedControl<SessionMode>
            onChange={setMode}
            options={SESSION_MODES.map(id => ({ id, label: copy.modes[id] }))}
            value={mode}
          />
        </div>
        <Button aria-label={copy.send} className="rounded-full" disabled={!ready} size="icon-sm" type="submit">
          <ArrowUp aria-hidden />
        </Button>
      </div>
    </form>
  )
}

function ProjectChatList({ owner, project }: { owner: AgentSidebarOwner; project: PortalProject }) {
  const copy = useProjectsCopy()
  const rows = useProjectChats(owner, project)
  const connected = useStore($gatewayState) === 'open'
  const listed = useStore($portalProjectSessions)[portalProjectCacheKey(owner, project.id)]
  const loading = Boolean(project.backend) && connected && !listed?.failed && !listed?.sessions

  useEffect(() => {
    if (project.backend && connected) {
      void fetchPortalProjectSessions(owner, project.id, { force: true })
    }
  }, [connected, owner, project.backend, project.id])

  return (
    <section aria-label={copy.chatList} className="grid min-w-0 gap-1">
      <h2 className="px-1 text-sm font-medium">{copy.chatList}</h2>
      {rows.length > 0 ? (
        <ul className="-mx-1 grid">
          {rows.map(row => (
            <ProjectChatRow key={row.id} owner={owner} row={row} />
          ))}
        </ul>
      ) : listed?.failed ? (
        <div className="flex items-center gap-2 px-1" role="alert">
          <p className="text-sm text-(--ui-text-tertiary)">{copy.chatsFailed}</p>
          <Button onClick={() => void fetchPortalProjectSessions(owner, project.id, { force: true })} size="sm" variant="ghost">
            {copy.retry}
          </Button>
        </div>
      ) : (
        <p className="px-1 py-1 text-sm text-(--ui-text-tertiary)" role="status">
          {loading ? copy.loading : copy.chatsEmpty}
        </p>
      )}
      {listed?.hasMore && (
        <Button
          className="justify-self-start"
          disabled={listed.loadingMore}
          onClick={() => void loadMorePortalProjectSessions(owner, project.id)}
          size="sm"
          variant="ghost"
        >
          {listed.loadingMore ? copy.loading : copy.older}
        </Button>
      )}
    </section>
  )
}

function ProjectChatRow({ owner, row }: { owner: AgentSidebarOwner; row: SessionInfo }) {
  const copy = useProjectsCopy()
  const { locale } = useI18n()
  const navigate = useNavigate()
  const state = useStore($sessionDotStateById)[row.id]
  const known = useStore($knownSessionModes)
  const pinId = sessionPinId(row)
  const pinned = useStore($pinnedSessionIds).includes(pinId)
  const title = row.title?.trim() || row.preview?.trim() || copy.untitled
  const live = state ? hasLiveTurn(state) : false
  const ownerRoute = sessionOwnerRouteFromRow(row)

  const takeOut = async () => {
    if (await moveSessionToPortalProjectSynced(owner, row.id, null, { detach: true })) {
      notify({ kind: 'info', message: copy.takenOut })
    }
  }

  return (
    <li className="group flex items-center gap-1 rounded-lg pe-1 hover:bg-(--chrome-action-hover)">
      <button
        className="flex min-h-10 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-start outline-hidden focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={() => openSession(row.id, navigate, 'in-place', { ownerRoute, workspaceMode: 'sessions' })}
        type="button"
      >
        <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
        {live && state !== 'needs-input' && <GlyphSpinner ariaLabel={copy.running} spinner="braille" />}
        {state === 'needs-input' && <span className="shrink-0 text-xs text-foreground">{copy.needsYou}</span>}
        <span className="w-8 shrink-0 text-xs text-(--ui-text-tertiary)">{copy.modes[sessionModeOf(row, known)]}</span>
        <time className="w-16 shrink-0 text-end text-xs text-(--ui-text-tertiary)">
          {relativeTime(toMillis(row.last_active || row.started_at), Date.now(), String(locale))}
        </time>
      </button>
      <SessionActionsMenu
        extraItems={kit => (
          <kit.Item onSelect={() => void takeOut()}>
            <Codicon aria-hidden name="close" size="0.875rem" />
            {copy.takeOut}
          </kit.Item>
        )}
        onArchive={() => void sessionTileDelegate()?.archiveSession(row.id)}
        onBranch={() => void sessionTileDelegate()?.branchSession(row.id)}
        onDelete={() => void sessionTileDelegate()?.deleteSession(row.id)}
        onPin={() => (pinned ? unpinSession(pinId) : pinSession(pinId))}
        ownerRoute={ownerRoute}
        pinned={pinned}
        profile={row.profile}
        sessionId={row.id}
        title={title}
      >
        <Button
          aria-label={copy.chatActions(title)}
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
          size="icon-compact"
          variant="ghost"
        >
          <Codicon aria-hidden name="ellipsis" size="1rem" />
        </Button>
      </SessionActionsMenu>
    </li>
  )
}

/** A project without a folder, or one the agent does not know yet: what is missing, and the way to fix it here. */
function ProjectNeedsFolder({ owner, project }: { owner: AgentSidebarOwner; project: PortalProject }) {
  const copy = useProjectsCopy()
  const [busy, setBusy] = useState(false)
  const unknown = !project.backend

  const connect = async (folderOf: () => Promise<null | string>) => {
    setBusy(true)

    try {
      const folder = await folderOf()
      const connected = folder ? await connectProjectFolder(owner, project, folder) : null

      // A project made known to the agent gets a new id.
      if (connected && connected.id !== project.id) {
        openProjectPage(connected.id)
      }
    } catch (error) {
      notifyError(error, copy.createFailed)
    } finally {
      setBusy(false)
    }
  }

  const keep = project.path

  return (
    <section aria-label={copy.folderLabel} className="grid gap-3 rounded-xl bg-(--ui-bg-card) p-4">
      <div className="grid gap-1">
        <h2 className="text-sm font-medium">{unknown ? copy.folderUnknownTitle : copy.folderMissingTitle}</h2>
        <p className="text-sm text-(--ui-text-tertiary)">{unknown ? copy.folderUnknownLine : copy.folderMissingLine}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {keep ? (
          <Button disabled={busy} onClick={() => void connect(async () => keep)} size="sm">
            {copy.connect}
          </Button>
        ) : (
          <>
            <Button disabled={busy} onClick={() => void connect(() => newProjectFolder(owner, project.name))} size="sm">
              {copy.makeFolder}
            </Button>
            <Button disabled={busy} onClick={() => void connect(() => pickProjectFolder(owner))} size="sm" variant="outline">
              {copy.pickFolder}
            </Button>
          </>
        )}
      </div>
    </section>
  )
}
