import { type ReactNode, useEffect, useState } from 'react'

import { StatusRow } from '@/components/chat/status-row'
import { Codicon } from '@/components/ui/codicon'
import { OverflowTip, Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'
import type { ComposerStatusItem } from '@/store/composer-status'
import { notifyError } from '@/store/notifications'
import { changeTodo, skipTodo } from '@/store/todo-steer'

const KOREAN = { edit: '고치기', skip: '건너뛰기', sent: '전달됨', failed: '전달하지 못했어요', over: '답변이 이미 끝났어요' }
const ENGLISH = { edit: 'Change', skip: 'Skip', sent: 'Sent', failed: 'Could not send', over: 'The answer has already ended' }

/** One open step of the running answer's list. The person can skip or reword it; the agent is told and updates the
 *  list itself, so the row says "sent" until the list changes. */
export function TodoRow({ item, leading, sessionId }: { item: ComposerStatusItem; leading: ReactNode; sessionId: string }) {
  const { locale } = useI18n()
  const copy = locale.startsWith('ko') ? KOREAN : ENGLISH
  const [draft, setDraft] = useState<null | string>(null)
  const [sent, setSent] = useState(false)

  useEffect(() => {
    setSent(false)
    setDraft(null)
  }, [item.title, item.todoStatus])

  const send = async (deliver: () => Promise<boolean>) => {
    setDraft(null)
    setSent(true)

    try {
      if (!(await deliver())) {
        setSent(false)
        notifyError(new Error(copy.over), copy.failed)
      }
    } catch (error) {
      setSent(false)
      notifyError(error, copy.failed)
    }
  }

  const commit = () => {
    const next = draft?.trim()

    if (next && next !== item.title) {
      void send(() => changeTodo(sessionId, item.title, next))
    } else {
      setDraft(null)
    }
  }

  return (
    <StatusRow
      depth={Math.min(item.depth ?? 0, 4)}
      leading={leading}
      trailing={
        sent ? (
          <span className="text-[0.7rem] text-muted-foreground">{copy.sent}</span>
        ) : draft === null ? (
          <>
            <Tip label={copy.edit}>
              <button aria-label={copy.edit} className="todo-row-button" onClick={() => setDraft(item.title)} type="button">
                <Codicon aria-hidden name="edit" size="0.8rem" />
              </button>
            </Tip>
            <Tip label={copy.skip}>
              <button
                aria-label={copy.skip}
                className="todo-row-button"
                onClick={() => void send(() => skipTodo(sessionId, item.title))}
                type="button"
              >
                <Codicon aria-hidden name="debug-step-over" size="0.8rem" />
              </button>
            </Tip>
          </>
        ) : undefined
      }
      trailingVisible={sent}
    >
      {draft === null ? (
        <OverflowTip label={item.title}>
          <span className={cn('min-w-0 flex-1 truncate text-[0.8125rem] leading-4', sent && 'opacity-60')}>{item.title}</span>
        </OverflowTip>
      ) : (
        <input
          aria-label={copy.edit}
          autoFocus
          className="todo-row-input"
          onBlur={commit}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            // Enter while a Korean syllable is still being composed belongs to the keyboard, not to this field.
            if (event.nativeEvent.isComposing) {
              return
            }

            if (event.key === 'Enter') {
              commit()
            } else if (event.key === 'Escape') {
              event.stopPropagation()
              setDraft(null)
            }
          }}
          value={draft}
        />
      )}
    </StatusRow>
  )
}
