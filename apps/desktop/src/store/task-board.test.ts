import { describe, expect, it, vi } from 'vitest'

import type { SessionInfo } from '@/types/hermes'

const stores = vi.hoisted(() => ({ sessions: null as never, states: null as never }))

vi.mock('./session', async () => {
  const { atom } = await import('nanostores')
  stores.sessions = atom([]) as never

  return { $sessions: stores.sessions }
})
vi.mock('./session-dot-state', async () => {
  const { atom } = await import('nanostores')
  stores.states = atom({}) as never

  return {
    $sessionDotStateById: stores.states,
    showsRunningArc: (state: string) => ['background', 'delegating', 'stalled', 'working'].includes(state)
  }
})

const { $taskBoard, $tasksWaiting } = await import('./task-board')
const set = (store: unknown, value: unknown) => (store as { set: (value: unknown) => void }).set(value)

describe('task board', () => {
  it('sorts every chat into waiting, running and finished, and leaves quiet and archived ones out', () => {
    set(stores.sessions, ['ask', 'work', 'quiet', 'delegate', 'new', 'old'].map(id => ({ archived: id === 'old', id }) as SessionInfo))
    set(stores.states, { ask: 'needs-input', delegate: 'delegating', new: 'unread', old: 'needs-input', quiet: 'idle', work: 'working' })

    const ids = Object.fromEntries(Object.entries($taskBoard.get()).map(([group, rows]) => [group, (rows as SessionInfo[]).map(row => row.id)]))
    expect(ids).toEqual({ done: ['new'], running: ['work', 'delegate'], waiting: ['ask'] })
    expect($tasksWaiting.get()).toBe(1)
  })
})
