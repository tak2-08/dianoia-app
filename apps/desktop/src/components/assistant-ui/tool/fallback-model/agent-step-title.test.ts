import { afterEach, expect, it, vi } from 'vitest'

import { agentStepTitle } from './agent-step-title'

const now = vi.hoisted(() => ({ locale: 'ko', own: true }))
vi.mock('@/i18n/runtime', async original => ({ ...(await original<typeof import('@/i18n/runtime')>()), getRuntimeI18nLocale: () => now.locale }))
vi.mock('@/lib/brand', async original => ({ ...(await original<typeof import('@/lib/brand')>()), isOwnBuild: () => now.own }))
afterEach(() => Object.assign(now, { locale: 'ko', own: true }))

it('says in the reader’s words what the agent does', () => {
  expect(agentStepTitle('sandbox', { action: 'exec', cmd: '# draw\n\npython3 tree.py' })).toBe('명령 실행 · python3 tree.py')
  expect(agentStepTitle('desktop', { action: 'launch', app: 'calc' })).toBe('앱 열기 · calc')
  expect(agentStepTitle('tool_search', {})).toBe('쓸 도구 찾기')
  now.locale = 'en'
  expect(agentStepTitle('sandbox', { action: 'get', path: 'tree.png' })).toBe('Bring a file over · tree.png')
})

it('never shows what is typed, and leaves the rest alone', () => {
  expect(agentStepTitle('desktop', { action: 'type', text: 'secret' })).toBe('입력')
  expect(agentStepTitle('sandbox', { action: 'dance' })).toBeNull()
  expect(agentStepTitle('terminal', { command: 'ls' })).toBeNull()
  now.own = false
  expect(agentStepTitle('tool_search', {})).toBeNull()
})
