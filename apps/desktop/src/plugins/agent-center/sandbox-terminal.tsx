import '@xterm/xterm/css/xterm.css'

import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { Terminal } from '@xterm/xterm'
import { atom } from 'nanostores'
import { useEffect, useRef } from 'react'
import { useStore } from '@nanostores/react'

import { type PtyOutput, sandboxPty } from '@/api/agent-screen'
import { terminalClipboardIntent } from '@/app/right-sidebar/terminal/clipboard'
import { terminalLinkHandler, terminalWebLinksAddon } from '@/app/right-sidebar/terminal/links'
import { isMacPlatform, terminalTheme } from '@/app/right-sidebar/terminal/selection'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { writeClipboardText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { useLimitsCopy } from './limits-copy'

interface Shell {
  key: number
  /** Empty until the shell in the machine is open. */
  id: string
  room: string
}

let count = 0
const newShell = (room = ''): Shell => ({ key: ++count, id: '', room })
/** The shells go on in the machine while another page is shown; this remembers which are ours. */
const $shells = atom<{ list: Shell[]; shown: number }>({ list: [], shown: 0 })

const patch = (key: number, change: Partial<Shell>) => {
  const now = $shells.get()
  $shells.set({ ...now, list: now.list.map(shell => (shell.key === key ? { ...shell, ...change } : shell)) })
}

export function openSandboxTerminal(room = '') {
  const shell = newShell(room)
  $shells.set({ list: [...$shells.get().list, shell], shown: shell.key })
}

const toBase64 = (text: string) => btoa(Array.from(new TextEncoder().encode(text), byte => String.fromCharCode(byte)).join(''))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0))
const pause = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms))

function ShellView({ shell }: { shell: Shell }) {
  const copy = useLimitsCopy()
  const host = useRef<HTMLDivElement>(null)
  const words = useRef(copy)
  words.current = copy

  useEffect(() => {
    if (!host.current) {
      return
    }

    let live = true
    let id = shell.id
    let ended = false
    const theme = terminalTheme('dark')

    const term = new Terminal({
      allowProposedApi: true,
      cursorBlink: true,
      fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, "D2Coding", "Noto Sans Mono CJK KR", monospace',
      fontSize: 13,
      linkHandler: terminalLinkHandler,
      minimumContrastRatio: 4.5,
      scrollback: 5000,
      theme: { ...theme, background: '#16181d', cursorAccent: '#16181d' }
    })

    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new Unicode11Addon())
    term.loadAddon(terminalWebLinksAddon())
    term.unicode.activeVersion = '11'
    term.open(host.current)
    fit.fit()
    term.focus()

    // Keys go out in order, one request at a time; what is typed meanwhile travels together.
    let waiting = ''
    let sending = false

    const send = async () => {
      if (sending || !id) {
        return
      }

      sending = true

      while (waiting && live) {
        const piece = waiting
        waiting = ''
        await sandboxPty({ do: 'write', id, data: toBase64(piece) }).catch(() => undefined)
      }

      sending = false
    }

    const run = async () => {
      let at = 0
      let misses = 0

      if (!id) {
        term.reset()
        id = (await sandboxPty<{ id: string }>({ do: 'open', cols: term.cols, rows: term.rows, room: shell.room })).id
        patch(shell.key, { id })
      }

      ended = false
      void sandboxPty({ do: 'size', id, cols: term.cols, rows: term.rows }).catch(() => undefined)
      void send()

      while (live) {
        try {
          const got = await sandboxPty<PtyOutput>({ do: 'read', id, at, wait: 20 })

          if (!live) {
            return
          }

          misses = 0

          if (got.data) {
            term.write(fromBase64(got.data))
          }

          at = got.at

          if (!got.alive && !got.data) {
            break
          }
        } catch {
          // The machine was turned off, or this shell is gone with it.
          if (++misses > 2) {
            break
          }

          await pause(500)
        }
      }

      if (live) {
        ended = true
        id = ''
        waiting = ''
        patch(shell.key, { id: '' })
        term.write(`\r\n\x1b[2m${words.current.ended}\x1b[0m`)
      }
    }

    const start = () => void run().catch(error => live && notifyError(error, words.current.failed))

    const typed = term.onData(text => {
      if (ended) {
        if (text === '\r') {
          start()
        }

        return
      }

      waiting += text
      void send()
    })

    const resized = term.onResize(({ cols, rows }) => id && void sandboxPty({ do: 'size', id, cols, rows }).catch(() => undefined))
    const watch = new ResizeObserver(() => host.current?.clientWidth && fit.fit())
    watch.observe(host.current)

    term.attachCustomKeyEventHandler(event => {
      if (terminalClipboardIntent(event, { hasSelection: Boolean(term.getSelection()), isMac: isMacPlatform() }) !== 'copy') {
        return true
      }

      event.preventDefault()
      void writeClipboardText(term.getSelection()).catch(() => undefined)
      term.clearSelection()

      return false
    })
    start()

    return () => {
      live = false
      watch.disconnect()
      typed.dispose()
      resized.dispose()
      term.dispose()
    }
    // The shell is the machine's: this view only attaches to it, once per tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shell.key])

  return <div className="h-full min-h-0 w-full overflow-hidden bg-[#16181d] py-2 pl-3" ref={host} />
}

/** Real shells on the agent's computer for the user: separate from what the agent runs, several side by side. */
export function SandboxTerminal() {
  const copy = useLimitsCopy()
  const { list, shown } = useStore($shells)

  useEffect(() => {
    if ($shells.get().list.length === 0) {
      openSandboxTerminal()
    }
  }, [])

  const close = (shell: Shell) => {
    if (shell.id) {
      void sandboxPty({ do: 'close', id: shell.id }).catch(() => undefined)
    }

    const rest = list.filter(item => item.key !== shell.key)
    const next = rest.length ? rest : [newShell()]
    $shells.set({ list: next, shown: shown === shell.key ? (next.at(-1)?.key ?? 0) : shown })
  }

  const current = list.find(shell => shell.key === shown) ?? list[0]

  return (
    <div className="grid h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] bg-[#16181d]">
      <div className="flex items-center gap-1 overflow-x-auto border-b border-white/8 px-2 py-1" role="tablist">
        {list.map((shell, index) => (
          <span className={cn('flex shrink-0 items-center rounded-md', shell === current ? 'bg-white/10 text-zinc-100' : 'text-zinc-400 hover:bg-white/5')} key={shell.key}>
            <button
              aria-selected={shell === current}
              className="h-7 cursor-pointer border-0 bg-transparent pr-1 pl-2.5 text-xs text-inherit"
              onClick={() => $shells.set({ list, shown: shell.key })}
              role="tab"
              type="button"
            >
              {shell.room ? `${copy.tempTitle} ${index + 1}` : `${copy.sessionTerminal} ${index + 1}`}
            </button>
            <button
              aria-label={copy.closeTerminal}
              className="grid size-6 cursor-pointer place-items-center rounded border-0 bg-transparent text-inherit hover:bg-white/10"
              onClick={() => close(shell)}
              type="button"
            >
              <Codicon name="close" size="0.7rem" />
            </button>
          </span>
        ))}
        <Button aria-label={copy.newTerminal} className="text-zinc-400" disabled={list.length >= 6} onClick={() => openSandboxTerminal()} size="icon-sm" title={copy.newTerminal} variant="ghost">
          <Codicon name="add" size="0.9rem" />
        </Button>
      </div>
      {current && <ShellView key={current.key} shell={current} />}
    </div>
  )
}
