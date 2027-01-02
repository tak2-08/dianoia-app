// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { installBrand } from '@/lib/brand'
import { agentSidebarKey } from '@/store/agent-sidebar-preferences'
import { $pendingPortalProjectForNewChat, $portalAgentProjects } from '@/store/portal-projects'
import { $activeSessionId, $newChatWorkspaceTarget, $selectedStoredSessionId, $sessions } from '@/store/session'
import { $appMode } from '@/store/session-mode'

vi.mock('@/store/gateway', async original => ({
  ...(await original<object>()),
  requestGatewayForAgent: vi.fn(async () => ({}))
}))

import { ComposerContextChip } from './context-chip'
import { chooseDraftProject } from './draft-context'

const owner = { connectionId: null, profile: 'default' }
const open = (name: RegExp) => fireEvent.keyDown(screen.getByRole('button', { name }), { key: 'Enter' })

beforeEach(() => {
  installBrand()
  $appMode.set('work')
  $activeSessionId.set(null)
  $selectedStoredSessionId.set(null)
  $sessions.set([])
  $portalAgentProjects.set({
    [agentSidebarKey(owner)]: {
      projects: [{ backend: true, createdAt: 1, id: 'p_1', name: 'Thesis', path: 'C:/work/thesis' }],
      sessionProject: {}
    }
  })
  chooseDraftProject(owner, null)
})

afterEach(() => {
  cleanup()
  installBrand(false)
})

it('sets the project of the next chat and takes it off again', () => {
  render(<ComposerContextChip />)
  open(/Project for this chat: None/)
  fireEvent.click(screen.getByRole('menuitem', { name: 'Thesis' }))
  expect([$pendingPortalProjectForNewChat.get()?.projectId, $newChatWorkspaceTarget.get()]).toEqual(['p_1', 'C:/work/thesis'])

  open(/Project for this chat: Thesis/)
  fireEvent.click(screen.getByRole('menuitem', { name: 'None' }))
  expect([$pendingPortalProjectForNewChat.get(), $newChatWorkspaceTarget.get()]).toEqual([null, null])
})

it('asks for a folder on the code side', () => {
  $appMode.set('code')
  render(<ComposerContextChip />)
  open(/Folder for this chat: None/)
  fireEvent.click(screen.getByRole('menuitem', { name: /Thesis/ }))
  expect(screen.getByRole('button', { name: 'Folder for this chat: thesis' })).toBeTruthy()
})

it('leads from an open chat to its project, and shows nothing for a chat without one', () => {
  $sessions.set([{ id: 's1', profile: 'default', project_id: 'p_1' } as never, { id: 's2', profile: 'default', project_id: null } as never])
  $selectedStoredSessionId.set('s1')
  const view = render(<ComposerContextChip />)
  fireEvent.click(screen.getByRole('button', { name: 'Open project Thesis' }))
  expect(window.location.hash).toBe('#/projects?id=p_1')
  view.unmount()
  $selectedStoredSessionId.set('s2')
  render(<ComposerContextChip />)
  expect(screen.queryByRole('button')).toBeNull()
})
