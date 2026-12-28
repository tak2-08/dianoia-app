/** The agent's screens (hermes_cli/web_routers/local_center.py): who is driving, the shared browser, the sandbox. */
import { capabilityScoped } from './client'
import { wb } from './local-manage'

export type Surface = 'browser' | 'sandbox' | 'user'

/** Set only while a running turn of the agent is on a screen. */
export interface AgentPresence {
  surface: Surface
  step: string
  busy: boolean
  /** What the agent asked the user to do; empty when it needs nothing. */
  need?: null | string
  since: number
  task?: null | string
}

export interface Control {
  agent: AgentPresence | null
  held: boolean
  /** Working together is on for the running turn: the user's clicks go through without taking over. */
  together?: boolean
  /** The setting that offers the working-together button at all. */
  together_allowed?: boolean
}

export interface AgentActivity {
  ts: number
  tool: 'computer_use' | 'desktop' | 'sandbox'
  workspace?: 'sandbox' | 'user'
  action: string
  target: string
  text: string
  ok: boolean
  ms: number
}

export interface SpaceTab {
  id: string
  title: string
  url: string
  changed: number
}

export interface BrowserSpace {
  id: string
  kind: 'agent' | 'user'
  title: string
  tabs: SpaceTab[]
  busy: boolean
}

export interface BrowserState extends Control {
  running: boolean
  /** Tabs of last time that come back when the browser starts. */
  saved: number
  spaces: BrowserSpace[]
}

export interface PageFrame {
  seq: number
  image: null | string
  width: number
  height: number
  url: string
  title: string
  loading: boolean
  notice: string
  mine: boolean
}

export interface PageEvent {
  kind:
    | 'back'
    | 'compose'
    | 'copy'
    | 'down'
    | 'forward'
    | 'key'
    | 'move'
    | 'reload'
    | 'scroll'
    | 'stop'
    | 'text'
    | 'up'
  x?: number
  y?: number
  dx?: number
  dy?: number
  mods?: number
  button?: 'left' | 'middle' | 'right'
  count?: number
  pressed?: boolean
  cut?: boolean
  text?: string
  key?: string
}

/** The backend's short reason (`{"detail": "…", "code": "tab_gone"}`), whatever wrapped the message on its way here. */
export function errorCode(error: unknown): string {
  return /\\?"code\\?":\s*\\?"([a-z_]+)/.exec(error instanceof Error ? error.message : String(error))?.[1] ?? ''
}

export const getLive = () => wb<Control & { tab: null | SpaceTab; last: AgentActivity | null }>('GET', 'live')
export const setHold = (hold: boolean, answer?: 'declined' | 'done', note = '') =>
  wb<{ held: boolean }>('POST', 'browser/hold', { hold, answer: answer ?? '', note })
export const setTogether = (on: boolean) => wb<{ together: boolean }>('POST', 'browser/together', { on })
export const getTogetherSetting = () => wb<{ allowed: boolean }>('GET', 'together-setting')
export const saveTogetherSetting = (on: boolean) => wb<{ allowed: boolean }>('PUT', 'together-setting', { on })
/** Words for the agent working on a screen now; it reads them after its current step. */
export const sendNote = (text: string) => wb<{ ok: boolean }>('POST', 'note', { text })

export const getBrowserSpaces = () => wb<BrowserState>('GET', 'browser/spaces')
export const startBrowser = () => wb<{ ok: boolean }>('POST', 'browser/start', undefined, 90_000)
export const openBrowserTab = (url: string) => wb<{ tab: string }>('POST', 'browser/new', { url }, 90_000)
export const goInTab = (tab: string, url: string) => wb<{ error?: string }>('POST', `browser/go?tab=${encodeURIComponent(tab)}`, { url })
export const closeBrowserTab = (tab: string) => wb<{ ok: boolean }>('POST', 'browser/close', { tab })
export const keepBrowserTab = (tab: string) => wb<{ ok: boolean }>('POST', 'browser/keep', { tab })
export const sendPageEvents = (tab: string, events: PageEvent[]) => wb<{ ok: boolean; text?: string }>('POST', 'browser/events', { tab, events })

export const getPageFrame = (tab: string, seen: number, wait: number, size?: { width: number; height: number; scale: number }) =>
  wb<PageFrame>(
    'GET',
    `browser/frame?tab=${encodeURIComponent(tab)}&seen=${seen}&wait=${wait}${size ? `&width=${size.width}&height=${size.height}&scale=${size.scale}` : ''}`
  )

// ── Sandbox ────────────────────────────────────────────────────────────────────────────────────────────

export interface SandboxWindow {
  id: string
  title: string
  bounds: { x: number; y: number; width: number; height: number }
}

export interface SandboxRun {
  ts: number
  cmd: string
  running?: boolean
  code: null | number
  ms: number
  out: string
}

export interface SandboxState extends Control {
  supported: boolean
  installed: boolean
  running: boolean
  screen: boolean
  cwd: string
  memory: null | { total_mb: number; used_mb: number; swap_total_mb: number; swap_used_mb: number }
  disk: null | { total_mb: number; used_mb: number }
  windows: SandboxWindow[]
  log: SandboxRun[]
  setup: { running: boolean; step: string; log: string[]; error: null | string; done: boolean }
  place: { dir: string; fixed: boolean; moving: boolean; done_mb: number; total_mb: number; error: null | string; left: null | string }
}

export interface SandboxFile {
  name: string
  dir: boolean
  size: number
  modified: number
}

export interface ScreenShot {
  image: null | string
  width: number
  height: number
  left?: number
  top?: number
  window?: null | { id: string; app: string; title: string }
  windows?: SandboxWindow[]
}

export type ScreenInput = {
  kind: 'click' | 'double_click' | 'key' | 'right_click' | 'scroll' | 'text'
  x?: number
  y?: number
  dy?: number
  text?: string
  key?: string
}

export const getSandboxState = () => wb<SandboxState>('GET', 'sandbox/state')
export const startSandboxSetup = (folder = '') => wb<SandboxState['setup']>('POST', 'sandbox/setup', { folder })
/** Whether the sandbox could go to a folder; `reason` is null when it could, `found` when one is there already. */
export type SandboxPlaceReason = 'comma' | 'fat32' | 'inside' | 'no_access' | 'no_drive' | 'no_space' | 'not_empty' | 'not_local' | 'same'
export interface SandboxPlace {
  dir: string
  need_mb: number
  free_mb: number
  found: boolean
  reason: null | SandboxPlaceReason
}
export const checkSandboxPlace = (folder: string) => wb<SandboxPlace>('POST', 'sandbox/place', { folder })
export const moveSandbox = (folder: string) => wb<SandboxState['place']>('POST', 'sandbox/move', { folder })
export const setSandboxPower = (on: boolean) => wb<{ running: boolean }>('POST', 'sandbox/power', { on }, 200_000)
export const resetSandbox = () => wb<{ ok: boolean }>('POST', 'sandbox/reset', undefined, 60_000)
export const launchInSandbox = (cmd: string) => wb<{ ok: boolean; error?: string }>('POST', 'sandbox/launch', { cmd }, 120_000)
export const runInSandbox = (cmd: string) => wb<{ code: number; output: string }>('POST', 'sandbox/exec', { cmd }, 3_640_000)
export const stopSandboxRuns = () => wb<{ stopped: number }>('POST', 'sandbox/stop')
export const getSandboxFiles = (path: string) => wb<{ path: string; entries: SandboxFile[] }>('GET', `sandbox/files?path=${encodeURIComponent(path)}`)
export const saveSandboxFile = (path: string) => wb<{ path: string }>('POST', 'sandbox/save', { path }, 120_000)
export const uploadToSandbox = (folder: string, files: string[]) => wb<{ sent: string[] }>('POST', 'sandbox/upload', { folder, files }, 300_000)
export interface SandboxChoice {
  memory_mb: number
  cpus: number
  disk_gb: number
  internet: boolean
  admin: boolean
}

export interface SandboxSettings extends SandboxChoice {
  disk_now_gb: number
  size_mb: number
  restart_needed: boolean
  limits: Record<'cpus' | 'disk_gb' | 'memory_mb', [number, number]>
}

export const getSandboxSettings = () => wb<SandboxSettings>('GET', 'sandbox/settings')
export const saveSandboxSettings = (choice: SandboxChoice) => wb<SandboxSettings>('PUT', 'sandbox/settings', choice)
export const restartSandbox = () => wb<SandboxSettings>('POST', 'sandbox/restart', undefined, 200_000)
export const getSandboxShot = () => wb<ScreenShot>('GET', 'sandbox/shot')
export const sendSandboxInput = (event: ScreenInput) => wb<{ ok: boolean }>('POST', 'sandbox/input', event)

// ── The one window of the user's the agent was asked to work in ──────────────────────────────────────────

export const getUserWindowShot = (maxWidth = 1280) => wb<ScreenShot>('GET', `desktop/shot?max_width=${maxWidth}`)
export const sendUserWindowInput = (event: ScreenInput & { window_id?: string }) => wb<{ ok: boolean }>('POST', 'desktop/input', event)

// ── Internet, temporary files, the user's terminal, one chat's settings ─────────────────────────────────

export type NetMode = 'all' | 'list' | 'none'
export interface NetChoice {
  mode: NetMode
  domains: string[]
  plugins: boolean
  packages: boolean
  strict: boolean
}
export interface InternetSettings {
  browser: NetChoice
  sandbox: NetChoice
  /** Addresses named by switched-on plugins and connected MCP servers. */
  plugins: { name: string; domains: string[] }[]
  packages: string[]
  denied: { host: string; ts: number }[]
}
/** `profile` empty = the profile the app shows now. */
const wbFor = <T>(profile: string, method: string, route: string, body?: unknown, timeoutMs = 30_000) =>
  window.hermesDesktop.api<T>({ ...capabilityScoped(profile || undefined), path: `/api/local/center/${route}`, method, body, timeoutMs })

export const getInternet = (profile = '') => wbFor<InternetSettings>(profile, 'GET', 'internet')
export const saveInternet = (profile: string, change: Partial<Record<'browser' | 'sandbox', NetChoice>>) =>
  wbFor<InternetSettings>(profile, 'PUT', 'internet', change, 60_000)

export interface TempFiles {
  on: boolean
  hours: number
  /** False while the machine is off: then the list is not known. */
  known: boolean
  rooms: { id: string; title: string; size: number; expires: number }[]
}
export const getTempFiles = () => wb<TempFiles>('GET', 'sandbox/temp')
export const saveTempFiles = (on: boolean, hours: number) => wb<TempFiles>('PUT', 'sandbox/temp', { on, hours })

/** Only what differs from the profile; null or missing = as the profile. */
export interface SessionChoice {
  temp?: boolean | null
  temp_hours?: null | number
  net?: 'list' | 'none' | null
  domains?: string[]
  blocked?: string[]
  ask?: boolean
}
export interface SessionSettings {
  own: SessionChoice
  default: { on: boolean; hours: number }
  net_default: NetMode
  from_parent: boolean
  room: null | { id: string; size: number; expires: null | number; temp: boolean }
}
export const getSessionSettings = (session: string, profile = '') => wbFor<SessionSettings>(profile, 'GET', `session?session=${encodeURIComponent(session)}`)
export const saveSessionSettings = (session: string, choice: SessionChoice, profile = '') =>
  wbFor<SessionSettings>(profile, 'PUT', `session?session=${encodeURIComponent(session)}`, choice)
export const sessionFiles = (what: { do: 'clear' | 'keep'; session?: string; room?: string }, profile = '') =>
  wbFor<{ ok: boolean; files?: number }>(profile, 'POST', 'session/files', what, 130_000)

export type SandboxPreview = { kind: 'other'; more: boolean } | { kind: 'picture'; image: string; more: boolean } | { kind: 'text'; text: string; more: boolean }
export const lookAtSandbox = (path: string, hidden: boolean, room: string) =>
  wb<{ path: string; entries: (SandboxFile & { modified: number })[]; more: number }>(
    'GET',
    `sandbox/files?anywhere=true&hidden=${hidden}&room=${room}&path=${encodeURIComponent(path)}`
  )
export const previewSandboxFile = (path: string, room: string) => wb<SandboxPreview>('GET', `sandbox/preview?room=${room}&path=${encodeURIComponent(path)}`, undefined, 60_000)
export const takeSandboxFile = (path: string, room: string) => wb<{ path: string }>('POST', 'sandbox/save', { path, anywhere: true, room }, 120_000)

export interface PtyOutput {
  data: string
  at: number
  lost: boolean
  alive: boolean
}
export const sandboxPty = <T = { ok: boolean }>(body: Record<string, unknown>) => wb<T>('POST', 'sandbox/pty', body, 60_000)
