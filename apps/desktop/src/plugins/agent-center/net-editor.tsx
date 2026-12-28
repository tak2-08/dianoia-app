import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Input } from '@/components/ui/input'

import { useLimitsCopy } from './limits-copy'

/** Chips of allowed sites with a field to add more (several at once, separated by spaces or commas). */
export function SiteList({ domains, onChange, compact }: { domains: string[]; onChange: (next: string[]) => void; compact?: boolean }) {
  const copy = useLimitsCopy()
  const [text, setText] = useState('')

  const add = () => {
    const more = text.split(/[\s,;]+/).filter(Boolean)

    if (more.length) {
      onChange([...new Set([...domains, ...more])])
      setText('')
    }
  }

  return (
    <div className="grid gap-2">
      {domains.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {domains.map(domain => (
            <li className="inline-flex max-w-full items-center gap-1 rounded-full bg-(--ui-bg-tertiary) py-1 pr-1 pl-2.5 font-mono text-xs" key={domain}>
              <span className="truncate">{domain}</span>
              <button
                aria-label={`${copy.remove}: ${domain}`}
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent hover:bg-(--chrome-action-hover) max-sm:size-7"
                onClick={() => onChange(domains.filter(item => item !== domain))}
                type="button"
              >
                <Codicon name="close" size="0.7rem" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-(--ui-text-tertiary)">{copy.noSites}</p>
      )}
      <form
        className="flex gap-1.5"
        onSubmit={event => {
          event.preventDefault()
          event.stopPropagation()
          add()
        }}
      >
        <Input
          aria-label={copy.add}
          className="min-w-0 flex-1 font-mono max-sm:h-10 max-sm:text-base"
          onChange={event => setText(event.target.value)}
          placeholder={copy.addSite}
          spellCheck={false}
          value={text}
        />
        <Button className="max-sm:h-10" disabled={!text.trim()} size="sm" type="submit" variant="secondary">
          {copy.add}
        </Button>
      </form>
      {!compact && <p className="text-xs text-(--ui-text-tertiary)">{copy.subdomains}</p>}
    </div>
  )
}
