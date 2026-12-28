import { $gateway } from './gateway'
import { ambientRequestFor } from './session-gone-latch'
import { requestForOwnedSession } from './session-states'

/** Tell the running answer about its task list. It reads this after its current step; the list itself changes
 *  only when the agent updates it, so callers show "sent", never "done". False when no answer was running. */
async function tell(sessionId: string, text: string): Promise<boolean> {
  const gateway = $gateway.get()

  if (!gateway) {
    return false
  }

  const reply = await requestForOwnedSession<{ status?: string }>(
    sessionId,
    ambientRequestFor(gateway),
    'session.steer',
    { session_id: sessionId, text }
  )

  return reply?.status === 'queued'
}

export const skipTodo = (sessionId: string, step: string) =>
  tell(sessionId, `Skip this step of the task list: "${step}". Mark it cancelled with todo_list and go on with the next one.`)

export const changeTodo = (sessionId: string, step: string, next: string) =>
  tell(sessionId, `Change this step of the task list: "${step}" is now "${next}". Update it with todo_list and go on.`)
