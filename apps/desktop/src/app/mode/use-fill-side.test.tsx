import { renderHook } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { useFillSide } from './use-fill-side'

const base = { active: true, busy: false, count: 2, hasMore: true, loaded: 50, side: 'code' as const }

it('reads on until the side has a list, and stops when a page brings nothing', () => {
  const loadMore = vi.fn(async () => {})
  const { rerender } = renderHook(props => useFillSide({ ...props, loadMore }), { initialProps: base })
  expect(loadMore).toHaveBeenCalledTimes(1)

  rerender({ ...base, busy: true })
  rerender({ ...base, loaded: 100 })
  expect(loadMore).toHaveBeenCalledTimes(2)

  rerender({ ...base, busy: true, loaded: 100 })
  rerender({ ...base, loaded: 100 })
  expect(loadMore).toHaveBeenCalledTimes(2)
})

it('leaves a full list, an ended history and an unsided list alone', () => {
  const loadMore = vi.fn(async () => {})

  for (const props of [{ count: 20 }, { hasMore: false }, { active: false }]) {
    renderHook(() => useFillSide({ ...base, ...props, loadMore }))
  }

  expect(loadMore).not.toHaveBeenCalled()
})

it('asks for twenty more on Load more', () => {
  const loadMore = vi.fn(async () => {})
  const full = { ...base, count: 20 }
  const { rerender, result } = renderHook(props => useFillSide({ ...props, loadMore }), { initialProps: full })
  void result.current()
  expect(loadMore).toHaveBeenCalledTimes(1)

  rerender({ ...full, busy: true })
  rerender({ ...full, count: 21, loaded: 100 })
  expect(loadMore).toHaveBeenCalledTimes(2)
})
