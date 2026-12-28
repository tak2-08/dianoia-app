/** What the agent used while it worked (tools/work_trail.py): one record per tool call, pictures kept on this PC. */
import { wb } from './local-manage'

/** Where the pointer was and where it pressed, in the page's own pixels (w x h). */
export interface TrailPointer {
  x: number
  y: number
  fx: number
  fy: number
  w: number
  h: number
}

export interface TrailRecord {
  kind: 'app' | 'browser' | 'command' | 'file' | 'sandbox' | 'user'
  step: string
  target: string
  title?: string
  url?: string
  /** Name of the picture taken after the step. */
  shot?: string
  pointer?: TrailPointer
  /** Words kept instead of (or beside) a picture: output, typed text, a document. */
  body?: string
  view?: 'diff' | 'document' | 'terminal' | 'typing'
  ok: boolean
  at: number
}

export const getLiveTrail = () => wb<{ turn: string; steps: TrailRecord[] }>('GET', 'trail/live')
export const getTrail = (ids: string[]) => wb<{ calls: Record<string, TrailRecord[]> }>('POST', 'trail', { ids })
export const getTrailShot = (name: string) => wb<{ image: string }>('GET', `trail/shot?name=${encodeURIComponent(name)}`)
export const forgetTrail = (ids: string[]) => wb<{ removed: number }>('POST', 'trail/forget', { ids })
