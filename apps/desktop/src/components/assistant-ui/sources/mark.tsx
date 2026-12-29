import { useAui, useAuiState } from '@assistant-ui/react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'

import { hostOf } from '@/components/assistant-ui/thread/work-trail-model'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { isOwnBuild } from '@/lib/brand'
import { matchCitations } from '@/lib/citations'
import { ChevronLeft, ChevronRight, ExternalLink, Globe } from '@/lib/icons'

import { openInApp, openPage, SiteIcon, SourceWords, usePagesAhead } from './card'
import { useSourceCopy } from './copy'
import { citedSources, searchedPages, sourceAt, turnSearches, type WebSource } from './model'

const OPEN_MS = 220
const CLOSE_MS = 260

interface SourceButtonProps {
  at?: number
  children: ReactNode
  className?: string
  label?: string
  /** A line under the card's words. */
  note?: string
  picture?: string
  sources: readonly WebSource[]
}

/** Any mark that stands for pages: resting the pointer on it or pressing it opens their card. */
export function SourceButton({ at = 0, children, className = 'source-pill', label, note, picture, sources }: SourceButtonProps) {
  const { copy } = useSourceCopy()
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  // Opened by a press, it stays until it is dismissed.
  const pinned = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const source = sources[Math.min(index, sources.length - 1)]

  useEffect(() => () => clearTimeout(timer.current), [])

  const change = (next: boolean) => {
    clearTimeout(timer.current)
    pinned.current = next && pinned.current
    setOpen(next)
  }

  const later = (next: boolean, wait: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => !pinned.current && change(next), wait)
  }

  const hover = {
    onPointerEnter: (event: React.PointerEvent) => event.pointerType === 'mouse' && later(true, OPEN_MS),
    onPointerLeave: (event: React.PointerEvent) => event.pointerType === 'mouse' && later(false, CLOSE_MS)
  }

  if (!source) {
    return null
  }

  return (
    <Popover onOpenChange={change} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-label={`${copy.source}: ${label ?? sources.map(entry => entry.title || hostOf(entry.url)).join(', ')}`}
          className={className}
          onClick={event => {
            event.preventDefault()
            event.stopPropagation()
            clearTimeout(timer.current)
            pinned.current = !(open && pinned.current)
            setOpen(pinned.current)
          }}
          style={{ '--at': at } as React.CSSProperties}
          type="button"
          {...hover}
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(23rem,calc(100vw-2rem))] overflow-hidden rounded-2xl p-0"
        collisionPadding={12}
        onOpenAutoFocus={event => !pinned.current && event.preventDefault()}
        side="top"
        sideOffset={6}
        {...hover}
      >
        <div className="source-card max-h-[min(34rem,var(--radix-popover-content-available-height))] overflow-y-auto">
          <SourceWords key={source.url} picture={picture} source={source}>
            {note && <small className="text-xs text-(--ui-text-tertiary)">{note}</small>}
            <span className="mt-1.5 flex items-center gap-1.5">
              <Button onClick={() => openPage(source.url)} size="sm" type="button" variant="secondary">
                <ExternalLink />
                {copy.open}
              </Button>
              {window.hermesDesktop && (
                <Button aria-label={copy.inApp} onClick={() => (change(false), void openInApp(source.url))} size="icon-sm" title={copy.inApp} type="button" variant="ghost">
                  <Globe />
                </Button>
              )}
              {sources.length > 1 && (
                <span className="ms-auto flex items-center text-xs text-(--ui-text-tertiary) tabular-nums">
                  <Button aria-label={copy.previous} disabled={index === 0} onClick={() => setIndex(index - 1)} size="icon-sm" type="button" variant="ghost">
                    <ChevronLeft />
                  </Button>
                  {index + 1} / {sources.length}
                  <Button aria-label={copy.next} disabled={index >= sources.length - 1} onClick={() => setIndex(index + 1)} size="icon-sm" type="button" variant="ghost">
                    <ChevronRight />
                  </Button>
                </span>
              )}
            </span>
          </SourceWords>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** An answer that cites nothing gets marks by its content, once it is finished. */
export function useMatchedCitations(text: string, finished: boolean): string {
  const aui = useAui()

  const searches = useAuiState(state => {
    try {
      return finished && isOwnBuild() && state.message.role === 'assistant' ? turnSearches(state.thread.messages, state.message.id).map(part => part.toolCallId).join() : ''
    } catch {
      return ''
    }
  })

  return useMemo(() => (searches ? matchCitations(text, searchedPages(turnSearches(aui.thread().getState().messages, aui.message().getState().id))) : text), [aui, searches, text])
}

/** Something read from the thread around this text; text drawn outside a chat has none. */
function useThread<T>(read: (messages: readonly { content?: unknown; id: string }[], messageId: string) => T): null | T {
  const found = useAuiState(state => {
    try {
      return JSON.stringify(read(state.thread.messages, state.message.id) ?? null)
    } catch {
      return 'null'
    }
  })

  return useMemo(() => JSON.parse(found) as null | T, [found])
}

function Mark({ matched, name, sources }: { matched?: boolean; name?: string; sources: readonly WebSource[] }) {
  const { copy } = useSourceCopy()
  usePagesAhead(sources)

  return (
    <SourceButton className="source-mark" note={matched ? copy.matched : undefined} sources={sources}>
      <SiteIcon url={sources[0]!.url} />
      <span className="source-pill-name">{name || hostOf(sources[0]!.url)}</span>
      {sources.length > 1 && <span>{copy.more(sources.length - 1)}</span>}
    </SourceButton>
  )
}

/** [3] in an answer. A number no search of this chat gave stands as it did before there were marks. */
export function CitationMark({ children, cites, glued, matched }: { children: ReactNode; cites: readonly number[]; glued: boolean; matched: boolean }) {
  const sources = useThread((messages, id) => citedSources(messages, id, cites))

  return sources?.length ? <Mark matched={matched} sources={sources} /> : glued ? null : <span>[{children}]</span>
}

const SAYS_SOURCE = /^(?:\[?\d{1,3}\]?|\(?(?:출처|원문|기사|링크|참고|바로가기|source|link|ref|here)\)?)$/i

/** A link the model wrote to a page it searched for: a mark when the words are only "source" or the site's name. */
export function SourceLink({ children, fallback, href, words }: { children?: ReactNode; fallback: ReactNode; href: string; words: string }) {
  const source = useThread((messages, id) => sourceAt(messages, id, href))
  const host = hostOf(href)
  const bare = SAYS_SOURCE.test(words.trim()) || words.trim().replace(/^https?:\/\/(?:www\.)?|\/$/g, '') === host

  return source && (bare || (children && words.trim().length <= 12)) ? <Mark name={bare ? undefined : words.trim()} sources={[source]} /> : fallback
}

/** Where a picture in the answer comes from, on its corner. */
export function PictureSource({ alt, src }: { alt: string; src: string }) {
  const { copy } = useSourceCopy()
  const page = useThread((messages, id) => sourceAt(messages, id, src, true))
  const source = page ?? { cite: 0, snippet: '', title: alt, url: src }

  return (
    <span className="absolute bottom-2 left-2 z-10 max-w-[calc(100%-1rem)]">
      <SourceButton className="source-pill bg-(--background)/85! backdrop-blur-md" label={`${copy.picture} ${hostOf(source.url)}`} picture={src} sources={[{ ...source, title: source.title || alt }]}>
        <SiteIcon url={source.url} />
        <span className="source-pill-name">{hostOf(source.url)}</span>
      </SourceButton>
    </span>
  )
}
