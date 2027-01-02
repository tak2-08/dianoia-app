import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionInfo } from '@/hermes'
import { $pendingPortalProjectForNewChat, type PortalProject } from '@/store/portal-projects'
import { $currentCwd, $currentCwdExplicit, $newChatWorkspaceTarget } from '@/store/session'

vi.mock('@/store/gateway', async original => ({
  ...(await original<object>()),
  requestGatewayForAgent: vi.fn(async () => ({ branch: 'main' }))
}))

import { chooseDraftFolder, chooseDraftProject, recentFolders } from './draft-context'

const owner = { connectionId: null, profile: 'default' }
const project: PortalProject = { backend: true, createdAt: 10, id: 'p_1', name: 'Thesis', path: 'C:/work/thesis' }
const chat = (row: Partial<SessionInfo>) => ({ id: 'x', last_active: 0, started_at: 0, ...row }) as SessionInfo

beforeEach(() => chooseDraftProject(owner, null))

describe('where the next chat works', () => {
  it('files it in the project and runs it in the project folder', () => {
    chooseDraftProject(owner, project)
    expect($pendingPortalProjectForNewChat.get()).toMatchObject({ backend: true, owner, projectId: 'p_1' })
    expect([$newChatWorkspaceTarget.get(), $currentCwd.get(), $currentCwdExplicit.get()]).toEqual([
      'C:/work/thesis',
      'C:/work/thesis',
      true
    ])
  })

  it('leaves no folder behind when the project is taken off or has none', () => {
    chooseDraftProject(owner, project)
    chooseDraftProject(owner, null)
    expect($pendingPortalProjectForNewChat.get()).toBeNull()
    expect([$newChatWorkspaceTarget.get(), $currentCwd.get()]).toEqual([null, ''])
    chooseDraftFolder(owner, 'D:/code')
    chooseDraftProject(owner, { ...project, path: undefined })
    expect([$pendingPortalProjectForNewChat.get()?.projectId, $newChatWorkspaceTarget.get()]).toEqual(['p_1', null])
  })

  it('a plain folder replaces the project', () => {
    chooseDraftProject(owner, project)
    chooseDraftFolder(owner, 'D:/code')
    expect([$pendingPortalProjectForNewChat.get(), $newChatWorkspaceTarget.get()]).toEqual([null, 'D:/code'])
  })
})

it('offers git folders, code chats and projects once each, newest first', () => {
  const rows = [
    chat({ cwd: 'C:/repo/sub', git_repo_root: 'C:/repo', last_active: 50 }),
    chat({ cwd: 'c:\\repo', git_repo_root: 'c:\\repo', last_active: 90 }),
    chat({ cwd: 'C:/scratch', ...({ mode: 'code' } as object), last_active: 70 }),
    chat({ cwd: 'C:/workspace', last_active: 99 })
  ]

  expect(recentFolders(rows, [project]).map(item => item.name)).toEqual(['repo', 'scratch', 'Thesis'])
})
