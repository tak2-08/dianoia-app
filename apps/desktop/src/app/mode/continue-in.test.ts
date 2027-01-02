import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setSelectedStoredSessionId, setSessions } from '@/store/session'
import { $appMode, $knownSessionModes } from '@/store/session-mode'
import type { SessionInfo } from '@/types/hermes'

import { $focusedSessionMode, continueChatIn, registerContinueHandler } from './continue-in'

const row = (id: string, mode?: SessionInfo['mode']) => ({ id, mode }) as SessionInfo

describe('continue in another side', () => {
  let drop = () => {}

  beforeEach(() => {
    $appMode.set('chat')
    $knownSessionModes.set({})
  })

  afterEach(() => {
    drop()
    setSelectedStoredSessionId(null)
    setSessions([])
  })

  it('reads the mode of the chat on screen, and none on a new chat', () => {
    expect($focusedSessionMode.get()).toBeNull()
    setSessions([row('a', 'chat'), row('b')])
    setSelectedStoredSessionId('a')
    expect($focusedSessionMode.get()).toBe('chat')
    setSelectedStoredSessionId('b')
    expect($focusedSessionMode.get()).toBe('work')
    $knownSessionModes.set({ b: 'code' })
    expect($focusedSessionMode.get()).toBe('code')
  })

  it('only changes the side for a new chat or the side it is on', async () => {
    const copy = vi.fn(async () => true)
    drop = registerContinueHandler(copy)
    await expect(continueChatIn('code')).resolves.toBe(true)
    expect($appMode.get()).toBe('code')
    expect(copy).not.toHaveBeenCalled()
  })

  it('copies the chat once for a double click, and says when it could not', async () => {
    setSessions([row('a', 'chat')])
    setSelectedStoredSessionId('a')
    await expect(continueChatIn('work')).resolves.toBe(false)

    const copy = vi.fn(async () => true)
    drop = registerContinueHandler(copy)
    await expect(Promise.all([continueChatIn('work'), continueChatIn('work')])).resolves.toEqual([true, true])
    expect(copy).toHaveBeenCalledExactlyOnceWith('work')
  })
})
