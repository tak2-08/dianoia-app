import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import {
  type BrowserSpace,
  closeBrowserTab,
  errorCode,
  getBrowserSpaces,
  goInTab,
  keepBrowserTab,
  openBrowserTab,
  type SpaceTab,
  startBrowser
} from '@/api/agent-screen'
import { startChatWith } from '@/app/local-manage/start-chat'
import { Codicon } from '@/components/ui/codicon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { useBrowserCopy } from './browser-copy'
import { ControlBar, useLive } from './control'
import { HandOver, InviteNotice } from './hand-over'
import { LiveHistory } from './live-history'
import { $aiPrefs, AiSettings, chosenModel, ModelSelect, ModeSwitch, setAiPrefs } from './ai-prefs'
import { useAssistCopy } from './assist-copy'
import { TeachSkill } from './teach'
import { AgentInput, BrowserAssist } from './browser-assist'
import { LoginsPanel } from './logins-panel'
import { type PageInfo, type PagePointer, PageView, usePageInput } from './page-view'
import { SavedFiles } from './saved-files'

const hostOf = (url: string) => {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

const readable = (url: string) => {
  if (!url || url === 'about:blank') {
    return ''
  }

  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

const ICON =
  'grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-(--ui-text-secondary) transition-colors hover:bg-(--ui-control-hover-background) hover:text-foreground disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent'

function SiteIcon({ url }: { url: string }) {
  const [failed, setFailed] = useState('')
  const source = /^https?:/.test(url) ? `${new URL(url).origin}/favicon.ico` : ''

  return source && failed !== source ? (
    <img alt="" className="size-3.5 shrink-0 rounded-[3px]" onError={() => setFailed(source)} src={source} />
  ) : (
    <Codicon className="shrink-0 text-(--ui-text-tertiary)" name="globe" size="0.85rem" />
  )
}

function SpaceRow({ space, selected, onPick, label, hint }: { space: BrowserSpace; selected: boolean; onPick: () => void; label: string; hint: string }) {
  return (
    <button
      aria-current={selected || undefined}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2 py-1.5 text-left transition-colors max-md:w-auto max-md:shrink-0',
        selected ? 'bg-(--ui-bg-tertiary) text-foreground' : 'bg-transparent text-(--ui-text-secondary) hover:bg-(--ui-bg-tertiary)/60'
      )}
      onClick={onPick}
      type="button"
    >
      <span className={cn('relative grid size-7 shrink-0 place-items-center rounded-lg', 'bg-(--ui-bg-tertiary) text-(--ui-text-secondary)')}>
        <Codicon name={space.kind === 'user' ? 'account' : 'hubot'} size="0.9rem" />
        {space.busy && <span className="absolute -top-0.5 -right-0.5 size-2 animate-pulse rounded-full bg-emerald-500 ring-2 ring-(--ui-bg-card)" />}
      </span>
      <span className="grid min-w-0 flex-1 leading-tight">
        <span className="truncate text-[0.8125rem] font-medium">{label}</span>
        <span className="truncate text-[0.6875rem] text-(--ui-text-tertiary)">{hint}</span>
      </span>
    </button>
  )
}

/** One shared browser: your own space, plus a space for each chat whose agent has pages open. */
export function BrowserWorkspace({ className, only }: { className?: string; only?: 'agent' | 'user' }) {
  const copy = useBrowserCopy()
  const assist = useAssistCopy()
  const [pointer, setPointer] = useState<null | PagePointer>(null)
  const client = useQueryClient()
  const [spaceId, setSpaceId] = useState<null | string>(null)
  const [tabId, setTabId] = useState<null | string>(null)
  const [address, setAddress] = useState('')
  const [editing, setEditing] = useState(false)
  const [opening, setOpening] = useState(false)
  const [info, setInfo] = useState<null | PageInfo>(null)
  const addressBox = useRef<HTMLInputElement>(null)

  const query = useQuery({ queryKey: ['browser-spaces'], queryFn: getBrowserSpaces, refetchInterval: 1500, retry: 2 })
  const live = useLive()
  const agent = live.data?.agent?.surface === 'browser' ? live.data.agent : null
  const held = Boolean(agent && live.data?.held)

  // The user's browser and the agent's screens are shown in their own places.
  const spaces = (query.data?.spaces ?? []).filter(s => !only || (s.kind === 'user') === (only === 'user'))
  // Until the user picks a space: the one an agent is working in, else their own.
  const space = spaces.find(s => s.id === spaceId) ?? spaces.find(s => s.busy) ?? spaces.find(s => s.kind === 'user') ?? spaces.at(-1)
  const newest = space?.tabs.reduce<SpaceTab | undefined>((best, t) => (!best || t.changed >= best.changed ? t : best), undefined)
  const tab = space?.tabs.find(t => t.id === tabId) ?? (space?.kind === 'agent' ? newest : space?.tabs.at(-1))
  const mine = space ? space.kind !== 'agent' : only !== 'agent'
  // The agent's page is view-only while it works, unless you took over or joined in.
  const locked = Boolean(tab) && !mine && Boolean(agent) && !held && !live.data?.together
  const interactive = Boolean(tab) && !locked
  const send = usePageInput(tab?.id ?? '')
  const url = info?.url || tab?.url || ''

  useEffect(() => {
    if (!editing) {
      setAddress(readable(url))
    }
  }, [editing, url])

  const refresh = () => client.invalidateQueries({ queryKey: ['browser-spaces'] })

  const attempt = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      if (errorCode(error) !== 'tab_gone') {
        notifyError(error, copy.failed, { id: 'browser-workspace' })
      }
    } finally {
      await refresh()
    }
  }

  const newTab = (to = 'about:blank') =>
    attempt(async () => {
      setOpening(true)

      try {
        const { tab: created } = await openBrowserTab(to)
        setSpaceId('me')
        await refresh()
        setTabId(created)

        if (to === 'about:blank') {
          addressBox.current?.focus()
        }
      } finally {
        setOpening(false)
      }
    })

  const go = (to: string) =>
    tab && interactive
      ? attempt(async () => {
          const { error } = await goInTab(tab.id, to)

          if (error) {
            throw new Error(copy.notReached(error))
          }
        })
      : newTab(to)

  const close = (id: string) =>
    attempt(async () => {
      if (id === tab?.id) {
        const index = space?.tabs.findIndex(t => t.id === id) ?? -1
        setTabId((space?.tabs[index + 1] ?? space?.tabs[index - 1])?.id ?? null)
      }

      await closeBrowserTab(id)
    })

  const blank = Boolean(tab) && mine && (!url || url === 'about:blank') && !info?.loading

  // Nothing of the agent's to show: no tab row or tool bar, only what this is.
  if (only === 'agent' && !tab) {
    return (
      <div className={cn('grid min-h-0 place-items-center bg-(--ui-bg-card) p-6 text-center', className)}>
        <div className="grid justify-items-center gap-2">
          <Codicon className="text-(--ui-text-quaternary)" name="globe" size="2rem" />
          <p className="text-sm font-semibold">{query.isError ? copy.offline : copy.agentEmpty}</p>
          <p className="max-w-md text-xs text-(--ui-text-tertiary)">{query.isError ? copy.offlineHint : copy.agentEmptyHint}</p>
          <Popover>
            <PopoverTrigger asChild>
              <button className="mt-2 flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-(--ui-bg-tertiary) px-3 text-xs font-medium hover:bg-(--ui-control-hover-background)" type="button">
                <Codicon name="key" size="0.85rem" />
                {assist.logins}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-96 max-w-[90vw] p-0">
              <LoginsPanel />
            </PopoverContent>
          </Popover>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'grid min-h-0 grid-rows-[minmax(0,1fr)] overflow-hidden bg-(--ui-bg-card)',
        only === 'agent' && 'p-3',
        !only && 'md:grid-cols-[13rem_minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)]',
        className
      )}
    >
      {!only && (
      <aside className="flex min-h-0 flex-col gap-0.5 overflow-y-auto border-(--ui-stroke-tertiary) p-2 max-md:flex-row max-md:overflow-x-auto max-md:border-b md:border-r">
        {spaces.map(s => (
          <SpaceRow
            hint={s.busy ? copy.working : s.kind === 'user' ? copy.tabs(s.tabs.length) : `${copy.finished} · ${copy.tabs(s.tabs.length)}`}
            key={s.id}
            label={s.kind === 'user' ? copy.mine : s.title || copy.agentTask}
            onPick={() => {
              setSpaceId(s.id)
              setTabId(null)
            }}
            selected={s.id === space?.id}
            space={s}
          />
        ))}
        {!only && <p className="mt-auto px-2 pt-4 pb-1 text-[0.6875rem] leading-relaxed text-(--ui-text-tertiary) max-md:hidden">{copy.mineHint}</p>}
      </aside>
      )}

      <section className="grid min-h-0 min-w-0 grid-rows-[auto_auto_minmax(0,1fr)]">
        <div className="flex min-w-0 items-end gap-0.5 overflow-x-auto pt-1.5 [scrollbar-width:none]" role="tablist">
          {only === 'agent' && spaces.length > 1 && (
            <select
              aria-label={copy.agentTask}
              className="mr-1.5 mb-1 h-6 max-w-44 shrink-0 cursor-pointer rounded-md border-0 bg-(--ui-bg-tertiary) px-1.5 text-xs text-foreground outline-none"
              onChange={event => {
                setSpaceId(event.target.value)
                setTabId(null)
              }}
              value={space?.id}
            >
              {spaces.map(s => (
                <option key={s.id} value={s.id}>
                  {s.title || copy.agentTask}
                </option>
              ))}
            </select>
          )}
          {(space?.tabs ?? []).map(t => {
            const active = t.id === tab?.id

            return (
              <div
                className={cn(
                  'group flex h-8 max-w-52 min-w-24 items-center gap-1 rounded-t-lg pr-1 pl-2.5 text-xs transition-colors',
                  active ? 'bg-(--ui-bg-tertiary) text-foreground' : 'text-(--ui-text-tertiary) hover:bg-(--ui-bg-tertiary)/50 hover:text-foreground'
                )}
                key={t.id}
                onAuxClick={event => event.button === 1 && (mine || interactive) && void close(t.id)}
              >
                <button
                  aria-selected={active}
                  className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-inherit"
                  onClick={() => setTabId(t.id)}
                  role="tab"
                  title={t.url}
                  type="button"
                >
                  <SiteIcon url={t.url} />
                  <span className="truncate">{t.title || (t.url === 'about:blank' ? copy.newTab : hostOf(t.url))}</span>
                </button>
                {(mine || interactive) && (
                  <button
                    aria-label={copy.close}
                    className={cn(
                      'grid size-5 shrink-0 cursor-pointer place-items-center rounded border-0 bg-transparent text-(--ui-text-tertiary) hover:bg-(--ui-control-hover-background) hover:text-foreground focus-visible:opacity-100',
                      !active && 'opacity-0 group-hover:opacity-100'
                    )}
                    onClick={() => void close(t.id)}
                    type="button"
                  >
                    <Codicon name="close" size="0.75rem" />
                  </button>
                )}
              </div>
            )
          })}
          {mine && (
            <button aria-label={copy.newTab} className={cn(ICON, 'mb-0.5 size-7')} disabled={opening} onClick={() => void newTab()} title={copy.newTab} type="button">
              <Codicon className={cn(opening && 'animate-spin')} name={opening ? 'loading' : 'add'} size="0.9rem" />
            </button>
          )}
        </div>

        <div className={cn('flex items-center gap-0.5 bg-(--ui-bg-tertiary) px-1.5 py-1.5', only === 'agent' && 'rounded-tr-lg')}>
          <button aria-label={copy.back} className={ICON} disabled={!interactive} onClick={() => send({ kind: 'back' })} title={copy.back} type="button">
            <Codicon name="arrow-left" size="0.95rem" />
          </button>
          <button aria-label={copy.forward} className={ICON} disabled={!interactive} onClick={() => send({ kind: 'forward' })} title={copy.forward} type="button">
            <Codicon name="arrow-right" size="0.95rem" />
          </button>
          <button
            aria-label={info?.loading ? copy.stop : copy.reload}
            className={ICON}
            disabled={!interactive}
            onClick={() => send({ kind: info?.loading ? 'stop' : 'reload' })}
            title={info?.loading ? copy.stop : copy.reload}
            type="button"
          >
            <Codicon name={info?.loading ? 'close' : 'refresh'} size="0.95rem" />
          </button>
          <form
            className="mx-1 min-w-0 flex-1"
            onSubmit={event => {
              event.preventDefault()

              if (address.trim()) {
                addressBox.current?.blur()
                void go(address)
              }
            }}
          >
            <input
              aria-label={copy.address}
              className="h-8 w-full rounded-full border-0 bg-(--ui-bg-card) px-4 text-[0.8125rem] text-foreground ring-1 ring-(--ui-stroke-tertiary) outline-none placeholder:text-(--ui-text-tertiary) focus:ring-(--ui-text-tertiary) disabled:text-(--ui-text-tertiary)"
              disabled={tab ? !interactive : !mine}
              onBlur={() => setEditing(false)}
              onChange={event => setAddress(event.target.value)}
              onFocus={event => {
                setEditing(true)
                event.currentTarget.select()
              }}
              onKeyDown={event => event.key === 'Escape' && event.currentTarget.blur()}
              placeholder={copy.address}
              ref={addressBox}
              spellCheck={false}
              value={address}
            />
          </form>
          {tab && !blank && mine && <HandOver tab={tab.id} url={url} />}
          {mine && <TeachSkill className={ICON} />}
          {mine && <AiSettings className={ICON} />}
          {tab && !mine && (
            <button
              aria-label={copy.keep}
              className={ICON}
              onClick={() =>
                void attempt(() => keepBrowserTab(tab.id))
              }
              title={copy.keep}
              type="button"
            >
              <Codicon name="browser" size="0.95rem" />
            </button>
          )}
          {tab && !blank && (
            <button
              aria-label={copy.openMine}
              className={ICON}
              onClick={() => void window.hermesDesktop?.openExternal?.(url)}
              title={copy.openMine}
              type="button"
            >
              <Codicon name="link-external" size="0.95rem" />
            </button>
          )}
          <Popover>
            <PopoverTrigger asChild>
              <button aria-label={copy.files} className={ICON} title={copy.files} type="button">
                <Codicon name="desktop-download" size="0.95rem" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96 max-w-[90vw] p-0">
              <SavedFiles />
            </PopoverContent>
          </Popover>
          {only !== 'user' && !mine && (
          <Popover>
            <PopoverTrigger asChild>
              <button aria-label={assist.logins} className={ICON} title={assist.logins} type="button">
                <Codicon name="key" size="0.95rem" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-96 max-w-[90vw] p-0">
              <LoginsPanel />
            </PopoverContent>
          </Popover>
          )}
        </div>

        <div className={cn('flex min-h-0 min-w-0 flex-col', only === 'agent' && 'overflow-hidden rounded-b-lg')}>
          {tab && mine && <InviteNotice tab={tab.id} />}
          <div className="min-h-0 flex-1">
          <LiveHistory active={Boolean(agent) && !mine} surface="browser">
          {tab && !blank ? (
            <Assisting
              on={mine}
              onBack={() => send({ kind: 'back' })}
              onOpen={to => void newTab(to)}
              onPointerDone={() => setPointer(null)}
              onReload={() => send({ kind: 'reload' })}
              pointer={pointer}
              tab={tab.id}
              title={info?.title ?? tab.title}
              url={url}
            >
            <div className="relative size-full min-h-0">
              <PageView
                className={cn(!mine && 'bg-(--ui-bg-card)')}
                interactive={interactive}
                key={tab.id}
                locked={locked}
                onInfo={setInfo}
                onShortcut={name => {
                  if (name === 'address') {
                    addressBox.current?.focus()
                  } else if (name === 'new') {
                    void newTab()
                  } else {
                    void close(tab.id)
                  }
                }}
                onPointer={mine ? setPointer : undefined}
                tab={tab.id}
              />
              {!mine && (
                <div className="pointer-events-none absolute inset-x-4 bottom-4 z-20 flex justify-center">
                  <ControlBar agent={agent} className="max-w-lg" held={held} />
                </div>
              )}
            </div>
            </Assisting>
          ) : (
            <StartPage
              failed={query.isError}
              mine={mine}
              onOpen={to => void go(to)}
              onRestore={() => attempt(async () => void (await startBrowser()))}
              saved={query.data?.saved ?? 0}
            />
          )}
          </LiveHistory>
          </div>
        </div>
      </section>
    </div>
  )
}

/** The agent helpers go around the user's own pages only. */
function Assisting({ on, children, ...props }: Parameters<typeof BrowserAssist>[0] & { on: boolean }) {
  return on ? <BrowserAssist {...props}>{children}</BrowserAssist> : <>{children}</>
}

function StartPage({ mine, saved, failed, onOpen, onRestore }: { mine: boolean; saved: number; failed: boolean; onOpen: (url: string) => void; onRestore: () => Promise<void> }) {
  const copy = useBrowserCopy()
  const [restoring, setRestoring] = useState(false)
  const assist = useAssistCopy()
  const [job, setJob] = useState('')
  const prefs = useStore($aiPrefs)
  const ai = prefs.mode === 'ai'

  const submit = () => (ai ? startChatWith(job.trim(), { model: chosenModel(prefs.agentModel) }) : onOpen(job.trim()))

  return (
    <div className="grid h-full place-items-center overflow-y-auto p-8">
      <div className="grid w-full max-w-lg gap-7">
        <header className="grid gap-1.5 text-center">
          <h2 className="text-lg font-semibold tracking-tight">{failed ? copy.offline : mine ? assist.heroTitle : copy.agentEmpty}</h2>
          <p className="text-[0.8125rem] leading-relaxed text-(--ui-text-tertiary)">{failed ? copy.offlineHint : mine ? copy.startHint : null}</p>
        </header>
        {mine && (
          <>
            <div className="grid justify-items-center gap-3">
              <ModeSwitch />
              <div className="w-full">
                <AgentInput
                  autoFocus
                  icon="search"
                  large
                  onChange={setJob}
                  onSubmit={submit}
                  placeholder={ai ? assist.aiPlaceholder : assist.webPlaceholder}
                  right={
                    ai ? <ModelSelect className="max-w-40 shrink-0" label={assist.agentModel} onChange={agentModel => setAiPrefs({ agentModel })} value={prefs.agentModel} /> : null
                  }
                  value={job}
                />
              </div>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {copy.sites.map(([name, to]) => (
                <button
                  className="flex h-9 cursor-pointer items-center gap-2 rounded-full border-0 bg-(--ui-bg-tertiary) px-3.5 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-(--ui-control-hover-background)"
                  key={to}
                  onClick={() => onOpen(to)}
                  type="button"
                >
                  <SiteIcon url={to} />
                  {name}
                </button>
              ))}
              {saved > 0 && (
                <button
                  className="flex h-9 cursor-pointer items-center gap-2 rounded-full border-0 bg-(--ui-bg-tertiary) px-3.5 text-[0.8125rem] font-medium text-(--ui-text-secondary) transition-colors hover:bg-(--ui-control-hover-background) disabled:cursor-default"
                  disabled={restoring}
                  onClick={() => {
                    setRestoring(true)
                    void onRestore().finally(() => setRestoring(false))
                  }}
                  type="button"
                >
                  <Codicon className={cn(restoring && 'animate-spin')} name={restoring ? 'loading' : 'history'} size="0.9rem" />
                  {copy.restore(saved)}
                </button>
              )}
            </div>
            <div className="grid gap-1.5">
              <p className="px-1 text-xs font-medium text-(--ui-text-tertiary)">{copy.askAgent}</p>
              {copy.tryPrompts.map(prompt => (
                <button
                  className="group flex cursor-pointer items-center gap-3 rounded-xl border-0 bg-(--ui-bg-tertiary)/60 px-3.5 py-2.5 text-left text-[0.8125rem] text-(--ui-text-secondary) transition-colors hover:bg-(--ui-bg-tertiary) hover:text-foreground"
                  key={prompt}
                  onClick={() => startChatWith(prompt)}
                  type="button"
                >
                  <Codicon className="shrink-0 text-(--ui-text-tertiary)" name="hubot" size="0.95rem" />
                  <span className="min-w-0 flex-1">{prompt}</span>
                  <Codicon className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100" name="arrow-right" size="0.8rem" />
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
