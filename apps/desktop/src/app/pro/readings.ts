import { useStore } from '@nanostores/react'
import { useEffect, useMemo, useState } from 'react'

import { getMachineLoad } from '@/api/local-models'
import { useViewedInterval } from '@/hooks/use-viewed-interval'
import { useStoreSelector } from '@/lib/use-session-slice'
import { $proKept, $proLive, keepSpeed, type ProLive, speedOf } from '@/store/pro-meter'
import { $activeSessionId, $busy, $currentUsage, $messages, $selectedStoredSessionId, $sessionStartedAt, $turnStartedAt } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $focusedRuntimeId, $focusedSessionState, $sessionStates } from '@/store/session-states'
import type { MachineLoad, UsageStats } from '@/types/hermes'

const MACHINE_MS = 2000

export interface Readings {
  /** Seconds the agent has worked in this chat, the running turn included. */
  activeS: number
  busy: boolean
  history: readonly number[]
  live: null | ProLive
  sessionStartedAt: null | number
  usage: Partial<UsageStats>
}

const NO_HISTORY: readonly number[] = []
const NO_USAGE: Partial<UsageStats> = {}

/** The figures of the chat in focus: the main one, or the one beside it that was clicked. */
export function useReadings(): Readings {
  const focusedStored = useStore($focusedStoredSessionId)
  const selected = useStore($selectedStoredSessionId)
  const main = !focusedStored || focusedStored === selected
  const mainId = useStore($activeSessionId)
  const otherId = useStore($focusedRuntimeId)
  const other = useStore($focusedSessionState)
  const heard = useStore($proLive)[(main ? mainId : otherId) ?? '']
  const mainUsage = useStore($currentUsage)
  const mainBusy = useStore($busy)
  const mainMessages = useStore($messages)
  const mainTurn = useStore($turnStartedAt)
  const started = useStore($sessionStartedAt)
  const busy = main ? mainBusy : Boolean(other?.busy)
  const messages = main ? mainMessages : (other?.messages ?? mainMessages)
  const turnStartedAt = main ? mainTurn : (other?.turnStartedAt ?? null)
  const [now, setNow] = useState(() => Date.now())
  useViewedInterval(() => setNow(Date.now()), 1000)

  const usage = (main ? mainUsage : other?.usage) ?? NO_USAGE
  const chat = focusedStored || selected || ''
  const kept = useStore($proKept)[chat]
  // While another chat is being opened the shared figures are still the former one's: each is kept under the chat that
  // its own session belongs to.
  const session = useStoreSelector($sessionStates, all => all[(main ? mainId : otherId) ?? ''])
  const owner = session?.storedSessionId ?? ''
  const told = (session ?? { usage }).usage?.speed

  useEffect(() => {
    if (owner && told) {
      keepSpeed(owner, told)
    }
  }, [owner, told])

  const speed = useMemo(() => speedOf(kept) ?? (!owner || owner === chat ? told : undefined), [chat, kept, owner, told])
  const doneS = useMemo(() => messages.reduce((sum, message) => sum + (message.role === 'assistant' ? (message.durationS ?? 0) : 0), 0), [messages])

  return {
    // A chat opened again knows its older turns only from its messages.
    activeS: Math.max(doneS, speed?.active_s ?? 0) + (busy && turnStartedAt ? Math.max(0, now - turnStartedAt) / 1000 : 0),
    busy,
    history: heard?.history ?? NO_HISTORY,
    live: busy ? (heard?.live ?? null) : null,
    sessionStartedAt: main ? started : null,
    usage: speed === usage.speed ? usage : { ...usage, speed }
  }
}

/** How busy the PC is, asked for only while somebody looks. */
export function useMachine(): MachineLoad | null {
  const [load, setLoad] = useState<MachineLoad | null>(null)
  const ask = () => void getMachineLoad().then(setLoad, () => undefined)

  useEffect(ask, [])
  useViewedInterval(ask, MACHINE_MS)

  return load
}
