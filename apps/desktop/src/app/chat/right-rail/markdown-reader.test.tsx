import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { MarkdownReader } from './markdown-reader'

afterEach(cleanup)

it('lists the headings and goes to the one clicked', async () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  const { container } = render(<MarkdownReader text={'# One\n\ntext\n\n## Two\n\n```\n# not one\n```\n\n### Three'} />)
  await waitFor(() => expect(container.querySelectorAll('.markdown-contents-side li')).toHaveLength(3))
  fireEvent.click(screen.getAllByRole('button', { name: 'Two' }).at(-1)!)
  expect(scroll.mock.contexts[0]).toBe(container.querySelector('h2'))
})

it('leaves a short note without a list', () => {
  const { container } = render(<MarkdownReader text={'# One\n\ntext'} />)
  expect(container.querySelector('nav')).toBeNull()
})
