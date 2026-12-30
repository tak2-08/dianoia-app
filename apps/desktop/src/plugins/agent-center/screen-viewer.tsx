import { useRef, useState } from 'react'

import type { ScreenInput, ScreenShot } from '@/api/agent-screen'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const KEYS = ['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Home', 'End', 'PageUp', 'PageDown']

function toScreen(event: { clientX: number; clientY: number; currentTarget: HTMLElement }, shot: ScreenShot) {
  const rect = event.currentTarget.getBoundingClientRect()

  return {
    x: (shot.left ?? 0) + ((event.clientX - rect.left) / rect.width) * shot.width,
    y: (shot.top ?? 0) + ((event.clientY - rect.top) / rect.height) * shot.height
  }
}

/** A live picture of a screen; while `held`, clicks, wheel and keys on it are sent through `onInput`. */
export function ScreenViewer({
  shot,
  held,
  onInput,
  empty,
  typeLabel,
  sendLabel,
  className,
  fit = false
}: {
  shot: ScreenShot | undefined
  held: boolean
  onInput: (event: ScreenInput) => void
  empty: React.ReactNode
  typeLabel: string
  sendLabel: string
  className?: string
  /** Fill the parent's height and letterbox the picture (resizable panels). */
  fit?: boolean
}) {
  const frame = useRef<HTMLDivElement>(null)
  const [typed, setTyped] = useState('')
  const image = shot?.image

  return (
    <div className={cn('grid gap-2', fit && 'h-full min-h-0 grid-rows-[minmax(0,1fr)_auto]', className)}>
      <div
        className={cn(
          'relative overflow-hidden rounded-lg bg-(--ui-bg-tertiary) outline-none ring-1 transition-shadow',
          fit && 'grid h-full min-h-0 place-items-center',
          held ? 'ring-2 ring-foreground/45' : 'ring-(--ui-stroke-tertiary)'
        )}
        onKeyDown={event => {
          if (!held || event.target !== event.currentTarget) {
            return
          }

          if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault()
            onInput({ kind: 'text', text: event.key })
          } else if (KEYS.includes(event.key)) {
            event.preventDefault()
            onInput({ kind: 'key', key: event.key })
          }
        }}
        data-slot="screen-frame"
        ref={frame}
        tabIndex={held ? 0 : -1}
      >
        {image && shot ? (
          <img
            alt=""
            className={cn('block select-none', fit ? 'max-h-full max-w-full' : 'w-full')}
            draggable={false}
            onClick={event => {
              if (held) {
                frame.current?.focus()
                onInput({ kind: 'click', ...toScreen(event, shot) })
              }
            }}
            onContextMenu={event => {
              if (held) {
                event.preventDefault()
                onInput({ kind: 'right_click', ...toScreen(event, shot) })
              }
            }}
            onDoubleClick={event => {
              if (held) {
                onInput({ kind: 'double_click', ...toScreen(event, shot) })
              }
            }}
            onWheel={event => {
              if (held) {
                onInput({ kind: 'scroll', ...toScreen(event, shot), dy: event.deltaY })
              }
            }}
            src={image}
          />
        ) : (
          <div className="grid aspect-[16/10] max-h-full place-items-center p-6 text-center text-sm text-(--ui-text-tertiary)">{empty}</div>
        )}
      </div>
      {held && (
        <form
          className="flex flex-wrap items-center gap-1.5"
          onSubmit={event => {
            event.preventDefault()

            if (typed) {
              onInput({ kind: 'text', text: typed })
              setTyped('')
            }
          }}
        >
          <Input
            className="min-w-0 flex-1 basis-60 max-sm:h-10 max-sm:text-base"
            onChange={event => setTyped(event.target.value)}
            placeholder={typeLabel}
            value={typed}
          />
          <Button className="max-sm:h-10" size="sm" type="submit">
            {sendLabel}
          </Button>
          {(['Enter', 'Backspace', 'Tab', 'Escape'] as const).map(key => (
            <Button aria-label={key} className="max-sm:size-10" key={key} onClick={() => onInput({ kind: 'key', key })} size="icon-sm" type="button" variant="ghost">
              {key === 'Backspace' ? '⌫' : key === 'Enter' ? '⏎' : key === 'Tab' ? '⇥' : 'Esc'}
            </Button>
          ))}
        </form>
      )}
    </div>
  )
}
