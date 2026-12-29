import './sources.css'

import { type ReactNode, useEffect, useState } from 'react'

import { openBrowserTab } from '@/api/agent-screen'
import { hostOf } from '@/components/assistant-ui/thread/work-trail-model'
import { Favicon } from '@/components/ui/favicon'
import { openExternalLink } from '@/lib/external-link'
import { Globe } from '@/lib/icons'
import { notifyError } from '@/store/notifications'

import { useSourceCopy } from './copy'
import type { WebSource } from './model'

type PageInfo = Awaited<ReturnType<NonNullable<NonNullable<typeof window.hermesDesktop>['resolvePageCard']>>>

const NOTHING: PageInfo = { description: '', image: '', published: '', site: '', title: '' }
const known = new Map<string, PageInfo>()
const asked = new Map<string, Promise<PageInfo>>()

/** The page's own picture and summary, once for each page. */
function pageOf(url: string): Promise<PageInfo> {
  let answer = asked.get(url)

  if (!answer) {
    answer = (window.hermesDesktop?.resolvePageCard?.(url) ?? Promise.resolve(NOTHING)).catch(() => NOTHING)
    asked.set(url, answer)
    void answer.then(page => known.set(url, page))
  }

  return answer
}

/** Gets the cards of an answer's marks ready, so that a picture is there when its card opens. */
export function usePagesAhead(sources: readonly WebSource[]): void {
  const urls = sources.map(source => source.url).join('\n')

  useEffect(() => {
    const timer = setTimeout(() => urls.split('\n').filter(Boolean).slice(0, 4).forEach(url => void pageOf(url)), 1200)

    return () => clearTimeout(timer)
  }, [urls])
}

/** The pictures of these pages, in order, as they arrive. */
export function usePictures(sources: readonly WebSource[]): { image: string; source: WebSource }[] {
  const [found, setFound] = useState<Record<string, string>>({})

  useEffect(() => {
    let live = true

    for (const { url } of sources) {
      void pageOf(url).then(page => live && page.image && setFound(before => ({ ...before, [url]: page.image })))
    }

    return () => {
      live = false
    }
  }, [sources])

  return sources.flatMap(source => (found[source.url] ? { image: found[source.url]!, source } : []))
}

function usePage(url: string): { page?: PageInfo; waiting: boolean } {
  const [page, setPage] = useState(() => known.get(url))

  useEffect(() => {
    let live = true
    void pageOf(url).then(found => live && setPage(found))

    return () => {
      live = false
    }
  }, [url])

  return { page, waiting: !page }
}

export function SiteIcon({ url }: { url: string }) {
  return (
    <span aria-hidden className="source-icon">
      <Favicon fallback={<Globe className="size-full opacity-60" />} url={url} />
    </span>
  )
}

function day(published: string, locale: string): string {
  const date = /^\d{4}-\d{2}/.test(published) ? new Date(published) : null

  return date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date) : ''
}

const longer = (one = '', two = '') => (one.length >= Math.min(60, two.length) ? one : two)

/** One page: its picture, where it is from, what it is about. `picture` is one the answer itself shows. */
export function SourceWords({ children, picture, source }: { children?: ReactNode; picture?: string; source: WebSource }) {
  const { locale } = useSourceCopy()
  const { page, waiting } = usePage(source.url)
  const [broken, setBroken] = useState('')
  const image = picture || page?.image || ''
  const date = day(page?.published ?? '', locale)
  const host = hostOf(source.url)

  return (
    <>
      {((image && image !== broken) || (waiting && !picture)) && (
        <span className="source-picture" data-waiting={image ? undefined : ''} data-whole={picture ? '' : undefined}>
          {image && <img alt="" onError={() => setBroken(image)} referrerPolicy="no-referrer" src={image} />}
        </span>
      )}
      <span className="source-words">
        <span className="source-from">
          <SiteIcon url={source.url} />
          <span>{[page?.site && page.site.toLowerCase() !== host ? page.site : '', host, date].filter(Boolean).join(' · ')}</span>
        </span>
        <b className="source-title">{source.title || page?.title || host}</b>
        <span className="source-about">{longer(page?.description, source.snippet)}</span>
        {children}
      </span>
    </>
  )
}

export const openPage = (url: string) => openExternalLink(url)

export async function openInApp(url: string): Promise<void> {
  try {
    await openBrowserTab(url)
    window.location.hash = '#/browser-space'
  } catch (error) {
    notifyError(error, hostOf(url))
  }
}
