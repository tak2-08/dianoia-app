import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'

import { errorCode, getPageFrame, type PageEvent, type PageFrame, sendPageEvents } from '@/api/agent-screen'
import { copyTextToClipboard } from '@/lib/desktop-fs'
import { HERMES_CONTEXT_MENU_TRIGGER_ATTR } from '@/components/ui/context-menu'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { useScreenCopy } from './screen-copy'

export type PageInfo = Pick<PageFrame, 'loading' | 'mine' | 'title' | 'url'>
/** Something the user did that a menu may answer: where in the page (x, y) and in the view (cx, cy). */
export interface PagePointer {
  why: 'image' | 'menu' | 'none' | 'select'
  x: number
  y: number
  cx: number
  cy: number
}

type Status = 'gone' | 'live' | 'loading' | 'retrying'

const sleep = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms))

const MOVE_EVERY_MS = 60
const MAX_BACKOFF_MS = 4000

/** Follows one tab: each request waits on the backend until the page changes, so a still page costs nothing. */
function useFrames(tab: string, image: RefObject<HTMLImageElement | null>, box: RefObject<HTMLDivElement | null>, background: boolean, onSize?: (width: number, height: number) => void) {
  const [status, setStatus] = useState<Status>('loading')
  const [info, setInfo] = useState<null | PageInfo>(null)
  const [notice, setNotice] = useState('')
  const size = useRef({ width: 1280, height: 800 })
  const sized = useRef(onSize)
  sized.current = onSize

  useEffect(() => {
    let stopped = false

    setStatus('loading')
    setInfo(null)
    image.current?.removeAttribute('src')

    const follow = async () => {
      let seen = 0
      let failures = 0

      while (!stopped) {
        if (document.hidden && !background) {
          await sleep(400)

          continue
        }

        try {
          const rect = box.current?.getBoundingClientRect()

          const view =
            rect && rect.width > 80 && rect.height > 80
              ? { width: Math.round(rect.width), height: Math.round(rect.height), scale: Math.min(2, window.devicePixelRatio || 1) }
              : undefined

          const frame = await getPageFrame(tab, seen, failures || !seen ? 1 : 2.5, view)

          if (stopped) {
            return
          }

          failures = 0
          seen = frame.seq

          if (frame.image && image.current) {
            size.current = { width: frame.width, height: frame.height }
            image.current.src = frame.image
            sized.current?.(frame.width, frame.height)
          }

          if (frame.notice) {
            setNotice(frame.notice)
          }

          setStatus(frame.image || image.current?.src ? 'live' : 'loading')
          setInfo(old =>
            old && old.url === frame.url && old.title === frame.title && old.loading === frame.loading && old.mine === frame.mine
              ? old
              : { url: frame.url, title: frame.title, loading: frame.loading, mine: frame.mine }
          )
          await sleep(16)
        } catch (error) {
          if (stopped) {
            return
          }

          failures += 1

          if (errorCode(error) === 'tab_gone' && failures > 1) {
            setStatus('gone')

            return
          }

          if (failures > 2) {
            setStatus('retrying')
          }

          await sleep(Math.min(MAX_BACKOFF_MS, 250 * 2 ** Math.min(failures, 5)))
        }
      }
    }

    void follow()

    return () => {
      stopped = true
    }
  }, [background, box, image, tab])

  return { status, info, size, notice, clearNotice: () => setNotice('') }
}

/** Sends the user's input in order, one request at a time; what piles up meanwhile goes together in the next one. */
export function usePageInput(tab: string) {
  const copy = useScreenCopy()
  const queue = useRef<PageEvent[]>([])
  const busy = useRef(false)

  useEffect(() => {
    queue.current = []
  }, [tab])

  return useCallback(
    (event: PageEvent) => {
      const last = queue.current.at(-1)

      if (last?.kind === 'move' && event.kind === 'move') {
        queue.current[queue.current.length - 1] = event
      } else if (last?.kind === 'scroll' && event.kind === 'scroll') {
        queue.current[queue.current.length - 1] = { ...event, dx: (last.dx ?? 0) + (event.dx ?? 0), dy: (last.dy ?? 0) + (event.dy ?? 0) }
      } else {
        queue.current.push(event)
      }

      const flush = async () => {
        if (busy.current) {
          return
        }

        busy.current = true

        try {
          while (queue.current.length) {
            const events = queue.current
            queue.current = []
            const result = await sendPageEvents(tab, events)

            if (typeof result.text === 'string' && result.text) {
              await copyTextToClipboard(result.text)
            }
          }
        } catch (error) {
          queue.current = []

          // A tab that closed or a browser that restarts already shows in the view itself.
          if (!['browser_down', 'page_busy', 'page_refused', 'tab_gone', 'take_over'].includes(errorCode(error))) {
            notifyError(error, copy.failed, { id: 'agent-screen-input' })
          }
        } finally {
          busy.current = false
        }
      }

      void flush()
    },
    [copy.failed, tab]
  )
}

const NAMED = new Set([
  'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Backspace', 'Delete', 'End', 'Enter', 'Escape', 'Home', 'Insert', 'PageDown', 'PageUp', 'Tab'
])

const BUTTONS = ['left', 'middle', 'right'] as const
const modsOf = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) =>
  (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0)

/** A live web page. When `interactive`, it behaves like a browser: mouse, wheel, keys, copy and paste, Korean input. */
export function PageView({
  tab,
  interactive,
  onInfo,
  onShortcut,
  background = false,
  onSize,
  className,
  locked = false,
  onPointer
}: {
  tab: string
  interactive: boolean
  onInfo?: (info: null | PageInfo) => void
  /** Browser shortcuts pressed over the page (address bar, new tab, close tab). */
  onShortcut?: (name: 'address' | 'close' | 'new') => void
  /** Keep following while the window is hidden (the detached panel). */
  background?: boolean
  /** The user's own page: right click opens the app's menu, a selection or a picture offers one. */
  onPointer?: (pointer: PagePointer) => void
  /** The agent is driving and the user has not joined: a click only says so. */
  locked?: boolean
  /** The page's own size, whenever a picture arrives. */
  onSize?: (width: number, height: number) => void
  className?: string
}) {
  const copy = useScreenCopy()
  const box = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const keys = useRef<HTMLTextAreaElement>(null)
  const composing = useRef(false)
  const pressed = useRef<null | PageEvent['button']>(null)
  const movedAt = useRef(0)
  const { status, info, size, notice, clearNotice } = useFrames(tab, image, box, background, onSize)
  const send = usePageInput(tab)
  const [hint, setHint] = useState(false)

  useEffect(() => {
    if (hint) {
      const timer = window.setTimeout(() => setHint(false), 2200)

      return () => window.clearTimeout(timer)
    }
  }, [hint])

  useEffect(() => {
    onInfo?.(info)
  }, [info]) // eslint-disable-line react-hooks/exhaustive-deps

  const point = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const rect = image.current?.getBoundingClientRect()

      if (!rect?.width || !rect.height) {
        return { x: 0, y: 0 }
      }

      // The picture keeps its proportions inside the frame: leave the empty margins out.
      const scale = Math.min(rect.width / size.current.width, rect.height / size.current.height)
      const left = rect.left + (rect.width - size.current.width * scale) / 2
      const top = rect.top // shown from the top (object-top), like any browser

      return {
        x: Math.round(Math.min(Math.max((event.clientX - left) / scale, 0), size.current.width - 1)),
        y: Math.round(Math.min(Math.max((event.clientY - top) / scale, 0), size.current.height - 1))
      }
    },
    [size]
  )

  const pressedAt = useRef({ x: 0, y: 0 })

  const offer = useCallback(
    (why: PagePointer['why'], event: { clientX: number; clientY: number }) => {
      const rect = box.current?.getBoundingClientRect()

      if (onPointer && rect) {
        onPointer({ why, ...point(event), cx: Math.round(event.clientX - rect.left), cy: Math.round(event.clientY - rect.top) })
      }
    },
    [onPointer, point]
  )

  // Outside the picture too: a drag that ends elsewhere must still be let go.
  useEffect(() => {
    const onUp = (event: MouseEvent) => {
      if (pressed.current) {
        send({ kind: 'up', button: pressed.current, count: event.detail || 1, mods: modsOf(event), ...point(event) })

        if (pressed.current === 'left') {
          const dragged = Math.hypot(event.clientX - pressedAt.current.x, event.clientY - pressedAt.current.y) > 8 || event.detail > 1
          const at = { clientX: event.clientX, clientY: event.clientY }
          // The page needs a moment to take the release before its selection is read.
          window.setTimeout(() => offer(dragged ? 'select' : 'image', at), 220)
        }

        pressed.current = null
      }
    }

    const onMove = (event: MouseEvent) => {
      if (pressed.current && performance.now() - movedAt.current > 25) {
        movedAt.current = performance.now()
        send({ kind: 'move', pressed: true, button: pressed.current, mods: modsOf(event), ...point(event) })
      }
    }

    window.addEventListener('mouseup', onUp)
    window.addEventListener('mousemove', onMove)

    return () => {
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('mousemove', onMove)
    }
  }, [offer, point, send])

  // React's wheel listener is passive; the page around the view must not scroll along.
  useEffect(() => {
    const element = box.current

    if (!element || !interactive) {
      return
    }

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const unit = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? size.current.height : 1
      send({ kind: 'scroll', dx: event.deltaX * unit, dy: event.deltaY * unit, mods: modsOf(event), ...point(event) })
    }

    element.addEventListener('wheel', onWheel, { passive: false })

    return () => element.removeEventListener('wheel', onWheel)
  }, [interactive, point, send, size])

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.key === 'Process' || composing.current) {
      return
    }

    const mods = modsOf(event)
    const command = event.ctrlKey || event.metaKey
    const letter = event.key.toLowerCase()

    if (command && !event.altKey) {
      if (letter === 'v') {
        return // the paste event brings the text
      }

      const shortcut = ({ l: 'address', t: 'new', w: 'close' } as const)[letter as 'l' | 't' | 'w']

      if (shortcut) {
        event.preventDefault()
        event.stopPropagation()
        onShortcut?.(shortcut)

        return
      }

      event.preventDefault()
      event.stopPropagation()

      if (letter === 'c' || letter === 'x') {
        send({ kind: 'copy', cut: letter === 'x' })
      } else if (letter === 'r') {
        send({ kind: 'reload' })
      } else if (event.key.length === 1 || NAMED.has(event.key)) {
        send({ kind: 'key', key: event.key, mods })
      }

      return
    }

    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault()
      send({ kind: event.key === 'ArrowLeft' ? 'back' : 'forward' })
    } else if (event.key === 'F5') {
      event.preventDefault()
      send({ kind: 'reload' })
    } else if (NAMED.has(event.key) || (event.key.length === 1 && event.key.charCodeAt(0) < 127)) {
      event.preventDefault()
      event.stopPropagation()
      send({ kind: 'key', key: event.key, mods })
    }
  }

  return (
    <div
      className={cn('relative size-full min-h-0 overflow-hidden bg-white', className)}
      data-slot="page-view"
      // The right click here is the page's (or the browser's own menu), not the app's picture menu.
      {...(interactive ? { [HERMES_CONTEXT_MENU_TRIGGER_ATTR]: '' } : {})}
      onContextMenu={event => interactive && event.preventDefault()}
      ref={box}
    >
      <img
        alt={info?.title ?? ''}
        className={cn('absolute inset-0 size-full object-contain object-top select-none', status === 'retrying' && 'opacity-50')}
        draggable={false}
        onMouseDown={event => {
          if (!interactive) {
            setHint(locked)

            return
          }

          event.preventDefault()
          keys.current?.focus({ preventScroll: true })

          if (event.button > 2) {
            send({ kind: event.button === 3 ? 'back' : 'forward' })

            return
          }

          if (event.button === 2 && onPointer) {
            offer('menu', event)

            return
          }

          offer('none', event)
          pressedAt.current = { x: event.clientX, y: event.clientY }
          pressed.current = BUTTONS[event.button]
          send({ kind: 'down', button: pressed.current ?? 'left', count: event.detail || 1, mods: modsOf(event), ...point(event) })
        }}
        onMouseMove={event => {
          if (interactive && !pressed.current && performance.now() - movedAt.current > MOVE_EVERY_MS) {
            movedAt.current = performance.now()
            send({ kind: 'move', ...point(event) })
          }
        }}
        ref={image}
      />
      {hint && locked && (
        <div className="pointer-events-none absolute inset-x-4 top-4 flex justify-center">
          <span className="rounded-full bg-black/70 px-3.5 py-1.5 text-xs font-medium text-white" role="status">{copy.viewOnly}</span>
        </div>
      )}
      {interactive && (
        <textarea
          aria-label={copy.pageKeys}
          autoCapitalize="off"
          autoComplete="off"
          className="pointer-events-none absolute bottom-0 left-0 size-px resize-none border-0 p-0 opacity-0"
          onChange={event => {
            // Whatever is not a plain key: finished Korean/Japanese/Chinese text, emoji, dictation.
            if (!composing.current && event.target.value) {
              send({ kind: 'text', text: event.target.value })
              event.target.value = ''
            }
          }}
          onCompositionEnd={event => {
            composing.current = false
            send(event.data ? { kind: 'text', text: event.data } : { kind: 'compose', text: '' })
            event.currentTarget.value = ''
          }}
          onCompositionStart={() => {
            composing.current = true
          }}
          onCompositionUpdate={event => send({ kind: 'compose', text: event.data })}
          onKeyDown={onKeyDown}
          onPaste={event => {
            event.preventDefault()
            const text = event.clipboardData.getData('text/plain')

            if (text) {
              send({ kind: 'text', text })
            }
          }}
          ref={keys}
          spellCheck={false}
          tabIndex={0}
        />
      )}
      {info?.loading && (
        <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-(--color-primary)/20">
          <div className="h-full w-1/3 animate-[page-loading_1.1s_ease-in-out_infinite] bg-(--color-primary)" />
          <style>{'@keyframes page-loading{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}'}</style>
        </div>
      )}
      {status !== 'live' && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <span className="rounded-full bg-black/65 px-3.5 py-1.5 text-xs font-medium text-white">
            {status === 'gone' ? copy.tabGone : status === 'retrying' ? copy.reconnecting : copy.opening}
          </span>
        </div>
      )}
      {notice && (
        <button
          className="absolute inset-x-6 top-4 mx-auto max-w-md cursor-pointer rounded-xl border-0 bg-(--ui-bg-elevated,var(--color-popover)) px-4 py-3 text-left text-xs text-foreground shadow-[0_8px_28px_rgb(0_0_0/0.28)]"
          onClick={clearNotice}
          type="button"
        >
          <span className="block font-semibold">{copy.pageSays}</span>
          {notice}
        </button>
      )}
    </div>
  )
}
