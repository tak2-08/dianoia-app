import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** The first bytes of every SQLite file. */
const SQLITE_HEADER = 'SQLite format 3\0'

/** Where the Dianoia model lives: DIANOIA_HOME, else the path written in `dianoia-home.txt` in the app's data folder,
 *  else `dianoia` in the user's own folder. */
export function dianoiaHome(appHome: string): string {
  if (process.env.DIANOIA_HOME) {
    return process.env.DIANOIA_HOME
  }

  try {
    const written = fs.readFileSync(path.join(appHome, 'dianoia-home.txt'), 'utf8').trim()

    if (written) {
      return written
    }
  } catch {
    // Not written: the default place.
  }

  return path.join(os.homedir(), 'dianoia')
}

export const atlasProgram = (home: string): string =>
  process.env.DIANOIA_ATLAS_EXE || path.join(home, 'atlas', 'dianoia-atlas.exe')

/** An installed version that answers from the knowledge base, with its model file on this PC. */
function hasModel(home: string): boolean {
  const { versions } = JSON.parse(fs.readFileSync(path.join(home, 'versions.json'), 'utf8')) as {
    versions?: Record<string, { args?: Record<string, unknown>; kb?: boolean | number }>
  }

  return Object.values(versions ?? {}).some(({ args, kb }) => {
    const model = args?.['-m']

    return Boolean(kb) && typeof model === 'string' && fs.existsSync(model)
  })
}

function hasKnowledgeBase(home: string): boolean {
  const file = fs.openSync(path.join(home, 'kb', 'db', 'dianoia_kb.db'), 'r')

  try {
    const head = Buffer.alloc(SQLITE_HEADER.length)

    return fs.readSync(file, head, 0, head.length, 0) === head.length && head.toString('latin1') === SQLITE_HEADER
  } finally {
    fs.closeSync(file)
  }
}

/** Whether the knowledge map has something to show: the Dianoia model and its knowledge base are both on this PC,
 *  and so is the program that draws it. A few small reads; anything missing or unreadable is simply "no". */
export function knowledgeAtlasAvailable(home: string): boolean {
  try {
    return fs.existsSync(atlasProgram(home)) && hasModel(home) && hasKnowledgeBase(home)
  } catch {
    return false
  }
}
