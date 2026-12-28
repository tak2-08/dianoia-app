import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test } from 'vitest'

import { dianoiaHome, knowledgeAtlasAvailable } from './knowledge-atlas'

function install(change: (home: string) => void = () => {}): string {
  const home = fs.mkdtempSync(path.join(tmpdir(), 'dianoia-home-'))
  fs.mkdirSync(path.join(home, 'atlas'))
  fs.mkdirSync(path.join(home, 'kb', 'db'), { recursive: true })
  fs.writeFileSync(path.join(home, 'atlas', 'dianoia-atlas.exe'), 'x')
  fs.writeFileSync(path.join(home, 'model.gguf'), 'x')
  fs.writeFileSync(path.join(home, 'kb', 'db', 'dianoia_kb.db'), 'SQLite format 3\0rest')
  versions(home, 103)
  change(home)

  return home
}

const versions = (home: string, kb: boolean | number) =>
  fs.writeFileSync(
    path.join(home, 'versions.json'),
    JSON.stringify({ versions: { Dianoia: { args: { '-m': path.join(home, 'model.gguf') }, kb } } })
  )

test('shown with the model, the knowledge base and the program in place', () => {
  expect(knowledgeAtlasAvailable(install())).toBe(true)
})

test.each([
  ['no Dianoia at all', (home: string) => fs.rmSync(home, { recursive: true })],
  ['the model file is gone', (home: string) => fs.rmSync(path.join(home, 'model.gguf'))],
  ['only a version without a knowledge base', (home: string) => versions(home, false)],
  ['a broken version list', (home: string) => fs.writeFileSync(path.join(home, 'versions.json'), '{')],
  ['no knowledge base', (home: string) => fs.rmSync(path.join(home, 'kb', 'db', 'dianoia_kb.db'))],
  ['an empty knowledge base file', (home: string) => fs.writeFileSync(path.join(home, 'kb', 'db', 'dianoia_kb.db'), '')],
  ['no map program', (home: string) => fs.rmSync(path.join(home, 'atlas', 'dianoia-atlas.exe'))]
])('hidden: %s', (_name, change) => {
  expect(knowledgeAtlasAvailable(install(change))).toBe(false)
})

test('the folder can be written down in the app data folder', () => {
  const home = fs.mkdtempSync(path.join(tmpdir(), 'dianoia-app-'))
  const before = process.env.DIANOIA_HOME
  delete process.env.DIANOIA_HOME

  try {
    expect(path.basename(dianoiaHome(home))).toBe('dianoia')
    fs.writeFileSync(path.join(home, 'dianoia-home.txt'), 'D:\\models\\dianoia\r\n')
    expect(dianoiaHome(home)).toBe('D:\\models\\dianoia')
  } finally {
    if (before !== undefined) {
      process.env.DIANOIA_HOME = before
    }
  }
})
