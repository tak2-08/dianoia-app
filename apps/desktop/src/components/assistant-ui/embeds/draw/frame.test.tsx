import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import DrawRenderer from '../draw-embed'

import { show } from './fields'
import { DrawFrame } from './frame'
import { isWhole } from './loose'
import { formatTick, formatValue, placeTip } from './plot'
import { copyOf } from './save-picture'

const downloadTextFile = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download-text', () => ({ downloadTextFile }))

const sizes = { clientWidth: 1100, offsetHeight: 200 }

beforeEach(() => {
  for (const [name, value] of Object.entries(sizes)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, value })
  }
})

afterEach(() => {
  cleanup()
  Object.keys(sizes).forEach(name => Reflect.deleteProperty(HTMLElement.prototype, name))
  Reflect.deleteProperty(HTMLElement.prototype, 'showPopover')
})

describe('the note under the pointer', () => {
  const box = { height: 60, width: 200 }

  it.each([
    ['above', { x: 300, y: 150 }, { left: 200, top: 80 }],
    ['above, held in at the left', { x: 20, y: 150 }, { left: 0, top: 80 }],
    ['above, held in at the right', { x: 630, y: 150 }, { left: 440, top: 80 }],
    ['beside a tall mark', { x: 100, y: 20 }, { left: 114, top: 10 }],
    ['on the other side', { x: 600, y: 20 }, { left: 386, top: 10 }]
  ])('%s', (_name, at, wanted) => expect(placeTip(at, box, 640, 300)).toEqual(wanted))

  it('stays inside a narrow drawing', () => {
    for (let x = 0; x <= 300; x += 20) {
      for (let y = 0; y <= 200; y += 20) {
        const { left, top } = placeTip({ x, y }, box, 300, 200)
        expect(left >= 0 && left + box.width <= 300 && top >= 0).toBe(true)
      }
    }
  })
})

it('writes one kind of minus', () => {
  expect([show(-2), show(-1.5, 'cm'), show(-3e14), formatValue(-3, '점'), formatTick(-20_000), formatTick(-2)].join(' ')).not.toContain('-')
  expect(show(-2)).toBe('−2')
})

it('gives spreadsheets a hyphen for the minus on screen', () => {
  render(<DrawFrame table={() => ({ head: ['a', 'b'], rows: [['−3', '(−1.5, 2)']] })}>x</DrawFrame>)
  fireEvent.click(screen.getByRole('button', { name: /CSV/ }))
  expect(downloadTextFile.mock.calls[0]![1]).toContain('"-3","(-1.5, 2)"')
})

describe('the larger view', () => {
  const open = (inside?: string) => {
    HTMLElement.prototype.showPopover = () => {}
    const widths: number[] = []

    const { container } = render(
      <DrawFrame>
        {width => {
          widths.push(width)

          return <i className={inside} />
        }}
      </DrawFrame>
    )

    act(() => screen.getByRole('button', { name: '크게 보기' }).click())

    return { shown: container.querySelector<HTMLElement>('.draw-body > div')!, widths }
  }

  it('enlarges the drawing, not just the card', () => {
    const { shown, widths } = open()
    expect(shown.style.getPropertyValue('zoom') || shown.getAttribute('style')).toBeTruthy()
    expect(widths[0]).toBe(1100)
    expect(widths.at(-1)).toBe(Math.floor(1100 / 1.8))
  })
})

it('lays open what scrolls when the card becomes a picture', () => {
  const card = document.createElement('div')
  card.innerHTML = '<div style="height: 100px"><div id="s" style="height: 100px; overflow: auto; width: 200px"><table><tr><th style="position: sticky; top: 0px">a</th></tr></table></div></div>'
  document.body.append(card)
  const scroller = card.querySelector('#s')!
  Object.defineProperties(scroller, { clientHeight: { value: 100 }, clientWidth: { value: 200 }, scrollHeight: { value: 400 }, scrollWidth: { value: 500 } })
  const [holder, copy, head] = [...copyOf(card).querySelectorAll<HTMLElement>('div, th')]
  expect([copy!.style.height, copy!.style.overflow, copy!.style.width]).toEqual(['auto', 'visible', 'max-content'])
  expect(holder!.style.height).toBe('auto')
  expect(head!.style.position).toBe('relative')
  card.remove()
})

describe('while the answer is still being written', () => {
  it.each([
    ['{"type":"pendulum"}', true],
    ['{"type":"pendulum"}\n{"type":"wave"}', true],
    ['[{"type":"pendulum"},{"type":"wave"}]', true],
    ['{"type":"pendulum"}\n{"type":"wa', false],
    ['[{"type":"pendulum"},', false],
    ['[]', false],
    ['[1, 2]', false]
  ])('%s', (source, whole) => expect(isWhole(source)).toBe(whole))

  it('keeps what is drawn while more follows', async () => {
    const first = '{"type":"bar","title":"하나","data":{"a":1,"b":2}}'
    const second = '\n{"type":"bar","title":"둘","data":{"a":3,"b":4}}'
    const { container, rerender } = render(<DrawRenderer code={first} streaming />)
    await screen.findByText('하나')
    const card = container.querySelector('figure')

    for (let at = 1; at <= second.length; at += 1) {
      rerender(<DrawRenderer code={first + second.slice(0, at)} streaming />)
      expect(container.querySelector('figure')).toBe(card)
    }

    expect(await screen.findByText('둘')).toBeTruthy()
  })
})
