import { mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { expect, it } from 'vitest'

import { readOwnInstall } from './own-install'

const dir = (text?: string) => {
  const at = mkdtempSync(path.join(os.tmpdir(), 'own-'))

  if (text !== undefined) {
    writeFileSync(path.join(at, 'dianoia-install.json'), text)
  }

  return at
}

it('gives an installed copy its own home and window profile', () => {
  const home = path.resolve('own-home')

  expect(readOwnInstall(dir('\uFEFF' + JSON.stringify({ home, window: path.join(home, 'window') })))).toEqual({
    HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION: '1',
    HERMES_DESKTOP_USER_DATA_DIR: path.join(home, 'window'),
    HERMES_HOME: home
  })
})

it('changes nothing without the file, with a broken one or with a relative home', () => {
  expect(readOwnInstall(undefined)).toEqual({})
  expect(readOwnInstall(dir())).toEqual({})
  expect(readOwnInstall(dir('{'))).toEqual({})
  expect(readOwnInstall(dir('{"home":"x"}'))).toEqual({})
})
