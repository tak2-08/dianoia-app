// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { leaveOverlayPage } from './routes'

afterEach(() => {
  window.location.hash = ''
})

describe('leaving a page that covers the chats', () => {
  it.each(['#/settings', '#/settings?tab=usage', '#/cron', '#/profiles'])('uncovers the chat from %s', hash => {
    window.location.hash = hash
    expect(leaveOverlayPage('/chat-1')).toBe(true)
    expect(window.location.hash).toBe('#/chat-1')
  })

  it('does nothing on a chat', () => {
    window.location.hash = '#/chat-2'
    expect(leaveOverlayPage('/chat-1')).toBe(false)
    expect(window.location.hash).toBe('#/chat-2')
  })
})
