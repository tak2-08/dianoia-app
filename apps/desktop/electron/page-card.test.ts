import { describe, expect, it, vi } from 'vitest'

import { EMPTY_CARD, plainText, readPage, resolvePageCard } from './page-card'

const PAGE = `<html><head><title>창 제목</title>
<meta property="og:title" content="한강의 길이 &amp; 넓이"><meta content='서울을 지나는 강.
 길이 494km' property='og:description'>
<meta property="og:image" content="/img/river.jpg?a=1&amp;b=2"><meta name="twitter:image" content="https://cdn.kr/b.png">
<meta property="og:site_name" content="백과"><meta property="article:published_time" content="2026-03-02T09:00:00+09:00"></head></html>`

describe('page card', () => {
  it('reads what a page says about itself', () => {
    expect(readPage(PAGE, 'https://a.kr/x/')).toEqual({
      description: '서울을 지나는 강. 길이 494km',
      pictures: ['https://a.kr/img/river.jpg?a=1&b=2', 'https://cdn.kr/b.png'],
      published: '2026-03-02T09:00:00+09:00',
      site: '백과',
      title: '한강의 길이 & 넓이'
    })
  })

  it('makes do with a bare page', () => {
    expect(readPage('<title>제목</title><meta name=description content=짧은글>', 'https://a.kr')).toMatchObject({ description: '짧은글', pictures: [], title: '제목' })
  })

  it('takes only web addresses for pictures', () => {
    expect(readPage('<meta property="og:image" content="file:///c:/x.png"><meta name="twitter:image" content="javascript:1">', 'https://a.kr').pictures).toEqual([])
  })

  it('tries the next picture when one cannot be read', async () => {
    const fetchPicture = vi.fn(async (url: string) => (url.includes('cdn') ? 'data:image/png;base64,AA' : ''))
    expect((await resolvePageCard('https://a.kr/x/', { fetchPicture, fetchText: async () => PAGE })).image).toBe('data:image/png;base64,AA')
    expect(fetchPicture).toHaveBeenCalledTimes(2)
    expect(await resolvePageCard('https://a.kr', { fetchPicture, fetchText: async () => '' })).toEqual(EMPTY_CARD)
  })

  it('stays quick and safe on odd text', () => {
    expect(plainText('&#x110000;&#0;a&bogus;', 9)).toBe('a&bogus;')
    const start = performance.now()
    readPage('<meta '.repeat(60_000), 'https://a.kr')
    expect(performance.now() - start).toBeLessThan(500)
  })
})
