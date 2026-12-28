import { host } from '@hermes/plugin-sdk'
import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'

import { getSessionSettings, type NetMode, saveSessionSettings, type SessionChoice, type SessionSettings } from '@/api/agent-screen'
import { useComposerScope } from '@/app/chat/composer/scope'
import { useSessionView } from '@/app/chat/session-view'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { releaseTypingFocus } from '@/components/ui/keyboard-first'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { selectDesktopPaths } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'
import { $draftSessionSettings, isPlainChoice } from '@/store/session-draft-settings'

import { TEMP_HOURS, useLimitsCopy } from './limits-copy'
import { SiteList } from './net-editor'
import { openSandboxTerminal } from './sandbox-terminal'
import { $screenJump } from './screen-jump'

type Net = 'list' | 'none' | 'usual'

/** Icon, name, and on the right what is in force now. */
function Line({ children, icon, label }: { children: ReactNode; icon: string; label: string }) {
  return (
    <div className="flex min-h-9 items-center gap-2.5">
      <Codicon className="shrink-0 text-(--ui-text-tertiary)" name={icon} size="0.95rem" />
      <span className="min-w-0 flex-1 truncate text-[0.8125rem]">{label}</span>
      {children}
    </div>
  )
}

/** A quiet value that opens its choices. */
function Pick<T extends string>({ label, onChange, options, value }: { label: string; onChange: (value: T) => void; options: { id: T; label: string }[]; value: T }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={label}
          className="-mr-1.5 flex h-7 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[0.8125rem] text-(--ui-text-secondary) hover:bg-(--ui-bg-tertiary) hover:text-foreground"
          type="button"
        >
          {options.find(option => option.id === value)?.label}
          <Codicon className="opacity-50" name="chevron-down" size="0.7rem" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-32">
        <DropdownMenuRadioGroup onValueChange={next => onChange(next as T)} value={value}>
          {options.map(option => (
            <DropdownMenuRadioItem key={option.id} value={option.id}>
              {option.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Body({ choice, close, data, save }: { choice: SessionChoice; close: () => void; data?: SessionSettings; save: (next: SessionChoice) => void }) {
  const copy = useLimitsCopy()
  const set = (change: Partial<SessionChoice>) => save({ ...choice, ...change })
  const usual = data?.default ?? { on: false, hours: 24 }
  const temporary = choice.temp ?? usual.on
  const hours = choice.temp_hours ?? usual.hours
  const room = data?.room?.temp ? data.room : null
  const profileNet: NetMode = data?.net_default ?? 'all'
  const blocked = choice.blocked ?? []

  const jump = (view: 'files' | 'terminal') => {
    if (view === 'terminal') {
      openSandboxTerminal(room?.id ?? '')
    }

    $screenJump.set({ view, room: room?.id ?? '' })
    close()
    host.navigate('/agent-center?tab=screen')
  }

  const block = async () => {
    try {
      const [folder] = await selectDesktopPaths({ directories: true, multiple: false, title: copy.pickBlocked })

      if (folder) {
        set({ blocked: [...new Set([...blocked, folder])] })
      }
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  const under = 'ml-[1.6rem] grid gap-1.5 pb-2'
  const quiet = '-mr-1.5 h-6 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-xs text-(--ui-text-tertiary) hover:bg-(--ui-bg-tertiary) hover:text-foreground'
  const lasts = TEMP_HOURS.some(h => Math.abs(h - hours) < 0.01) ? TEMP_HOURS : [...TEMP_HOURS, hours].sort((a, b) => a - b)

  return (
    <div className="max-h-[min(32rem,70vh)] overflow-y-auto">
      <header className="flex h-10 items-center gap-2 px-3.5">
        <p className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">{copy.session}</p>
        {!isPlainChoice(choice) && (
          <button className={quiet} onClick={() => save({})} type="button">
            {copy.sessionReset}
          </button>
        )}
      </header>

      <div className="grid px-3.5 pb-1.5">
        <Line icon="history" label={copy.sessionTemp}>
          {temporary && (
            <Pick
              label={copy.tempAfter}
              onChange={value => set({ temp_hours: Number(value) })}
              options={lasts.map(h => ({ id: String(h), label: copy.sessionTempAfter(h) }))}
              value={String(lasts.find(h => Math.abs(h - hours) < 0.01))}
            />
          )}
          <Switch aria-label={copy.sessionTemp} checked={temporary} onCheckedChange={on => set({ temp: on === usual.on ? null : on, ...(on ? {} : { temp_hours: null }) })} />
        </Line>
        <Line icon="globe" label={copy.sessionNet}>
          {profileNet === 'none' ? (
            <span className="text-[0.8125rem] text-(--ui-text-tertiary)">{copy.sessionNetModes.none}</span>
          ) : (
            <Pick<Net>
              label={copy.sessionNet}
              onChange={net => set({ net: net === 'usual' ? null : net })}
              options={[
                { id: 'usual', label: profileNet === 'list' ? copy.sessionNetModes.allowed : copy.sessionNetModes.all },
                { id: 'list', label: copy.sessionNetModes.list },
                { id: 'none', label: copy.sessionNetModes.none }
              ]}
              value={choice.net ?? 'usual'}
            />
          )}
        </Line>
        {choice.net === 'list' && (
          <div className={under}>
            <SiteList compact domains={choice.domains ?? []} onChange={domains => set({ domains })} />
          </div>
        )}

        <Line icon="circle-slash" label={copy.sessionBlocked}>
          <button
            aria-label={copy.blockFolder}
            className="-mr-1.5 flex h-7 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 text-[0.8125rem] text-(--ui-text-secondary) hover:bg-(--ui-bg-tertiary) hover:text-foreground"
            onClick={() => void block()}
            type="button"
          >
            {blocked.length || copy.sessionBlockedNone}
            <Codicon className="opacity-60" name="add" size="0.75rem" />
          </button>
        </Line>
        {blocked.length > 0 && (
          <ul className={under}>
            {blocked.map(folder => (
              <li className="flex items-center gap-1 text-xs text-(--ui-text-secondary)" key={folder} title={folder}>
                <span className="min-w-0 flex-1 truncate">{folder}</span>
                <button aria-label={`${copy.remove}: ${folder}`} className={quiet} onClick={() => set({ blocked: blocked.filter(item => item !== folder) })} type="button">
                  <Codicon name="close" size="0.7rem" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <Line icon="shield" label={copy.sessionAsk}>
          <Switch aria-label={copy.sessionAsk} checked={Boolean(choice.ask)} onCheckedChange={ask => set({ ask })} />
        </Line>
      </div>

      <footer className="flex items-center gap-0.5 border-t border-(--ui-stroke-tertiary) px-2 py-1.5">
        <Button onClick={() => jump('files')} size="sm" variant="ghost">
          <Codicon name="folder" size="0.85rem" />
          {copy.sessionFiles}
        </Button>
        <Button onClick={() => jump('terminal')} size="sm" variant="ghost">
          <Codicon name="terminal" size="0.85rem" />
          {copy.sessionTerminal}
        </Button>
        <span className="flex-1" />
        <Button
          onClick={() => {
            close()
            host.navigate('/agent-center?tab=safety')
          }}
          size="sm"
          variant="ghost"
        >
          {copy.sessionAll}
          <Codicon className="opacity-50" name="chevron-right" size="0.75rem" />
        </Button>
      </footer>
    </div>
  )
}

/** The button beside the message box: what this one chat may do, also before it has begun. */
export function SessionSettingsButton() {
  const copy = useLimitsCopy()
  const client = useQueryClient()
  const session = useStore(useSessionView().$storedId) ?? ''
  const profile = useComposerScope().profile ?? ''
  const draft = useStore($draftSessionSettings)
  const [open, setOpen] = useState(false)
  const key = ['ac-session', profile, session]
  const query = useQuery({ queryKey: key, queryFn: () => getSessionSettings(session, profile), staleTime: 60_000, refetchInterval: open ? 5000 : false, retry: 1 })
  const { refetch } = query
  const choice = session ? (query.data?.own ?? {}) : (draft ?? {})
  const changed = !isPlainChoice(choice)

  useEffect(() => {
    if (open) {
      void refetch()
    }
  }, [open, refetch])

  const save = (next: SessionChoice) => {
    if (!session) {
      $draftSessionSettings.set(next)

      return
    }

    if (query.data) {
      client.setQueryData(key, { ...query.data, own: next })
    }

    void saveSessionSettings(session, next, profile)
      .then(data => client.setQueryData(key, data))
      .catch(error => {
        notifyError(error, copy.failed)
        void client.invalidateQueries({ queryKey: key })
      })
  }

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button aria-label={copy.session} className={cn(changed && 'text-primary')} data-testid="chat-settings-button" size="icon-sm" title={copy.session} type="button" variant="ghost">
          <Codicon name="settings" size="1rem" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-76 max-w-[calc(100vw-1rem)] overflow-hidden p-0"
        onCloseAutoFocus={event => {
          // Back to the message box, not to this button: the next key belongs to the message.
          event.preventDefault()
          releaseTypingFocus()
        }}
        side="top"
      >
        <Body choice={choice} close={() => setOpen(false)} data={query.data} save={save} />
      </PopoverContent>
    </Popover>
  )
}
