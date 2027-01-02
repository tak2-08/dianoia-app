/** Where the next chat will work: the project or folder picked in the message box before the first message. */
import type { SessionInfo } from '@/hermes'
import { armProjectChat, toMillis } from '@/app/local-manage/project-actions'
import { pathLeaf } from '@/lib/display-path'
import { isSamePath } from '@/lib/path-compare'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { activeGatewayConnectionId, requestGatewayForAgent } from '@/store/gateway'
import { clearPendingPortalProjectNewChat, type PortalProject } from '@/store/portal-projects'
import { $activeGatewayProfile, $newChatProfile, resolveNewChatOwnerRoute } from '@/store/profile'
import {
  $activeSessionId,
  $newChatWorkspaceTargetGeneration,
  setCurrentBranch,
  setCurrentCwd,
  setCurrentCwdExplicit,
  setCurrentCwdTransient,
  setNewChatWorkspaceTarget
} from '@/store/session'
import { sessionModeOf } from '@/store/session-mode'

export const RECENT_LIMIT = 6

/** The agent the next chat is created for (the same rule as the create itself). */
export function draftOwner(): AgentSidebarOwner {
  const route = resolveNewChatOwnerRoute()

  return {
    connectionId: route?.connectionId ?? activeGatewayConnectionId() ?? null,
    profile: route?.targetProfile || route?.profile || $newChatProfile.get() || $activeGatewayProfile.get() || 'default'
  }
}

/** Set the next chat's folder without starting it; '' leaves it without one. */
function setDraftFolder(owner: AgentSidebarOwner, folder: string): void {
  setCurrentBranch('')

  if (!folder) {
    setCurrentCwdTransient('')
    setCurrentCwdExplicit(false)
    setNewChatWorkspaceTarget(null)

    return
  }

  setCurrentCwd(folder)
  setCurrentCwdExplicit(true)
  const generation = setNewChatWorkspaceTarget(folder)

  void requestGatewayForAgent<{ branch?: string }>(owner.connectionId, owner.profile, 'config.get', {
    cwd: folder,
    key: 'project'
  })
    .then(info => {
      if ($newChatWorkspaceTargetGeneration.get() === generation && !$activeSessionId.get()) {
        setCurrentBranch(info.branch || '')
      }
    })
    .catch(() => undefined)
}

export function chooseDraftProject(owner: AgentSidebarOwner, project: null | PortalProject): void {
  clearPendingPortalProjectNewChat()

  if (project) {
    armProjectChat(owner, project)
  }

  setDraftFolder(owner, project?.path ?? '')
}

export function chooseDraftFolder(owner: AgentSidebarOwner, folder: string): void {
  clearPendingPortalProjectNewChat()
  setDraftFolder(owner, folder)
}

export interface RecentFolder {
  name: string
  path: string
  time: number
}

/** Folders worth offering for code: those of code chats and git folders, and the projects'. Newest first. */
export function recentFolders(sessions: readonly SessionInfo[], projects: readonly PortalProject[]): RecentFolder[] {
  const out: RecentFolder[] = []

  const add = (path: null | string | undefined, time: number, name?: string) => {
    const folder = path?.trim()

    if (!folder) {
      return
    }

    const known = out.find(item => isSamePath(item.path, folder))

    if (known) {
      known.time = Math.max(known.time, time)
      known.name = name ?? known.name
    } else {
      out.push({ name: name ?? pathLeaf(folder), path: folder, time })
    }
  }

  for (const row of sessions) {
    add(row.git_repo_root || (sessionModeOf(row) === 'code' ? row.cwd : null), toMillis(row.last_active || row.started_at))
  }

  for (const project of projects) {
    add(project.path, toMillis(project.createdAt), project.name)
  }

  return out.sort((a, b) => b.time - a.time).slice(0, RECENT_LIMIT)
}
