'use client'

import { type ReactNode, useCallback, useRef, useState } from 'react'

import { useResizeObserver } from '@/hooks/use-resize-observer'
import { useI18n } from '@/i18n'
import { isOwnBuild } from '@/lib/brand'
import { hostHas } from '@/lib/host-capabilities'
import { ChevronDown } from '@/lib/icons'
import { cn } from '@/lib/utils'

interface ExpandableBlockProps {
  children: ReactNode
  className?: string
  /** The content's line count, when it is code: folded by lines instead of height (our build). */
  lines?: number
}

/** Code up to this long is shown whole; longer code folds to its first lines. */
const WHOLE_LINES = 24
const FOLDED_LINES = 16

export function ExpandableBlock({ children, className, lines }: ExpandableBlockProps) {
  const innerRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const [verticalAtEnd, setVerticalAtEnd] = useState(false)
  const [horizontalOverflowing, setHorizontalOverflowing] = useState(false)
  const [horizontalAtEnd, setHorizontalAtEnd] = useState(false)
  const korean = useI18n().locale.startsWith('ko')
  const byLines = isOwnBuild() && lines !== undefined
  const folds = byLines ? lines > WHOLE_LINES : overflowing

  // Measure inside ResizeObserver timing only (layout is clean there). A
  // synchronous mount-time scrollHeight read forces a reflow per instance,
  // and a tool-heavy transcript mounts dozens of these on a session switch.
  const measure = useCallback(() => {
    const el = innerRef.current

    if (el) {
      setOverflowing(el.scrollHeight > 121)
      setVerticalAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
      // The sideways cue belongs to the browser host, whose code fences are
      // sized to their longest line (shiki-highlighter.tsx) and whose touch
      // screens show no scrollbar. Native Desktop keeps main's block.
      const hasHorizontalOverflow = hostHas('sidewaysCodeFences') && el.scrollWidth > el.clientWidth + 1

      setHorizontalOverflowing(hasHorizontalOverflow)
      setHorizontalAtEnd(!hasHorizontalOverflow || el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)
    }
  }, [])

  const handleScroll = useCallback(() => {
    const el = innerRef.current

    if (!el) {
      return
    }

    setVerticalAtEnd(el.scrollTop + el.clientHeight >= el.scrollHeight - 1)

    if (!horizontalOverflowing) {
      return
    }

    setHorizontalAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1)
  }, [horizontalOverflowing])

  useResizeObserver(measure, innerRef)

  const toggleLabel = !isOwnBuild() || !korean ? (expanded ? 'Collapse' : 'Expand') : expanded ? '접기' : '펼치기'

  const toggleByLines = () => {
    setExpanded(!expanded)

    // Folding a long block must not leave the reader somewhere below it.
    if (expanded) {
      requestAnimationFrame(() => innerRef.current?.scrollIntoView({ block: 'nearest' }))
    }
  }

  return (
    <>
      <div className="relative">
        <div
          className={cn(
            // `scrollbar-overlay` opts out of the app-wide classic thin gutters so
            // this scroller keeps platform overlay bars (no always-on track).
            // Collapsed is a 7.5rem preview; expanded is natural height so the
            // block never keeps a wheel-scroll trap inside itself.
            'scrollbar-overlay overflow-x-auto',
            byLines ? 'overflow-y-hidden' : 'overflow-y-auto',
            expanded || (byLines && !folds) ? 'max-h-none' : !byLines && 'max-h-[7.5rem]',
            className
          )}
          data-horizontal-overflow={horizontalOverflowing ? '' : undefined}
          onScroll={handleScroll}
          ref={innerRef}
          style={byLines && folds && !expanded ? { maxHeight: `calc(${FOLDED_LINES}lh + 0.625rem)` } : undefined}
        >
          {children}
        </div>
        {horizontalOverflowing && !horizontalAtEnd && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-linear-to-l from-[var(--expandable-fade-from,var(--ui-chat-surface-background))] to-transparent"
            data-slot="expandable-horizontal-fade"
          />
        )}
        {byLines && folds && !expanded && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-7 bg-linear-to-t from-[var(--expandable-fade-from,var(--ui-chat-surface-background))] to-transparent"
            data-slot="expandable-bottom-fade"
          />
        )}
        {!byLines && overflowing && !expanded && (
          // The fade is a pure overflow cue and must not intercept pointer events:
          // it spans the full bottom edge (over the horizontal scrollbar of a wide
          // code block AND the block's last line), so making it clickable killed
          // both sideways scrolling and text selection. Keep the fade
          // `pointer-events-none` and pin the only clickable target — a compact
          // toggle — to the right edge, clear of the draggable scrollbar track.
          //
          // The gradient itself only belongs there while content is clipped below
          // it: scrolled to the last line of the 7.5rem preview, there is nothing
          // left to dissolve into, so the final line draws at full opacity and the
          // expand toggle stays. An expanded block renders no fade at all.
          <div
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-0 flex h-7 justify-end',
              !verticalAtEnd &&
                'bg-linear-to-t from-[var(--expandable-fade-from,var(--ui-chat-surface-background))] to-transparent'
            )}
            data-slot="expandable-bottom-fade"
          >
            <button
              aria-expanded={expanded}
              aria-label={toggleLabel}
              className="pointer-events-auto flex h-7 w-9 cursor-pointer items-end justify-center pb-1 text-muted-foreground/70 transition-colors hover:text-foreground"
              onClick={() => setExpanded(v => !v)}
              type="button"
            >
              <ChevronDown className="size-3.5 transition-transform" />
            </button>
          </div>
        )}
      </div>
      {byLines && folds && (
        <button
          aria-expanded={expanded}
          className="flex h-8 w-full cursor-pointer items-center justify-center gap-1 text-xs text-(--ui-text-secondary) transition-colors hover:text-foreground"
          data-slot="expandable-line-toggle"
          onClick={toggleByLines}
          type="button"
        >
          {expanded ? toggleLabel : `${toggleLabel} (${korean ? `${lines}줄` : `${lines} lines`})`}
          <ChevronDown className={cn('size-3.5', expanded && 'rotate-180')} />
        </button>
      )}
      {!byLines && overflowing && expanded && (
        // Expanded content is at natural height: a bottom overlay or fade would
        // sit on the final line. The collapse control sits below the relative
        // wrapper so the sideways fade's `inset-y-0` never stretches over it.
        <div className="flex justify-end" data-slot="expandable-expanded-toggle">
          <button
            aria-expanded={expanded}
            aria-label={toggleLabel}
            className="flex h-7 w-9 cursor-pointer items-center justify-center text-muted-foreground/70 transition-colors hover:text-foreground"
            onClick={() => setExpanded(v => !v)}
            type="button"
          >
            <ChevronDown className="size-3.5 rotate-180 transition-transform" />
          </button>
        </div>
      )}
    </>
  )
}
