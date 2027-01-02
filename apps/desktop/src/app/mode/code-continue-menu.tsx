import './code-mode.css'

import { useStore } from '@nanostores/react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { GlyphSpinner } from '@/components/ui/glyph-spinner'
import { triggerHaptic } from '@/lib/haptics'
import { $focusedStoredSessionId } from '@/store/session-focus'
import type { SessionMode } from '@/store/session-mode'

import { useChatMode } from './code-chat-mode'
import { useCodeCopy } from './code-copy'
import { usePaneChat } from './code-tools'
import { continueChatIn } from './continue-in'

type Target = Exclude<SessionMode, 'chat'>

const TARGETS: Record<SessionMode, readonly Target[]> = { chat: ['work', 'code'], code: [], work: ['code'] }

/** Takes the chat on screen to a side that can do more: a question becomes a job, a job becomes code. */
export function ContinueMenu({ paneId }: { paneId: string }) {
  const chat = usePaneChat(paneId)
  const mode = useChatMode(chat)
  const focused = useStore($focusedStoredSessionId)
  const copy = useCodeCopy()
  const [running, setRunning] = useState(false)
  const targets = mode ? TARGETS[mode] : []

  // It continues the chat being worked in, so a split's other chat does not offer it.
  if (!chat || chat !== focused || targets.length === 0) {
    return null
  }

  const run = async (target: Target) => {
    setRunning(true)
    triggerHaptic('submit')

    try {
      await continueChatIn(target)
    } finally {
      setRunning(false)
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-busy={running || undefined}
          className="continue-menu-button"
          data-slot="continue-menu"
          disabled={running}
          onPointerDown={event => event.stopPropagation()}
          size="sm"
          type="button"
          variant="ghost"
        >
          {running ? <GlyphSpinner spinner="braille" /> : null}
          {running ? copy.continuing : copy.continueIn}
          {!running && <Codicon className="opacity-60" name="chevron-down" size="0.6875rem" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-60" sideOffset={6}>
        {targets.map(target => (
          <DropdownMenuItem key={target} onSelect={() => void run(target)}>
            <Codicon name={target === 'code' ? 'code' : 'briefcase'} size="0.9375rem" />
            <span className="grid flex-1">
              <span>{target === 'code' ? copy.toCode : copy.toWork}</span>
              <span className="text-xs text-(--ui-text-tertiary)">
                {target === 'code' ? copy.toCodeHint : copy.toWorkHint}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
