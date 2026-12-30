import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import {
  checkSandboxPlace,
  getSandboxSettings,
  getSandboxShot,
  getSandboxState,
  getUserWindowShot,
  launchInSandbox,
  moveSandbox,
  resetSandbox,
  restartSandbox,
  runInSandbox,
  type SandboxChoice,
  type SandboxPlace,
  type SandboxRun,
  saveSandboxSettings,
  type SandboxState,
  sendSandboxInput,
  sendUserWindowInput,
  setSandboxPower,
  startSandboxSetup,
  stopSandboxRuns
} from '@/api/agent-screen'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { revealDesktopPath, selectDesktopPaths } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { notify, notifyError } from '@/store/notifications'

import { BrowserWorkspace } from './browser-workspace'
import { ControlBar } from './control'
import { useLimitsCopy } from './limits-copy'
import { LiveHistory } from './live-history'
import { SandboxFiles } from './sandbox-files'
import { SandboxTerminal } from './sandbox-terminal'
import { useScreenCopy } from './screen-copy'
import { $screenJump } from './screen-jump'
import { ScreenViewer } from './screen-viewer'
import { TempSettings } from './temp-files'

type View = 'browser' | 'files' | 'screen' | 'terminal'

const STATE_KEY = ['ac-sandbox'] as const
const FIELD =
  'h-9 min-w-0 flex-1 border-0 bg-transparent font-mono text-[0.8125rem] text-foreground outline-none placeholder:font-sans placeholder:text-(--ui-text-tertiary) max-sm:text-base'

const megabytes = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)}GB` : `${n}MB`)

function Meter({ used, total, label }: { used: number; total: number; label: string }) {
  const share = total > 0 ? Math.min(1, used / total) : 0

  return (
    <span className="grid w-24 gap-1 text-[0.6875rem] text-(--ui-text-tertiary) tabular-nums" title={`${label} ${megabytes(used)} / ${megabytes(total)}`}>
      <span className="flex justify-between gap-2">
        {label}
        <span className="text-(--ui-text-secondary)">{megabytes(used)}</span>
      </span>
      <span className="h-1 overflow-hidden rounded-full bg-(--ui-bg-tertiary)">
        <span className={cn('block h-full rounded-full transition-[width]', share > 0.85 ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${share * 100}%` }} />
      </span>
    </span>
  )
}

/** Asks for a folder and says at once when the sandbox cannot go there. Null = nothing to do. */
function usePickPlace() {
  const copy = useScreenCopy()

  return async (): Promise<null | SandboxPlace> => {
    try {
      const [folder] = await selectDesktopPaths({ directories: true, title: copy.placePick })

      if (!folder) {
        return null
      }

      const place = await checkSandboxPlace(folder)

      if (place.reason) {
        const space = place.reason === 'no_space' ? ` ${copy.placeSpace(megabytes(place.need_mb), megabytes(place.free_mb))}` : ''
        notify({ kind: 'error', title: copy.placeRefused, message: `${place.dir}\n${copy.placeWhy[place.reason]}${space}` })

        return null
      }

      return place
    } catch (error) {
      notifyError(error, copy.failed)

      return null
    }
  }
}

function Moving({ place }: { place: SandboxState['place'] }) {
  const copy = useScreenCopy()
  const share = place.total_mb > 0 ? Math.min(1, place.done_mb / place.total_mb) : 0

  return (
    <div className="grid h-full place-items-center p-6 text-center">
      <div className="grid w-full max-w-sm justify-items-center gap-2">
        <p className="text-sm font-semibold">{copy.moving}</p>
        <span aria-label={copy.moving} aria-valuenow={Math.round(share * 100)} className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-(--ui-bg-tertiary)" role="progressbar">
          <span className="block h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${share * 100}%` }} />
        </span>
        <p className="text-xs text-(--ui-text-tertiary) tabular-nums">
          {megabytes(place.done_mb)} / {megabytes(place.total_mb)}
        </p>
        <p className="text-xs text-(--ui-text-tertiary)">{copy.movingHint}</p>
      </div>
    </div>
  )
}

function Setup({ state }: { state: SandboxState }) {
  const copy = useScreenCopy()
  const client = useQueryClient()
  const pick = usePickPlace()
  const [chosen, setChosen] = useState<null | SandboxPlace>(null)
  const { setup } = state

  const run = async () => {
    try {
      await startSandboxSetup(chosen?.dir)
      await client.invalidateQueries({ queryKey: STATE_KEY })
    } catch (error) {
      notifyError(error, copy.installFailed)
    }
  }

  return (
    <section className="grid justify-items-center gap-5 rounded-2xl bg-(--ui-bg-card) px-6 py-12 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-emerald-500/12 text-emerald-500">
        <Codicon name="vm" size="1.6rem" />
      </span>
      <div className="grid max-w-md gap-1.5">
        <h2 className="text-lg font-semibold tracking-tight">{copy.installTitle}</h2>
        <p className="text-[0.8125rem] leading-relaxed text-(--ui-text-tertiary)">{copy.installBody}</p>
      </div>
      <ul className="flex max-w-lg flex-wrap justify-center gap-1.5">
        {copy.installFacts.map(fact => (
          <li className="rounded-full bg-(--ui-bg-tertiary) px-3 py-1 text-xs text-(--ui-text-secondary)" key={fact}>
            {fact}
          </li>
        ))}
      </ul>
      <div className="grid max-w-full justify-items-center gap-1">
        <p className="flex max-w-full items-center gap-2 text-xs text-(--ui-text-tertiary)">
          {copy.place}
          <span className="min-w-0 truncate text-(--ui-text-secondary)" title={chosen?.dir ?? state.place.dir}>
            {chosen?.dir ?? state.place.dir}
          </span>
          {!state.place.fixed && (
            <Button disabled={setup.running} onClick={() => void pick().then(place => place && setChosen(place))} size="sm" variant="ghost">
              {copy.placeChange}
            </Button>
          )}
        </p>
        {chosen?.found && <p className="text-xs text-(--ui-text-tertiary)">{copy.placeFound}</p>}
      </div>
      <Button disabled={setup.running} loading={setup.running} onClick={() => void run()}>
        {setup.running ? copy.installing : copy.install}
      </Button>
      {setup.running && setup.log.length > 0 && <p className="font-mono text-xs text-(--ui-text-tertiary)">{setup.log.at(-1)}</p>}
      {setup.error && (
        <p className="max-w-md text-xs text-destructive">
          {copy.installFailed}: {setup.error}
        </p>
      )}
    </section>
  )
}

function Run({ run }: { run: SandboxRun }) {
  const copy = useScreenCopy()

  return (
    <li className="grid gap-0.5">
      <p className="flex items-start gap-2">
        <span className={cn('shrink-0 select-none', run.running ? 'animate-pulse text-(--color-primary)' : run.code === 0 ? 'text-emerald-400' : 'text-red-400')}>❯</span>
        <span className="min-w-0 flex-1 break-words whitespace-pre-wrap text-zinc-100">{run.cmd}</span>
        {!run.running && run.code !== 0 && run.code !== null && <span className="shrink-0 text-red-400/80">{copy.exitCode(run.code)}</span>}
      </p>
      {(run.out || !run.running) && <pre className="pl-4 break-words whitespace-pre-wrap text-zinc-400">{run.out.replace(/\n+$/, '') || copy.noOutput}</pre>}
    </li>
  )
}

function Terminal({ state, refresh }: { state: SandboxState; refresh: () => void }) {
  const copy = useScreenCopy()
  const [cmd, setCmd] = useState('')
  const [recall, setRecall] = useState(-1)
  const list = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)
  const runs = [...state.log].reverse()
  const active = state.log.some(run => run.running)
  const signature = `${runs.length}:${runs.at(-1)?.ts}:${runs.at(-1)?.out.length}`

  useEffect(() => {
    if (atEnd.current) {
      list.current?.scrollTo({ top: list.current.scrollHeight })
    }
  }, [signature])

  const submit = () => {
    const text = cmd.trim()

    if (!text) {
      return
    }

    setCmd('')
    setRecall(-1)
    atEnd.current = true
    void runInSandbox(text)
      .catch(error => notifyError(error, copy.failed))
      .finally(refresh)
    window.setTimeout(refresh, 150)
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] bg-[#16181d]">
      <div
        className="min-h-0 overflow-y-auto overscroll-contain px-4 py-3 font-mono text-xs leading-relaxed select-text"
        onScroll={event => {
          const box = event.currentTarget
          atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40
        }}
        ref={list}
      >
        {runs.length === 0 ? (
          <p className="font-sans text-zinc-500">{copy.noCommands}</p>
        ) : (
          <ol className="grid gap-2.5">
            {runs.map(run => (
              <Run key={run.ts} run={run} />
            ))}
          </ol>
        )}
      </div>
      <form
        className="flex items-center gap-2 border-t border-white/8 px-4 py-1.5"
        onSubmit={event => {
          event.preventDefault()
          submit()
        }}
      >
        <span className="max-w-40 shrink-0 truncate font-mono text-xs text-emerald-400" title={state.cwd}>
          {state.cwd.replace('/home/agent', '~')}
        </span>
        <input
          aria-label={copy.commandPlaceholder}
          className={cn(FIELD, 'text-zinc-100')}
          onChange={event => setCmd(event.target.value)}
          onKeyDown={event => {
            const past = state.log.map(run => run.cmd)

            if ((event.key === 'ArrowUp' && recall < past.length - 1) || (event.key === 'ArrowDown' && recall >= 0)) {
              event.preventDefault()
              const next = recall + (event.key === 'ArrowUp' ? 1 : -1)
              setRecall(next)
              setCmd(next < 0 ? '' : (past[next] ?? ''))
            } else if (event.key === 'c' && event.ctrlKey && active && !window.getSelection()?.toString()) {
              event.preventDefault()
              void stopSandboxRuns().finally(refresh)
            }
          }}
          placeholder={copy.commandPlaceholder}
          spellCheck={false}
          value={cmd}
        />
        {active && (
          <button
            className="flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-red-500/15 px-3 text-xs font-medium text-red-400 hover:bg-red-500/25"
            onClick={() =>
              void stopSandboxRuns()
                .catch(error => notifyError(error, copy.failed))
                .finally(refresh)
            }
            type="button"
          >
            <Codicon name="debug-stop" size="0.8rem" />
            {copy.stopRuns}
          </button>
        )}
      </form>
    </div>
  )
}

function Screen({ interactive }: { interactive: boolean }) {
  const copy = useScreenCopy()
  const [program, setProgram] = useState('')

  const shot = useQuery({ queryKey: ['ac-sandbox-shot'], queryFn: getSandboxShot, refetchInterval: interactive ? 700 : 1200, refetchIntervalInBackground: false, retry: false })

  return (
    <div className="grid h-full min-h-0 grid-rows-[minmax(0,1fr)_auto] gap-2 p-2">
      <ScreenViewer
        empty={copy.emptyScreen}
        fit
        held={interactive}
        onInput={event =>
          void sendSandboxInput(event)
            .then(() => window.setTimeout(() => void shot.refetch(), 120))
            .catch(error => notifyError(error, copy.failed, { id: 'agent-screen-input' }))
        }
        sendLabel={copy.send}
        shot={shot.data?.windows?.length ? shot.data : undefined}
        typeLabel={copy.typeHere}
      />
      <form
        className="flex items-center gap-2 rounded-lg bg-(--ui-bg-tertiary) pr-1 pl-3"
        onSubmit={event => {
          event.preventDefault()

          if (program.trim()) {
            void launchInSandbox(program.trim())
              .then(result => {
                if (!result.ok) {
                  throw new Error(result.error || copy.failed)
                }

                setProgram('')
              })
              .catch(error => notifyError(error, copy.failed))
          }
        }}
      >
        <input className={FIELD} onChange={event => setProgram(event.target.value)} placeholder={copy.openPlaceholder} spellCheck={false} value={program} />
        <Button size="sm" type="submit" variant="ghost">
          {copy.open}
        </Button>
      </form>
    </div>
  )
}

const steps = (low: number, high: number, all: number[]) => all.filter(n => n >= low && n <= high)

/** RAM, processors, disk and what the agent may do in its machine. */
function Settings({ running, place, onApplied, onMove }: { running: boolean; place: SandboxState['place']; onApplied: () => void; onMove: () => void }) {
  const copy = useScreenCopy()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['ac-sandbox-settings'], queryFn: getSandboxSettings, staleTime: 0 })
  const limits = useLimitsCopy()
  const navigate = useNavigate()
  const [restarting, setRestarting] = useState(false)
  const data = query.data

  if (!data) {
    return <div className="h-40 animate-pulse" />
  }

  const save = async (change: Partial<SandboxChoice>) => {
    const { memory_mb, cpus, disk_gb, internet, admin } = data

    try {
      client.setQueryData(['ac-sandbox-settings'], await saveSandboxSettings({ memory_mb, cpus, disk_gb, internet, admin, ...change }))
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  const choice = (name: 'cpus' | 'disk_gb' | 'memory_mb', label: string, options: number[], show: (n: number) => string) => (
    <label className="flex items-center justify-between gap-3 text-xs font-medium">
      {label}
      <select
        className="h-7 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-tertiary) px-2 text-xs text-foreground"
        onChange={event => void save({ [name]: Number(event.target.value) })}
        value={data[name]}
      >
        {[...new Set([...steps(...data.limits[name], options), data[name]])].sort((a, b) => a - b).map(n => (
          <option key={n} value={n}>
            {show(n)}
          </option>
        ))}
      </select>
    </label>
  )

  const toggle = (name: 'admin' | 'internet', label: string, hint: string) => (
    <label className="flex items-center justify-between gap-3 text-xs font-medium">
      <span className="grid">
        {label}
        <span className="text-[0.6875rem] font-normal text-(--ui-text-tertiary)">{hint}</span>
      </span>
      <Switch aria-label={label} checked={data[name]} onCheckedChange={on => void save({ [name]: on })} />
    </label>
  )

  return (
    <div className="grid gap-3 p-3.5">
      <p className="text-[0.8125rem] font-semibold">{copy.settings}</p>
      {choice('memory_mb', copy.setMemory, [512, 1024, 2048, 3072, 4096, 8192], megabytes)}
      {choice('cpus', copy.setCpus, [1, 2, 4, 6, 8], String)}
      {choice('disk_gb', copy.setDisk, [10, 20, 30, 40, 64], n => `${n}GB`)}
      <p className="flex items-center justify-between gap-3 text-xs font-medium">
        {copy.setInternet}
        <Button
          onClick={() => {
            onApplied()
            navigate('/agent-center?tab=safety')
          }}
          size="xs"
          variant="text"
        >
          {limits.sessionAll}
        </Button>
      </p>
      {toggle('admin', copy.setAdmin, copy.setAdminHint)}
      {data.disk_now_gb > data.disk_gb && <p className="text-[0.6875rem] text-amber-500">{copy.setShrink(data.disk_now_gb)}</p>}
      {running && data.restart_needed ? (
        <Button
          loading={restarting}
          onClick={() => {
            setRestarting(true)
            void restartSandbox()
              .then(next => client.setQueryData(['ac-sandbox-settings'], next))
              .catch(error => notifyError(error, copy.failed))
              .finally(() => {
                setRestarting(false)
                onApplied()
              })
          }}
          size="sm"
        >
          {copy.setRestart}
        </Button>
      ) : (
        <p className="text-[0.6875rem] text-(--ui-text-tertiary)">{copy.setNextStart}</p>
      )}
      <TempSettings />
      <div className="grid gap-1.5 border-t border-(--ui-stroke-tertiary) pt-3">
        <p className="flex justify-between gap-3 text-xs font-medium">
          {copy.place}
          <span className="font-normal text-(--ui-text-tertiary) tabular-nums">{megabytes(data.size_mb)}</span>
        </p>
        <p className="text-[0.6875rem] break-all text-(--ui-text-tertiary) select-text">{place.dir}</p>
        <div className="flex gap-2">
          <Button onClick={() => void revealDesktopPath(place.dir).catch(error => notifyError(error, copy.failed))} size="sm" variant="secondary">
            {copy.placeOpen}
          </Button>
          {!place.fixed && (
            <Button onClick={onMove} size="sm" variant="secondary">
              {copy.placeMove}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

export function ScreenTab() {
  const copy = useScreenCopy()
  const client = useQueryClient()
  const [view, setView] = useState<null | View>(null)
  const [switching, setSwitching] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [target, setTarget] = useState<null | SandboxPlace>(null)
  const wasMoving = useRef(false)
  const limits = useLimitsCopy()
  const [mine, setMine] = useState(false)
  const [startRoom, setStartRoom] = useState('')
  const jump = useStore($screenJump)

  // The chat-settings button asked for this chat's files or a terminal.
  useEffect(() => {
    if (jump) {
      setView(jump.view)
      setMine(jump.view === 'terminal')
      setStartRoom(jump.room)
      $screenJump.set(null)
    }
  }, [jump])
  const pick = usePickPlace()

  const query = useQuery({
    queryKey: STATE_KEY,
    queryFn: getSandboxState,
    refetchInterval: q => (q.state.data?.setup.running || q.state.data?.place.moving || q.state.data?.log.some(run => run.running) || q.state.data?.agent ? 1000 : 2500)
  })

  const data = query.data
  const agent = data?.agent ?? null
  const onUserWindow = agent?.surface === 'user'

  const userShot = useQuery({
    queryKey: ['ac-user-window'],
    queryFn: () => getUserWindowShot(1280),
    enabled: onUserWindow,
    refetchInterval: 1200,
    refetchIntervalInBackground: false,
    retry: false
  })

  const refresh = () => void client.invalidateQueries({ queryKey: STATE_KEY })
  const place = data?.place

  useEffect(() => {
    if (wasMoving.current && place && !place.moving) {
      if (place.error) {
        notify({ kind: 'error', title: copy.moveFailed, message: place.error })
      } else {
        notify({ kind: 'success', title: copy.moved, message: place.left ? `${place.dir}\n${copy.moveLeft(place.left)}` : place.dir })
      }

      void client.invalidateQueries({ queryKey: ['ac-sandbox-settings'] })
    }

    wasMoving.current = Boolean(place?.moving)
  }, [client, copy, place])

  const power = async (on: boolean) => {
    setSwitching(true)

    try {
      await setSandboxPower(on)
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setSwitching(false)
      refresh()
    }
  }

  if (!data) {
    return <div className="h-96 animate-pulse rounded-2xl bg-(--ui-bg-card)" />
  }

  const { running } = data
  const ready = data.supported && data.installed
  const agentHere = agent?.surface === 'sandbox' ? agent : null
  // Where the agent is working now, unless the user chose a view. The browser is there with or without the machine.
  const shown: View = data.place.moving ? 'terminal' : view ?? (agent?.surface === 'browser' || !ready ? 'browser' : data.windows.length ? 'screen' : 'terminal')

  const machine = !data.supported ? (
    <p className="p-6 text-sm text-(--ui-text-tertiary)">{copy.notSupported}</p>
  ) : data.place.moving ? (
    <Moving place={data.place} />
  ) : !data.installed ? (
    <Setup state={data} />
  ) : null

  return (
    <div className="grid gap-4">
      {onUserWindow && (
        <section className="grid gap-3 rounded-2xl bg-(--ui-bg-card) p-3">
          <ControlBar agent={agent} className="justify-self-start shadow-none" held={data.held} />
          <ScreenViewer
            empty="…"
            held={data.held}
            onInput={event =>
              void sendUserWindowInput({ ...event, window_id: userShot.data?.window?.id })
                .then(() => window.setTimeout(() => void userShot.refetch(), 200))
                .catch(error => notifyError(error, copy.failed, { id: 'agent-screen-input' }))
            }
            sendLabel={copy.send}
            shot={userShot.data}
            typeLabel={copy.typeHere}
          />
        </section>
      )}

      <section className="overflow-hidden rounded-2xl bg-(--ui-bg-card) ring-1 ring-(--ui-stroke-tertiary)">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-0 flex-1 basis-56">
            <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold">
              {copy.sandboxTitle}
              {/* On or off is about the Linux machine; the browser view works without it. */}
              {(running || shown !== 'browser') && (
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[0.6875rem] font-medium',
                    running ? 'bg-emerald-500/12 text-emerald-500' : 'bg-(--ui-bg-tertiary) text-(--ui-text-tertiary)'
                  )}
                >
                  {running ? copy.on : copy.off}
                </span>
              )}
            </h2>
            <p className="text-xs leading-snug text-(--ui-text-tertiary)">{copy.sandboxHint}</p>
          </div>
          {running && data.memory && <Meter label={copy.ram} total={data.memory.total_mb} used={data.memory.used_mb} />}
          {running && data.disk && <Meter label={copy.disk} total={data.disk.total_mb} used={data.disk.used_mb} />}
          {ready && !data.place.moving && (
            <Popover onOpenChange={setSettingsOpen} open={settingsOpen}>
              <PopoverTrigger asChild>
                <Button aria-label={copy.settings} size="icon-sm" title={copy.settings} variant="ghost">
                  <Codicon name="settings-gear" size="1rem" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="max-h-[min(38rem,80vh)] w-80 overflow-y-auto p-0">
                <Settings
                  onApplied={refresh}
                  onMove={() => {
                    setSettingsOpen(false)
                    void pick().then(setTarget)
                  }}
                  place={data.place}
                  running={running}
                />
              </PopoverContent>
            </Popover>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label={copy.moreActions} size="icon-sm" variant="ghost">
                <Codicon name="ellipsis" size="1rem" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={switching || data.place.moving} onSelect={() => void power(!running)}>
                {running ? copy.powerOff : copy.powerOn}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={data.place.moving} onSelect={() => setConfirming(true)}>{copy.reset}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <div className="flex flex-wrap items-center gap-3 border-t border-(--ui-stroke-tertiary) px-3 py-2">
          <SegmentedControl<View>
            onChange={setView}
            options={(['browser', 'terminal', 'files', 'screen'] as const).map(id => ({ id, label: copy.views[id] }))}
            value={shown}
          />
          {shown === 'terminal' && running && (
            <SegmentedControl
              onChange={id => setMine(id === 'mine')}
              options={[
                { id: 'log', label: limits.logView },
                { id: 'mine', label: limits.mine }
              ]}
              value={mine ? 'mine' : 'log'}
            />
          )}
          <span className="flex-1" />
          {shown !== 'browser' && !(shown === 'terminal' && mine) && running && <ControlBar agent={agentHere} className="shadow-none" held={data.held} />}
        </div>

        <div className="h-[min(36rem,calc(100vh-20rem))] min-h-80 border-t border-(--ui-stroke-tertiary)">
          {shown === 'browser' ? (
            <BrowserWorkspace className="h-full" only="agent" />
          ) : machine ? (
            <div className="h-full overflow-y-auto">{machine}</div>
          ) : !running ? (
            <div className="grid h-full place-items-center p-6 text-center">
              <div className="grid justify-items-center gap-2">
                <Codicon className="text-(--ui-text-quaternary)" name="vm" size="2rem" />
                <p className="text-sm font-semibold">{copy.offTitle}</p>
                <p className="max-w-md text-xs text-(--ui-text-tertiary)">{copy.offBody}</p>
                <Button className="mt-2" loading={switching} onClick={() => void power(true)} size="sm">
                  {switching ? copy.starting : copy.powerOn}
                </Button>
              </div>
            </div>
          ) : shown === 'files' ? (
            <SandboxFiles key={startRoom} startRoom={startRoom} />
          ) : shown === 'terminal' && mine ? (
            <SandboxTerminal />
          ) : (
            <LiveHistory active={Boolean(agentHere)} surface="sandbox">
              {shown === 'terminal' ? <Terminal refresh={refresh} state={data} /> : <Screen interactive={!agentHere || data.held || Boolean(data.together)} />}
            </LiveHistory>
          )}
        </div>
      </section>

      <ConfirmDialog
        confirmLabel={copy.resetConfirm}
        description={copy.resetBody}
        destructive
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          await resetSandbox()
          refresh()
        }}
        open={confirming}
        title={copy.resetTitle}
      />
      <ConfirmDialog
        confirmLabel={copy.moveConfirm}
        description={<span className="break-all whitespace-pre-line">{target && copy.moveBody(target.dir, megabytes(Math.max(0, target.need_mb - 1024)))}</span>}
        onClose={() => setTarget(null)}
        onConfirm={async () => {
          if (target) {
            await moveSandbox(target.dir)
            refresh()
          }
        }}
        open={target !== null}
        title={copy.moveTitle}
      />
    </div>
  )
}
