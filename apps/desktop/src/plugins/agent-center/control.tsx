import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { type AgentPresence, type Control, getLive, sendNote, setHold, setTogether } from '@/api/agent-screen'
import { Codicon } from '@/components/ui/codicon'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { useScreenCopy } from './screen-copy'

export const LIVE_KEY = ['agent-live'] as const

/** Who is on the agent's screens. `agent` is null unless a running turn is on one: then nothing about control shows. */
export function useLive(background = false) {
  return useQuery({
    queryKey: LIVE_KEY,
    queryFn: getLive,
    refetchInterval: query => (query.state.data?.agent ? 1000 : 2500),
    refetchIntervalInBackground: background,
    retry: false
  })
}

export function useControlActions() {
  const client = useQueryClient()
  const copy = useScreenCopy()

  const change = async (hold: boolean, answer?: 'declined' | 'done', note?: string) => {
    try {
      const { held } = await setHold(hold, answer, note)
      client.setQueryData<Control>(LIVE_KEY, old => (old ? { ...old, held } : old))
      await client.invalidateQueries({ queryKey: LIVE_KEY })
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  const together = async (on: boolean) => {
    try {
      const result = await setTogether(on)
      client.setQueryData<Control>(LIVE_KEY, old => (old ? { ...old, together: result.together } : old))
      await client.invalidateQueries({ queryKey: LIVE_KEY })
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  return {
    together,
    takeOver: () => change(true),
    handBack: (note?: string) => change(false, 'done', note),
    decline: () => change(false, 'declined')
  }
}

/** Keeps a takeover alive while the app is open; the backend drops it by itself 75 s after the last sign of life. */
export function useHoldRenewal(held: boolean) {
  useEffect(() => {
    if (!held) {
      return
    }

    const timer = window.setInterval(() => void setHold(true).catch(() => undefined), 20_000)

    return () => window.clearInterval(timer)
  }, [held])
}

/** What the agent is doing, in the reader's words. */
export function useStepLabel(agent: AgentPresence | null | undefined): string {
  const copy = useScreenCopy()

  if (!agent?.step) {
    return ''
  }

  if (agent.step.startsWith('open:')) {
    return copy.steps.open(agent.step.slice(5))
  }

  const [verb = '', ...rest] = agent.step.split(' ')
  const known = (copy.steps.verbs as Record<string, string>)[verb]

  return known ? [known, rest.join(' ')].filter(Boolean).join(' · ') : agent.step
}

const ACTION = 'h-8 shrink-0 cursor-pointer rounded-full border-0 px-3.5 text-xs font-semibold transition-colors'

const ROUND =
  'grid size-8 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-(--ui-text-secondary) transition-colors hover:bg-(--ui-bg-tertiary) hover:text-foreground disabled:cursor-default disabled:opacity-40'

/**
 * The control pill: who is driving, what the agent is doing or asks for, the one next step, and a line to the agent
 * (while it works, or together with handing the screen back). Draws nothing while no agent is on a screen.
 */
export function ControlBar({ agent, held, className }: { agent: AgentPresence | null | undefined; held: boolean; className?: string }) {
  const copy = useScreenCopy()
  const { takeOver, handBack, decline, together: setJoined } = useControlActions()
  const live = useLive()
  const step = useStepLabel(agent)
  const [writing, setWriting] = useState(false)
  const [note, setNote] = useState('')
  const [told, setTold] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (told) {
      const timer = window.setTimeout(() => setTold(false), 4000)

      return () => window.clearTimeout(timer)
    }
  }, [told])

  if (!agent) {
    return null
  }

  const need = agent.need || ''
  const together = !held && !need && Boolean(live.data?.together)
  const title = need ? copy.needTitle : held ? copy.youControl : together ? copy.together : copy.agentControl
  const detail = told ? copy.told : need || (held ? copy.youControlHint : together ? copy.togetherHint : step)
  const open = held || writing

  const submit = async () => {
    const text = note.trim()

    if (busy || (!held && !text)) {
      return
    }

    setBusy(true)

    try {
      if (held) {
        await handBack(text)
      } else {
        await sendNote(text)
        setTold(true)
      }

      setNote('')
      setWriting(false)
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={cn(
        'pointer-events-auto grid max-w-full min-w-0 gap-1.5 rounded-[1.375rem] bg-(--ui-bg-elevated,var(--color-popover)) p-1.5 text-foreground shadow-[0_8px_28px_rgb(0_0_0/0.28)] ring-1',
        open && 'w-[26rem]',
        need ? 'ring-amber-500/60' : held || together ? 'ring-foreground/40' : 'ring-(--ui-stroke-secondary)',
        className
      )}
      data-slot="control-bar"
    >
      <div className="flex min-w-0 items-center gap-2 pl-1.5" role="status">
        {need ? (
          <Codicon className="shrink-0 text-amber-500" name="bell-dot" size="0.95rem" />
        ) : (
          <span className={cn('size-2 shrink-0 rounded-full', held || together ? 'bg-foreground' : 'animate-pulse bg-emerald-500')} />
        )}
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-xs font-semibold">{title}</span>
          {detail && (
            <span className={cn('text-[0.6875rem] text-(--ui-text-tertiary)', need ? 'line-clamp-2' : 'truncate')} title={detail}>
              {detail}
            </span>
          )}
        </span>
        {!held && (
          <button aria-expanded={writing} aria-label={copy.tell} className={cn(ROUND, writing && 'bg-(--ui-bg-tertiary) text-foreground')} onClick={() => setWriting(!writing)} title={copy.tell} type="button">
            <Codicon name="comment" size="0.95rem" />
          </button>
        )}
        {!held && !need && live.data?.together_allowed && (
          <button
            aria-pressed={together}
            className={cn(ACTION, 'border border-(--ui-stroke-secondary) px-3', together ? 'bg-(--color-primary)/15 text-(--color-primary)' : 'bg-transparent text-(--ui-text-secondary) hover:text-foreground')}
            onClick={() => void setJoined(!together)}
            title={together ? copy.togetherOffTitle : copy.togetherOnTitle}
            type="button"
          >
            {copy.togetherButton}
          </button>
        )}
        {need && (
          <button className={cn(ACTION, 'bg-transparent px-2.5 text-(--ui-text-secondary) hover:text-foreground')} onClick={() => void decline()} type="button">
            {copy.decline}
          </button>
        )}
        <button
          className={cn(ACTION, held ? 'bg-foreground text-background hover:bg-foreground/85' : 'bg-(--color-primary) text-(--color-primary-foreground) hover:opacity-90')}
          disabled={busy}
          onClick={() => void (held ? submit() : takeOver())}
          type="button"
        >
          {held ? (need ? copy.needDone : copy.handBack) : need ? copy.needStart : copy.takeOver}
        </button>
      </div>
      {open && (
        <div className="flex min-w-0 items-center gap-1 rounded-full bg-(--ui-bg-tertiary) pl-3">
          <input
            aria-label={held ? copy.handBackNote : copy.tell}
            autoFocus={!held}
            className="h-8 min-w-0 flex-1 border-0 bg-transparent text-xs text-foreground outline-none placeholder:text-(--ui-text-tertiary)"
            maxLength={4000}
            onChange={event => setNote(event.target.value)}
            onKeyDown={event => {
              event.stopPropagation()

              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void submit()
              } else if (event.key === 'Escape') {
                setWriting(false)
              }
            }}
            placeholder={held ? copy.handBackNote : copy.tellPlaceholder}
            value={note}
          />
          {!held && (
            <button aria-label={copy.send} className={ROUND} disabled={busy || !note.trim()} onClick={() => void submit()} title={copy.send} type="button">
              <Codicon name="send" size="0.875rem" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
