/** How the browser uses AI: what the search box does, and which model answers where. */
import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { atom } from 'nanostores'
import { useState } from 'react'

import { getGlobalModelOptions } from '@/api/models'
import { Codicon } from '@/components/ui/codicon'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandItemCheck, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { displayModelName, modelDisplayParts } from '@/lib/model-status-label'
import { cn } from '@/lib/utils'

import { useAssistCopy } from './assist-copy'

export interface AiPrefs {
  /** What the start page's box does: give the agent the words as a job, or open a search. */
  mode: 'ai' | 'web'
  /** Model for jobs handed to the agent from the browser; empty = the chat's model. */
  agentModel: string
  /** Model for summaries, translation and the side chat; empty = the configured one. */
  pageModel: string
}

const KEY = 'hermes.browser.ai'
const DEFAULTS: AiPrefs = { mode: 'ai', agentModel: '', pageModel: '' }

const read = (): AiPrefs => {
  try {
    return { ...DEFAULTS, ...(JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Partial<AiPrefs>) }
  } catch {
    return DEFAULTS
  }
}

export const $aiPrefs = atom<AiPrefs>(read())

export function setAiPrefs(change: Partial<AiPrefs>): void {
  const next = { ...$aiPrefs.get(), ...change }
  $aiPrefs.set(next)

  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // the choice holds until the app closes
  }
}

/** A stored choice as {provider, model}; undefined for the default. */
export function chosenModel(value: string): undefined | { provider: string; model: string } {
  if (!value) {
    return undefined
  }

  try {
    const [provider, model] = JSON.parse(value) as string[]

    return provider && model ? { provider, model } : undefined
  } catch {
    return undefined
  }
}

export function ModelSelect({ value, onChange, label, className }: { value: string; onChange: (value: string) => void; label: string; className?: string }) {
  const copy = useAssistCopy()
  const [open, setOpen] = useState(false)
  const options = useQuery({ queryKey: ['translate-model-options'], queryFn: () => getGlobalModelOptions(), staleTime: 5 * 60_000, retry: false })
  const providers = (options.data?.providers ?? []).filter(row => row.models?.length && row.authenticated !== false)
  const chosen = chosenModel(value)
  const standard = options.data?.model ? displayModelName(options.data.model) : ''

  const pick = (next: string) => {
    onChange(next)
    setOpen(false)
  }

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <button
          aria-label={label}
          className={cn(
            'inline-flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-xs text-(--ui-text-tertiary) outline-none transition-colors hover:bg-(--ui-control-hover-background) hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring aria-expanded:bg-(--ui-control-active-background) aria-expanded:text-foreground',
            className
          )}
          title={label}
          type="button"
        >
          <span className="min-w-0 truncate">{chosen ? displayModelName(chosen.model) : copy.modelDefault}</span>
          <Codicon className="shrink-0 opacity-60" name="chevron-down" size="0.7rem" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 max-w-[90vw] p-1" onKeyDown={event => event.stopPropagation()} variant="menu">
        <Command variant="menu">
          <CommandInput autoFocus placeholder={copy.modelSearch} />
          <CommandList>
            <CommandEmpty>{options.isLoading ? copy.modelLoading : copy.modelNone}</CommandEmpty>
            <CommandItem className="gap-2 py-1.5 text-xs" onSelect={() => pick('')} value={copy.modelDefault}>
              <span className="grid min-w-0">
                <span className="truncate font-medium">{copy.modelDefault}</span>
                {standard && <span className="truncate text-[0.6875rem] text-(--ui-text-tertiary)">{standard}</span>}
              </span>
              <CommandItemCheck checked={!chosen} />
            </CommandItem>
            {providers.map(row => (
              <CommandGroup heading={row.name} key={row.slug}>
                {row.models?.map(name => {
                  const parts = modelDisplayParts(name)

                  return (
                    <CommandItem
                      className="gap-2 py-1.5 text-xs"
                      key={name}
                      onSelect={() => pick(JSON.stringify([row.slug, name]))}
                      title={name}
                      value={`${row.slug} ${row.name} ${name}`}
                    >
                      <span className="min-w-0 truncate">{parts.name}</span>
                      {parts.tag && (
                        <span className="shrink-0 rounded bg-(--ui-bg-tertiary) px-1 text-[0.625rem] text-(--ui-text-tertiary)">{parts.tag}</span>
                      )}
                      <CommandItemCheck checked={chosen?.provider === row.slug && chosen.model === name} />
                    </CommandItem>
                  )
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

export function ModeSwitch({ className }: { className?: string }) {
  const copy = useAssistCopy()
  const { mode } = useStore($aiPrefs)

  return (
    <div className={cn('inline-flex rounded-xl bg-(--ui-bg-tertiary) p-1', className)} role="radiogroup">
      {([['ai', copy.modeAi, 'hubot'], ['web', copy.modeWeb, 'globe']] as const).map(([id, label, icon]) => (
        <button
          aria-checked={mode === id}
          className={cn(
            'flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border-0 px-3 text-xs font-semibold transition-colors',
            mode === id ? 'bg-(--ui-bg-elevated,var(--color-popover)) text-foreground shadow-sm' : 'bg-transparent text-(--ui-text-tertiary) hover:text-foreground'
          )}
          key={id}
          onClick={() => setAiPrefs({ mode: id })}
          role="radio"
          type="button"
        >
          <Codicon name={icon} size="0.8rem" />
          {label}
        </button>
      ))}
    </div>
  )
}

/** The browser's AI settings, from the tool bar. */
export function AiSettings({ className }: { className: string }) {
  const copy = useAssistCopy()
  const prefs = useStore($aiPrefs)

  const row = (label: string, hint: string, value: string, set: (value: string) => void) => (
    <div className="grid gap-1">
      <span className="text-xs font-medium">{label}</span>
      <ModelSelect className="h-8 w-full justify-between bg-(--ui-bg-tertiary) px-2 text-foreground" label={label} onChange={set} value={value} />
      <span className="text-[0.6875rem] leading-snug text-(--ui-text-tertiary)">{hint}</span>
    </div>
  )

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button aria-label={copy.aiSettings} className={className} title={copy.aiSettings} type="button">
          <Codicon name="settings" size="0.95rem" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-72 max-w-[90vw] gap-3 p-3">
        <ModeSwitch className="justify-self-start" />
        {row(copy.agentModel, copy.agentModelHint, prefs.agentModel, agentModel => setAiPrefs({ agentModel }))}
        {row(copy.pageModel, copy.pageModelHint, prefs.pageModel, pageModel => setAiPrefs({ pageModel }))}
      </PopoverContent>
    </Popover>
  )
}
