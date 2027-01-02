import { expect, it, vi } from 'vitest'

import type { SessionInfo } from '@/hermes'
import { type AgentPortalProjects, type PortalProject, portalProjectCacheKey } from '@/store/portal-projects'

vi.mock('@/app/routes', () => ({ syncWorkspaceRoute: vi.fn() }))

import { collectProjectChats } from './project-actions'

const owner = { connectionId: null, profile: 'default' }
const project: PortalProject = { backend: true, createdAt: 1, id: 'p_1', name: 'Thesis', path: 'C:/work/thesis' }
const entry: AgentPortalProjects = {
  projects: [project, { backend: true, createdAt: 1, id: 'p_2', name: 'Other', path: 'C:/work/other' }],
  sessionProject: {}
}
const chat = (id: string, last_active: number, more: Partial<SessionInfo> = {}) =>
  ({ id, last_active, profile: 'default', project_id: null, started_at: 0, title: id, ...more }) as SessionInfo

const collect = (listed: SessionInfo[], sessions: SessionInfo[], more: object = {}) =>
  collectProjectChats(owner, project, {
    cache: {
      [portalProjectCacheKey(owner, project.id)]: {
        failed: false,
        loading: false,
        sessionCount: listed.length,
        sessionIds: listed.map(row => row.id),
        sessions: listed
      }
    },
    entry,
    optimistic: {},
    removed: new Set(),
    sessions,
    supported: true,
    ...more
  }).map(row => `${row.id}:${row.title}`)

it('joins the project page with what the app knows, newest first, the live row winning', () => {
  const listed = [chat('a', 5, { project_id: 'p_1', title: 'old' }), chat('b', 9, { project_id: 'p_1' })]
  const live = [
    chat('a', 20, { project_id: 'p_1', title: 'new' }),
    chat('c', 7, { cwd: 'C:/work/thesis/notes' }),
    chat('d', 8, { project_id: 'p_2' }),
    chat('e', 8)
  ]

  expect(collect(listed, live)).toEqual(['a:new', 'b:b', 'c:c'])
})

it('drops chats that were moved out, archived or deleted', () => {
  const listed = [chat('a', 5, { project_id: 'p_1' }), chat('b', 9, { project_id: 'p_1' }), chat('c', 3, { project_id: 'p_1' })]
  const live = [chat('a', 20, { project_id: '' }), chat('b', 9, { archived: true, project_id: 'p_1' })]

  expect(collect(listed, live, { removed: new Set(['c']) })).toEqual([])
})
