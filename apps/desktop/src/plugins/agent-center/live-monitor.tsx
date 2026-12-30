import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { type CSSProperties, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { getSandboxShot, getUserWindowShot, type ScreenInput, sendSandboxInput, sendUserWindowInput } from '@/api/agent-screen'
import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import { host } from '@/sdk'
import { notifyError } from '@/store/notifications'
import { $panelKeepRatio } from '@/store/work-panel'

import type { PanelShape } from '../../../electron/work-panel-fit'

import { ControlBar, useHoldRenewal, useLive } from './control'
import { LiveHistory } from './live-history'
import { PageView } from './page-view'
import { useScreenCopy } from './screen-copy'
import { ScreenViewer } from './screen-viewer'

const ICON_BUTTON =
  'grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-(--ui-text-tertiary) hover:bg-(--ui-bg-tertiary) hover:text-foreground'
const TAB_ID = 'agent-center:work'
const noDrag = { WebkitAppRegion: 'no-drag' } as CSSProperties

/** The picture's proportions and what surrounds it in the panel, measured from the panel itself. */
function usePanelShape(panel: HTMLElement | null, picture: null | { width: number; height: number }): null | PanelShape {
  const keep = useStore($panelKeepRatio)
  const [chrome, setChrome] = useState<null | { w: number; h: number }>(null)
  const pictured = Boolean(picture)

  useEffect(() => {
    if (!panel || !keep) {
      return
    }

    const measure = () => {
      const frame = panel.querySelector<HTMLElement>('[data-slot="page-view"], [data-slot="screen-frame"]')

      if (frame && frame.offsetHeight > 0) {
        const next = { w: panel.offsetWidth - frame.offsetWidth, h: panel.offsetHeight - frame.offsetHeight }

        setChrome(old => (old && old.w === next.w && old.h === next.h ? old : next))
      }
    }

    const observer = new ResizeObserver(measure)

    observer.observe(panel)
    panel.querySelectorAll('[data-slot="page-view"], [data-slot="screen-frame"], footer').forEach(part => observer.observe(part))
    measure()

    return () => observer.disconnect()
  }, [keep, panel, pictured])

  return keep && picture && chrome ? { ratio: picture.width / picture.height, chromeW: chrome.w, chromeH: chrome.h } : null
}

let closeTab: null | (() => void) = null
let closedByUs = false
/** The user closed the tab: it stays closed for the rest of this run. */
let dismissed = false

/** The agent's screen as a side tab, next to the conversation. */
export function openWorkTab(title: string): void {
  if (closeTab) {
    host.revealPane(`plugin-workspace:${TAB_ID}`)

    return
  }

  closeTab = host.openWorkspace(TAB_ID, {
    title,
    minWidth: '17rem',
    surface: 'tool-panel',
    tabLead: () => <Codicon name="hubot" size="0.8125rem" />,
    render: () => <WorkView />,
    onClose: () => {
      closeTab = null
      dismissed = !closedByUs
    }
  })
}

function shutWorkTab(): void {
  closedByUs = true
  closeTab?.()
  closeTab = null
  closedByUs = false
}

/** What the agent is working on right now: the page, the agent computer, or the one window of yours it was asked to
 *  use. ``pip`` is the small always-on-top window; otherwise it fills its side tab. */
export function WorkView({ pip = false }: { pip?: boolean }) {
  const copy = useScreenCopy()
  const nav = useNavigate()
  const [panel, setPanel] = useState<HTMLElement | null>(null)
  const [page, setPage] = useState<null | { width: number; height: number }>(null)

  const live = useLive(true)
  const agent = live.data?.agent ?? null
  const held = Boolean(agent && live.data?.held)
  const need = agent?.need || ''
  const source = agent?.surface ?? null
  const tab = source === 'browser' ? (live.data?.tab ?? null) : null
  // The agent's screen takes your input only after taking over, or with working together on.
  const free = held || Boolean(live.data?.together)
  const large = (panel?.offsetWidth ?? 0) > 480

  useHoldRenewal(held)

  const shot = useQuery({
    queryKey: ['work-panel-shot', source, large],
    queryFn: () => (source === 'user' ? getUserWindowShot(large ? 1100 : 640) : getSandboxShot()),
    enabled: source === 'user' || source === 'sandbox',
    refetchInterval: held ? 700 : large ? 1200 : 1800,
    refetchIntervalInBackground: pip,
    retry: false
  })

  const pictureW = source === 'browser' ? page?.width : shot.data?.width
  const pictureH = source === 'browser' ? page?.height : shot.data?.height
  const shape = usePanelShape(pip ? panel : null, pictureW && pictureH ? { width: pictureW, height: pictureH } : null)

  const onPageSize = useCallback(
    (width: number, height: number) => setPage(old => (old?.width === width && old.height === height ? old : { width, height })),
    []
  )

  // The PiP window itself takes the picture's shape.
  useEffect(() => {
    if (pip) {
      window.hermesDesktop?.workPanel?.shape?.(shape)
    }
  }, [pip, shape?.ratio, shape?.chromeW, shape?.chromeH]) // eslint-disable-line react-hooks/exhaustive-deps

  const onInput = (event: ScreenInput) => {
    void (source === 'user' ? sendUserWindowInput({ ...event, window_id: shot.data?.window?.id }) : sendSandboxInput(event))
      .then(() => window.setTimeout(() => void shot.refetch(), 200))
      .catch(error => notifyError(error, copy.failed, { id: 'agent-screen-input' }))
  }

  const place = source === 'browser' ? copy.panelBrowser : source === 'sandbox' ? copy.panelSandbox : source === 'user' ? copy.panelUser : copy.workTitle
  const run = source === 'sandbox' && !shot.data?.windows?.length

  return (
    <aside
      aria-label={copy.workTitle}
      className="flex size-full min-h-0 flex-col overflow-hidden bg-(--ui-bg-elevated,var(--color-popover))"
      data-slot="work-panel"
      ref={setPanel}
    >
      <header
        className="flex shrink-0 items-center gap-2 px-3 pt-2 pb-2 select-none"
        style={pip ? ({ WebkitAppRegion: 'drag' } as CSSProperties) : undefined}
      >
        {agent && (
          <span className={cn('size-2 shrink-0 rounded-full', need ? 'animate-pulse bg-amber-500' : held ? 'bg-foreground' : 'animate-pulse bg-emerald-500')} />
        )}
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-(--ui-text-secondary)">
          {place}
          {tab?.title && <span className="text-(--ui-text-tertiary)"> · {tab.title}</span>}
        </span>
        <button
          aria-label={copy.openLarge}
          className={ICON_BUTTON}
          onClick={() => {
            const route = '/agent-center?tab=screen'

            if (pip) {
              window.hermesDesktop?.workPanel?.openMain(route)
            } else {
              nav(route)
            }
          }}
          style={noDrag}
          title={copy.openLarge}
          type="button"
        >
          <Codicon name="screen-full" size="0.85rem" />
        </button>
        {pip ? (
          <button aria-label={copy.pipBack} className={ICON_BUTTON} onClick={() => window.hermesDesktop?.workPanel?.close()} style={noDrag} title={copy.pipBack} type="button">
            <Codicon name="close" size="0.85rem" />
          </button>
        ) : (
          window.hermesDesktop?.workPanel?.popOut && (
            <button
              aria-label={copy.popOut}
              className={ICON_BUTTON}
              onClick={() => {
                const box = panel?.getBoundingClientRect()
                window.hermesDesktop?.workPanel?.popOut?.(box ? { x: box.x, y: box.y, w: Math.min(box.width, 420), h: Math.min(box.height, 340) } : null)
                window.dispatchEvent(new Event('hermes:work-popped'))
                shutWorkTab()
              }}
              title={copy.popOut}
              type="button"
            >
              <Codicon name="multiple-windows" size="0.85rem" />
            </button>
          )
        )}
      </header>
      <div className="min-h-0 flex-1 px-2" style={noDrag}>
        {agent ? (
          // In the side tab the picture and its history sit in the middle, at the picture's own proportions.
          <div className={cn('size-full', !pip && 'flex flex-col justify-center [container-type:size]')}>
          <div
            className="min-h-0 w-full"
            style={{ height: pip ? '100%' : `min(100cqh, calc(100cqw / ${pictureW && pictureH ? pictureW / pictureH : 1.6} + 2rem))` }}
          >
          <LiveHistory active={source === 'browser' || source === 'sandbox'} surface={source === 'sandbox' ? 'sandbox' : 'browser'}>
            {tab ? (
              <PageView background={pip} className="rounded-lg bg-(--ui-bg-tertiary)" interactive={free} key={tab.id} locked={!free} onSize={onPageSize} tab={tab.id} />
            ) : (
              <ScreenViewer
                empty={run ? <span className="font-mono text-xs break-all">{agent.step.replace(/^exec /, '❯ ') || '…'}</span> : '…'}
                fit
                held={held || (source === 'sandbox' && free)}
                onInput={onInput}
                sendLabel={copy.send}
                shot={source === 'browser' || run ? undefined : shot.data}
                typeLabel={copy.typeHere}
              />
            )}
          </LiveHistory>
          </div>
          </div>
        ) : (
          <div className="grid h-full place-items-center p-6 text-center">
            <p className="max-w-60 text-xs leading-relaxed text-(--ui-text-tertiary)">{copy.workIdle}</p>
          </div>
        )}
      </div>
      {agent && (
        <footer className="shrink-0 p-2" style={noDrag}>
          <ControlBar agent={agent} className="w-full rounded-xl bg-(--ui-bg-tertiary) shadow-none ring-0" held={held} />
        </footer>
      )}
    </aside>
  )
}

const defaultRect = () => ({ x: Math.max(8, window.innerWidth - 356), y: 56, w: 340, h: 300 })

/** In the app: open the side tab when the agent starts on a screen. In the PiP window: show that screen. */
export function LiveMonitor({ detached = false }: { detached?: boolean }) {
  const copy = useScreenCopy()
  const { locale } = useI18n()
  const location = useLocation()
  const nav = useNavigate()
  const live = useLive(true)
  const agent = live.data?.agent ?? null
  const working = Boolean(agent)
  const need = agent?.need || ''
  const popped = useRef(false)
  const onCenter = location.pathname.startsWith('/agent-center')
  // Opened by its button, the PiP window stays; opened because the app was put away, it shows only while working.
  const forced = detached && window.location.search.includes('forced=1')

  // The detached window has no gateway profile of its own: it speaks the language the app shows.
  useEffect(() => {
    if (!detached) {
      window.localStorage.setItem('hermes.workPanel.locale', String(locale))
    }
  }, [detached, locale])

  useEffect(() => {
    if (detached) {
      window.hermesDesktop?.workPanel?.setVisible(forced || working)
    }
  }, [detached, forced, working])

  useEffect(() => {
    if (detached) {
      return
    }

    // So the screen can step out into its own window when the app is put away.
    window.hermesDesktop?.workPanel?.report({ visible: working, rect: working ? defaultRect() : null })

    if (!working) {
      dismissed = false

      return
    }

    // A request for help is never missed because the tab was closed.
    if (need) {
      dismissed = false
    }

    if (!dismissed && !popped.current && !onCenter) {
      openWorkTab(copy.workTitle)
    }
  }, [detached, working, need, onCenter]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (detached) {
      return
    }

    const bridge = window.hermesDesktop?.workPanel
    const offNavigate = bridge?.onNavigate(route => nav(route))

    // The PiP window's X: the screen comes back to the side tab.
    const offClosed = bridge?.onClosed?.(() => {
      popped.current = false
      dismissed = false
      openWorkTab(copy.workTitle)
    })

    const onPop = () => (popped.current = true)
    window.addEventListener('hermes:work-popped', onPop)

    return () => {
      offNavigate?.()
      offClosed?.()
      window.removeEventListener('hermes:work-popped', onPop)
    }
  }, [detached, nav, copy.workTitle])

  return detached ? (
    <div className="fixed inset-0">
      <WorkView pip />
    </div>
  ) : null
}
