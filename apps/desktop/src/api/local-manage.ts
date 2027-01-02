import { capabilityScoped, type ProfileScope } from './client'

/** Local routes (`hermes_cli/web_routers/local_manage.py`): translation cache, memory files, skill folders. */

export interface TranslateResult {
  translations: (null | string)[]
  error: null | string
  stopped?: boolean
}

export function translateTexts(body: {
  texts: string[]
  lang: string
  provider?: string
  model?: string
  cached_only?: boolean
  refresh?: boolean
  job?: string
}): Promise<TranslateResult> {
  return window.hermesDesktop.api<TranslateResult>({
    ...capabilityScoped(),
    path: '/api/local/translate',
    method: 'POST',
    body,
    timeoutMs: body.cached_only ? 30_000 : 600_000
  })
}

/** End a running translation at the model itself, not only on screen. */
export function stopTranslateJob(job: string): Promise<{ ok: boolean }> {
  return window.hermesDesktop.api({ ...capabilityScoped(), path: '/api/local/translate/stop', method: 'POST', body: { job } })
}

export interface MemoryFile {
  id: 'memory' | 'soul' | 'user'
  name: string
  path: string
  content: string
  modified: null | number
  limit: null | number
}

export function getMemoryFiles(profile?: ProfileScope): Promise<{ files: MemoryFile[] }> {
  return window.hermesDesktop.api<{ files: MemoryFile[] }>({ ...capabilityScoped(profile), path: '/api/local/memory' })
}

export function saveMemoryFile(id: MemoryFile['id'], content: string, profile?: ProfileScope): Promise<MemoryFile> {
  return window.hermesDesktop.api<MemoryFile>({
    ...capabilityScoped(profile),
    path: '/api/local/memory',
    method: 'PUT',
    body: { id, content }
  })
}

export interface SkillTreeEntry {
  path: string
  dir: boolean
  size: number
}

export function getSkillTree(name: string, profile?: ProfileScope): Promise<{ root: string; entries: SkillTreeEntry[] }> {
  return window.hermesDesktop.api<{ root: string; entries: SkillTreeEntry[] }>({
    ...capabilityScoped(profile),
    path: `/api/local/skill/tree?name=${encodeURIComponent(name)}`
  })
}

export function getSkillFile(
  name: string,
  path: string,
  profile?: ProfileScope
): Promise<{ path: string; size: number; content: null | string }> {
  return window.hermesDesktop.api<{ path: string; size: number; content: null | string }>({
    ...capabilityScoped(profile),
    path: `/api/local/skill/file?name=${encodeURIComponent(name)}&path=${encodeURIComponent(path)}`
  })
}

export function saveSkillFile(name: string, path: string, content: string, profile?: ProfileScope): Promise<unknown> {
  return window.hermesDesktop.api({
    ...capabilityScoped(profile),
    path: '/api/local/skill/file',
    method: 'PUT',
    body: { name, path, content }
  })
}

export function deleteSkillFile(name: string, path: string, profile?: ProfileScope): Promise<unknown> {
  return window.hermesDesktop.api({
    ...capabilityScoped(profile),
    path: '/api/local/skill/file',
    method: 'DELETE',
    body: { name, path }
  })
}

export function deleteSkill(name: string, profile?: ProfileScope): Promise<{ archived_to: string }> {
  return window.hermesDesktop.api<{ archived_to: string }>({
    ...capabilityScoped(profile),
    path: '/api/local/skill',
    method: 'DELETE',
    body: { name }
  })
}

export interface FoundSkill {
  agent: string
  name: string
  description: string
  path: string
  installed: boolean
}

export function getSkillSources(profile?: ProfileScope): Promise<{ skills: FoundSkill[] }> {
  return window.hermesDesktop.api<{ skills: FoundSkill[] }>({
    ...capabilityScoped(profile),
    path: '/api/local/skill/sources'
  })
}

export function importSkillFolder(path: string, profile?: ProfileScope): Promise<{ name: string }> {
  return window.hermesDesktop.api<{ name: string }>({
    ...capabilityScoped(profile),
    path: '/api/local/skill/import',
    method: 'POST',
    body: { path }
  })
}

export function createSkill(name: string, content: string, profile?: ProfileScope): Promise<unknown> {
  return window.hermesDesktop.api({
    ...capabilityScoped(profile),
    path: '/api/skills',
    method: 'POST',
    body: { name, content }
  })
}

export interface ProjectKit {
  path: string
  instructions: { file: string; exists: boolean; content: string }
  knowledge: { name: string; size: number; modified: number; tokens: number }[]
  analysis: { exists: boolean; stale: boolean; modified: null | number; content: string }
  usage: { tokens: number; context_length: number }
  memory: { content: string }
  limits: { file_bytes: number; files: number }
}

const kitCall = <T>(method: string, route: string, body?: unknown, query = '', scope?: ProfileScope): Promise<T> =>
  window.hermesDesktop.api<T>({ ...capabilityScoped(scope), path: `/api/local/project/${route}${query}`, method, body })

/** A new, empty folder for a project in the work folder. */
export const createProjectFolder = (name: string, scope?: ProfileScope) =>
  kitCall<{ path: string }>('POST', 'folder', { name }, '', scope)

export const getProjectKit = (path: string, scope?: ProfileScope) =>
  kitCall<ProjectKit>('GET', 'kit', undefined, `?path=${encodeURIComponent(path)}`, scope)

export const saveProjectInstructions = (path: string, content: string, scope?: ProfileScope) =>
  kitCall<ProjectKit>('PUT', 'instructions', { path, content }, '', scope)

export const saveProjectMemory = (path: string, content: string) => kitCall<ProjectKit>('PUT', 'memory', { path, content })

export const saveProjectKnowledge = (path: string, name: string, content: string) =>
  kitCall<ProjectKit>('PUT', 'knowledge', { path, name, content })

export const deleteProjectKnowledge = (path: string, name: string) =>
  kitCall<ProjectKit>('DELETE', 'knowledge', { path, name })

export const getProjectKnowledge = (path: string, name: string) =>
  kitCall<{ name: string; content: null | string }>(
    'GET',
    'knowledge',
    undefined,
    `?path=${encodeURIComponent(path)}&name=${encodeURIComponent(name)}`
  )

// ── Agent Center (hermes_cli/web_routers/local_center.py) ──
export const wb = <T>(method: string, route: string, body?: unknown, timeoutMs = 30_000): Promise<T> =>
  window.hermesDesktop.api<T>({ ...capabilityScoped(), path: `/api/local/center/${route}`, method, body, timeoutMs })

export interface Safety {
  mode: string
  cron_mode: string
  deny: string[]
  smart_policy: string
  workspace: { enabled: boolean; home: string; work_dir: string; extra_roots: string[]; blocked_roots: string[] }
  remembered: { key: string; kind: 'action' | 'folder'; label: string }[]
  browsing: { dir: string; default: string; custom: boolean }
}

export type SafetyChange = Partial<{
  mode: string
  cron_mode: string
  deny: string[]
  smart_policy: string
  workspace_enabled: boolean
  extra_roots: string[]
  blocked_roots: string[]
}>

/** `profile` empty = the profile the app shows now. */
const safety = (profile: string, method: string, route: string, body?: unknown) =>
  window.hermesDesktop.api<Safety>({ ...capabilityScoped(profile || undefined), path: `/api/local/center/${route}`, method, body, timeoutMs: 30_000 })

export const getSafety = (profile = '') => safety(profile, 'GET', 'safety')
export const saveSafety = (change: SafetyChange, profile = '') => safety(profile, 'PUT', 'safety', change)
export const forgetPermission = (key: string, profile = '') => safety(profile, 'POST', 'safety/forget', { key })

export interface BrowserFiles {
  dir: string
  default: string
  custom: boolean
  files: { name: string; size: number; modified: number }[]
}

export const getBrowserDownloads = () => wb<BrowserFiles>('GET', 'browser/downloads')
export const setBrowserSaveDir = (path: string) =>
  wb<{ dir: string; default: string; custom: boolean }>('PUT', 'browser/save-dir', { path })

export interface MemorySwitches {
  memory_enabled: boolean
  user_profile_enabled: boolean
}

export const getMemorySwitches = () =>
  window.hermesDesktop.api<MemorySwitches>({ ...capabilityScoped(), path: '/api/local/memory/switches' })
export const setMemorySwitches = (body: Partial<MemorySwitches>) =>
  window.hermesDesktop.api<MemorySwitches>({ ...capabilityScoped(), path: '/api/local/memory/switches', method: 'PUT', body })

export interface MemoryBriefing {
  summary: string
  groups: { title: string; note: string; items: string[] }[]
  made: number
}

export interface MemoryBriefingState {
  briefing: MemoryBriefing | null
  stale: boolean
  count: number
  error?: null | string
}

export const getMemoryBriefing = () =>
  window.hermesDesktop.api<MemoryBriefingState>({ ...capabilityScoped(), path: '/api/local/memory/briefing' })
export const makeMemoryBriefing = (lang: string) =>
  window.hermesDesktop.api<MemoryBriefingState>({
    ...capabilityScoped(),
    path: '/api/local/memory/briefing',
    method: 'POST',
    body: { lang }
  })

export interface ActivityJob {
  id: string
  name: string
  enabled: boolean
  state: null | string
  schedule: string
  next_run: null | string
  last_run: null | string
  last_status: null | string
  last_error: null | string
}

export const getActivity = () => wb<{ jobs: ActivityJob[]; browser_held: boolean }>('GET', 'activity')
export const actOnJob = (id: string, action: 'pause' | 'resume') => wb<{ ok: boolean }>('POST', 'activity/job', { id, action })

export interface SavedPlan {
  name: string
  title: string
  modified: number
  content: string
}

export const getPlans = (path: string) => wb<{ plans: SavedPlan[] }>('GET', `plans?path=${encodeURIComponent(path)}`)
