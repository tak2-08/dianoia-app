// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $currentUsage, setActiveSessionId, setSelectedStoredSessionId } from '@/store/session'
import { $sessionStates } from '@/store/session-states'
import { $todosBySession } from '@/store/todos'

const api = vi.hoisted(() => ({ getTurnFiles: vi.fn(), undoTurnFiles: vi.fn() }))

vi.mock('@/api/file-undo', () => api)

import { ThisChat } from './index'

const file = { change: 'created' as const, name: 'todo.html', path: 'C:\\x\\todo.html', state: 'changed' as const }
const wrote = { args: { path: file.path }, result: 'ok', toolCallId: 'w1', toolName: 'write_file', type: 'tool-call' }

const show = () =>
  render(
    <I18nProvider>
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ThisChat />
        </MemoryRouter>
      </QueryClientProvider>
    </I18nProvider>
  )

const messages = (parts: unknown[]) =>
  $sessionStates.set({ run: { busy: true, messages: [{ id: 'a', parts, role: 'assistant' }], storedSessionId: 'chat' } } as never)

beforeEach(() => {
  api.getTurnFiles.mockResolvedValue({ files: [file] })
  setSelectedStoredSessionId('chat')
  setActiveSessionId('run')
  messages([])
})

afterEach(() => {
  cleanup()
  $sessionStates.set({})
  $todosBySession.set({})
  $currentUsage.set({ calls: 0, input: 0, output: 0, total: 0 })
})

it('says one line while there is nothing, and shows steps and files as they come', async () => {
  show()
  expect(screen.getByText('Steps, files and pages from this chat will collect here.')).toBeTruthy()

  await act(async () => {
    $todosBySession.set({ run: [{ content: 'Write it', id: '1', status: 'in_progress' }] })
    messages([wrote])
  })

  expect(screen.getByText('Write it')).toBeTruthy()
  expect(screen.getByText('0/1')).toBeTruthy()
  expect(await screen.findByText('todo.html')).toBeTruthy()
  expect(screen.queryByText('Steps, files and pages from this chat will collect here.')).toBeNull()
})

it('folds the finished steps when there are many', () => {
  $todosBySession.set({
    run: [1, 2, 3, 4, 5].map(n => ({ content: `Step ${n}`, id: `${n}`, status: n < 5 ? ('completed' as const) : ('pending' as const) }))
  })
  show()

  expect(screen.queryByText('Step 1')).toBeNull()
  fireEvent.click(screen.getByText('4 done'))
  expect(screen.getByText('Step 1')).toBeTruthy()
})

it('leaves a file the person edited alone until asked again', async () => {
  api.undoTurnFiles.mockResolvedValue({ done: [], failed: [], files: [], skipped: [file.path] })
  messages([wrote])
  show()
  fireEvent.keyDown(await screen.findByLabelText('More for todo.html'), { key: 'Enter' })
  fireEvent.click(await screen.findByText('Undo changes'))
  fireEvent.click(await screen.findByText('Undo anyway'))

  expect(api.undoTurnFiles).toHaveBeenLastCalledWith(['w1'], { force: true, paths: [file.path], redo: false })
  await act(async () => {})
})

it('says how full the context is', () => {
  $currentUsage.set({ calls: 1, context_max: 1000, context_percent: 42.4, context_used: 424, input: 0, output: 0, total: 0 })
  show()
  expect(screen.getByText('42% used')).toBeTruthy()
})
