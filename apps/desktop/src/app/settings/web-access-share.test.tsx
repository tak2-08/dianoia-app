import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { WebAccessStatus } from '@/hermes'

const clipboard = vi.hoisted(() => ({ writeClipboardText: vi.fn(async () => undefined) }))
const qr = vi.hoisted(() => ({ toDataURL: vi.fn(async () => 'data:image/png;base64,QR') }))

vi.mock('@/lib/clipboard', () => clipboard)
vi.mock('qrcode', () => qr)

import { sharedAddress, WebAccessShare } from './web-access-share'

const LAN: WebAccessStatus = {
  enabled: true,
  gateway: { reason: null, state: 'serving', url: 'http://192.168.1.50:9120' },
  lan_address: '192.168.1.50',
  mode: 'lan',
  nous_signed_in: false,
  port: 9120,
  public_url: ''
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  Reflect.deleteProperty(navigator, 'share')
})

describe('sharedAddress', () => {
  it('is the address another device can open, and only while it is served', () => {
    expect(sharedAddress(LAN)).toBe('http://192.168.1.50:9120')
    expect(sharedAddress({ ...LAN, mode: 'public', public_url: 'https://hermes.example.com' })).toBe('https://hermes.example.com')
    expect(sharedAddress(undefined)).toBeNull()
    expect(sharedAddress({ ...LAN, enabled: false })).toBeNull()
    expect(sharedAddress({ ...LAN, mode: 'local' })).toBeNull()
    expect(sharedAddress({ ...LAN, port: 9999 })).toBeNull()
    expect(sharedAddress({ ...LAN, lan_address: null })).toBeNull()
  })
})

describe('WebAccessShare', () => {
  it('draws the code for the address and copies the plain link', async () => {
    render(<WebAccessShare lan url="http://192.168.1.50:9120" />)
    expect(await screen.findByRole('img')).toBeTruthy()
    expect(qr.toDataURL).toHaveBeenCalledWith('http://192.168.1.50:9120', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }))
    await waitFor(() => expect(clipboard.writeClipboardText).toHaveBeenCalledWith('http://192.168.1.50:9120'))
  })

  it('offers its own ways to share where the system has no share sheet', () => {
    render(<WebAccessShare lan url="http://192.168.1.50:9120" />)
    expect(screen.queryByText('Send by email')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    expect(screen.getByText('Send by email')).toBeTruthy()
  })

  it('uses the system share sheet, and falls back when it refuses', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('closed', 'AbortError')).mockRejectedValueOnce(new Error('no'))
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    render(<WebAccessShare lan={false} url="https://hermes.example.com" />)
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
    expect(screen.queryByText('Send by email')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Share' }))
    expect(await screen.findByText('Send by email')).toBeTruthy()
  })
})
