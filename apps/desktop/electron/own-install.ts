import { readFileSync } from 'node:fs'
import path from 'node:path'

/** Written by the Dianoia installer next to the app. It gives this copy a home and a window profile of its own, so the
 *  Hermes Agent it was made from keeps its data and can stay open at the same time. */
export function readOwnInstall(resourcesPath: string | undefined): Record<string, string> {
  if (!resourcesPath) {
    return {}
  }

  try {
    const own = JSON.parse(readFileSync(path.join(resourcesPath, 'dianoia-install.json'), 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>

    if (typeof own.home !== 'string' || !path.isAbsolute(own.home)) {
      return {}
    }

    return {
      HERMES_HOME: own.home,
      HERMES_DESKTOP_SKIP_PROTOCOL_REGISTRATION: '1',
      ...(typeof own.window === 'string' && path.isAbsolute(own.window) ? { HERMES_DESKTOP_USER_DATA_DIR: own.window } : {})
    }
  } catch {
    return {}
  }
}
