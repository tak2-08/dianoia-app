import { describe, expect, it } from 'vitest'

import type { SessionInfo } from '@/hermes'

import { dayPart } from './home'
import { sideOfOpenChat, sideSignals } from './sides'
import { selectFirstBlank, startersFor } from './starters'

const row = (id: string, extra: object = {}) => ({ id, started_at: 1000, ...extra }) as unknown as SessionInfo

describe('the side of an opened chat', () => {
  it('follows the chat, then what this window remembers', () => {
    expect(sideOfOpenChat('a', [row('a', { mode: 'code' })], {}, 1001)).toBe('code')
    expect(sideOfOpenChat('a', [row('a')], { a: 'chat' }, 1001)).toBe('chat')
  })

  it('counts an old chat without a side as work, but not one just made or one not loaded', () => {
    expect(sideOfOpenChat('a', [row('a')], {}, 9000)).toBe('work')
    expect(sideOfOpenChat('a', [row('a')], {}, 1001)).toBeNull()
    expect(sideOfOpenChat('b', [row('a')], {}, 9000)).toBeNull()
    expect(sideOfOpenChat(null, [row('a')], {}, 9000)).toBeNull()
  })
})

it('a waiting chat counts before a running one', () => {
  expect(
    sideSignals(
      { running: [row('a', { mode: 'chat' }), row('b', { mode: 'code' })], waiting: [row('c', { mode: 'code' })] },
      {}
    )
  ).toEqual({ chat: 'running', code: 'waiting' })
})

it('knows the parts of the day', () => {
  expect([4, 5, 12, 18, 22].map(dayPart)).toEqual(['night', 'morning', 'afternoon', 'evening', 'night'])
})

describe('starters', () => {
  it('has the same four per side in both languages', () => {
    for (const mode of ['chat', 'work', 'code'] as const) {
      const icons = startersFor(mode, 'en').map(starter => starter.icon)
      expect(icons).toHaveLength(4)
      expect(startersFor(mode, 'ko').map(starter => starter.icon)).toEqual(icons)
    }
  })

  it('selects the first blank', () => {
    const editor = document.createElement('div')
    editor.append('Solve this.', document.createElement('br'), 'about [topic] and [other]')
    document.body.append(editor)

    expect(selectFirstBlank(editor)).toBe(true)
    expect(window.getSelection()?.toString()).toBe('[topic]')

    editor.textContent = 'nothing to fill'
    expect(selectFirstBlank(editor)).toBe(false)
    editor.remove()
  })
})
