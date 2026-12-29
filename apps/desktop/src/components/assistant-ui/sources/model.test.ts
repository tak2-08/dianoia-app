import { describe, expect, it } from 'vitest'

import { citedSources, messageSources, resultSources, sourceAt, webCall } from './model'

const row = (cite: number, url: string, title = `제목 ${cite}`) => ({ cite, description: `설명 ${cite}`, title, url })
const found = (...rows: object[]) => JSON.stringify({ data: { web: rows }, how_to_cite: 'x', success: true })
const search = (result: string) => ({ args: { query: '한강' }, result, toolCallId: 'a', toolName: 'web_search', type: 'tool-call' })

describe('web sources', () => {
  it('reads a search and a page read', () => {
    expect(resultSources(found(row(1, 'https://a.kr'), row(2, 'javascript:1')))).toEqual([{ cite: 1, snippet: '설명 1', title: '제목 1', url: 'https://a.kr' }])
    const read = { results: [{ cite: 4, content: '# 메뉴\n홈\n**한강**은 [서울](https://x.kr)을 지나 서해로 흐르는 대한민국의 큰 강이며 길이는 약 494km이다.', title: '한강', url: 'https://b.kr' }, { error: 'no', url: 'https://c.kr' }] }
    expect(resultSources(read)).toEqual([{ cite: 4, snippet: '한강 은 서울을 지나 서해로 흐르는 대한민국의 큰 강이며 길이는 약 494km이다.', title: '한강', url: 'https://b.kr' }])
  })

  it('reads what is whole of a result that was cut short', () => {
    expect(resultSources(found(row(1, 'https://a.kr'), row(2, 'https://b.kr')).slice(0, -60)).map(source => source.cite)).toEqual([1])
    expect(resultSources('{"error":"x"}')).toEqual([])
    expect(resultSources(null)).toEqual([])
  })

  it('finds a number in the nearest search before the answer', () => {
    const messages = [
      { content: [search(found(row(1, 'https://old.kr'), row(2, 'https://two.kr')))], id: '1' },
      { content: [search(found(row(1, 'https://new.kr'))), { text: '답[1][2]', type: 'text' }], id: '2' },
      { content: [search(found(row(1, 'https://later.kr')))], id: '3' }
    ]

    expect(citedSources(messages, '2', [1, 2, 9]).map(source => source.url)).toEqual(['https://new.kr', 'https://two.kr'])
    expect(sourceAt(messages, '2', 'https://two.kr/')?.cite).toBe(2)
    expect(sourceAt(messages, '2', 'https://www.two.kr/x.jpg', true)?.cite).toBe(2)
    expect(sourceAt(messages, '2', 'https://later.kr')).toBeUndefined()
    expect(messageSources(undefined)).toEqual([])
  })

  it('knows a search from other tools', () => {
    expect(webCall(search(''))).toEqual({ query: '한강', urls: [] })
    expect(webCall({ args: { urls: ['https://a.kr', 3] }, toolName: 'web_extract' })).toEqual({ query: '', urls: ['https://a.kr'] })
    expect(webCall({ args: {}, toolName: 'terminal' })).toBeNull()
  })
})
