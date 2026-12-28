import { describe, expect, it } from 'vitest'

import { findInPage } from './pdf-search'

const page = (...strings: string[]) => strings.map(str => ({ str }))

describe('findInPage', () => {
  it('finds a word cut into letters and across a line end', () => {
    expect(findInPage(page('대', '한', ' 민', '국'), '한민국')).toEqual({
      count: 1,
      marks: [
        { from: 0, item: 1, match: 0, to: 1 },
        { from: 1, item: 2, match: 0, to: 2 },
        { from: 0, item: 3, match: 0, to: 1 }
      ]
    })
  })

  it('ignores case and keeps the space inside a hit in one mark', () => {
    expect(findInPage(page('The Quick fox, the quick'), 'the quick')).toEqual({
      count: 2,
      marks: [
        { from: 0, item: 0, match: 0, to: 9 },
        { from: 15, item: 0, match: 1, to: 24 }
      ]
    })
  })

  it('keeps places right after a letter that grows in lower case', () => {
    expect(findInPage(page('İab'), 'ab').marks).toEqual([{ from: 1, item: 0, match: 0, to: 3 }])
  })

  it('finds nothing for blanks', () => {
    expect(findInPage(page('a b'), '  ').count).toBe(0)
  })
})
