import { atom } from 'nanostores'

import { Codecs, persistentAtom } from '@/lib/persisted'
import type { UsageStats } from '@/types/hermes'

/** PRO mode (Settings > Chat): a panel beside the chat with speed, tokens, the graphics card and times. */
export const $proMode = atom(false)

export function setProModeFromConfig(display?: { pro_mode?: boolean }): void {
  $proMode.set(display?.pro_mode === true)
}

/** Beside the tool panel as a column of its own, or under it, the two sharing one column. */
export type ProDock = 'below' | 'side'

export interface ProLayout {
  dock: ProDock
  folded: boolean
  /** Height under the tool panel, width beside it; px. */
  height: number
  width: number
}

export const PRO_WIDTH = { least: 200, most: 340, usual: 236 }
export const PRO_HEIGHT = { least: 150, most: 620, usual: 300 }

const between = (value: unknown, { least, most, usual }: typeof PRO_WIDTH) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(most, Math.max(least, value))) : usual

/** A saved layout made whole. */
export function readProLayout(value: unknown): ProLayout {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<ProLayout>

  return {
    dock: saved.dock === 'below' ? 'below' : 'side',
    folded: saved.folded === true,
    height: between(saved.height, PRO_HEIGHT),
    width: between(saved.width, PRO_WIDTH)
  }
}

export const $proLayout = persistentAtom<ProLayout>('dianoia.pro.layout.v1', readProLayout(null), Codecs.json<ProLayout>(readProLayout))

export const setProLayout = (change: Partial<ProLayout>) => $proLayout.set(readProLayout({ ...$proLayout.get(), ...change }))

/** `working`: the model call is over and its figures stand until the counters arrive, after the tools have run. */
export type ProPhase = 'reading' | 'thinking' | 'tool' | 'working' | 'writing'

export interface ProLive {
  at: number
  elapsedS: number
  phase: ProPhase
  /** Written so far in this model call. */
  tokens: number
  tps?: number
}

const PHASES: readonly unknown[] = ['reading', 'thinking', 'tool', 'working', 'writing'] satisfies ProPhase[]
const HISTORY = 90

interface Heard {
  history: number[]
  live: ProLive | null
}

/** What each running chat's model is doing right now, told by the backend twice a second (agent/speed_meter.py). */
export const $proLive = atom<Readonly<Record<string, Heard>>>({})

export function noteProLive(sessionId: string, live: unknown): void {
  const told = (live && typeof live === 'object' ? live : {}) as Record<string, unknown>

  if (!PHASES.includes(told.phase)) {
    return
  }

  const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined)
  const all = $proLive.get()
  const tps = number(told.tps)

  $proLive.set({
    ...all,
    [sessionId]: {
      history: tps === undefined || told.phase === 'working' ? (all[sessionId]?.history ?? []) : [...(all[sessionId]?.history ?? []), tps].slice(-HISTORY),
      live: { at: Date.now(), elapsedS: number(told.elapsed_s) ?? 0, phase: told.phase as ProPhase, tokens: number(told.tokens) ?? 0, tps }
    }
  })
}

/** The model call or the turn is over; the curve stays to look at. */
export function endProLive(sessionId: string): void {
  const all = $proLive.get()

  if (all[sessionId]?.live) {
    $proLive.set({ ...all, [sessionId]: { ...all[sessionId]!, live: null } })
  }
}

export type Speed = NonNullable<UsageStats['speed']>

/** One chat's measurements: the backend counts from its own start, so what earlier starts counted is kept here. */
interface Kept {
  before: Speed
  now: Speed
}

const NONE: Speed = { calls: 0 }
const MOST_KEPT = 120

const written = ({ avg_tps: rate = 0, out = 0 }: Speed) => (rate > 0 ? { out, s: out / rate } : { out: 0, s: 0 })

/** Two stretches of one chat as one; the latest answer's figures are the later stretch's. */
export function joinSpeed(before: Speed, now: Speed): Speed {
  const [one, two] = [written(before), written(now)]
  const add = (key: 'active_s' | 'wait_s' | 'write_s') => (before[key] ?? 0) + (now[key] ?? 0)
  const last = now.calls > 0 ? now : before

  return {
    ...last,
    active_s: add('active_s'),
    avg_tps: one.s + two.s > 0 ? (one.out + two.out) / (one.s + two.s) : undefined,
    calls: before.calls + now.calls,
    out: one.out + two.out,
    wait_s: add('wait_s'),
    write_s: add('write_s')
  }
}

export const $proKept = persistentAtom<Record<string, Kept>>('dianoia.pro.speed.v1', {})

export function keepSpeed(chat: string, speed: Speed): void {
  const all = $proKept.get()
  // Compression gives a running chat a new id; its counter stays the same and takes the record along.
  const former = speed.id ? Object.keys(all).find(other => other !== chat && all[other]!.now.id === speed.id) : undefined
  const { [chat]: own, ...others } = all
  const kept = own ?? (former === undefined ? undefined : all[former])

  if (own && own.now.id === speed.id && own.now.calls === speed.calls && own.now.active_s === speed.active_s) {
    return
  }

  const anew = kept && (kept.now.id && speed.id ? kept.now.id !== speed.id : speed.calls < kept.now.calls)
  const before = !kept ? NONE : anew ? joinSpeed(kept.before, kept.now) : kept.before
  const rest = Object.entries(others).filter(([id]) => id !== former)
  $proKept.set(Object.fromEntries([...rest, [chat, { before, now: speed }] as const].slice(-MOST_KEPT)))
}

export function speedOf(kept: Kept | undefined): Speed | undefined {
  return kept && joinSpeed(kept.before, kept.now)
}
