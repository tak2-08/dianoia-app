import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { installBrand } from '@/lib/brand'

import { readableNotice } from './startup-notice'

const notice = (text: string, key = 'startup-warning.0a1b2c3d') => ({ key, kind: 'sticky', text })
const UPDATED = '✓ Plugins updated automatically: fresh (11111111 → 22222222). Turn this off with `hermes plugins auto-update off`.'

const REVIEW =
  'Plugin update for web-x needs your review; nothing was changed. Run `hermes plugins update web-x` in a terminal. (new dependency (y))'

describe('readableNotice', () => {
  beforeEach(() => installBrand())
  afterEach(() => installBrand(false))

  it('says nothing about plugins that updated themselves', () => {
    expect(readableNotice(notice(UPDATED), 'ko')).toBeNull()
  })

  it('keeps an update that waits for the person, without the command', () => {
    const shown = readableNotice(notice(REVIEW), 'ko')

    expect(shown?.text).toContain('web-x')
    expect(shown?.text).not.toContain('hermes')
    expect(shown?.detail).toBe('new dependency (y)')
    expect(readableNotice(notice(REVIEW), 'en')?.text).toContain('waits for your approval')
  })

  it('leaves other notices, and the original app, alone', () => {
    const other = notice(UPDATED, 'credits.usage')
    expect(readableNotice(other, 'ko')).toBe(other)

    installBrand(false)
    const original = notice(UPDATED)
    expect(readableNotice(original, 'ko')).toBe(original)
  })
})
