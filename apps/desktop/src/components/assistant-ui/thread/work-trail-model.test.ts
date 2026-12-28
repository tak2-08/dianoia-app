import { describe, expect, it } from 'vitest'

import { trailCall, trailSteps, trailSummary } from './work-trail-model'

const call = (toolName: string, args: unknown, toolCallId = toolName) => trailCall({ args, toolCallId, toolName })!

describe('work trail', () => {
  it('reads what each call used', () => {
    expect(call('browser_exec', { code: '# open the page\nnew_tab("https://www.a.com/x")' })).toMatchObject({
      kind: 'browser',
      text: 'open the page',
      url: 'https://www.a.com/x'
    })
    expect(call('terminal', { command: 'ls\n -la' }).text).toBe('ls -la')
    expect(call('tool_call', { calls: [{ arguments: { action: 'exec', cmd: 'uname' }, name: 'sandbox' }] })).toMatchObject({
      kind: 'sandbox',
      text: 'uname'
    })
    expect(trailCall({ args: {}, toolCallId: 'm', toolName: 'memory' })).toBeNull()
  })

  it('joins records to calls and folds repeated pictures of one page', () => {
    const steps = trailSteps(
      [call('browser_exec', { code: 'x' }, '1'), call('browser_exec', { code: 'y' }, '2'), call('read_file', { path: 'a' }, '3'), call('read_file', { path: 'a' }, '4')],
      {
        1: [{ at: 1, kind: 'browser', ok: true, shot: 's1', step: '', target: '', url: 'https://a.com/' }],
        2: [{ at: 2, kind: 'browser', ok: true, shot: 's2', step: '', target: '', url: 'https://a.com/' }]
      }
    )

    const summary = trailSummary(steps)
    expect(summary.sites).toEqual([{ host: 'a.com', url: 'https://a.com/' }])
    expect(summary.shots.map(s => s.shot)).toEqual(['s2'])
    expect(summary.counts).toEqual({ browser: 2, file: 1 })
  })
})
