/** The files a finished answer changed (tools/file_undo.py): kept on this PC, put back on request. */
import { wb } from './local-manage'

export interface TurnFile {
  path: string
  name: string
  change: 'changed' | 'created' | 'deleted'
  /** As the agent left it, as it was before, or changed by someone since. */
  state: 'changed' | 'edited' | 'undone'
}

export interface UndoResult {
  done: string[]
  skipped: string[]
  failed: { path: string; error: string }[]
  files: TurnFile[]
}

export const getTurnFiles = (ids: string[]) => wb<{ files: TurnFile[] }>('POST', 'undo/status', { ids })
/** Writes the files into one zip on the server's machine and says where it is. */
export const zipTurnFiles = (ids: string[]) => wb<{ path: string }>('POST', 'undo/zip', { ids })
export const undoTurnFiles = (ids: string[], options: { force?: boolean; paths?: string[]; redo?: boolean } = {}) =>
  wb<UndoResult>('POST', 'undo', { ids, ...options })
