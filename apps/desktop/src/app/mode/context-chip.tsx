/** The message box's "where": the project a new chat belongs to, or the folder for code. In an open chat it leads there. */
import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { useSessionView } from '@/app/chat/session-view'
import { openNewProject } from '@/app/local-manage/new-project-dialog'
import { openProjectPage, toMillis } from '@/app/local-manage/project-actions'
import { useProjectsCopy } from '@/app/local-manage/projects-copy'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { pathLeaf } from '@/lib/display-path'
import { hostHas } from '@/lib/host-capabilities'
import { isSamePath } from '@/lib/path-compare'
import { resolveFreshDraftCwd } from '@/store/fresh-draft-cwd'
import {
  $pendingPortalProjectForNewChat,
  $portalAgentProjects,
  $portalOptimisticSessionProject,
  $portalProjectBackendSupport,
  $portalProjectSessions,
  agentPortalProjectsFor,
  ownerSupportsProjectMembership,
  portalOptimisticKey,
  type PortalProject,
  portalProjectCacheKey,
  resolvePortalProjectForSession
} from '@/store/portal-projects'
import { matchActiveFolderPortalProject } from '@/store/portal-project-folder-match'
import { $activeGatewayProfile, $newChatProfile, $newChatRoute } from '@/store/profile'
import { $projectScope } from '@/store/project-scope'
import { pickProjectFolder, revealPath } from '@/store/projects'
import { $currentCwd, $newChatWorkspaceTarget, $sessions, sessionMatchesStoredId } from '@/store/session'
import { $appMode, $knownSessionModes, modesEnabled, sessionModeOf } from '@/store/session-mode'

import { chooseDraftFolder, chooseDraftProject, draftOwner, RECENT_LIMIT, recentFolders } from './draft-context'

const CHIP = 'max-w-44 min-w-0 shrink rounded-full font-normal text-(--ui-text-secondary)'

export function ComposerContextChip() {
  const view = useSessionView()
  const storedId = useStore(view.$storedId)
  const runtimeId = useStore(view.$runtimeId)

  if (!modesEnabled()) {
    return null
  }

  return storedId || runtimeId ? <ChatContext storedId={storedId} /> : view.kind === 'primary' ? <DraftContext /> : null
}

/** Projects, last used first. */
function useRecentProjects(projects: readonly PortalProject[], owner: ReturnType<typeof draftOwner>): PortalProject[] {
  const cache = useStore($portalProjectSessions)

  return useMemo(() => {
    const used = (project: PortalProject) =>
      Math.max(
        toMillis(project.createdAt),
        ...(cache[portalProjectCacheKey(owner, project.id)]?.sessions ?? []).map(row => toMillis(row.last_active))
      )

    return projects.filter(project => !project.archived).sort((a, b) => used(b) - used(a))
  }, [cache, owner, projects])
}

function DraftContext() {
  const copy = useProjectsCopy()
  const code = useStore($appMode) === 'code'
  const route = useStore($newChatRoute)
  const draftProfile = useStore($newChatProfile)
  const activeProfile = useStore($activeGatewayProfile)
  const target = useStore($newChatWorkspaceTarget)
  const cwd = useStore($currentCwd)
  const scope = useStore($projectScope)
  const sessions = useStore($sessions)
  const pending = useStore($pendingPortalProjectForNewChat)
  const all = useStore($portalAgentProjects)
  // The stores above are what the owner is read from.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const owner = useMemo(() => draftOwner(), [route, draftProfile, activeProfile])
  const { projects } = agentPortalProjectsFor(all, owner)
  const recent = useRecentProjects(projects, owner)
  const folder = resolveFreshDraftCwd(target, cwd, scope, draftProfile || activeProfile)
  const projectId = pending?.projectId ?? matchActiveFolderPortalProject(projects, [folder])
  const project = projects.find(item => item.id === projectId)
  const chosen = code ? Boolean(folder) : Boolean(project || folder)
  const label = code ? pathLeaf(folder) || copy.chipFolder : project?.name || pathLeaf(folder) || copy.chipProject

  const pick = async () => {
    const picked = await pickProjectFolder(owner).catch(() => null)

    if (picked) {
      chooseDraftFolder(owner, picked)
    }
  }

  const check = <Codicon aria-hidden className="ms-auto" name="check" size="0.875rem" />

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={`${code ? copy.chipSelectFolder : copy.chipSelect}: ${chosen ? label : copy.chipNone}`}
          className={CHIP}
          data-slot="composer-context-chip"
          type="button"
          variant="ghost"
        >
          <Codicon aria-hidden name="folder" size="0.875rem" />
          <span className="context-chip-label truncate">{label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64" side="top" sideOffset={8}>
        {code ? (
          <FolderItems
            current={folder}
            folders={recentFolders(sessions, projects.filter(item => !item.archived))}
            heading={copy.chipFolders}
            mark={check}
            onPick={path => chooseDraftFolder(owner, path)}
          />
        ) : (
          recent.length > 0 && (
            <>
              <DropdownMenuLabel>{copy.chipProjects}</DropdownMenuLabel>
              {recent.slice(0, RECENT_LIMIT).map(item => (
                <DropdownMenuItem key={item.id} onSelect={() => chooseDraftProject(owner, item)}>
                  <span className="truncate">{item.name}</span>
                  {item.id === projectId && check}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          )
        )}
        <DropdownMenuItem onSelect={() => chooseDraftProject(owner, null)}>
          {copy.chipNone}
          {!chosen && check}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {code && (
          <DropdownMenuItem onSelect={() => void pick()}>
            <Codicon aria-hidden name="folder-opened" size="0.875rem" />
            {copy.chipPick}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onSelect={() => openNewProject({ onCreated: created => chooseDraftProject(owner, created), owner })}
        >
          <Codicon aria-hidden name="add" size="0.875rem" />
          {copy.newProjectMenu}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function FolderItems({
  current,
  folders,
  heading,
  mark,
  onPick
}: {
  current: string
  folders: ReturnType<typeof recentFolders>
  heading: string
  mark: React.ReactNode
  onPick: (path: string) => void
}) {
  if (folders.length === 0) {
    return null
  }

  return (
    <>
      <DropdownMenuLabel>{heading}</DropdownMenuLabel>
      {folders.map(item => (
        <DropdownMenuItem key={item.path} onSelect={() => onPick(item.path)}>
          <span className="grid min-w-0 flex-1">
            <span className="truncate">{item.name}</span>
            <span className="truncate text-[0.6875rem] text-(--ui-text-tertiary)">{item.path}</span>
          </span>
          {Boolean(current) && isSamePath(current, item.path) && mark}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
    </>
  )
}

/** An open chat keeps its place; the button opens it. */
function ChatContext({ storedId }: { storedId: null | string }) {
  const copy = useProjectsCopy()
  const view = useSessionView()
  const cwd = useStore(view.$cwd)
  const activeProfile = useStore($activeGatewayProfile)
  const row = useStore($sessions).find(item => storedId !== null && sessionMatchesStoredId(item, storedId))
  const known = useStore($knownSessionModes)
  const all = useStore($portalAgentProjects)
  const support = useStore($portalProjectBackendSupport)
  const optimistic = useStore($portalOptimisticSessionProject)
  const owner = { connectionId: row?.connection_id ?? draftOwner().connectionId, profile: row?.profile || activeProfile || 'default' }
  const entry = agentPortalProjectsFor(all, owner)
  const folder = (cwd || row?.cwd || '').trim()

  if (sessionModeOf(row ?? { id: storedId }, known) === 'code') {
    if (!folder) {
      return null
    }

    const name = (
      <>
        <Codicon aria-hidden name="folder" size="0.875rem" />
        <span className="truncate">{pathLeaf(folder)}</span>
      </>
    )

    return hostHas('nativeHostFiles') ? (
      <Tip label={folder}>
        <Button aria-label={copy.chipFolderTip(folder)} className={CHIP} onClick={() => void revealPath(folder)} type="button" variant="ghost">
          {name}
        </Button>
      </Tip>
    ) : (
      <span className="flex max-w-44 min-w-0 items-center gap-1.5 px-3 text-xs text-(--ui-text-secondary)">{name}</span>
    )
  }

  const projectId = resolvePortalProjectForSession(entry, row ?? { cwd: folder, id: storedId ?? '' }, undefined, {
    backendSupportsProjectId: ownerSupportsProjectMembership(owner, row ? [row] : undefined, support),
    optimistic: storedId ? optimistic[portalOptimisticKey(owner, storedId)] : undefined
  })
  const project = entry.projects.find(item => item.id === projectId)

  return project ? (
    <Button
      aria-label={copy.chipProjectTip(project.name)}
      className={CHIP}
      onClick={() => openProjectPage(project.id)}
      type="button"
      variant="ghost"
    >
      <Codicon aria-hidden name="folder" size="0.875rem" />
      <span className="truncate">{project.name}</span>
    </Button>
  ) : null
}
