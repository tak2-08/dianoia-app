/** Help on the page being read, and the shared browser's sign-ins (hermes_cli/web_routers/local_browser_help.py). */
import { wb } from './local-manage'

export interface Picked {
  selection: string
  image: null | { src: string; alt: string; width: number; height: number }
  link: null | { href: string; text: string }
}

export type AskKind = 'ask' | 'explain' | 'summary' | 'translate'

export const pickAt = (tab: string, x = -1, y = -1) => wb<Picked>('POST', 'browser/pick', { tab, x, y })
export interface PageQuestion {
  tab: string
  kind: AskKind
  text: string
  question: string
  language: string
  /** Empty = the configured model. */
  provider: string
  model: string
  history: { question: string; answer: string }[]
}

export const askPage = (ask: PageQuestion) => wb<{ job: string }>('POST', 'browser/ask', ask, 60_000)

// What the user lets the agent have. Its browser is separate: nothing crosses over unless one of these is called.
export const shareSiteLogin = (tab: string) => wb<{ site: string; cookies: number }>('POST', 'browser/share', { tab }, 90_000)
export const inviteAgent = (tab: string) => wb<{ code: string; url: string }>('POST', 'browser/invite', { tab })
export const getInvite = () => wb<{ target: string; working: boolean }>('GET', 'browser/invite')
export const endInvite = () => wb<{ ok: boolean }>('POST', 'browser/invite/end', {})
export const getAnswer = (job: string) => wb<{ text: string; done: boolean; error: string }>('GET', `browser/ask?job=${job}`)
export const stopAnswer = (job: string) => wb<{ ok: boolean }>('POST', 'browser/ask/stop', { job })

export interface SignedInSite {
  site: string
  by: '' | 'agent' | 'shared' | 'user'
  at: number
  auto_out: boolean
  cookies: number
}

export interface Logins {
  running: boolean
  sites: SignedInSite[]
  others: { site: string; cookies: number }[]
  auto_out_all: boolean
}

export const getLogins = () => wb<Logins>('GET', 'browser/logins')
export const signOutSites = (sites: null | string[]) => wb<{ removed: number }>('POST', 'browser/logins/sign-out', { sites }, 90_000)
export const setAutoSignOut = (site: string, on: boolean) => wb<Logins>('PUT', 'browser/logins/auto-out', { site, on })

// Making a skill by showing: the user's own actions, or a video (hermes_cli/web_routers/local_teach.py).
export const getTeach = () => wb<{ on: boolean; steps: string[] }>('GET', 'teach')
export const startTeach = () => wb<{ on: boolean }>('POST', 'teach/start', {}, 90_000)
export const stopTeach = () => wb<{ steps: string[] }>('POST', 'teach/stop', {})
export const stepsFromVideo = (path: string, language: string, model?: { provider: string; model: string }) =>
  wb<{ steps: string[]; frames: number }>('POST', 'teach/video', { path, language, ...model }, 620_000)

export interface PlaybookNote {
  id: string
  title: string
  request: string
  steps: string[]
  skip: string[]
  times?: number
}

export const getNotes = () => wb<{ enabled: boolean; notes: PlaybookNote[] }>('GET', 'teach/notes')
export const removeNote = (id: string) => wb<{ ok: boolean }>('POST', 'teach/notes/remove', { id })
export const setNotesEnabled = (on: boolean) => wb<{ enabled: boolean }>('PUT', 'teach/notes/enabled', { on })
