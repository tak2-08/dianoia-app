import { describe, expect, it } from 'vitest'

import { citationOf, citesIn, linkCitations, matchCitations, matchedIn } from './citations'

const none = new Set<string>()

describe('source marks', () => {
  it.each([
    ['강은 494km이다.[3]', '강은 494km이다.[3](#cite/g/3)'],
    ['강은 494km이다 [3].', '강은 494km이다 [3](#cite/t/3).'],
    ['둘 다 맞다[1][2] 그리고', '둘 다 맞다[1, 2](#cite/g/1-2) 그리고'],
    ['맞다 [1, 4].', '맞다 [1, 4](#cite/t/1-4).'],
    ['맞다【7】', '맞다[7](#cite/g/7)'],
    ['맞다 [출처 2]', '맞다 [2](#cite/t/2)'],
    ['- [1] https://a.kr', '- [1] https://a.kr'],
    ['[2] 둘째 줄', '[2] 둘째 줄'],
    ['이미 [3](https://a.kr) 링크', '이미 [3](https://a.kr) 링크'],
    ['서기 [2024]년', '서기 [2024]년'],
    ['- 가다.[1]\n- 나다. [2]\n\n끝', '- 가다.[1](#cite/g/1)\n- 나다. [2](#cite/t/2)\n\n끝']
  ])('%s', (text, linked) => expect(linkCitations(text, none)).toBe(linked))

  it('keeps a number whose source the answer lists itself', () => {
    expect(linkCitations('맞다.[1]', new Set(['1']))).toBe('맞다.[1](#cite/t/1)')
  })

  it('reads the marks back', () => {
    expect(citationOf('#cite/g/1-2')).toEqual({ cites: [1, 2], glued: true, matched: false })
    expect(citationOf('#media:x')).toBeNull()
    expect(citesIn('가[3]. 나[1][3]\n```\nx[9]\n``` `y[8]` 다 [2](https://a.kr)')).toEqual([3, 1])
  })
})

describe('marks for an answer that cites nothing', () => {
  const pages = [
    { cite: 1, text: '누리호 4차 발사는 2025년 11월 27일 01시 13분 나로우주센터에서 이루어졌다. 첫 야간 발사이다.' },
    { cite: 2, text: '한화에어로스페이스가 제작을 주관했다. 위성 13기를 고도 600km 궤도에 올렸다. 무게는 1,500kg이다.' }
  ]

  it('puts one mark behind lines in a row from one page', () => {
    const text = '## 누리호 4차 발사\n\n누리호는 2025년 11월 27일 나로우주센터에서 발사됐습니다.\n\n- **첫 야간** 발사였고 01시 13분에 떠났습니다. 누리호 4차 발사입니다.\n- 위성 13기를 고도 600km 궤도에 올렸고 무게는 1500kg입니다.\n\n참고가 됐길 바랍니다.'
    const lines = matchCitations(text, pages).split('\n')
    expect(lines[2]).toBe(text.split('\n')[2])
    expect(lines[4]).toMatch(/발사입니다\. \[1\]\(#cite\/m\/1\)$/)
    expect(lines[5]).toMatch(/\[2\]\(#cite\/m\/2\)$/)
    expect(lines[7]).toBe('참고가 됐길 바랍니다.')
    expect(matchedIn(lines.join('\n'))).toEqual([1, 2])
    expect(linkCitations(lines.join('\n'), none)).toBe(lines.join('\n'))
  })

  it.each([
    ['another figure', '위성 14기를 고도 700km 궤도에 올렸고 무게는 1500kg입니다.'],
    ['a line of sources', '**출처:** 위성 13기를 고도 600km 궤도에 올렸고 무게는 1500kg입니다.'],
    ['too little to tell', '위성을 궤도에 올렸다.'],
    ['code', '```\n위성 13기를 고도 600km 궤도에 올렸고 무게는 1500kg\n```'],
    ['marks of its own', '위성 13기를 고도 600km 궤도에 올렸고 무게는 1500kg입니다.[1]']
  ])('leaves %s alone', (_name, text) => expect(matchCitations(text, pages)).toBe(text))

  it('is quick on a long answer', () => {
    const start = performance.now()
    matchCitations('누리호는 2025년 11월 27일 나로우주센터에서 발사됐습니다.\n'.repeat(500), Array.from({ length: 12 }, (_page, cite) => ({ cite: cite + 1, text: '다른 글 13 '.repeat(3500) })))
    expect(performance.now() - start).toBeLessThan(1500)
  })
})
