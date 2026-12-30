// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { pickerModelMutation } from '@/api/canonical-protocol'

import { showCrashRecoveryNotices } from './crash-recovery-notice'
import { $notifications, clearNotifications, dismissNotification, holdNotifications, notify, notifyError } from './notifications'

const own = vi.hoisted(() => ({ on: true }))
vi.mock('@/lib/brand', async original => ({ ...(await original<typeof import('@/lib/brand')>()), isOwnBuild: () => own.on }))

const shown = () => $notifications.get().map(item => item.message)

beforeEach(() => {
  own.on = true
  vi.useFakeTimers()
  vi.setSystemTime(Date.now() + 3_600_000)
  $notifications.set([])
})
afterEach(() => {
  clearNotifications()
  vi.useRealTimers()
})

describe('pop-ups in our own build', () => {
  it('leave by themselves, later where there is something to press', () => {
    notify({ kind: 'error', message: 'plain' })
    notify({ action: { label: 'Go', onClick: () => undefined }, kind: 'warning', message: 'with a button' })
    notify({ kind: 'warning', message: 'stands', persistent: true })
    vi.advanceTimersByTime(8_100)
    expect(shown()).toEqual(['stands', 'with a button'])
    vi.advanceTimersByTime(6_000)
    expect(shown()).toEqual(['stands'])
    dismissNotification($notifications.get()[0]!.id)
  })

  it('stay while the pointer is on them', () => {
    notify({ kind: 'error', message: 'being read' })
    vi.advanceTimersByTime(7_000)
    holdNotifications(true)
    vi.advanceTimersByTime(60_000)
    expect(shown()).toEqual(['being read'])
    holdNotifications(false)
    vi.advanceTimersByTime(8_100)
    expect(shown()).toEqual([])
  })

  it('do not say the same thing again within a minute, closed or not', () => {
    const first = notifyError(new Error('no such file'), 'Reading failed')
    expect(notifyError(new Error('no such file'), 'Reading failed')).toBe(first)
    expect(shown()).toHaveLength(1)
    dismissNotification(first)
    notifyError(new Error('no such file'), 'Reading failed')
    expect(shown()).toHaveLength(0)
    notifyError(new Error('no such folder'), 'Reading failed')
    expect(shown()).toHaveLength(1)
    vi.advanceTimersByTime(61_000)
    notifyError(new Error('no such file'), 'Reading failed')
    expect(shown()).toHaveLength(1)
  })

  it('say nothing when the PC was only switched off the last time', async () => {
    const take = vi.fn(async () => [{ kind: 'previous-run-unclean' as const, startedAt: null, version: null }])
    vi.stubGlobal('hermesDesktop', { takeCrashRecoveryNotices: take })
    await showCrashRecoveryNotices()
    expect(take).toHaveBeenCalled()
    expect(shown()).toHaveLength(0)
    vi.unstubAllGlobals()
  })

  it('leave the original build as it is', () => {
    own.on = false
    notify({ kind: 'error', message: 'x' })
    notify({ kind: 'error', message: 'x' })
    vi.advanceTimersByTime(100_000)
    expect(shown()).toEqual(['x', 'x'])
  })
})

it('switches to a model whose name has a space in it', () => {
  expect(pickerModelMutation('Dianoia-1.4 35B-A3B --provider t2-lab')).toEqual({ model: 'Dianoia-1.4 35B-A3B', provider: 't2-lab' })
  expect(pickerModelMutation('Dianoia-1.4 35B-A3B --provider t2-lab --session')).toEqual({ model: 'Dianoia-1.4 35B-A3B', provider: 't2-lab' })
  expect(pickerModelMutation('a b --global')).toBeNull()
  expect(pickerModelMutation('--provider x')).toBeNull()
})
