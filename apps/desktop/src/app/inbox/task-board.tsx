import './task-board.css'

import { useStore } from '@nanostores/react'
import { type ReactNode, useState } from 'react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { GlyphSpinner } from '@/components/ui/glyph-spinner'
import { useI18n } from '@/i18n'
import { sessionTitle } from '@/lib/chat-runtime'
import { relativeTime } from '@/lib/time'
import { $clarifyRequests, bareChoice, type ClarifyRequest, finalizeClarify, skipClarify } from '@/store/clarify'
import { $queuedPromptsBySession, isLostQueueEntry, parkQueuedPrompts } from '@/store/composer-queue'
import { $gateway } from '@/store/gateway'
import { $inboxItems, type InboxItem } from '@/store/inbox'
import { notifyError } from '@/store/notifications'
import { $approvalRequests, answerApproval, type ApprovalRequest, clearApprovalRequest } from '@/store/prompts'
import { $sessions, lineageAliases, markAllSessionsRead } from '@/store/session'
import { $sessionDotStateById } from '@/store/session-dot-state'
import { ambientRequestFor } from '@/store/session-gone-latch'
import { requestForOwnedSession } from '@/store/session-states'
import { ackAllSessionsRead } from '@/store/session-unread'
import { $storedIdByRuntime } from '@/store/stored-id-by-runtime'
import { $taskBoard } from '@/store/task-board'
import { $todoProgressBySession, $todosBySession } from '@/store/todos'
import type { SessionInfo } from '@/types/hermes'

import { discardLostPrompt } from '../chat/composer/discard-lost-prompt'
import { openSession } from '../open-session'
import { PageHeader } from '../redesign/page-header'
import { stopInterruptParams } from '../session/hooks/use-prompt-actions/stop-turn'

const KOREAN = {
  title: '진행 현황',
  waiting: '답이 필요해요',
  running: '진행 중',
  done: '끝났어요',
  scheduled: '예약 작업 결과',
  open: '열기',
  stop: '중단',
  allow: '허용',
  deny: '거부',
  skip: '건너뛰기',
  readAll: '모두 읽음',
  running_: '실행 중',
  steps: (progress: string) => `${progress} 단계`,
  asks: '대화를 열어 답해 주세요',
  lost: '앱이 꺼지며 답변이 끊겼어요',
  clear: '정리',
  empty: '지금은 진행 중인 작업이 없어요',
  emptyLine: '대화에서 일을 맡기면 진행 상황이 여기에 모입니다.',
  failed: '처리하지 못했어요'
}

const ENGLISH: typeof KOREAN = {
  title: 'Activity',
  waiting: 'Needs your answer',
  running: 'Running',
  done: 'Finished',
  scheduled: 'Routine results',
  open: 'Open',
  stop: 'Stop',
  allow: 'Allow',
  deny: 'Deny',
  skip: 'Skip',
  readAll: 'Mark all read',
  running_: 'Running',
  steps: progress => `Step ${progress}`,
  asks: 'Open the chat to answer',
  lost: 'The app closed before this answer was finished',
  clear: 'Clear',
  empty: 'Nothing is running right now',
  emptyLine: 'Give the agent something to do in a chat and it shows up here.',
  failed: 'That did not work'
}

/** What Allow would allow, in full: the command itself (a plugin rule's made-up label gives way to its description),
 *  and the folder or site it is about. The same rule as the card in the chat. */
function approvalText(request: ApprovalRequest): string {
  const command = request.command.trim()
  const what = !command || /^<[^>]+> \(/.test(command) ? request.description.trim() : command
  const target = request.target ? Object.values(request.target).filter(value => typeof value === 'string').join(' ') : ''

  return target && !what.includes(target) ? `${what}\n${target}` : what
}

/** Longer than this it is read in the chat, not judged from a list row. */
const MAX_APPROVAL_CHARS = 400

/** Choices short and few enough to answer from a list row. */
const QUICK_CHOICES = 4
const QUICK_CHOICE_CHARS = 28

function quickChoices(request: ClarifyRequest): string[] {
  const [question] = request.questions
  const choices = question?.choices ?? []

  return request.questions.length === 1 &&
    !question.multiSelect &&
    choices.length <= QUICK_CHOICES &&
    choices.every(choice => bareChoice(choice).length <= QUICK_CHOICE_CHARS)
    ? choices
    : []
}

function Section({ action, children, title }: { action?: ReactNode; children: ReactNode; title: string }) {
  return (
    <section className="task-section">
      <div className="task-section-head">
        <h2>{title}</h2>
        {action}
      </div>
      <div className="task-card">{children}</div>
    </section>
  )
}

/** Every chat's work in one place: what waits for the person (answered here when it can be), what runs, what is
 *  finished and unread, and what the scheduled jobs brought. */
export function TaskBoardPage({ openResult }: { openResult: (item: InboxItem) => void }) {
  const { locale, t } = useI18n()
  const copy = locale.startsWith('ko') ? KOREAN : ENGLISH
  const navigate = useNavigate()
  const board = useStore($taskBoard)
  const sessions = useStore($sessions)
  const approvals = useStore($approvalRequests)
  const questions = useStore($clarifyRequests)
  const bindings = useStore($storedIdByRuntime)
  const progress = useStore($todoProgressBySession)
  const todos = useStore($todosBySession)
  const results = useStore($inboxItems)
  const queues = useStore($queuedPromptsBySession)
  const states = useStore($sessionDotStateById)
  const [busy, setBusy] = useState<null | string>(null)

  const runtimeOf = (session: SessionInfo) => {
    const aliases = lineageAliases(session.id, sessions)

    return Object.keys(bindings).find(runtime => aliases.includes(bindings[runtime] ?? runtime))
  }

  const act = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)

    try {
      await work()
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(null)
    }
  }

  const answer = (request: ApprovalRequest, choice: 'deny' | 'once') =>
    act(request.sessionId ?? '', async () => {
      await answerApproval($gateway.get(), request, choice)
      clearApprovalRequest(request.sessionId, request.requestId)
    })

  const choose = (request: ClarifyRequest, choice: string) =>
    act(request.sessionId ?? '', async () => {
      const gateway = $gateway.get()

      if (gateway) {
        await finalizeClarify(gateway, request, { [request.questions[0].qid]: bareChoice(choice) })
      }
    })

  const stop = (runtime: string, session: SessionInfo) =>
    act(runtime, async () => {
      const gateway = $gateway.get()

      if (gateway) {
        // As the chat's own Stop: its queued messages are held, or the next one would start at once.
        parkQueuedPrompts(session.id)
        await requestForOwnedSession(runtime, ambientRequestFor(gateway), 'session.interrupt', stopInterruptParams(runtime, [session.id, runtime]))
      }
    })

  const row = (session: SessionInfo, line: ReactNode, actions?: ReactNode, lead?: ReactNode) => (
    <div className="task-row" key={session.id}>
      <button className="task-row-main" onClick={() => openSession(session.id, navigate)} type="button">
        {lead}
        <span className="task-row-text">
          <span className="task-row-title">{sessionTitle(session)}</span>
          {line && <span className="task-row-line">{line}</span>}
        </span>
        <time className="task-row-time">{relativeTime((session.last_active || session.started_at) * 1000, Date.now(), locale)}</time>
      </button>
      {actions && <div className="task-row-actions">{actions}</div>}
    </div>
  )

  // Only a running answer can be stopped here: background programs and helpers go on without one.
  const stopButton = (runtime: string | undefined, session: SessionInfo) =>
    runtime && ['needs-input', 'stalled', 'working'].includes(states[session.id] ?? '') ? (
      <Button disabled={busy === runtime} onClick={() => void stop(runtime, session)} size="sm" type="button" variant="ghost">
        {copy.stop}
      </Button>
    ) : null

  const waitingRow = (session: SessionInfo) => {
    const runtime = runtimeOf(session)
    const approval = runtime ? approvals[runtime] : undefined
    const question = runtime ? questions[runtime] : undefined
    const disabled = busy !== null && busy === runtime

    if (approval) {
      const text = approvalText(approval)

      if (!text || text.length > MAX_APPROVAL_CHARS) {
        return row(session, copy.asks)
      }

      return row(
        session,
        <code className="task-row-command">{text}</code>,
        <>
          <Button disabled={disabled} onClick={() => void answer(approval, 'deny')} size="sm" type="button" variant="ghost">
            {copy.deny}
          </Button>
          <Button disabled={disabled} onClick={() => void answer(approval, 'once')} size="sm" type="button">
            {copy.allow}
          </Button>
        </>
      )
    }

    if (question) {
      const choices = quickChoices(question)

      return row(
        session,
        question.questions[0]?.question,
        <>
          <Button disabled={disabled} onClick={() => skipClarify(question)} size="sm" type="button" variant="ghost">
            {copy.skip}
          </Button>
          {choices.map(choice => (
            <Button disabled={disabled} key={choice} onClick={() => void choose(question, choice)} size="sm" type="button" variant="outline">
              {bareChoice(choice)}
            </Button>
          ))}
        </>
      )
    }

    // An answer the last restart cut off: nothing is left to answer, only to clear so the chat can go on.
    const lost = lineageAliases(session.id, sessions).flatMap(id => (queues[id] ?? []).filter(isLostQueueEntry).map(entry => ({ entry, id })))

    if (lost.length > 0) {
      return row(
        session,
        copy.lost,
        <Button
          disabled={busy === session.id}
          onClick={() =>
            void act(session.id, async () => {
              const gateway = $gateway.get()

              for (const { entry, id } of gateway ? lost : []) {
                await discardLostPrompt(id, id, entry.id, gateway!.request.bind(gateway))
              }
            })
          }
          size="sm"
          type="button"
          variant="ghost"
        >
          {copy.clear}
        </Button>
      )
    }

    return row(session, copy.asks, stopButton(runtime, session))
  }

  const runningRow = (session: SessionInfo) => {
    const runtime = runtimeOf(session)
    const step = runtime ? todos[runtime]?.find(todo => todo.status === 'in_progress')?.content : undefined
    const count = progress[session.id]

    return row(
      session,
      [count && copy.steps(count), step].filter(Boolean).join(' · ') || copy.running_,
      stopButton(runtime, session),
      <GlyphSpinner ariaLabel={copy.running_} className="task-row-spinner" spinner="braille" />
    )
  }

  const empty = board.waiting.length + board.running.length + board.done.length + results.length === 0

  return (
    <section aria-label={copy.title} className="inbox-page" data-page-surface="">
      <div className="inbox-stage page-stage" data-scrolls="">
        <PageHeader title={copy.title} />
        <div className="inbox-body">
          <div className="task-board">
            {empty && (
              <div className="task-empty">
                <p>{copy.empty}</p>
                <p>{copy.emptyLine}</p>
              </div>
            )}
            {board.waiting.length > 0 && <Section title={copy.waiting}>{board.waiting.map(waitingRow)}</Section>}
            {board.running.length > 0 && <Section title={copy.running}>{board.running.map(runningRow)}</Section>}
            {board.done.length > 0 && (
              <Section
                action={
                  <Button
                    onClick={() => {
                      markAllSessionsRead()
                      ackAllSessionsRead({ includeUnloadedProfiles: true })
                    }}
                    size="xs"
                    type="button"
                    variant="ghost"
                  >
                    {copy.readAll}
                  </Button>
                }
                title={copy.done}
              >
                {board.done.map(session => row(session, session.title?.trim() ? session.preview : undefined))}
              </Section>
            )}
            {results.length > 0 && (
              <Section title={copy.scheduled}>
                {results.map(item => (
                  <div className="task-row" key={item.session_id}>
                    <button className="task-row-main" onClick={() => openResult(item)} type="button">
                      <span className="task-row-text">
                        <span className="task-row-title" data-read={!item.unread || undefined}>
                          {item.job_name}
                        </span>
                        <span className="task-row-line">{item.running ? copy.running_ : item.preview || t.inbox.noPreview}</span>
                      </span>
                      <time className="task-row-time">{relativeTime(item.delivered_at * 1000, Date.now(), locale)}</time>
                    </button>
                  </div>
                ))}
              </Section>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
