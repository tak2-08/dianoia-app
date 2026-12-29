import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import VisualRenderer, { visualTitle } from './visual-embed'
import { repairedPage } from './visual-repair'

const downloadTextFile = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download-text', () => ({ downloadTextFile }))

afterEach(() => {
  cleanup()
  downloadTextFile.mockClear()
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

  it('cannot go to another address, however it tries', () => {
    const { container } = render(<VisualRenderer code={'<p title="</iframe><script>top.x=1</script>">x</p>'} />)
    const shell = new DOMParser().parseFromString(container.querySelector('iframe')!.getAttribute('srcdoc')!, 'text/html')
    // The policy of the frame around the page is what stops the page from leaving; the page itself never enters that frame's markup.
    expect(shell.querySelector('meta[http-equiv]')!.getAttribute('content')).toContain("frame-src 'none'")
    expect(shell.querySelectorAll('script')).toHaveLength(1)
    const page = shell.querySelector('iframe')!
    expect([page.getAttribute('sandbox'), shell.querySelectorAll('iframe').length]).toEqual(['allow-scripts', 1])
    expect(page.getAttribute('srcdoc')).toContain('</iframe><script>top.x=1</script>')
  })

  it('saves as a page that stands alone', () => {
    render(<VisualRenderer code="<h1>a:b</h1>" />)
    fireEvent.click(screen.getByRole('button', { name: 'Save as file (HTML)' }))
    expect(downloadTextFile).toHaveBeenCalledWith('a b.html', expect.stringContaining('--accent:#ff6600'), 'text/html')
  })

  it('has no name of its own without a heading', () => expect(visualTitle('<p>x</p>')).toBe(''))
})

describe('a slip in a name', () => {
  const page = 'const LIGHT_TIMES = [1]; LightTimes.forEach(x => x); a.LightTimes; let count = 0'

  it.each([
    ['Uncaught ReferenceError: LightTimes is not defined', 'const LIGHT_TIMES = [1]; LIGHT_TIMES.forEach(x => x); a.LightTimes; let count = 0'],
    ['Uncaught ReferenceError: Chart is not defined', null],
    ['Uncaught TypeError: x is null', null]
  ])('%s', (error, mended) => expect(repairedPage(page, error)).toBe(mended))

  it('is left alone when two names fit', () => expect(repairedPage('let ab; let a_b; AB()', 'ReferenceError: AB is not defined')).toBeNull())
})
