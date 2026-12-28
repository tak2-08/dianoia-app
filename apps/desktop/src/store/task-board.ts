import { computed } from 'nanostores'

import type { SessionInfo } from '@/types/hermes'

import { $sessions } from './session'
import { $sessionDotStateById, showsRunningArc } from './session-dot-state'

export interface TaskBoard {
  /** Stopped until the person answers. */
  waiting: SessionInfo[]
  running: SessionInfo[]
  /** Finished and not opened since. */
  done: SessionInfo[]
}

/** Every chat's work in three groups, from the same states the sidebar's dots show. */
export const $taskBoard = computed([$sessions, $sessionDotStateById], (sessions, states): TaskBoard => {
  const board: TaskBoard = { done: [], running: [], waiting: [] }

  for (const session of sessions) {
    const state = session.archived ? undefined : states[session.id]

    if (state === 'needs-input') {
      board.waiting.push(session)
    } else if (state === 'unread') {
      board.done.push(session)
    } else if (state && showsRunningArc(state)) {
      board.running.push(session)
    }
  }

  return board
})

export const $tasksWaiting = computed($taskBoard, board => board.waiting.length)
