// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { $newProjectRequest, NewProjectHost } from '@/app/local-manage/new-project-dialog'
import { $portalAgentProjects } from '@/store/portal-projects'
import { agentSidebarKey } from '@/store/agent-sidebar-preferences'

const sync = vi.hoisted(() => ({
  createPortalProjectSynced: vi.fn(),
  setPortalProjectArchivedSynced: vi.fn(async () => true)
}))
const api = vi.hoisted(() => ({
  createProjectFolder: vi.fn(async (name: string) => ({ path: `Z:/home/workspace/projects/${name}` })),
  getProjectKit: vi.fn(async () => ({ instructions: { content: 'Existing rule', exists: true, file: 'AGENTS.md' } })),
  saveProjectInstructions: vi.fn(async () => ({}))
}))

vi.mock('@/store/portal-projects-sync', async original => ({ ...(await original<object>()), ...sync }))
vi.mock('@/api/local-manage', async original => ({ ...(await original<object>()), ...api }))

import { ProjectsPage } from './page'

const key = agentSidebarKey({ connectionId: null, profile: 'default' })
const show = () =>
  render(
    <MemoryRouter initialEntries={['/projects']}>
      <ProjectsPage />
      <NewProjectHost />
    </MemoryRouter>
  )

beforeEach(() => {
  $portalAgentProjects.set({})
  $newProjectRequest.set(null)
  window.location.hash = ''
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

it('makes a project with its own folder, writes its purpose above the existing rules and opens it', async () => {
  sync.createPortalProjectSynced.mockResolvedValue({
    project: { backend: true, createdAt: 1, id: 'p_9', name: 'Thesis', path: 'Z:/home/workspace/projects/Thesis' }
  })
  show()
  fireEvent.click(screen.getByRole('button', { name: 'New project' }))
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Thesis ' } })
  fireEvent.change(screen.getByLabelText(/What it is for/), { target: { value: 'Cite sources.\nBe brief.' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))

  await waitFor(() => expect(window.location.hash).toBe('#/projects?id=p_9'))
  expect(sync.createPortalProjectSynced).toHaveBeenCalledWith(
    { connectionId: null, profile: 'default' },
    'Thesis',
    expect.objectContaining({ description: 'Cite sources.', folder: 'Z:/home/workspace/projects/Thesis' })
  )
  expect(api.saveProjectInstructions.mock.calls[0]?.slice(0, 2)).toEqual([
    'Z:/home/workspace/projects/Thesis',
    'Cite sources.\nBe brief.\n\nExisting rule'
  ])
})

it('keeps the folder it made when the project could not be created, and uses it on the next try', async () => {
  sync.createPortalProjectSynced.mockResolvedValue(null)
  show()
  fireEvent.click(screen.getByRole('button', { name: 'New project' }))
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Trip' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(sync.createPortalProjectSynced).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create' })).toHaveProperty('disabled', false))
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() => expect(sync.createPortalProjectSynced).toHaveBeenCalledTimes(2))
  expect(api.createProjectFolder).toHaveBeenCalledTimes(1)
})

it('lists projects by last use and keeps archived ones apart', () => {
  $portalAgentProjects.set({
    [key]: {
      projects: [
        { backend: true, createdAt: 100, id: 'p_1', name: 'Older' },
        { backend: true, createdAt: 200, description: 'Papers', id: 'p_2', name: 'Newer' },
        { archived: true, backend: true, createdAt: 300, id: 'p_3', name: 'Put away' }
      ],
      sessionProject: {}
    }
  })
  show()
  expect(screen.getAllByRole('heading', { level: 2 }).map(item => item.textContent)).toEqual(['Newer', 'Older'])
  expect(screen.queryByText('Put away')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Archived 1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Bring back' }))
  expect(sync.setPortalProjectArchivedSynced).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'p_3' }), false)
})
