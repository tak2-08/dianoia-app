/** What the projects page, the message box's project button and the New project window share. */
import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { createProjectFolder } from '@/api/local-manage'
import { syncWorkspaceRoute } from '@/app/routes'
import type { SessionInfo } from '@/hermes'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { $activeConnectionId } from '@/store/connections'
import {
  $portalAgentProjects,
  $portalOptimisticSessionProject,
  $portalProjectBackendSupport,
  $portalProjectSessions,
  type AgentPortalProjects,
  agentPortalProjectsFor,
  armPortalProjectNewChat,
  backendProjectOwnerMapForAgent,
  deletePortalProject,
  ownerSupportsProjectMembership,
  portalOptimisticKey,
  type PortalProject,
  type PortalProjectBackendSessions,
  portalProjectCacheKey,
  resolvePortalProjectForSession
} from '@/store/portal-projects'
import {
  addPortalProjectFolderSynced,
  createPortalProjectSynced,
  moveSessionToPortalProjectSynced,
  scopeForPortalOwner,
  sessionRowMatchesPortalOwner
} from '@/store/portal-projects-sync'
import { $activeGatewayProfile } from '@/store/profile'
import { requestStartHomeSession } from '@/store/projects'
import { $selectedStoredSessionId, $sessions } from '@/store/session'
import { $removedSessionIds, tombstoneRowIds } from '@/store/session-removal'
import { $appMode, type SessionMode } from '@/store/session-mode'

import { startChatWith } from './start-chat'

export const PROJECTS_PATH = '/projects'

export function openProjectPage(id?: string): void {
  const to = id ? `${PROJECTS_PATH}?id=${encodeURIComponent(id)}` : PROJECTS_PATH

  window.location.hash = `#${to}`
  syncWorkspaceRoute(to)
}

/** The agent whose projects are on screen: the same key the sidebar files them under. */
export function useProjectOwner(): AgentSidebarOwner {
  const connectionId = useStore($activeConnectionId)
  const profile = useStore($activeGatewayProfile) || 'default'

  return useMemo(() => ({ connectionId, profile }), [connectionId, profile])
}

/** Backend rows count seconds, rows made in this window milliseconds. */
export const toMillis = (value: null | number | undefined): number => (!value ? 0 : value < 1e12 ? value * 1000 : value)

const chatTime = (row: SessionInfo): number => toMillis(row.last_active || row.started_at)

/** Every chat of one project, newest first: the project's own list plus chats the app already knows belong to it. */
export function collectProjectChats(
  owner: AgentSidebarOwner,
  project: PortalProject,
  input: {
    cache: Readonly<Record<string, PortalProjectBackendSessions>>
    entry: AgentPortalProjects
    optimistic: Readonly<Record<string, null | string | undefined>>
    removed: ReadonlySet<string>
    sessions: readonly SessionInfo[]
    supported: boolean
  }
): SessionInfo[] {
  const { cache, entry, optimistic, removed, sessions, supported } = input
  const listed = cache[portalProjectCacheKey(owner, project.id)]
  const owners = backendProjectOwnerMapForAgent(cache, owner, new Set(entry.projects.map(item => item.id)))
  const rows = new Map<string, SessionInfo>()
  const live = sessions.filter(row => sessionRowMatchesPortalOwner(row, owner))

  const left = (row: SessionInfo) =>
    row.archived ||
    row.hidden ||
    row.is_internal_child ||
    row.provisional ||
    row.source === 'cron' ||
    tombstoneRowIds(row).some(id => removed.has(id))

  // The live row wins: its title and time are newer than the project's stored page.
  for (const row of [...(listed?.sessions ?? []), ...live]) {
    if (left(row)) {
      rows.delete(row.id)

      continue
    }

    const filed = resolvePortalProjectForSession(entry, row, owners, {
      backendSupportsProjectId: supported,
      optimistic: optimistic[portalOptimisticKey(owner, row.id)]
    })

    if (filed === project.id) {
      rows.set(row.id, row)
    } else {
      rows.delete(row.id)
    }
  }

  return [...rows.values()].sort((a, b) => chatTime(b) - chatTime(a))
}

export function useProjectChats(owner: AgentSidebarOwner, project: PortalProject): SessionInfo[] {
  const cache = useStore($portalProjectSessions)
  const all = useStore($portalAgentProjects)
  const optimistic = useStore($portalOptimisticSessionProject)
  const removed = useStore($removedSessionIds)
  const sessions = useStore($sessions)
  const support = useStore($portalProjectBackendSupport)

  return useMemo(
    () =>
      collectProjectChats(owner, project, {
        cache,
        entry: agentPortalProjectsFor(all, owner),
        optimistic,
        removed,
        sessions,
        supported: ownerSupportsProjectMembership(owner, sessions, support)
      }),
    [all, cache, optimistic, owner, project, removed, sessions, support]
  )
}

/** The next chat of `owner` is filed in `project`. */
export function armProjectChat(owner: AgentSidebarOwner, project: Pick<PortalProject, 'backend' | 'id'>): void {
  armPortalProjectNewChat(
    owner,
    project.id,
    $sessions.get().map(row => row.id),
    $selectedStoredSessionId.get(),
    { backend: Boolean(project.backend) }
  )
}

/** Open a new chat in the project (its folder is where the instructions, files and notes are read from) and send
 *  `text` in it; without text the chat is only opened. */
export function startProjectChat(
  owner: AgentSidebarOwner,
  project: PortalProject,
  text = '',
  mode: SessionMode = $appMode.get()
): void {
  $appMode.set(mode)
  armProjectChat(owner, project)

  if (!project.path) {
    requestStartHomeSession()
  }

  startChatWith(text, { path: project.path, opened: !project.path })
}

export const newProjectFolder = async (owner: AgentSidebarOwner, name: string): Promise<string> =>
  (await createProjectFolder(name, scopeForPortalOwner(owner))).path

/** Give a project its folder. A project that only this window knows (made while the agent was offline) is registered
 *  with the agent first, and its chats come along. Null when it did not work (the reason was shown). */
export async function connectProjectFolder(
  owner: AgentSidebarOwner,
  project: PortalProject,
  folder: string
): Promise<null | PortalProject> {
  if (project.backend) {
    return (await addPortalProjectFolderSynced(owner, project, folder)) ? { ...project, path: folder } : null
  }

  const created = await createPortalProjectSynced(owner, project.name, { description: project.description, folder })

  if (!created) {
    return null
  }

  if (!created.project.backend) {
    deletePortalProject(owner, created.project.id)

    return null
  }

  const filed = agentPortalProjectsFor($portalAgentProjects.get(), owner).sessionProject

  for (const [sessionId, projectId] of Object.entries(filed)) {
    if (projectId === project.id) {
      await moveSessionToPortalProjectSynced(owner, sessionId, created.project)
    }
  }

  deletePortalProject(owner, project.id)

  return created.project
}
