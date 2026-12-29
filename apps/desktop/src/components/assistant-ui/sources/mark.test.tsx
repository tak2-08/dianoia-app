import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SourceButton } from './mark'
import { SearchRow } from './search-row'

const source = (n: number) => ({ cite: n, snippet: `설명 ${n}`, title: `제목 ${n}`, url: `https://site${n}.kr/a` })
const picture = 'data:image/png;base64,AA'

beforeEach(() => {
  Object.assign(window, {
    hermesDesktop: {
      resolveFavicon: async () => '',
      resolvePageCard: vi.fn(async (url: string) => ({ description: `페이지 설명이 담긴 충분히 긴 글입니다. 이 글은 카드에 보입니다. ${url}`, image: picture, published: '2025-11-27', site: '신문', title: '' }))
    }
  })
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(window, 'hermesDesktop')
})

describe('a source mark', () => {
  it('opens a card with the page picture and words, and leafs through several pages', async () => {
    render(<SourceButton note="맞춰 찾음" sources={[source(1), source(2)]}>표시</SourceButton>)
    fireEvent.click(screen.getByRole('button', { name: /제목 1, 제목 2/ }))
    const card = await screen.findByRole('dialog')
    await waitFor(() => expect(card.querySelector('.source-picture img')?.getAttribute('src')).toBe(picture))
    expect(card.textContent).toMatch(/신문 · site1\.kr.*제목 1.*페이지 설명.*맞춰 찾음/)
    fireEvent.click(screen.getByRole('button', { name: /Next source/ }))
    await waitFor(() => expect(card.textContent).toContain('제목 2'))
    expect(window.hermesDesktop!.resolvePageCard).toHaveBeenCalledTimes(2)
  })
})

describe('the search row', () => {
  const result = { data: { web: Array.from({ length: 8 }, (_value, at) => ({ description: '글', title: `제목 ${at}`, url: `https://s${at}.kr` })) }, success: true }
  const call = { query: '한강', urls: [] }

  it('says it is searching, then shows the sites', () => {
    const { container, rerender } = render(<SearchRow call={call} fallback={<i>row</i>} result={undefined} running />)
    expect(container.textContent).toBe('Searching the web…한강')
    expect(container.querySelectorAll('[data-waiting]')).toHaveLength(3)
    rerender(<SearchRow call={call} fallback={<i>row</i>} result={result} running />)
    expect(screen.getAllByRole('button', { name: /제목/ })).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: '+2' }))
    expect(screen.getAllByRole('button', { name: /제목/ })).toHaveLength(8)
  })

  it('leaves a failed, empty or stopped search to the ordinary row', () => {
    for (const [given, running] of [['{"success":false,"error":"x"}', false], [undefined, false], [{ data: { web: [] } }, true]] as const) {
      const { container } = render(<SearchRow call={call} fallback={<i>row</i>} result={given} running={running} />)
      expect(container.textContent).toBe('row')
      cleanup()
    }
  })

  it('names the pages it is reading', () => {
    const { container } = render(<SearchRow call={{ query: '', urls: ['https://www.a.kr/x'] }} fallback={null} result={undefined} running />)
    expect(container.textContent).toBe('Reading pages…a.kr')
  })
})
