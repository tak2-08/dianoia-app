import { afterEach, describe, expect, it, vi } from 'vitest'

const own = vi.hoisted(() => ({ on: true }))

vi.mock('@/store/gateway', () => ({
  activeGatewayConnectionId: () => 'local',
  requestGatewayForAgent: vi.fn()
}))
vi.mock('@/store/profile', async importOriginal => ({
  ...(await importOriginal<object>()),
  ensureGatewayProfile: vi.fn(async () => undefined)
}))
vi.mock('@/lib/brand', async importOriginal => ({ ...(await importOriginal<object>()), isOwnBuild: () => own.on }))

import { $appMode } from '@/store/session-mode'

import { createGatewaySession, desktopSessionCreateParams } from './session-create-request'

describe('the mode of a new chat', () => {
  afterEach(() => {
    own.on = true
  })

  it('is the side the first message is sent from, even when the side changes while it is made', async () => {
    $appMode.set('chat')
    const params = desktopSessionCreateParams('', null)
    $appMode.set('code')
    expect(await params).toMatchObject({ mode: 'chat' })
  })

  it('is not sent for a bot chat or by another build', async () => {
    expect(await desktopSessionCreateParams('', null, undefined, false, false)).not.toHaveProperty('mode')
    own.on = false
    expect(await desktopSessionCreateParams('', null)).not.toHaveProperty('mode')
  })

  it('is left out again for a gateway that does not know it', async () => {
    const refused = new Error('invalid_params: params.mode: unknown create field')
    const request = vi.fn().mockRejectedValueOnce(refused).mockResolvedValueOnce({ session_id: 's' })
    await createGatewaySession(null, { model: 'm', mode: 'chat', source: 'desktop' }, request)
    expect(request).toHaveBeenLastCalledWith('session.create', { model: 'm', source: 'desktop' })
  })
})
