import { type ReactNode, useMemo, useState } from 'react'

import { hostOf } from '@/components/assistant-ui/thread/work-trail-model'
import { FileText, Search } from '@/lib/icons'

import { SiteIcon } from './card'
import { useSourceCopy } from './copy'
import { SourceButton } from './mark'
import { resultSources, type WebCall } from './model'

const SHOWN = 6

/**
 * A web search in the chat: one line saying so, and the sites it found as pills that open their card. `fallback` is the
 * ordinary tool row, for a call that failed or found nothing.
 */
export function SearchRow({ call, fallback, result, running }: { call: WebCall; fallback: ReactNode; result: unknown; running: boolean }) {
  const { copy } = useSourceCopy()
  const [all, setAll] = useState(false)
  const found = useMemo(() => (result === undefined ? [] : resultSources(result)), [result])
  const reading = call.urls.length > 0

  if (found.length === 0 && !(running && result === undefined)) {
    return fallback
  }

  // Pages being read are known before they are; a search's are not.
  const sources = found.length > 0 ? found : call.urls.map(url => ({ cite: 0, snippet: '', title: '', url }))
  const waiting = found.length === 0

  return (
    <div aria-busy={waiting} className="source-search" data-conversation-scaffold="" data-slot="web-search-row">
      <div aria-live="polite" className="source-search-line">
        {reading ? <FileText aria-hidden /> : <Search aria-hidden />}
        <span className={waiting ? 'source-busy' : 'flex-none'}>{waiting ? (reading ? copy.reading : copy.searching) : reading ? copy.read(sources.length) : copy.searched}</span>
        {call.query && <span className="source-search-query">{call.query}</span>}
      </div>
      <div className="source-pills">
        {sources.slice(0, all ? undefined : SHOWN).map((source, at) => (
          <SourceButton at={at} key={source.url} sources={[source]}>
            <SiteIcon url={source.url} />
            <span className="source-pill-name">{source.title || hostOf(source.url)}</span>
          </SourceButton>
        ))}
        {sources.length > SHOWN && (
          <button aria-expanded={all} className="source-pill" onClick={() => setAll(!all)} type="button">
            <span className="ps-1">{all ? copy.showLess : copy.more(sources.length - SHOWN)}</span>
          </button>
        )}
        {waiting && !reading && [9, 7, 8].map((width, at) => <span aria-hidden className="source-pill" data-waiting="" key={at} style={{ width: `${width}rem`, '--at': at } as React.CSSProperties} />)}
      </div>
    </div>
  )
}
