import { useEffect, useRef } from 'react'

import type { SessionMode } from '@/store/session-mode'

/** Chats a side shows before paging stops by itself. */
const SIDE_ROWS = 20
/** Pages read on end for one side without being asked; Load more starts another run. */
const MAX_ROUNDS = 6

interface FillSideInput {
  active: boolean
  busy: boolean
  /** Chats of this side among the loaded ones. */
  count: number
  hasMore: boolean
  loadMore: () => Promise<void>
  /** Chats loaded of all sides. */
  loaded: number
  side: SessionMode
}

/** A page of chats may hold only a few of the side on screen: reads on until the side has a list worth showing, the
 *  history ends or a page brings nothing new. Returns Load more, which asks for as many again. */
export function useFillSide(input: FillSideInput): () => Promise<void> {
  const { active, busy, count, hasMore, loaded, side } = input
  const loadMore = useRef(input.loadMore)
  const run = useRef({ goal: SIDE_ROWS, loaded: -1, rounds: 0, side })

  useEffect(() => {
    loadMore.current = input.loadMore
  })

  useEffect(() => {
    if (run.current.side !== side) {
      run.current = { goal: SIDE_ROWS, loaded: -1, rounds: 0, side }
    }

    const state = run.current

    if (!active || busy || !hasMore || count >= state.goal || state.rounds >= MAX_ROUNDS || state.loaded === loaded) {
      return
    }

    state.loaded = loaded
    state.rounds += 1
    void loadMore.current()
  }, [active, busy, count, hasMore, loaded, side])

  return () => {
    run.current = { goal: count + SIDE_ROWS, loaded, rounds: 1, side }

    return loadMore.current()
  }
}
