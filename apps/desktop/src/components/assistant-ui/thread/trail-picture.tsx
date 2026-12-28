import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { getTrailShot, type TrailPointer } from '@/api/work-trail'
import { cn } from '@/lib/utils'

import { useTrailCopy } from './work-trail-copy'

export function Shot({ alt, className, name }: { alt: string; className?: string; name: string }) {
  const copy = useTrailCopy()

  const { data, isError } = useQuery({
    queryKey: ['work-trail-shot', name],
    queryFn: () => getTrailShot(name),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: 1
  })

  if (!data) {
    return (
      <span className={cn('grid place-items-center bg-(--ui-bg-tertiary) text-[0.75rem] text-(--ui-text-tertiary)', className)}>
        {isError ? copy.noShot : <span className="sr-only">{copy.loading}</span>}
      </span>
    )
  }

  return <img alt={alt} className={cn('object-cover object-top', className)} draggable={false} src={data.image} />
}

/** The pointer travelling from where it was to where it pressed, where it shrinks and springs back, like a click. The
 *  viewBox letterboxes exactly like the picture. */
function Pointer({ at }: { at: TrailPointer }) {
  const [moved, setMoved] = useState(false)
  const tip = useRef<SVGGElement>(null)
  const unit = at.w / 1000

  useEffect(() => {
    // Two frames: the start position has to be painted before the move can be animated.
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setMoved(true))
    })

    tip.current?.animate?.(
      [{ transform: 'scale(1)' }, { transform: 'scale(0.6)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }],
      { delay: 700, duration: 420, easing: 'ease-out' }
    )

    return () => {
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [])

  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible" preserveAspectRatio="xMidYMid meet" viewBox={`0 0 ${at.w} ${at.h}`}>
      <g style={{ transform: `translate(${moved ? at.x : at.fx}px, ${moved ? at.y : at.fy}px)`, transition: 'transform 650ms ease-in-out' }}>
        {/* the tip is the origin, so it stays on the spot while the arrow shrinks and grows */}
        <g ref={tip}>
          <path
            d="M0 0 L0 18 L5 13.5 L8.4 21 L11.6 19.6 L8.3 12.3 L15 12 Z"
            fill="#111"
            stroke="#fff"
            strokeWidth="1.6"
            transform={`scale(${1.5 * unit})`}
          />
        </g>
      </g>
    </svg>
  )
}

/** A command as it was typed, then what it printed. */
function Terminal({ body, command }: { body: string; command: string }) {
  const [typed, setTyped] = useState(0)

  useEffect(() => {
    const step = Math.max(1, Math.ceil(command.length / 40))
    const timer = window.setInterval(() => setTyped(n => (n >= command.length ? n : n + step)), 16)

    return () => window.clearInterval(timer)
  }, [command])

  const done = typed >= command.length

  return (
    <div className="size-full overflow-auto rounded-lg bg-[#0f1115] p-4 text-left font-mono text-[0.75rem] leading-relaxed text-[#d6dae2]">
      <div className="whitespace-pre-wrap wrap-anywhere">
        <span className="text-[#7ee787]">$ </span>
        {command.slice(0, typed)}
        {!done && <span className="animate-pulse">▌</span>}
      </div>
      {done && <pre className="mt-2 font-mono whitespace-pre-wrap wrap-anywhere text-[#aab2c0]">{body}</pre>}
    </div>
  )
}

/** A document the agent wrote or changed; a change shows removed and added lines. */
function Document({ body, diff, path }: { body: string; diff: boolean; path: string }) {
  return (
    <div className="grid size-full grid-rows-[auto_minmax(0,1fr)] overflow-hidden rounded-lg bg-(--ui-bg-card) text-left ring-1 ring-(--ui-stroke-tertiary)">
      <div className="truncate border-b border-(--ui-stroke-tertiary) px-4 py-2 text-xs font-medium text-(--ui-text-secondary)">{path}</div>
      <pre className="m-0 overflow-auto p-4 font-mono text-[0.75rem] leading-relaxed whitespace-pre-wrap wrap-anywhere">
        {diff
          ? body.split('\n').map((line, i) => (
              <div className={cn(line.startsWith('+') && 'bg-emerald-500/12', line.startsWith('-') && 'bg-red-500/12')} key={i}>
                {line || ' '}
              </div>
            ))
          : body}
      </pre>
    </div>
  )
}

/** A step kept as words: terminal, typing or document. Fills its (positioned) parent. */
export function TrailText({ body, subject, view }: { body: string; subject: string; view: string }) {
  return (
    <div className="absolute inset-0">
      {view === 'terminal' ? (
        <Terminal body={body} command={subject} />
      ) : view === 'typing' ? (
        <Document body={body} diff={false} path="⌨" />
      ) : (
        <Document body={body} diff={view === 'diff'} path={subject} />
      )}
    </div>
  )
}

/** One saved picture, whole, with the pointer's move when the step pressed something. Fills its (positioned) parent. */
export function TrailPicture({ alt, name, pointer }: { alt: string; name: string; pointer?: TrailPointer }) {
  return (
    <div className="absolute inset-0">
      <Shot alt={alt} className="size-full rounded-lg object-contain! object-center!" name={name} />
      {pointer && pointer.w > 0 && pointer.h > 0 && <Pointer at={pointer} key={name} />}
    </div>
  )
}
