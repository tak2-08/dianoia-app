import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { RootTooltipProvider } from '@/components/ui/tooltip'
import { $pageOpen } from '@/store/page-open'
import { $selectedStoredSessionId, $sessions } from '@/store/session'
import { $appMode } from '@/store/session-mode'

import { SimplifiedGlobalNav } from '../chat/sidebar/simplified-global-nav'

vi.mock('@/lib/brand', async original => ({ ...(await original<object>()), isOwnBuild: () => true }))

const nav = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <RootTooltipProvider>
        <SimplifiedGlobalNav chats={<div />} onNavigate={() => {}} />
      </RootTooltipProvider>
    </MemoryRouter>
  )

beforeEach(() => $appMode.set('work'))

afterEach(() => {
  cleanup()
  $sessions.set([])
  $selectedStoredSessionId.set(null)
  window.location.hash = ''
})

it('lists the rows of the side and switches by click and by Alt+number, also from a text box', () => {
  nav()
  expect(screen.getByRole('button', { name: 'Activity' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Library' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Chat' }))
  expect($appMode.get()).toBe('chat')
  expect(screen.queryByRole('button', { name: 'Activity' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Library' })).toBeTruthy()

  const box = document.body.appendChild(document.createElement('textarea'))
  fireEvent.keyDown(box, { altKey: true, code: 'Digit3', key: '3' })
  expect($appMode.get()).toBe('code')
  box.remove()
})

it('keeps the row of an open page and says that a page is open', () => {
  $appMode.set('chat')
  nav('/inbox')
  expect(screen.getByRole('button', { name: 'Activity' }).getAttribute('aria-current')).toBe('page')
  expect($pageOpen.get()).toBe(true)
})

it('moves to the side of the chat that was opened', () => {
  $sessions.set([{ id: 'a', mode: 'code', started_at: 1, last_active: 1 } as never])
  nav()
  act(() => $selectedStoredSessionId.set('a'))
  expect($appMode.get()).toBe('code')
})
