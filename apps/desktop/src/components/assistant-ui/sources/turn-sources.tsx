import { useAuiState } from '@assistant-ui/react'
import { useMemo, useState } from 'react'

import { hostOf } from '@/components/assistant-ui/thread/work-trail-model'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { isOwnBuild } from '@/lib/brand'
import { citesIn, matchCitations, matchedIn } from '@/lib/citations'

import { openPage, SiteIcon, SourceWords, usePictures } from './card'
import { useSourceCopy } from './copy'
import { SourceButton } from './mark'
import { citedSources, messageSources, searchedPages, turnSearches, unique, type WebSource } from './model'

interface Found {
  /** The user asked to see something: the pages' pictures are laid out under the answer. */
  asksToSee: boolean
  cited: WebSource[]
  others: WebSource[]
}

const MOST = 40
const PICTURES = 4
// The same question tools/web_cite.py answers for the model.
const ASKS_TO_SEE = /(?:사진|이미지)\S{0,3}\s*(?:좀\s*)?(?:보여|보고\s*싶|볼\s*수|찾아|검색)|(?:어떻게|어떤\s*모습으로)\s*생[겼긴]|생김새|\b(?:photos?|pictures?|images?)\s+of\b|\bshow\s+me\b.{0,40}\b(?:photos?|pictures?|images?)\b|\bwhat\b.{0,40}\blooks?\s+like\b/i

const textOf = (content: unknown): string => (Array.isArray(content) ? (content as { text?: string; type: string }[]).flatMap(part => (part.type === 'text' ? (part.text ?? '') : [])).join('\n') : '')

function Pictures({ sources }: { sources: readonly WebSource[] }) {
  const { copy } = useSourceCopy()
  const pictures = usePictures(sources).slice(0, PICTURES)

  return pictures.length > 0 ? (
    <div aria-label={copy.pictures} className="source-strip" role="group">
      {pictures.map(({ image, source }) => (
        <SourceButton className="source-shot" key={source.url} sources={[source]}>
          <img alt="" src={image} />
          <span className="source-shot-from">
            <SiteIcon url={source.url} />
            <span className="source-pill-name">{hostOf(source.url)}</span>
          </span>
        </SourceButton>
      ))}
    </div>
  ) : null
}

/** Under a finished answer: its sources in one small button, which lays them all out with their pictures. */
export function TurnSources({ ids }: { ids: readonly string[] }) {
  const { copy } = useSourceCopy()
  const [open, setOpen] = useState(false)

  const signature = useAuiState(state => {
    const messages = state.thread.messages

    if (!isOwnBuild() || (state.thread.isRunning && ids.includes(messages.at(-1)?.id ?? ''))) {
      return ''
    }

    const own = messages.filter(message => ids.includes(message.id))
    const asked = messages.slice(0, messages.findIndex(message => message.id === own[0]?.id)).findLast(message => message.role === 'user')
    const question = asked ? textOf(asked.content) : ''
    const text = own.map(message => textOf(message.content)).join('\n')
    const found = unique(own.flatMap(message => messageSources(message.content)))
    // What the marks in the answer say, those the app matched included.
    const cites = citesIn(text).length > 0 || own.length === 0 ? citesIn(text) : matchedIn(matchCitations(text, searchedPages(turnSearches(messages, own.at(-1)!.id))))
    const cited = unique([...(own.length > 0 && cites.length > 0 ? citedSources(messages, own.at(-1)!.id, cites) : []), ...found.filter(source => text.includes(source.url))])
    const used = new Set(cited.map(source => source.url))

    return cited.length + found.length > 0 ? JSON.stringify({ asksToSee: ASKS_TO_SEE.test(question), cited, others: found.filter(source => !used.has(source.url)).slice(0, MOST) } satisfies Found) : ''
  })

  const found = useMemo(() => (signature ? (JSON.parse(signature) as Found) : null), [signature])
  const pictured = useMemo(() => (found?.asksToSee ? [...found.cited, ...found.others].slice(0, 8) : []), [found])

  if (!found) {
    return null
  }

  // What was only searched is worth a button too, but the count is of what the answer names.
  const shown = found.cited.length > 0 ? found.cited : found.others

  return (
    <div className="grid justify-items-start gap-2.5">
      {pictured.length > 0 && <Pictures sources={pictured} />}
      <button aria-haspopup="dialog" className="source-pill" data-slot="turn-sources" onClick={() => setOpen(true)} type="button">
        <span className="source-stack">
          {shown.slice(0, 4).map(source => (
            <SiteIcon key={source.url} url={source.url} />
          ))}
        </span>
        {copy.sources(shown.length)}
      </button>
      {open && <SourcesDialog found={found} onClose={() => setOpen(false)} />}
    </div>
  )
}

export function SourcesDialog({ found, onClose }: { found: Found; onClose: () => void }) {
  const { copy } = useSourceCopy()

  return (
    <Dialog onOpenChange={next => !next && onClose()} open>
      <DialogContent aria-describedby={undefined} bodyClassName="max-h-[min(82vh,50rem)] overflow-y-auto p-5" className="w-[min(94vw,62rem)] max-w-none">
        <DialogTitle className="mb-4 text-base font-semibold">{copy.sources(found.cited.length || found.others.length)}</DialogTitle>
        {([['cited', copy.cited], ['others', copy.another]] as const).map(([group, name]) =>
          found[group].length > 0 ? (
            <section className="mb-5" key={group}>
              {found.cited.length > 0 && <h3 className="mb-2.5 text-xs font-medium text-(--ui-text-tertiary)">{name}</h3>}
              <div className="source-grid">
                {found[group].map(source => (
                  <button className="source-card source-tile" key={source.url} onClick={() => openPage(source.url)} title={source.url} type="button">
                    <SourceWords source={source} />
                  </button>
                ))}
              </div>
            </section>
          ) : null
        )}
      </DialogContent>
    </Dialog>
  )
}
