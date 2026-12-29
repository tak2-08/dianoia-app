import { describe, expect, it } from 'vitest'

import { layoutCycle } from './cycle-layout'
import { layersOf, layoutFlow, turned } from './flow-layout'
import { fieldName } from './quadrant'
import { compareLook, readCompare } from './read-compare'
import { readChain, readFlow } from './read-flow'
import { boxIn, circlesFor, heartOf, placeTags, readQuadrant, readVenn, scaleOf } from './read-regions'
import { readSchedule, scheduleTicks, showLength, showSpan } from './read-schedule'
import { barsOf, readTable, sortedRows } from './read-table'
import { dayOf, readWhen, showReach } from './read-time'
import { readTimeline } from './read-timeline'
import { readTree } from './read-tree'
import { roundTicks, spread, spreadWithin } from './spread'
import { layoutTree, sidesOf } from './tree-layout'
import { cut, figure, figures, halves, measure, readEntry, wrap, yesNo } from './words'

describe('figures with units', () => {
  it.each([
    ['4,879', 4879, ''],
    ['1.2억', 1.2e8, ''],
    ['3억 5천만 원', 3.5e8, '원'],
    ['₩3만', 3e4, '₩'],
    ['약 30%', 30, '%'],
    ['−5°C', -5, '°C'],
    ['900 m', 900, 'length'],
    ['1.2 km', 1200, 'length'],
    ['2시간', 7200, 'time'],
    ['0.5', 0.5, '']
  ])('%s', (written, value, family) => {
    const read = figure(written)!
    expect(read.value).toBeCloseTo(value, 6)
    expect(read.family).toBe(family)
  })

  it.each(['2024-01-05', '3~5', '09:30', '없음', 'A4', '1시간 30분 뒤에', ''])('%s is not one', written => expect(figure(written)).toBeNull())

  it('compares a column only when all of it can be', () => {
    expect(figures(['1 kg', '500 g', '–'])).toEqual([1000, 500, null])
    expect(figures(['1 kg', '5 m'])).toBeNull()
    expect(figures(['3', '많음'])).toBeNull()
  })
})

describe('words', () => {
  it('knows yes and no', () => {
    expect(['예', 'O', 'yes', 'TRUE', '있음', '가능', '✓'].map(yesNo)).toEqual(Array(7).fill(true))
    expect(['아니요', 'X', 'no', 'false', '없음', '불가'].map(yesNo)).toEqual(Array(6).fill(false))
    expect(yesNo('일부')).toBeNull()
  })

  it('splits a name from what is said about it', () => {
    expect(halves('물: 500ml')).toEqual(['물', '500ml'])
    expect(halves('09:30 회의')).toEqual(['09:30 회의', ''])
    expect(readEntry('3. **끓이기** - 센 불')).toMatchObject({ name: '끓이기', text: '센 불' })
    expect(readEntry(['2단계', '면 넣기', '4분'])).toMatchObject({ name: '면 넣기', text: '4분' })
    expect(readEntry({ 끓이기: '센 불' })).toMatchObject({ name: '끓이기', text: '센 불' })
    expect(readEntry('3.5배 늘리기')!.name).toBe('3.5배 늘리기')
  })

  it('wraps within the width and loses nothing it does not mark', () => {
    const said = '아주 긴 이름을 가진 단계로서 신청자의 자격과 서류를 확인하는 과정'
    const block = wrap(said, 120, { most: 9 })
    expect(block.lines.join(' ')).toBe(said)
    block.lines.forEach(line => expect(measure(line)).toBeLessThanOrEqual(120))
    const short = wrap(said, 60, { most: 2 })
    expect(short.lines).toHaveLength(2)
    expect(short.lines[1]).toMatch(/…$/)
    expect(measure(cut('가나다라마바사', 40))).toBeLessThanOrEqual(40)
  })
})

describe('spreading', () => {
  it('moves things only as far as needed', () => {
    expect(spread([0, 100], [10, 10], 5)).toEqual([0, 100])
    expect(spread([50, 50], [10, 10], 0)).toEqual([45, 55])
    expect(spreadWithin([0, 0, 0], [20, 20, 20], 5, 0, 200)).toEqual([10, 35, 60])
    expect(spreadWithin([200, 200], [20, 20], 5, 0, 200)).toEqual([165, 190])
  })

  it('finds round marks', () => {
    expect(roundTicks(1392, 1910, 6, true)).toEqual([1400, 1500, 1600, 1700, 1800, 1900])
    expect(roundTicks(0, 12, 6)).toEqual([0, 2, 4, 6, 8, 10, 12])
    expect(roundTicks(3, 3, 6)).toEqual([3])
  })
})

describe('tables', () => {
  it('sorts Korean by its alphabet and numbers inside words as numbers', () => {
    const spec = readTable({ columns: ['이름'], rows: [['하늘 10'], ['가을'], ['하늘 2'], ['나무']] })
    expect(sortedRows(spec, { column: 0, down: false }).map(at => spec.rows[at]![0])).toEqual(['가을', '나무', '하늘 2', '하늘 10'])
  })

  it('writes years without a comma and gives them no bars', () => {
    const spec = readTable({ columns: ['사건', '연도', '수'], rows: [['가', 1392, 1392], ['나', 1443, 20000]] })
    expect(spec.rows[0]).toEqual(['가', '1392', '1,392'])
    expect(spec.columns.map(column => column.barred)).toEqual([false, false, true])
  })

  it('measures bars from zero, below it too', () => {
    const spec = readTable({ columns: ['a', 'b'], rows: [['x', -5], ['y', 15], ['z', 0], ['합계', 100]] })
    expect(barsOf(spec, 1)).toEqual([[0, 0.25], [0.25, 1], null, null])
  })

  it('adds a heading for named rows, and drops a repeated head', () => {
    expect(readTable({ columns: ['가격'], rows: [['A', 1], ['B', 2]] }).columns.map(column => column.name)).toEqual(['', '가격'])
    expect(readTable({ columns: ['a', 'b'], rows: [['a', 'b'], [1, 2]] }).rows).toEqual([['1', '2']])
  })
})

describe('comparisons', () => {
  it('finds the best item by name or number and measures bars', () => {
    const spec = readCompare({ best: 2, items: ['A', 'B'], rows: [['값', '1 km', '500 m'], ['같음', 3, 3], ['빚', -1, 2]] })
    expect(spec.best).toBe(1)
    expect(spec.rows.map(row => row.lengths)).toEqual([[1, 0.5], null, null])
    expect(spec.rows.map(row => row.same)).toEqual([false, true, false])
  })

  it('takes a map of maps', () => {
    const spec = readCompare({ data: { 버스: { 값: 1 }, 택시: { 값: 9 } } })
    expect(spec.items).toEqual(['버스', '택시'])
    expect(spec.rows[0]).toMatchObject({ cells: ['1', '9'], name: '값' })
  })

  it('goes from beside to above to cards as the place narrows', () => {
    expect([compareLook(680, 2), compareLook(328, 2), compareLook(280, 2), compareLook(328, 4), compareLook(680, 8)]).toEqual(['side', 'side', 'stacked', 'cards', 'scroll'])
  })
})

describe('what a comparison calls its rows and columns', () => {
  const read = (items: string[], rows: unknown[]) => {
    const spec = readCompare({ items, rows })

    return [spec.items, ...spec.rows.map(row => [row.name, ...row.cells])]
  }

  it.each([
    ['rows of values alone', ['버스', '지하철'], [['1500원', '1400원'], ['큼', '작음']], [['버스', '지하철'], ['', '1500원', '1400원'], ['', '큼', '작음']]],
    ['a heading over the features', ['항목', '버스', '지하철'], [['요금', '1500원', '1400원']], [['버스', '지하철'], ['요금', '1500원', '1400원']]],
    ['an English heading', ['Feature', 'A', 'B'], [['x', 1, 2]], [['A', 'B'], ['x', '1', '2']]],
    ['rows with "what"', ['A', 'B'], [{ a: '3', b: '5', what: '가격' }], [['A', 'B'], ['가격', '3', '5']]],
    ['rows with a word of ours in Korean', ['A', 'B'], [{ a: '3', b: '5', 질문: '무게' }], [['A', 'B'], ['무게', '3', '5']]],
    ['rows with a word nobody knows', ['A', 'B'], [{ a: '3', b: '5', dimension: '깊이' }], [['A', 'B'], ['깊이', '3', '5']]]
  ])('%s', (_name, items, rows, shown) => expect(read(items, rows)).toEqual(shown))
})

describe('Venn parts', () => {
  it('leaves out no set in silence', () => {
    expect(() => readVenn({ both: ['마'], only: [['가'], ['나'], ['다'], ['라']], sets: ['A', 'B', 'C', 'D'] })).toThrow(/two or three/)
  })

  it('takes "both" for the first two sets when the block also speaks of all three', () => {
    const sets = ['포유류', '바다 동물', '알을 낳는 동물']
    expect(readVenn({ all: [], both: ['고래'], sets }).parts).toEqual({ 3: ['고래'] })
    expect(readVenn({ both: ['고래'], sets }).parts).toEqual({ 7: ['고래'] })
  })

  it('works out what is shared', () => {
    expect(readVenn({ sets: { A: ['1', '2', '3'], B: ['2', '3', '4'], C: ['3', '4', '5'] } }).parts).toEqual({ 1: ['1'], 3: ['2'], 4: ['5'], 6: ['4'], 7: ['3'] })
  })

  it('reads parts named in several ways', () => {
    expect(readVenn({ all: ['z'], both: { 'A&B': ['x'], 'B&C': ['y'] }, only: { A: ['a'] }, sets: ['A', 'B', 'C'] }).parts).toEqual({ 1: ['a'], 3: ['x'], 6: ['y'], 7: ['z'] })
    expect(readVenn({ both: [['x'], ['y'], ['z']], sets: ['A', 'B', 'C'] }).parts).toEqual({ 3: ['x'], 5: ['y'], 6: ['z'] })
    expect(readVenn({ intersections: [{ items: ['x'], sets: ['고래', '상어'] }], sets: ['고래', '상어'] }).parts).toEqual({ 3: ['x'] })
  })

  it('puts the middle of a part inside that part', () => {
    for (const [count, all] of [[2, 3], [3, 7]] as const) {
      const { circles } = circlesFor(count, 640)

      for (let part = 1; part <= all; part += 1) {
        const heart = heartOf(circles, part)
        expect(boxIn(circles, part, heart.x, heart.y, 10, 10)).toBe(true)
      }
    }

    const { circles } = circlesFor(2, 640)
    expect(heartOf(circles, 3).x).toBeCloseTo(320, 3)
    expect(heartOf(circles, 1).y).toBeCloseTo(circles[0]!.y, 3)
  })
})

describe('quadrants', () => {
  it('moves the name of a field away from a dot in its corner', () => {
    const box = { bottom: 300, left: 22, right: 340, top: 0 }
    const middle = { x: 181, y: 150 }
    const at = (...dots: { x: number; y: number }[]) => fieldName('바로 하기', 1, box, middle, dots)
    expect(at()).toMatchObject({ right: true, x: 328, y: 20 })
    expect(at({ x: 310, y: 22 })).toMatchObject({ right: true, x: 328, y: 138 })
    expect(at({ x: 310, y: 22 }, { x: 310, y: 130 })).toMatchObject({ right: false, x: 193, y: 20 })
  })

  it('picks a scale the reader knows', () => {
    expect(scaleOf([0.2, 0.9])).toEqual([0, 1])
    expect(scaleOf([3, 8])).toEqual([0, 10])
    expect(scaleOf([20, 80])).toEqual([0, 100])
    expect(scaleOf([-3, 4])).toEqual([-5, 5])
    const [low, high] = scaleOf([1000, 3000])
    expect(low).toBeLessThan(1000)
    expect(high).toBeGreaterThan(3000)
  })

  it('places figures and words', () => {
    expect(readQuadrant({ items: [['가', '30%', 90]], x: '쉬움 -> 어려움' })).toMatchObject({ items: [{ name: '가', x: 0.3, y: 0.9 }], x: { high: '어려움', low: '쉬움' } })
    expect(readQuadrant({ items: [{ name: '가', x: '낮음', y: '매우 높음' }] }).items[0]).toMatchObject({ rough: true, x: 0.22, y: 0.92 })
  })

  it('keeps names off points, edges and each other', () => {
    const points = Array.from({ length: 14 }, (_none, at) => ({ x: 100 + (at % 4) * 40, y: 60 + Math.floor(at / 4) * 22 }))
    const box = { bottom: 300, left: 0, right: 400, top: 0 }
    const tags = placeTags(points, points.map(() => ({ height: 16, width: 60 })), box)
    const put = tags.filter(tag => tag !== null)
    expect(put.length).toBeGreaterThan(2)

    put.forEach((tag, at) => {
      expect(tag.x - tag.width / 2).toBeGreaterThanOrEqual(box.left)
      expect(tag.x + tag.width / 2).toBeLessThanOrEqual(box.right)
      put.slice(at + 1).forEach(other => expect(Math.abs(other.x - tag.x) >= 60 || Math.abs(other.y - tag.y) >= 16).toBe(true))
      points.forEach(point => expect(Math.abs(point.x - tag.x) >= 34 || Math.abs(point.y - tag.y) >= 12).toBe(true))
    })
  })
})

describe('time', () => {
  it('counts days as the calendar does', () => {
    expect(dayOf(1970)).toBe(0)
    expect(dayOf(2026, 1, 5)).toBe(20458)
    expect(dayOf(2024, 3, 1) - dayOf(2024, 2, 1)).toBe(29)
    expect(dayOf(1)).toBe(-719162)
  })

  it.each([
    ['1392', 'year', 1392],
    ['1443년', 'year', 1443],
    ['기원전 57년', 'year', -56],
    ['300 BC', 'year', -299],
    ['2026-01-01', 'day', 2026],
    ['2026. 7. 2.', 'day', 2026 + 182 / 365],
    ['2024년 2월', 'month', 2024 + 31 / 366]
  ])('%s', (written, kind, year) => {
    const when = readWhen(written)!
    expect(when.kind).toBe(kind)
    expect(when.year).toBeCloseTo(year, 9)
  })

  it.each([['09:30', 570], ['오후 3시 30분', 930], ['12:00 am', 0], ['3pm', 900], ['오전 9시 반', 570], ['24:00', 1440]])('%s', (written, minutes) => expect(readWhen(written)).toMatchObject({ at: minutes, kind: 'clock' }))
  it.each(['2026-02-31', '2026-13-01', '25:00', '언젠가', '3', ''])('%s is no time', written => expect(readWhen(written)).toBeNull())

  it('says how long it is from one day to another', () => {
    const reach = (from: string, to: string) => showReach(readWhen(from)!, readWhen(to)!, true)
    expect(reach('1392', '1910')).toBe('518년')
    expect(reach('기원전 57년', '1년')).toBe('57년')
    expect(reach('2020-01-20', '2023-05-05')).toBe('3년 3개월')
    expect(reach('2024-02-20', '2024-03-01')).toBe('10일')
    expect(reach('2024-01-31', '2025-01-31')).toBe('1년')
  })

  it('orders events by time, over the turn of the era', () => {
    const { moments, scale } = readTimeline({ events: ['1443: 나', '기원전 57년: 가', { date: '1950-06-25', event: '다' }] })
    expect(scale).toBe('year')
    expect(moments.map(entry => entry.name)).toEqual(['가', '나', '다'])
    expect(readTimeline({ events: ['다음 날: 나', '어느 날: 가'] })).toMatchObject({ moments: [{ name: '나' }, { name: '가' }], scale: null })
  })
})

describe('schedules', () => {
  const plan = (tasks: unknown, unit?: string) => readSchedule({ tasks, unit })

  it('takes in the last day of dates but not the last number', () => {
    const dates = plan([['가', '2026-01-05', '2026-01-09'], ['나', '2026-01-10', '3일'], ['다', '2026-02', '2026-02']])
    expect(dates.axis).toBe('date')
    expect(dates.tasks.map(task => showLength(dates, task, true))).toEqual(['5일', '3일', '28일'])
    expect(showSpan(dates, dates.tasks[1]!, true)).toEqual(['1월 10일', '1월 12일'])
    const numbers = plan([['가', 0, 3]], '일')
    expect(showLength(numbers, numbers.tasks[0]!, true)).toBe('3일')
  })

  it('counts numbered weeks with their last', () => {
    const weeks = plan([['가', '1주차', '3주차'], ['나', '4주차', '4주차']])
    expect(weeks.axis).toBe('count')
    expect(weeks.tasks.map(task => showLength(weeks, task, true))).toEqual(['3주', '1주'])
    expect(showSpan(weeks, weeks.tasks[0]!, true)).toEqual(['1주차', '3주차'])
  })

  it('follows one task after another when only lengths are given', () => {
    expect(plan([['가', 3], ['나', 7]]).tasks).toMatchObject([{ from: 0, to: 3 }, { from: 3, to: 10 }])
    expect(plan([{ end: '2026-01-06', name: '가', start: '2026-01-05' }, { after: '가', duration: 2, name: '나' }]).tasks[1]).toMatchObject({ from: dayOf(2026, 1, 7), to: dayOf(2026, 1, 9) })
  })

  it('turns round what is back to front and runs over midnight', () => {
    expect(plan([['가', 5, 2]]).tasks[0]).toMatchObject({ from: 2, to: 5 })
    expect(plan([['밤', '22:00', '02:00']]).tasks[0]).toMatchObject({ from: 1320, to: 1560 })
  })

  it('goes on over New Year', () => {
    const said = (tasks: unknown) => {
      const read = plan(tasks)

      return read.tasks.map(task => [...showSpan(read, task, true), showLength(read, task, true)])
    }

    expect(said([['겨울', '12월', '2월']])).toEqual([['12월', '2월', '3개월']])
    expect(said([['설계', '10월', '12월'], ['개발', '12월', '2월'], ['출시', '3월', '3월']])).toEqual([['10월', '12월', '3개월'], ['12월', '2월', '3개월'], ['3월', '3월', '1개월']])
    expect(plan([['설계', '11월', '12월'], ['개발', '1월', '2월']]).tasks[1]).toMatchObject({ from: 13, to: 15 })
    // Only out of order, not a year later.
    expect(plan([['나', '3월', '5월'], ['가', '1월', '2월']]).tasks[1]).toMatchObject({ from: 1, to: 3 })
    expect(said([['개발', '12월 20일', '1월 15일']])).toEqual([['12월 20일', '1월 15일', '27일']])
    expect(said([['개발', '12월 20일', '12월 30일'], ['시험', '1월 5일', '1월 9일']]).map(row => row[2])).toEqual(['11일', '5일'])
    const over = plan([['개발', '12월 20일', '12월 30일'], ['시험', '1월 5일', '1월 9일']])
    expect(over.tasks[1]!.from - over.tasks[0]!.from).toBe(16)
    expect(said([['개발', '2025-12-20', '1월 15일']])[0]![2]).toBe('27일')
    expect(said([['개발', '12월 20일', '2026-01-15']])[0]![2]).toBe('27일')
    // With both years given the ends were only swapped.
    expect(said([['개발', '2026-02-01', '2026-01-01']])[0]).toEqual(['1월 1일', '2월 1일', '32일'])
  })

  it('marks weeks on Mondays and months on their first', () => {
    const at = { axis: 'date', unit: '' } as const
    expect(scheduleTicks(at, dayOf(2026, 1, 1), dayOf(2026, 2, 1), 320, true).map(tick => tick.label)).toEqual(['1/5', '1/12', '1/19', '1/26'])
    expect(scheduleTicks(at, dayOf(2025, 11, 15), dayOf(2026, 4, 1), 320, true).map(tick => tick.label)).toEqual(['12월', '2026년', '2월', '3월'])
    expect(scheduleTicks({ axis: 'clock', unit: '' }, 540, 720, 320, true).map(tick => tick.label)).toEqual(['09:00', '10:00', '11:00', '12:00'])
  })
})

describe('flows', () => {
  it.each([
    ['A -> B: 승인', [['A', 'B', '승인']]],
    ['A --> B --> C', [['A', 'B', ''], ['B', 'C', '']]],
    ['A -->|예| B', [['A', 'B', '예']]],
    ['A -- 아니요 --> B', [['A', 'B', '아니요']]],
    ['A → B: 예 → C', [['A', 'B', '예'], ['B', 'C', '']]],
    ['A > B > C', [['A', 'B', ''], ['B', 'C', '']]],
    ['A & B -> C', [['A', 'C', ''], ['B', 'C', '']]],
    ['회의 -> 09:30 출발', [['회의', '09:30 출발', '']]],
    ['A', []]
  ])('%s', (line, wanted) => expect(readChain(line).map(hop => [hop.from, hop.to, hop.label])).toEqual(wanted))

  it('knows questions, ends and Mermaid boxes', () => {
    expect(readFlow({ links: ['시작 -> 됐나?', 'A[주문] --> B{결제}', 'B --> A'] }).nodes).toEqual([
      { look: 'end', name: '시작' },
      { look: 'ask', name: '됐나?' },
      { look: 'box', name: '주문' },
      { look: 'ask', name: '결제' }
    ])
  })

  it('ties edges to nodes by id or place', () => {
    const read = readFlow({ edges: [[0, 1], [1, 2]], nodes: ['가', '나', '다'] })
    expect(read.links.map(link => [read.nodes[link.from]!.name, read.nodes[link.to]!.name])).toEqual([['가', '나'], ['나', '다']])
    const next = readFlow({ nodes: [{ id: 'a', label: '가', next: 'b' }, { id: 'b', label: '나' }] })
    expect(next.nodes.map(node => node.name)).toEqual(['가', '나'])
    expect(next.links).toHaveLength(1)
  })

  it('turns round what leads back and layers the rest by the longest way', () => {
    const links = [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 0 }, { from: 0, to: 2 }, { from: 3, to: 2 }]
    expect(turned(4, links)).toEqual([false, false, true, false, false])
    expect(layersOf(4, [links[0]!, links[1]!, links[3]!, links[4]!])).toEqual([0, 1, 2, 1])
  })

  const box = { height: 30, width: 80 }
  const apart = (a: { height: number; width: number; x: number; y: number }, b: typeof a) => Math.abs(a.x - b.x) >= (a.width + b.width) / 2 || Math.abs(a.y - b.y) >= (a.height + b.height) / 2

  it.each([true, false])('keeps boxes and labels clear of each other, across: %s', across => {
    // A tangle with circles in it, always the same one.
    const links = Array.from({ length: 40 }, (_none, at) => ({ from: (at * 7) % 18, label: at % 3 ? null : { height: 16, width: 50 }, to: (at * 5 + 3) % 18 }))
    const found = layoutFlow(Array.from({ length: 18 }, () => box), links, across)
    const things = [...found.nodes, ...found.links.flatMap((link, at) => (link.label ? [{ ...link.label, ...links[at]!.label! }] : []))]

    things.forEach((thing, at) => {
      expect(thing.x - thing.width / 2).toBeGreaterThanOrEqual(0)
      expect(thing.y - thing.height / 2).toBeGreaterThanOrEqual(0)
      expect(thing.x + thing.width / 2).toBeLessThanOrEqual(found.width + 1)
      expect(thing.y + thing.height / 2).toBeLessThanOrEqual(found.height + 1)
      things.slice(at + 1).forEach(other => expect(apart(thing, other)).toBe(true))
    })

    expect(JSON.stringify(found)).not.toMatch(/null,null|NaN/)
  })

  it('draws a chain as one straight line', () => {
    const { nodes } = layoutFlow([box, box, box], [{ from: 0, label: null, to: 1 }, { from: 1, label: null, to: 2 }], false)
    expect(new Set(nodes.map(node => Math.round(node.x))).size).toBe(1)
    expect(nodes[0]!.y).toBeLessThan(nodes[1]!.y)
  })

  it('stays quick with the most it takes', () => {
    const links = Array.from({ length: 120 }, (_none, at) => ({ from: at % 60, label: null, to: (at * 17 + 1) % 60 }))
    const began = performance.now()
    layoutFlow(Array.from({ length: 60 }, () => box), links, false)
    expect(performance.now() - began).toBeLessThan(1500)
  })
})

describe('trees', () => {
  const names = (node: ReturnType<typeof readTree>): unknown => (node.children.length > 0 ? [node.name, ...node.children.map(names)] : node.name)
  const wanted = ['동물', ['척추동물', '포유류', '조류'], '무척추동물']

  it.each([
    [{ children: [{ children: ['포유류', '조류'], name: '척추동물' }, '무척추동물'], root: '동물' }],
    [{ root: { 동물: { 척추동물: ['포유류', '조류'], 무척추동물: null } } }],
    [{ paths: ['동물 > 척추동물 > 포유류', '동물/척추동물/조류', ['동물', '무척추동물']] }],
    [{ links: ['동물 -> 척추동물 -> 포유류', '척추동물 -> 조류', '동물 -> 무척추동물', '포유류 -> 동물'] }],
    [{ text: '- 동물\n  - 척추동물\n    - 포유류\n    - 조류\n  - 무척추동물' }],
    [{ nodes: [{ id: '1', name: '동물' }, { id: '2', name: '척추동물', parent: '1' }, { id: '4', name: '포유류', parent: '2' }, { id: '5', name: '조류', parent: '2' }, { id: '3', name: '무척추동물', parent: '1' }] }]
  ])('reads %j', raw => expect(names(readTree(raw))).toEqual(wanted))

  it('gives several tops one root', () => {
    expect(names(readTree({ children: ['가', '나'], title: '제목' }))).toEqual(['제목', '가', '나'])
  })

  it('shares the branches of a mind map out evenly', () => {
    expect(sidesOf([1, 1, 1, 1])).toEqual([1, 1, -1, -1])
    expect(sidesOf([8, 1, 1])).toEqual([1, -1, -1])
    expect(sidesOf([3])).toEqual([1])
  })

  it.each([['across', 900], ['both', 1000], ['down', 1000], ['across', 240]] as const)('keeps names apart: %s in %i', (wish, width) => {
    const root = readTree({ children: Array.from({ length: 4 }, (_none, at) => ({ children: ['하나', '둘', { children: ['넷', '다섯'], name: '셋' }], name: `갈래 ${at}` })), root: '뿌리' })
    const { nodes, ...picture } = layoutTree(root, new Set(), width, wish)
    expect(picture.look).toBe(width < 400 ? 'outline' : wish)
    expect(picture.width).toBeLessThanOrEqual(width)

    nodes.forEach((node, at) => {
      expect(node.x).toBeGreaterThanOrEqual(0)
      nodes.slice(at + 1).forEach(other => expect(node.x + node.width <= other.x || other.x + other.width <= node.x || node.y + node.height <= other.y || other.y + other.height <= node.y).toBe(true))
    })
  })
})

it('keeps the boxes of a cycle apart and inside, however many', () => {
  for (const width of [328, 680]) {
    for (let count = 1; count <= 16; count += 1) {
      const sizes = Array.from({ length: count }, (_none, at) => ({ height: at % 3 ? 36 : 54, width: at % 2 ? 80 : 104 }))
      const { arrows, height, spots } = layoutCycle(sizes, width)
      expect(arrows).toHaveLength(count)
      expect(JSON.stringify(arrows)).not.toContain('NaN')

      spots.forEach((spot, at) => {
        expect(spot.x - sizes[at]!.width / 2).toBeGreaterThanOrEqual(0)
        expect(spot.x + sizes[at]!.width / 2).toBeLessThanOrEqual(width)
        expect(spot.y - sizes[at]!.height / 2).toBeGreaterThanOrEqual(0)
        expect(spot.y + sizes[at]!.height / 2).toBeLessThanOrEqual(height)
        spots.slice(at + 1).forEach((other, index) => expect(Math.abs(other.x - spot.x) >= (sizes[at]!.width + sizes[at + 1 + index]!.width) / 2 || Math.abs(other.y - spot.y) >= (sizes[at]!.height + sizes[at + 1 + index]!.height) / 2).toBe(true))
      })
    }
  }
})
