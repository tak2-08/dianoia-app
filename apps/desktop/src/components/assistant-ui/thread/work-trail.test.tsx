import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, expect, it, vi } from 'vitest'

import { Replay } from './work-trail'
import type { TrailStep } from './work-trail-model'

const steps: TrailStep[] = ['one', 'two', 'three'].map(text => ({ id: text, key: text, kind: 'command', ok: true, text }))

function Harness() {
  const [at, setAt] = useState(0)

  return <Replay at={at} onClose={() => {}} onForget={async () => {}} onStep={setAt} recorded={false} steps={steps} />
}

afterEach(cleanup)

it('steps forward and back in a browser whose scrollIntoView returns a promise', () => {
  Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as never
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <Harness />
      </MemoryRouter>
    </QueryClientProvider>
  )
  const next = screen.getByRole('button', { name: /Next step|다음 단계/ })

  fireEvent.click(next)
  fireEvent.click(next)
  expect(screen.getAllByText('three').length).toBeGreaterThan(0)
  expect(next.hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: /Previous step|이전 단계/ }))
  expect(next.hasAttribute('disabled')).toBe(false)
})
