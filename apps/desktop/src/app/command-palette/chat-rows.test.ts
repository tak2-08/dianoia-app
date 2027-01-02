import { expect, it } from 'vitest'

import type { SessionInfo } from '@/hermes'
import { en } from '@/i18n/en'

import { chatRows, foldChats, mergeChats } from './chat-rows'

const row = (id: string, last_active: number, extra: object = {}) =>
  ({ id, last_active, started_at: 1, title: `Chat ${id}`, ...extra }) as unknown as SessionInfo

it('lists each chat once, newest first, without archived ones, and takes the side from any list', () => {
  const rows = mergeChats([row('a', 10), row('b', 30)], [row('a', 10, { mode: 'code' }), row('c', 20, { archived: true })])

  expect(rows.map(({ id, mode }) => [id, mode])).toEqual([
    ['b', undefined],
    ['a', 'code']
  ])
})

it('shows side and age, and makes a hit in the text match the search', () => {
  const [item] = chatRows(
    [row('a', 1000, { mode: 'chat' })] as never,
    { known: {}, names: { chat: 'Chat', code: 'Code', work: 'Work' }, now: 1000_000, open: () => () => {}, t: en },
    'volcano',
    [row('a', 1000)]
  )

  expect(item.trailing).toMatch(/^Chat · /)
  expect(item.keywords).toContain('volcano')
})

it('folds a long list behind one row that opens it', () => {
  const items = Array.from({ length: 12 }, (_, index) => ({ icon: () => null, id: `${index}`, label: `${index}` }))
  const folded = foldChats(items as never, count => `${count} more`, () => {})

  expect(folded).toHaveLength(9)
  expect(folded[8]).toMatchObject({ keepOpen: true, label: '4 more' })
  expect(foldChats(items.slice(0, 9) as never, String, () => {})).toHaveLength(9)
})
