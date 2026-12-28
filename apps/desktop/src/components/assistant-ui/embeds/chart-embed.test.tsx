import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ChartRenderer from './chart-embed'
import VisualRenderer, { visualTitle } from './visual-embed'

const downloadTextFile = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download-text', () => ({ downloadTextFile }))

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 })
})

afterEach(() => {
  cleanup()
  downloadTextFile.mockClear()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

const chart = (spec: object) => render(<ChartRenderer code={JSON.stringify(spec)} />)

describe('chart block', () => {
  it.each([
    { series: [{ data: [1, null, 3], name: 'A' }], type: 'line', x: ['a', 'b', 'c'] },
    { series: [{ data: [1, 2], name: 'A' }], type: 'area', x: ['a', 'b'] },
    { series: [{ data: [1, -2] }, { data: [3, 4] }], stacked: true, type: 'bar', x: ['a', 'b'] },
    { horizontal: true, series: [{ data: [1, -2] }], type: 'bar', x: ['a', 'b'] },
    { series: [{ data: [5] }], type: 'pie', x: ['only'] },
    { series: [{ data: [[1, 2]] }], type: 'scatter' },
    { series: ['1/x', 'a*sin(x)'], params: { a: [1, 0, 3] }, type: 'function' },
    { series: [{ data: [0, 0] }], type: 'bar', x: ['a', 'b'] }
  ])('draws $type without a broken number', spec => {
    const { container } = chart(spec)

    expect(container.querySelector('.chart-plot svg')).not.toBeNull()
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/)
  })

  it('moves with its slider and says what it now is', () => {
    const { container } = chart({ params: { a: [1, 0, 3] }, range: [-5, 5], series: ['a*x'], type: 'function' })
    const before = container.querySelector('.chart-plot path')!.getAttribute('d')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })

    expect(container.querySelector('.chart-plot path')!.getAttribute('d')).not.toBe(before)
    expect(container.querySelector('output')!.textContent).toBe('3')
  })

  it('hides a series but never the last one, and saves the table', () => {
    const { container } = chart({ series: [{ data: [1, 2], name: 'A' }, { data: [3, 4], name: 'B' }], title: 'T/1', type: 'line', x: ['a', 'b'] })
    fireEvent.click(screen.getByRole('button', { name: 'A' }))
    fireEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(container.querySelectorAll('.chart-off')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }))
    expect(screen.getAllByRole('row')).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Save data (CSV)' }))
    expect(downloadTextFile).toHaveBeenCalledWith('T 1.csv', expect.stringContaining('"a","1","3"'), 'text/csv')
  })

  it('waits while the block is being written', () => {
    render(<ChartRenderer code='{"type":' streaming />)
    expect(screen.getByRole('status')).toBeTruthy()
  })
})

describe('visual block', () => {
  it('runs in a frame with no network and no way to the app', () => {
    const { container } = render(<VisualRenderer code="<h2>파동 <b>실험</b></h2><script>1</script>" />)
    const frame = container.querySelector('iframe')!

    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.title).toBe('파동 실험')
    const page = frame.getAttribute('srcdoc')!
    expect(page).toContain("default-src 'none'")
    // The policy has to stand before anything the model wrote.
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<h2>'))
    expect(page).not.toMatch(/connect-src|https?:\/\/\*/)
  })

  it('saves as a page that stands alone', () => {
    render(<VisualRenderer code="<h1>a:b</h1>" />)
    fireEvent.click(screen.getByRole('button', { name: 'Save as file (HTML)' }))
    expect(downloadTextFile).toHaveBeenCalledWith('a b.html', expect.stringContaining('--accent:#ff6600'), 'text/html')
  })

  it('has no name of its own without a heading', () => expect(visualTitle('<p>x</p>')).toBe(''))
})
