import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import DrawRenderer from '../draw-embed'

import examples from './examples.json'
import { KINDS } from './names'

import { DRAWINGS, readDrawings } from './index'

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

/** The very blocks models are given to copy (agent/pictures.py): each must draw as it stands. */
describe('taught examples', () => {
  it.each(Object.entries(examples).flatMap(([kind, blocks]) => blocks.map((block, index) => [`${kind} ${index}`, block] as const)))(
    '%s is drawn',
    async (_name, block) => {
      const { container } = render(<DrawRenderer code={block} streaming={false} />)
      await waitFor(() => expect(container.querySelector('.draw-body, .draw-failed')).not.toBeNull(), { timeout: 20_000 })
      expect(container.querySelector('.draw-failed')?.textContent ?? '').toBe('')
      expect(container.textContent!.length).toBeGreaterThan(3)
      expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined|\[object/)
    },
    30_000
  )

  it('leaves no kind without a drawing', () => expect(Object.keys(DRAWINGS).sort()).toEqual([...KINDS].sort()))

  it('sends each to a drawing', () => {
    for (const blocks of Object.values(examples)) {
      blocks.forEach(block => expect(readDrawings(block)).toHaveLength(1))
    }
  })
})
