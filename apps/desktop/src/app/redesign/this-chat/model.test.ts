import { describe, expect, it } from 'vitest'

import { chatDigest, lastTouched, pathKey, stepsOf } from './model'

const search = (id: string, query: string, rows: { cite: number; url: string }[]) => ({
  args: { query },
  result: { data: { web: rows.map(row => ({ ...row, title: `Title ${row.cite}` })) } },
  toolCallId: id,
  toolName: 'web_search',
  type: 'tool-call'
})

const write = (id: string, path: string, result: unknown = 'ok') => ({ args: { path }, result, toolCallId: id, toolName: 'write_file', type: 'tool-call' })

describe('chatDigest', () => {
  it('lists the pages an answer names, not every page found', () => {
    const parts = [
      search('s1', 'q', [
        { cite: 1, url: 'https://a.test/' },
        { cite: 2, url: 'https://b.test/' }
      ]),
      { text: 'It is so [2].', type: 'text' }
    ]

    expect(chatDigest([{ parts, role: 'assistant' }]).sources.map(source => source.url)).toEqual(['https://b.test/'])
    // Still being written: nothing is named yet, so what was found stands in.
    expect(chatDigest([{ parts: [...parts], pending: true, role: 'assistant' }]).sources).toHaveLength(2)
  })

  it('keeps finished file calls and the routines a chat made', () => {
    const digest = chatDigest([
      { parts: [{ text: 'hi', type: 'text' }], role: 'user' },
      {
        parts: [
          write('w1', 'C:\\x\\a.md'),
          { ...write('w2', 'b.md'), result: undefined },
          { args: { action: 'create' }, result: '{"job_id": "j1"}', toolCallId: 'c1', toolName: 'cronjob_manage', type: 'tool-call' },
          { args: { action: 'list' }, result: '{"job_id": "j2"}', toolCallId: 'c2', toolName: 'cronjob_manage', type: 'tool-call' }
        ],
        role: 'assistant',
        timestamp: 1_700_000_000
      }
    ])

    expect(digest.files).toEqual([{ at: 1_700_000_000_000, id: 'w1', path: 'C:\\x\\a.md' }])
    expect(digest.jobs).toEqual(['j1'])
  })
})

it('puts the file touched last first, whichever way its path was written', () => {
  const files = [
    { at: 5, id: '1', path: 'notes/a.md' },
    { at: 9, id: '2', path: 'b.md' },
    { at: 0, id: '3', path: 'notes/a.md' }
  ]

  expect(pathKey('file:///C:/X/Notes/a.md')).toBe(pathKey('C:\\x\\notes\\a.md'))
  expect(lastTouched(files, 'C:\\x\\notes\\a.md')).toBeGreaterThan(lastTouched(files, 'C:/x/b.md'))
  expect(lastTouched(files, 'C:/x/other.md')).toBe(0)
})

it('shows a step as under way only while the agent works', () => {
  const todos = [
    { content: 'one', id: '1', status: 'completed' as const },
    { content: 'two', id: '2', status: 'in_progress' as const },
    { content: 'three', id: '3', parent: '2', status: 'cancelled' as const }
  ]

  expect(stepsOf(todos, true).map(step => [step.state, step.depth])).toEqual([
    ['done', 0],
    ['now', 0],
    ['skipped', 1]
  ])
  expect(stepsOf(todos, false)[1].state).toBe('open')
})
