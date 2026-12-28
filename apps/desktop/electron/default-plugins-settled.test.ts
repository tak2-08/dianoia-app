import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test, vi } from 'vitest'

import { createPreflightGatewayRunner, defaultPluginsSettled } from './default-plugins-preflight'

function home(record: null | string, dependencies = true): string {
  const root = mkdtempSync(path.join(tmpdir(), 'dianoia-settled-'))
  mkdirSync(path.join(root, 'cache'))
  record !== null && writeFileSync(path.join(root, 'cache', 'default-plugins.settled'), record)
  dependencies && writeFileSync(path.join(root, 'cache', 'default-plugins.dependencies-current'), 'x')

  return root
}

test('settled only for this very build with its dependencies in place', () => {
  const record = JSON.stringify({ identity: 'abc' })
  expect(defaultPluginsSettled(home(record), 'abc')).toBe(true)
  expect(defaultPluginsSettled(home(record), 'def')).toBe(false)
  expect(defaultPluginsSettled(home(record), undefined)).toBe(false)
  expect(defaultPluginsSettled(home(record, false), 'abc')).toBe(false)
  expect(defaultPluginsSettled(home(null), 'abc')).toBe(false)
  expect(defaultPluginsSettled(home('{broken'), 'abc')).toBe(false)
})

test('a settled home starts at once and is checked later; an unsettled one waits for the check', async () => {
  vi.useFakeTimers()

  for (const settled of [true, false]) {
    const runPreflight = vi.fn(async () => ({ exitCode: 0, timedOut: false }) as never)
    const runner = createPreflightGatewayRunner({
      alreadySettled: () => settled,
      buildParentEnv: () => ({}),
      buildSpawnEnv: env => env,
      getSignal: () => new AbortController().signal,
      hermesHome: 'h',
      log: () => {},
      resolveCwd: () => 'c',
      runEnsure: async () => 'up',
      runPreflight
    })

    expect(await runner.run({ command: 'x', kind: 'python' }, 'default')).toBe('up')
    expect(runPreflight).toHaveBeenCalledTimes(settled ? 0 : 1)
    await vi.advanceTimersByTimeAsync(120_000)
    expect(runPreflight).toHaveBeenCalledTimes(1)
  }

  vi.useRealTimers()
})
