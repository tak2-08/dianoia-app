// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import { group, split } from '@/components/pane-shell/tree/model'
import { $layoutTree, $narrowViewport } from '@/components/pane-shell/tree/store'
import { installBrand } from '@/lib/brand'
import { setActiveSessionId, setSelectedStoredSessionId } from '@/store/session'
import { $knownSessionModes } from '@/store/session-mode'
import { $sessionStates } from '@/store/session-states'
import { $shellChoice } from '@/store/shell-variant'

const panel = vi.hoisted(() => ({ show: vi.fn() }))

vi.mock('./developer-tool-panel', async original => ({ ...(await original<object>()), showOverviewPanel: panel.show }))

import { $panelSeenChats, bindPanelAutoOpen } from './panel-auto-open'

const wrote = { args: { path: 'a.md' }, result: 'ok', toolCallId: 'w1', toolName: 'write_file', type: 'tool-call' }

const answer = (busy: boolean, parts: unknown[] = [wrote]) =>
  $sessionStates.set({
    run: {
      busy,
      messages: [
        { id: 'u', parts: [], role: 'user' },
        { id: 'a', parts, role: 'assistant' }
      ],
      storedSessionId: 'chat'
    }
  } as never)

let stop = () => {}
let blocked = false

beforeAll(() => installBrand(true))
afterAll(() => installBrand(false))

beforeEach(() => {
  $shellChoice.set(true)
  $narrowViewport.set(false)
  $layoutTree.set(split('row', [group(['workspace'], { id: 'chat' })], [1], 'root'))
  $knownSessionModes.set({})
  $panelSeenChats.set([])
  $sessionStates.set({})
  setSelectedStoredSessionId('chat')
  setActiveSessionId('run')
  vi.stubGlobal('innerWidth', 1440)
  blocked = false
  stop = bindPanelAutoOpen(() => blocked)
})

afterEach(() => {
  stop()
  panel.show.mockClear()
  vi.unstubAllGlobals()
})

it('opens once, when the first file of a work chat is there', () => {
  answer(true, [{ ...wrote, result: undefined }])
  expect(panel.show).not.toHaveBeenCalled()

  answer(true)
  answer(true, [wrote, { ...wrote, toolCallId: 'w2' }])
  expect(panel.show).toHaveBeenCalledTimes(1)
  expect($panelSeenChats.get()).toEqual(['chat'])
})

it('stays away from an old chat, a question, a small window and a page', () => {
  answer(false)
  $knownSessionModes.set({ chat: 'chat' })
  answer(true)
  $knownSessionModes.set({})
  vi.stubGlobal('innerWidth', 1200)
  answer(true)
  vi.stubGlobal('innerWidth', 1440)
  blocked = true
  answer(true)
  expect(panel.show).not.toHaveBeenCalled()

  // None of these used up its one time.
  blocked = false
  answer(true)
  expect(panel.show).toHaveBeenCalledTimes(1)
})
