import { useAuiState } from '@assistant-ui/react'
import { QueryClientContext, useQuery } from '@tanstack/react-query'
import { Component, type ComponentType, type KeyboardEvent, type ReactNode, use, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'

import { openBrowserTab } from '@/api/agent-screen'
import { forgetTrail, getTrail } from '@/api/work-trail'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Favicon } from '@/components/ui/favicon'
import { AppWindow, ChevronLeft, ChevronRight, FileText, Globe, Monitor, Pause, Play, Search, Terminal, Trash2, Users } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { Shot, TrailPicture, TrailText } from './trail-picture'
import { useTrailCopy } from './work-trail-copy'
import { hostOf, type TrailCall, trailCall, type TrailKind, type TrailStep, trailSteps, trailSummary } from './work-trail-model'

const ICONS: Record<TrailKind, ComponentType<{ className?: string }>> = {
  app: AppWindow,
  browser: Globe,
  command: Terminal,
  file: FileText,
  sandbox: Monitor,
  search: Search,
  user: Users
}

const COUNTED: TrailKind[] = ['browser', 'search', 'sandbox', 'app', 'command', 'file', 'user']
const RECORDED = new Set<TrailKind>(['app', 'browser', 'command', 'file', 'sandbox'])
const MAX_SITES = 5
const MAX_SHOTS = 6
const PLAY_MS = 1400

interface Part {
  args?: unknown
  toolCallId?: string
  toolName?: string
  type: string
}

// A settled message's parts never change, so its calls are read once.
const callsOf = new WeakMap<object, TrailCall[]>()

function messageCalls(content: unknown): TrailCall[] {
  if (!Array.isArray(content)) {
    return []
  }

  let calls = callsOf.get(content)

  if (!calls) {
    calls = (content as Part[]).flatMap(part => (part.type === 'tool-call' ? (trailCall(part) ?? []) : []))
    callsOf.set(content, calls)
  }

  return calls
}

const readable = (url = '') => {
  try {
    return decodeURI(url)
  } catch {
    return url
  }
}

/** A fault in here must never take the message it belongs to off the screen. */
class TrailBoundary extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error('[work-trail]', error)
    this.props.onFail?.()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

function SiteIcon({ url }: { url?: string }) {
  return (
    <span className="grid size-3.5 shrink-0 place-items-center">
      <Favicon fallback={<Globe className="size-3.5 text-(--ui-text-tertiary)" />} url={url} />
    </span>
  )
}

const CHIP =
  'inline-flex h-6 max-w-44 items-center gap-1.5 rounded-full border border-(--ui-stroke-tertiary) bg-transparent px-2 text-[0.75rem] text-(--ui-text-secondary)'

const CHIP_BUTTON = 'cursor-pointer transition-colors hover:bg-(--ui-bg-tertiary) hover:text-foreground'

const ROUND_BUTTON =
  'grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-(--ui-text-secondary) transition-colors hover:bg-(--ui-bg-tertiary) hover:text-foreground disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent'

/**
 * What a finished turn used, under its "Worked for" line: the sites it opened, how many commands, searches and files,
 * and pictures of the screens it worked on. Any of them opens the replay at that step.
 */
export function WorkTrail({ ids }: { ids: readonly string[] }): ReactNode {
  // A transcript drawn outside the app shell has no data client, so nothing to look records up with.
  const client = use(QueryClientContext)

  const signature = useAuiState(s =>
    JSON.stringify(ids.flatMap(id => messageCalls(s.thread.messages.find(message => message.id === id)?.content)))
  )

  const calls = useMemo(() => JSON.parse(signature) as TrailCall[], [signature])

  // While the turn runs its steps are listed live; the record is drawn once it has ended, however it ended.
  const running = useAuiState(s => s.thread.isRunning && ids.includes(s.thread.messages.at(-1)?.id ?? ''))

  return client && calls.length && !running ? (
    <TrailBoundary>
      <TrailCard calls={calls} />
    </TrailBoundary>
  ) : null
}

function TrailCard({ calls }: { calls: TrailCall[] }) {
  const copy = useTrailCopy()
  const recorded = useMemo(() => [...new Set(calls.filter(call => RECORDED.has(call.kind)).map(call => call.id))], [calls])
  const [chosen, setAt] = useState<null | number>(null)

  const { data, refetch } = useQuery({
    queryKey: ['work-trail', recorded],
    queryFn: () => getTrail(recorded),
    enabled: recorded.length > 0,
    staleTime: Infinity,
    retry: 1,
    // The last picture is written a moment after its step, so a turn that just ended is read once more.
    refetchInterval: query => (query.state.dataUpdateCount === 1 ? 4000 : false)
  })

  const steps = useMemo(
    () =>
      trailSteps(calls, data?.calls).map(step =>
        step.kind === 'user'
          ? { ...step, text: copy.stepped[step.text] ?? step.text }
          : step.press !== undefined
            ? { ...step, text: copy.pressed(step.press) }
            : step
      ),
    [calls, copy, data]
  )
  const summary = useMemo(() => trailSummary(steps), [steps])

  // The list can get shorter while the replay is open (a record was deleted).
  const at = chosen === null ? null : Math.min(chosen, steps.length - 1)

  const open = (step: TrailStep | undefined) => setAt(Math.max(0, step ? steps.indexOf(step) : 0))

  return (
    <div className="grid min-w-0 gap-2 pb-1" data-slot="aui_work-trail">
      <div aria-label={copy.title} className="flex min-w-0 flex-wrap items-center gap-1.5" role="group">
        {summary.sites.slice(0, MAX_SITES).map(site => (
          <button
            className={cn(CHIP, CHIP_BUTTON)}
            key={site.host}
            onClick={() => open(steps.find(step => hostOf(step.url) === site.host && step.shot) ?? steps.find(step => hostOf(step.url) === site.host))}
            type="button"
          >
            <SiteIcon url={site.url} />
            <span className="truncate">{site.host}</span>
          </button>
        ))}
        {summary.sites.length > MAX_SITES && <span className={CHIP}>{copy.more(summary.sites.length - MAX_SITES)}</span>}
        {COUNTED.map(kind => {
          const count = summary.counts[kind]
          const Icon = ICONS[kind]

          // The sites already say the browser was used.
          return count && !(kind === 'browser' && summary.sites.length) ? (
            <button className={cn(CHIP, CHIP_BUTTON)} key={kind} onClick={() => open(steps.find(step => step.kind === kind))} type="button">
              <Icon className="size-3.5 shrink-0" />
              <span className="truncate">{copy.counts[kind](count)}</span>
            </button>
          ) : null
        })}
      </div>
      {summary.shots.length > 0 && (
        <div className="flex min-w-0 gap-2 overflow-hidden">
          {summary.shots.slice(0, MAX_SHOTS).map((step, index) => (
            <button
              aria-label={`${copy.replay}: ${step.title || step.text || copy.kinds[step.kind]}`}
              className="group/shot relative aspect-[16/10] w-32 min-w-0 cursor-pointer overflow-hidden rounded-lg border border-(--ui-stroke-tertiary) bg-(--ui-bg-tertiary) p-0 transition-[border-color,transform] hover:-translate-y-px hover:border-(--ui-text-tertiary)"
              key={step.key}
              onClick={() => open(step)}
              type="button"
            >
              <Shot alt="" className="size-full origin-top scale-[1.35]" name={step.shot!} />
              <span className="absolute inset-x-0 bottom-0 truncate bg-linear-to-t from-black/70 to-transparent px-2 pt-4 pb-1 text-left text-[0.6875rem] text-white">
                {step.title || hostOf(step.url) || copy.kinds[step.kind]}
              </span>
              {index === MAX_SHOTS - 1 && summary.shots.length > MAX_SHOTS && (
                <span className="absolute inset-0 grid place-items-center bg-black/55 text-sm font-medium text-white">
                  {copy.more(summary.shots.length - MAX_SHOTS)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {at !== null && steps.length > 0 && (
        <TrailBoundary onFail={() => setAt(null)}>
        <Replay
          at={Math.min(at, steps.length - 1)}
          onClose={() => setAt(null)}
          onForget={async () => {
            await forgetTrail(recorded)
            await refetch()
          }}
          onStep={setAt}
          recorded={Object.keys(data?.calls ?? {}).length > 0}
          steps={steps}
        />
        </TrailBoundary>
      )}
    </div>
  )
}

export function Replay({
  at,
  onClose,
  onForget,
  onStep,
  recorded,
  steps
}: {
  at: number
  onClose: () => void
  onForget: () => Promise<void>
  onStep: (index: number) => void
  recorded: boolean
  steps: TrailStep[]
}) {
  const copy = useTrailCopy()
  const nav = useNavigate()
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const current = useRef<HTMLButtonElement>(null)
  const step = steps[at]!
  const last = at >= steps.length - 1
  const Icon = ICONS[step.kind]
  const web = /^https?:/.test(step.url ?? '') ? step.url : undefined

  useEffect(() => {
    // Braces matter: newer Chromium returns a promise here, and React would call it as the effect's cleanup.
    void current.current?.scrollIntoView({ block: 'nearest' })
  }, [at])

  useEffect(() => {
    if (!playing) {
      return
    }

    if (last) {
      setPlaying(false)

      return
    }

    const timer = setTimeout(() => onStep(at + 1), PLAY_MS)

    return () => clearTimeout(timer)
  }, [at, last, onStep, playing])

  const go = (index: number) => {
    setPlaying(false)
    onStep(Math.min(steps.length - 1, Math.max(0, index)))
  }

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)

    try {
      await work()
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const move = { ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1 }[event.key]

    if (move) {
      event.preventDefault()
      go(at + move)
    }
  }

  return (
    <Dialog onOpenChange={next => !next && onClose()} open>
      <DialogContent
        aria-describedby={undefined}
        bodyClassName="flex h-[min(80vh,44rem)] flex-col gap-0 overflow-hidden p-0"
        className="w-[min(94vw,70rem)] max-w-none"
        onKeyDown={onKeyDown}
      >
        <DialogTitle className="shrink-0 px-4 py-3 text-sm font-medium">{copy.title}</DialogTitle>
        <div className="flex min-h-0 flex-1 border-t border-(--ui-stroke-tertiary) max-md:flex-col">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-(--ui-bg-tertiary)/50 p-3">
              {step.body && step.view && !(step.view === 'typing' && step.shot) ? (
                <div className="relative size-full min-h-0">
                  <TrailText body={step.body} key={step.key} subject={step.subject ?? step.text} view={step.view} />
                </div>
              ) : step.shot ? (
                <div className="relative size-full min-h-0">
                  <TrailPicture alt={step.title || step.text} key={step.shot} name={step.shot} pointer={step.pointer} />
                </div>
              ) : (
                <div className="grid max-w-full justify-items-center gap-3 px-4 text-center">
                  <Icon className="size-8 text-(--ui-text-tertiary)" />
                  {step.text && (
                    <p className={cn('max-h-60 overflow-y-auto text-sm wrap-anywhere', step.kind === 'command' && 'font-mono text-[0.8125rem]')}>
                      {step.text}
                    </p>
                  )}
                  {RECORDED.has(step.kind) && <p className="text-xs text-(--ui-text-tertiary)">{copy.noShot}</p>}
                </div>
              )}
            </div>
            <div className="grid shrink-0 gap-2 border-t border-(--ui-stroke-tertiary) px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="grid min-w-0 flex-1 leading-snug">
                  <span className="truncate text-sm">{step.text || step.title || copy.kinds[step.kind]}</span>
                  {(web || !step.ok) && (
                    <span className={cn('truncate text-xs text-(--ui-text-tertiary)', !step.ok && 'text-destructive')}>
                      {step.ok ? readable(web) : copy.failed}
                    </span>
                  )}
                </span>
                {web && (
                  <button
                    className={cn(CHIP, CHIP_BUTTON, 'h-7 shrink-0')}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await openBrowserTab(web)
                        onClose()
                        nav('/browser-space')
                      })
                    }
                    type="button"
                  >
                    <Globe className="size-3.5" />
                    {copy.openPage}
                  </button>
                )}
              </div>
              <div className={cn('flex items-center gap-1', steps.length < 2 && 'hidden')}>
                <button aria-label={copy.previous} className={ROUND_BUTTON} disabled={at === 0} onClick={() => go(at - 1)} type="button">
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  aria-label={playing ? copy.pause : copy.play}
                  className={ROUND_BUTTON}
                  disabled={steps.length < 2}
                  onClick={() => {
                    if (!playing && last) {
                      onStep(0)
                    }

                    setPlaying(!playing)
                  }}
                  type="button"
                >
                  {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
                </button>
                <button aria-label={copy.next} className={ROUND_BUTTON} disabled={last} onClick={() => go(at + 1)} type="button">
                  <ChevronRight className="size-4" />
                </button>
                <input
                  aria-label={copy.step(at + 1, steps.length)}
                  className="mx-2 h-1 min-w-0 flex-1 cursor-pointer accent-primary"
                  max={steps.length - 1}
                  min={0}
                  onChange={event => go(Number(event.target.value))}
                  type="range"
                  value={at}
                />
                <span className="text-xs text-(--ui-text-tertiary) tabular-nums">{copy.step(at + 1, steps.length)}</span>
              </div>
            </div>
          </div>
          <div className="flex w-72 shrink-0 flex-col border-l border-(--ui-stroke-tertiary) max-md:max-h-44 max-md:w-full max-md:border-t max-md:border-l-0">
            <ol className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-2">
              {steps.map((item, index) => {
                const ItemIcon = ICONS[item.kind]

                return (
                  <li key={item.key}>
                    <button
                      aria-current={index === at ? 'step' : undefined}
                      className={cn(
                        'flex w-full cursor-pointer items-start gap-2 rounded-md border-0 px-2 py-1.5 text-left text-[0.8125rem] transition-colors',
                        index === at ? 'bg-(--ui-bg-tertiary) text-foreground' : 'bg-transparent text-(--ui-text-secondary) hover:bg-(--ui-bg-tertiary)/60'
                      )}
                      onClick={() => go(index)}
                      ref={index === at ? current : undefined}
                      type="button"
                    >
                      <span className="mt-0.5 shrink-0">
                        {item.kind === 'browser' && item.url ? <SiteIcon url={item.url} /> : <ItemIcon className="size-3.5 text-(--ui-text-tertiary)" />}
                      </span>
                      <span className="grid min-w-0 flex-1 leading-snug">
                        <span className="truncate">{item.text || item.title || copy.kinds[item.kind]}</span>
                        <span className={cn('truncate text-[0.6875rem] text-(--ui-text-tertiary)', !item.ok && 'text-destructive')}>
                          {item.ok ? hostOf(item.url) || copy.kinds[item.kind] : copy.failed}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
            {recorded && (
              <div className="flex shrink-0 items-center gap-2 border-t border-(--ui-stroke-tertiary) px-3 py-2 text-[0.6875rem] text-(--ui-text-tertiary)">
                <span className="min-w-0 flex-1">{copy.kept}</span>
                <button
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 hover:text-destructive"
                  disabled={busy}
                  onClick={() => void run(onForget)}
                  type="button"
                >
                  <Trash2 className="size-3" />
                  {copy.forget}
                </button>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
