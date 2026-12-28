import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useRef, useState } from 'react'

import { getLiveTrail, type TrailRecord } from '@/api/work-trail'
import { TrailPicture, TrailText } from '@/components/assistant-ui/thread/trail-picture'
import { Codicon } from '@/components/ui/codicon'
import { cn } from '@/lib/utils'

import { useScreenCopy } from './screen-copy'

const ROUND =
  'grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-(--ui-text-secondary) transition-colors hover:bg-(--ui-bg-tertiary) hover:text-foreground disabled:cursor-default disabled:opacity-35'

/**
 * The live view with a way back: a slider over the pictures of the running turn. New steps are added at the end while
 * you look at an older one, so you can walk forward through them; "Live" returns to the screen as it is now.
 */
export function LiveHistory({
  active,
  surface,
  children,
  className
}: {
  /** An agent is on this surface now. */
  active: boolean
  surface: 'browser' | 'sandbox'
  children: ReactNode
  className?: string
}) {
  const copy = useScreenCopy()
  const [at, setAt] = useState<null | number>(null)
  const kept = useRef<{ turn: string; steps: TrailRecord[] }>({ turn: '', steps: [] })

  const query = useQuery({
    queryKey: ['work-trail-live'],
    queryFn: getLiveTrail,
    enabled: active,
    refetchInterval: 1200,
    retry: false
  })

  // The turn may end while you are looking back: what you were reading stays until you return to live.
  if (query.data?.turn) {
    kept.current = query.data
  }

  const turn = kept.current.turn
  // Commands and documents belong to the agent computer's story, like its screen.
  const kinds = surface === 'sandbox' ? ['sandbox', 'command', 'file', 'user'] : ['browser', 'user']
  const steps = kept.current.steps.filter(step => (step.shot || step.body) && kinds.includes(step.kind))

  useEffect(() => {
    setAt(null)
  }, [turn, surface])

  const index = at === null ? null : Math.min(at, steps.length - 1)
  const step = index === null ? undefined : steps[index]
  const shown = steps.length > 0 && (active || step !== undefined)

  const label = (row: TrailRecord) =>
    row.step === 'press' ? copy.pressed(row.target) : row.body ? row.target || copy.steps.verbs.type : row.title || copy.steps.verbs.look

  const go = (next: number) => setAt(next >= steps.length ? null : Math.max(0, next))

  return (
    <div className={cn('grid size-full min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto]', className)}>
      <div className="relative min-h-0 min-w-0">
        {children}
        {step && (
          <div className="absolute inset-0 z-10 bg-neutral-200 p-1 dark:bg-neutral-900">
            <div className="relative size-full">
              {step.body && step.view && !(step.view === 'typing' && step.shot) ? (
                <TrailText body={step.body} key={`${step.at}`} subject={step.target} view={step.view} />
              ) : (
                <TrailPicture alt={label(step)} key={step.shot} name={step.shot!} pointer={step.pointer} />
              )}
            </div>
            <span className="pointer-events-none absolute top-3 left-3 max-w-[80%] truncate rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">
              {copy.lookingBack} · {label(step)}
            </span>
          </div>
        )}
      </div>
      {shown && (
        <div
          className="flex min-w-0 items-center gap-1 px-2 py-1"
          onKeyDown={event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              event.stopPropagation()
              go((index ?? steps.length) + (event.key === 'ArrowLeft' ? -1 : 1))
            }
          }}
        >
          <button aria-label={copy.earlier} className={ROUND} disabled={index === 0} onClick={() => go((index ?? steps.length) - 1)} title={copy.earlier} type="button">
            <Codicon name="chevron-left" size="0.9rem" />
          </button>
          <button aria-label={copy.later} className={ROUND} disabled={index === null} onClick={() => go((index ?? steps.length) + 1)} title={copy.later} type="button">
            <Codicon name="chevron-right" size="0.9rem" />
          </button>
          <input
            aria-label={copy.history}
            className="mx-1 h-1 min-w-0 flex-1 cursor-pointer accent-primary"
            max={steps.length}
            min={0}
            onChange={event => go(Number(event.target.value))}
            type="range"
            value={index ?? steps.length}
          />
          <span className="shrink-0 text-[0.6875rem] text-(--ui-text-tertiary) tabular-nums">
            {index === null ? steps.length : index + 1}/{steps.length}
          </span>
          <button
            className={cn(
              'ml-1 inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2.5 text-[0.6875rem] font-semibold',
              index === null ? 'bg-emerald-500/15 text-emerald-500' : 'bg-(--color-primary) text-(--color-primary-foreground)'
            )}
            onClick={() => setAt(null)}
            type="button"
          >
            <span className={cn('size-1.5 rounded-full', index === null ? 'animate-pulse bg-emerald-500' : 'bg-current')} />
            {index === null ? copy.liveNow : copy.backToLive}
          </button>
        </div>
      )}
    </div>
  )
}
