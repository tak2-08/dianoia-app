// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Suspense } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DrawKorean } from '../frame'
import { readDrawings } from '../index'

import Binomial, { readBinomial } from './binomial'
import BoxPlot, { readBoxes } from './box'
import Funnel, { readFunnel } from './funnel'
import Gauge, { readMeters } from './gauge'
import Heatmap, { readHeat, stepOf } from './heatmap'
import Histogram, { readHistogram, stretch } from './histogram'
import Normal, { areaBetween, readArea, readNormal } from './normal'
import { measure, spread, wrapText } from './parts'
import Radar, { readRadar } from './radar'
import { readGroups, signed } from './read'
import Stats, { readStats } from './stat'
import { binomialAll, binsOf, boxOf, countInto, mean, normalArea, probability, quantile, sampleDeviation, usualCount } from './stats'
import Waterfall, { readWaterfall } from './waterfall'

const DRAW = { binomial: Binomial, box: BoxPlot, funnel: Funnel, gauge: Gauge, heatmap: Heatmap, histogram: Histogram, normal: Normal, radar: Radar, stat: Stats, waterfall: Waterfall }

type Name = keyof typeof DRAW

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 })
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

/** The block's fields as the drawing gets them: read, tidied and unwrapped. */
const raw = (source: object | string) => readDrawings(typeof source === 'string' ? source : JSON.stringify(source))[0]!.raw

const draw = (source: object | string) => {
  const { kind, raw: fields, type } = readDrawings(typeof source === 'string' ? source : JSON.stringify(source))[0]!
  const Drawing = DRAW[kind as Name]

  return render(
    <DrawKorean value>
      <Suspense>
        <Drawing raw={fields} type={type} />
      </Suspense>
    </DrawKorean>
  )
}

const summary = (container: HTMLElement) => container.querySelector('.draw-summary')?.textContent ?? ''

const LONG = '아주 길어서 한 줄에는 도저히 들어가지 않는 한국어 이름입니다'

const GOOD: Record<Name, (object | string)[]> = {
  binomial: [
    { n: [10, 1, 50], p: [0.5, 0, 1], type: 'binomial' },
    { n: '20', p: '30%', type: 'binomial', x: 5 },
    { params: { n: { max: 40, min: 1, value: 12 }, p: 0.25 }, type: 'binomial distribution' },
    { n: 3000, p: 0.001, type: 'binomial' },
    { n: 5, p: 0, type: 'binomial' },
    { n: 1, p: 1, type: 'binomial' },
    '{type: binomial, trials: 6, probability: 1/6}'
  ],
  box: [
    { series: [{ data: [55, 62, 80], name: 'A반' }], type: 'box' },
    { data: { A: [1, 2, 3, 100], B: [4, 5, 6] }, type: 'boxplot' },
    { data: [['A', [1, 2, 3]], ['B', '4, 5, 6']], type: 'box' },
    { data: [[1, 2, 3], [4, 5, 6]], type: 'box', x: ['가', '나'] },
    { data: [5, '6', 7, null, 'x'], type: 'box' },
    { data: [5], type: 'box' },
    { data: [5, 5, 5], type: 'box' },
    { items: [{ max: 9, median: 5, min: 1, name: LONG, q1: 3, q3: 7 }], type: 'box' }
  ],
  funnel: [
    { data: [1000, 300, 90], type: 'funnel', x: ['방문', '장바구니', '구매'] },
    { items: [{ label: '방문', value: '1,000' }, { label: LONG, value: '300명' }], type: 'funnel' },
    { steps: [['방문', 1000], ['구매', 90]], type: 'funnel' },
    { data: { 구매: 90, 방문: 1000 }, type: 'funnel' },
    { data: ['방문: 1000', '구매: 90'], type: 'funnel' },
    { series: [{ data: [10, 0, 0], name: 'x' }], type: 'funnel', x: ['a', 'b', 'c'] },
    { data: [0, 5], type: 'funnel' },
    { data: [7], type: 'funnel', x: '방문' }
  ],
  gauge: [
    { max: 100, type: 'gauge', unit: '점', value: 72 },
    { items: [['독해', 80], ['문법', 55]], type: 'progress' },
    { type: 'gauge', value: '72%' },
    { type: 'gauge', value: '18/24' },
    { max: 40, min: -20, type: 'gauge', unit: '°C', value: -5 },
    { type: 'gauge', value: 0.4 },
    { type: 'gauge', value: 123_456_789 },
    { type: 'progress', value: 30 },
    { items: { [LONG]: 3, b: '7' }, max: 10, type: 'progress' },
    { items: [{ goal: 9, max: 10, name: 'a', value: 12 }], type: 'progress' },
    { items: ['독해: 80', '문법: 55%'], type: 'progress' },
    { max: 5, min: 5, type: 'gauge', value: 5 }
  ],
  heatmap: [
    { data: [[1, 5], [3, 2]], type: 'heatmap', x: ['월', '화'], y: ['오전', '오후'] },
    { data: { 오전: { 월: 1, 화: 5 }, 오후: { 화: 2 } }, type: 'heatmap' },
    { data: [['월', '오전', 1], ['화', '오후', 3]], type: 'heatmap' },
    { data: [{ value: 3, x: 'a', y: 'b' }], type: 'heatmap' },
    { series: [{ data: ['1', '2'], name: 'r' }], type: 'heatmap', x: ['a', 'b'] },
    { data: [[-1e9, null], ['x', 1e9]], type: 'heatmap' },
    { data: [[4, 4], [4, 4]], type: 'heatmap' },
    { data: Array.from({ length: 80 }, () => Array.from({ length: 90 }, (_value, index) => index)), type: 'heatmap' }
  ],
  histogram: [
    { bins: 5, data: [55, 62, 68, 71, 73, 88], type: 'histogram', unit: '점' },
    { data: '55, 62, 68', type: 'histogram' },
    { type: 'histogram', values: [{ value: 1.5 }, { value: 2.25 }, { value: 9 }] },
    { series: [{ data: [1, 2, 3], name: 'A' }, { data: [4, 5, 9], name: 'B' }], type: 'histogram' },
    { data: [7], type: 'histogram' },
    { data: [0.1, 0.1, 0.1], type: 'histogram' },
    { data: [3, 5, 1], type: 'histogram', x: ['50-60', '60-70', '70-80'] },
    { bins: [0, 10, 20], counts: [3, 4], type: 'histogram' },
    { bins: 'auto', data: [-1e6, 0, 3e6, null], type: 'histogram' }
  ],
  normal: [
    { area: [-1, 1], mean: [0, -5, 5], sd: [1, 0.2, 3], type: 'normal' },
    { area: 'X > 180', mean: 170, sd: 6, type: 'normal', unit: 'cm' },
    { params: { mu: 100, sigma: { max: 30, min: 5, value: 15 } }, type: 'gaussian' },
    { type: 'normal' },
    { mean: '1e6', sd: '1,000', type: 'normal' },
    { area: { from: '-inf', to: 1.96 }, type: 'normal', variance: 4 },
    { mean: 0, sd: 1, type: 'normal', x: 1.5 }
  ],
  radar: [
    { max: 10, series: [{ data: [9, 5, 8], name: '전사' }, { data: [3, 6, 4], name: '마법사' }], type: 'radar', x: ['힘', '속도', '방어'] },
    { data: { 힘: 9, 속도: '5', 방어: 8 }, type: 'radar' },
    { items: [{ 힘: 9, 속도: 5, 방어: 8, name: '전사' }, { 힘: 3, 방어: 1, name: '마법사' }], type: 'radar' },
    { data: [['전사', 9, 5, 8], ['마법사', 3, 6, 4]], labels: ['힘', '속도', '방어'], type: 'radar' },
    { data: { datasets: [{ data: [1, 2, 3], label: 'A' }], labels: ['a', 'b', 'c'] }, type: 'radar' },
    { indicator: [{ max: 10, name: 'a' }, { max: 100, name: 'b' }, { max: 5, name: 'c' }], series: [{ data: [1, 50, 5] }], type: 'radar' },
    { data: [0, 0, 0], type: 'radar' },
    { data: [-5, 3, null, 1e9], type: 'radar', x: [LONG, 'b', 'c', 'd'] },
    { data: [3, 4], type: 'radar', x: ['a', 'b'] }
  ],
  stat: [
    { items: [{ change: '+8%', name: '매출', value: '1.2억' }], type: 'stat' },
    { items: { 매출: '1.2억', 비용: 300 }, type: 'kpi' },
    { items: [['매출', 1234567, -3]], type: 'stat', unit: '원' },
    { items: ['매출: 1.2억 (+8%)', '방문 = 300'], type: 'stat' },
    { change: 0, title: '매출', type: 'stat', value: 3 },
    { items: [{ name: LONG, trend: [1, 2, 3], value: null }], type: 'stat' }
  ],
  waterfall: [
    { data: [100, -40, -25], type: 'waterfall', x: ['매출', '원가', '인건비'] },
    { items: [{ name: '매출', value: '100' }, { name: '원가', value: '(40)' }], type: 'waterfall' },
    { data: { 매출: 100, 원가: -40 }, type: 'waterfall' },
    { data: [['시작', -5], [LONG, 0], ['b', null], ['c', 1e9]], type: 'waterfall' },
    { data: [0], type: 'waterfall' },
    { data: Array.from({ length: 200 }, (_value, index) => (index % 3) - 1), type: 'waterfall' }
  ]
}

describe.each(Object.entries(GOOD))('%s', (name, blocks) => {
  it.each(blocks.map(block => [typeof block === 'string' ? block : JSON.stringify(block).slice(0, 110), block] as const))('draws %s', (_shown, block) => {
    for (const width of [320, 1100]) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: width })
      const { container } = draw(block)

      expect(container.querySelector('.draw-body')!.childElementCount).toBeGreaterThan(0)
      expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined|\[object/)
      // A bar or a frame of less than nothing is an error in the console.
      expect(container.innerHTML).not.toMatch(/ (?:width|height|r|rx)="-/)
      cleanup()
    }
  })

  it('says what to write when there is nothing to draw', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    for (const block of [{ sd: -1, type: name }, { data: 'nothing here', sd: 0, type: name }, { data: [], items: [null], sd: 'x', series: [{}], type: name, variance: -1 }]) {
      if (name === 'normal' && block.sd === 'x') {
        continue
      }

      expect(() => draw(block)).toThrow(new RegExp(`"type":"${name === 'gauge' ? '(?:gauge|progress)' : name}"`))
      cleanup()
    }

    vi.restoreAllMocks()
  })
})

describe('statistics', () => {
  it('interpolates quartiles as Excel and R do', () => {
    // R: quantile(c(1,2,3,4)) = 1.75 2.5 3.25; quantile(c(6,7,15,36,39,40,41,42,43,47,49)) = 25.5 40 42.5
    expect([0.25, 0.5, 0.75].map(part => quantile([1, 2, 3, 4], part))).toEqual([1.75, 2.5, 3.25])
    expect([0.25, 0.5, 0.75].map(part => quantile([6, 7, 15, 36, 39, 40, 41, 42, 43, 47, 49], part))).toEqual([25.5, 40, 42.5])
    expect(quantile([7], 0.75)).toBe(7)
  })

  it('takes the sample standard deviation', () => {
    // Σ(x − 5)² = 32 over n − 1 = 7.
    expect(sampleDeviation([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 12)
    expect(sampleDeviation([3])).toBeNull()
    expect(mean([2, 4, 4, 4, 5, 5, 7, 9])).toBe(5)
  })

  it('ends whiskers at real values and sets outliers apart', () => {
    const box = boxOf([1, 2, 3, 4, 5, 6, 7, 8, 30])

    expect(box).toMatchObject({ high: 8, low: 1, median: 5, outliers: [30], q1: 3, q3: 7 })
    // On the fence is inside: Q1 = 2, Q3 = 4, fence at 7.
    expect(boxOf([1, 2, 3, 4, 7]).outliers).toEqual([])
    expect(boxOf([1, 2, 3, 4, 7.01]).outliers).toEqual([7.01])
  })

  it('counts every value once, the largest in the last bin', () => {
    expect(countInto([0, 1, 1.5, 2, 3], [0, 1, 2, 3])).toEqual([1, 2, 2])
    const scores = [55, 62, 68, 71, 73, 74, 78, 81, 83, 85, 88, 90, 92, 95, 100]

    expect(binsOf(scores, 5)).toEqual({ counts: [1, 2, 4, 4, 4], each: false, edges: [50, 60, 70, 80, 90, 100] })

    for (const values of [scores, [0.1, 0.25, 0.3, 0.7], [-1e6, 3, 2e6], [1, 2, 2, 3, 6], [1e-9, 2e-9]]) {
      for (let count = 1; count <= 30; count += 1) {
        const { counts, edges } = binsOf(values, count)

        expect(counts).toHaveLength(count)
        expect(edges).toHaveLength(count + 1)
        expect(counts.reduce((sum, entry) => sum + entry, 0)).toBe(values.length)
        expect(edges[0]).toBeLessThanOrEqual(Math.min(...values))
      }
    }
  })

  it('gives every number of a die its own bar', () => {
    const throws = [1, 2, 3, 4, 5, 6, 6]

    expect(usualCount(throws)).toBe(6)
    expect(binsOf(throws, 6)).toEqual({ counts: [1, 1, 1, 1, 1, 2], each: true, edges: [1, 2, 3, 4, 5, 6, 7] })
  })

  it('names bins without leaving a value in doubt', () => {
    const bins = binsOf([50, 60, 70, 80], 3)

    expect([0, 2].map(index => stretch(bins, index, true))).toEqual(['50 이상 60 미만', '70 이상 80 이하'])
    expect(stretch(bins, 2, false)).toBe('70 ≤ x ≤ 80')
  })

  it.each([
    [0, 0.5],
    [1, 0.8413447460685429],
    [-1.96, 0.024997895148220435],
    [1.644853626951473, 0.95],
    [2.5758293035489, 0.995],
    [3, 0.9986501019683699],
    [-6, 9.865876450376946e-10],
    [40, 1],
    [-40, 0]
  ])('normal area up to %d', (z, wanted) => expect(normalArea(z)).toBeCloseTo(wanted, 11))

  it('gives the 68, 95 and 99.7 of the textbook', () => {
    expect([1, 2, 3].map(z => probability(areaBetween(100 - z * 15, 100 + z * 15, 100, 15)))).toEqual(['0.6827', '0.9545', '0.9973'])
    expect(probability(areaBetween(180, null, 170, 6))).toBe('0.0478')
    expect(probability(areaBetween(null, 0, 0, 1))).toBe('0.5000')
    expect([probability(1e-9), probability(1 - 1e-9), probability(0), probability(1)]).toEqual(['< 0.0001', '> 0.9999', '0.0000', '1.0000'])
  })

  it('gives binomial chances that add up to one', () => {
    expect(binomialAll(4, 0.5)).toEqual([1, 4, 6, 4, 1].map(ways => expect.closeTo(ways / 16, 12)))
    // 10 throws, 3 sixes: C(10,3) (1/6)^3 (5/6)^7
    expect(binomialAll(10, 1 / 6)[3]).toBeCloseTo((120 * 5 ** 7) / 6 ** 10, 12)
    expect(binomialAll(3, 0)).toEqual([1, 0, 0, 0])
    expect(binomialAll(3, 1)).toEqual([0, 0, 0, 1])

    for (const [n, p] of [[500, 0.5], [500, 0.001], [500, 0.999], [1, 0.3]] as const) {
      const all = binomialAll(n, p)

      expect(all.reduce((sum, chance) => sum + chance, 0)).toBeCloseTo(1, 10)
      expect(all.reduce((sum, chance, k) => sum + k * chance, 0)).toBeCloseTo(n * p, 8)
    }
  })
})

describe('reading', () => {
  it('lines objects up by name, not by order', () => {
    const { groups, names } = readGroups(raw({ items: [{ 힘: 9, 속도: 5, name: 'A' }, { 속도: 6, name: 'B' }], type: 'radar' }))

    expect(names).toEqual(['힘', '속도'])
    expect(groups.map(entry => entry.data)).toEqual([[9, 5], [null, 6]])
  })

  it('reads the minus of an accountant', () => expect(['(40)', '△3%', '▲ 8', '-2', '1,200'].map(signed)).toEqual([-40, -3, 8, -2, 1200]))

  it.each([['8천만', 8e7], ['1억 2,300만원', 1.23e8], ['-1.2억', -1.2e8], ['3만 5천', 35_000], ['2백', 200], ['5천명', 5000], ['1조 2000억', 1.2e12], ['12명', 12], ['(8천만원)', -8e7]] as const)('reads %s', (given, wanted) => expect(signed(given)).toBe(wanted))

  it('keeps a given top as the outer ring and never cuts a value off', () => {
    const block = { data: [9, 5, 8], type: 'radar', x: ['a', 'b', 'c'] }

    expect(readRadar(raw({ ...block, max: 10 })).axes[0]).toMatchObject({ max: 10, min: 0 })
    expect(readRadar(raw({ ...block, max: 7 })).axes[0]!.max).toBeGreaterThanOrEqual(9)
    expect(readRadar(raw({ ...block, max: [10, 100, 50] })).axes.map(axis => axis.max)).toEqual([10, 100, 50])
  })

  it('knows counts from values', () => {
    expect(readHistogram(raw({ data: [3, 5], type: 'histogram', x: ['50-60', '60-70'] })).counted).toEqual({ counts: [3, 5], names: ['50-60', '60-70'] })
    expect(readHistogram(raw({ bins: [0, 10, 20], data: [3, 5], type: 'histogram' })).counted?.names).toEqual(['0–10', '10–20'])
    expect(readHistogram(raw({ data: [80, 95], type: 'histogram', x: ['철수', '영희'] })).counted).toBeNull()
  })

  it.each([[[['50-60', 1], ['60-70', 4]]], [[{ bin: '50-60', count: 1 }, { bin: '60-70', count: 4 }]], [{ '50-60': 1, '60-70': 4 }]])('takes stretches with counts as counted: %j', data => {
    expect(readHistogram(raw({ data, type: 'histogram' })).counted).toEqual({ counts: [1, 4], names: ['50-60', '60-70'] })
  })

  it('works out no rate across a step it cannot read', () => {
    const steps = (data: unknown[]) => readFunnel(raw({ data, type: 'funnel', x: ['a', 'b', 'c'] })).map(({ name, overall, step }) => [name, step, overall])
    expect(steps(['약 1000명', '300명', '90명'])).toEqual([['a', null, 1], ['b', 0.3, 0.3], ['c', 0.3, 0.09]])
    expect(steps(['많음', 300, 90])).toEqual([['b', null, null], ['c', 0.3, null]])
    expect(steps([1000, '많음', 90])).toEqual([['a', null, 1], ['c', null, 0.09]])
    expect(summary(draw({ data: ['많음', 300, 90], type: 'funnel', x: ['a', 'b', 'c'] }).container)).toBe('값을 읽지 못한 항목: a')
  })

  it('names boxes given beside their values', () => {
    expect(readBoxes(raw({ data: [[1, 2], [3, 4]], type: 'box', x: ['가', '나'] })).boxes.map(box => box.name)).toEqual(['가', '나'])
  })

  it('works out step and overall rates', () => {
    expect(readFunnel(raw(GOOD.funnel[0]!)).map(({ overall, step }) => [step, overall])).toEqual([
      [null, 1],
      [0.3, 0.3],
      [0.3, 0.09]
    ])
  })

  it('adds the total once, and knows one that was written out', () => {
    const steps = (block: object) => readWaterfall(raw({ type: 'waterfall', ...block }), '합계').map(step => [step.name, step.from, step.to, step.total])

    expect(steps({ data: [100, -40, -25], x: ['매출', '원가', '인건비'] })).toEqual([
      ['매출', 0, 100, false],
      ['원가', 100, 60, false],
      ['인건비', 60, 35, false],
      ['합계', 0, 35, true]
    ])
    expect(steps({ data: [100, -40, 60], x: ['매출', '원가', '이익'] }).at(-1)).toEqual(['이익', 0, 60, true])
    expect(steps({ data: [0.1, 0.2] }).at(-1)).toEqual(['합계', 0, 0.3, true])
    expect(steps({ items: [{ name: 'a', value: 5 }, { name: '소계', total: true }, { name: 'b', value: 2 }] })).toEqual([
      ['a', 0, 5, false],
      ['소계', 0, 5, true],
      ['b', 5, 7, false],
      ['합계', 0, 7, true]
    ])
  })

  it('turns a grid written column by column', () => {
    const block = { data: [[1, 2], [3, 4], [5, 6]], type: 'heatmap', x: ['a', 'b', 'c'], y: ['p', 'q'] }

    expect(readHeat(raw(block)).cells).toEqual([[1, 3, 5], [2, 4, 6]])
    expect([0, 49, 50, 100].map(value => stepOf(value, 0, 100))).toEqual([0, 2, 3, 5])
  })

  it('finds the top of a gauge', () => {
    const top = (block: object) => readMeters(raw({ type: 'gauge', ...block }), 'type' in block ? String(block.type) : 'gauge').map(({ max, unit, value }) => [value, max, unit])

    expect(top({ value: '18/24' })).toEqual([[18, 24, '']])
    expect(top({ value: 0.4 })).toEqual([[40, 100, '%']])
    expect(top({ items: [['A', 48.5], ['B', 0.8]], type: 'progress' }).map(([value, , unit]) => [value, unit])).toEqual([[48.5, '%'], [0.8, '%']])
    expect(top({ items: [['A', 0.5], ['B', 1]], type: 'progress' }).map(([value]) => value)).toEqual([50, 100])
    expect(top({ max: 10, unit: 'km', value: '5km' })).toEqual([[5, 10, 'km']])
    expect(top({ unit: '점', value: 72 })).toEqual([[72, 100, '점']])
    expect(top({ value: 340 })[0]![1]).toBeGreaterThanOrEqual(340)
  })

  it('knows a welcome fall from an unwelcome one', () => {
    const [sales, churn, flat] = readStats(raw({ items: [['매출', 3, '-8%'], ['이탈률', '3%', '-0.4%p'], ['재고', 1, '0%']], type: 'stat' }))

    expect(sales).toMatchObject({ change: '8%', direction: -1, good: false })
    expect(churn).toMatchObject({ change: '0.4%p', direction: -1, good: true })
    expect(flat).toMatchObject({ direction: 0, good: null })
    const good = (name: string) => readStats(raw({ items: [[name, 3, '-12분']], type: 'stat' }))[0]!.good
    expect(['평균 응답 시간', 'Average response time', '대기 시간', '사용 시간', '대출 이자', '방문자'].map(good)).toEqual([true, true, true, null, null, false])
  })

  it.each([
    [[-1, 1], [-1, 1]],
    [[2, -2], [-2, 2]],
    ['X > 1.96', [1.96, null]],
    ['x<=1', [null, 1]],
    ['-1 < Z < 2', [-1, 2]],
    ['P(-1≤X≤1)', [-1, 1]],
    ['-1~1', [-1, 1]],
    [['-inf', 1], [null, 1]],
    [1.96, [null, 1.96]],
    ['left', null]
  ])('area %j', (given, wanted) => expect(readArea(given)).toEqual(wanted))

  it('keeps the spread above nothing', () => {
    expect(readNormal(raw({ sd: [1, 0, 3], type: 'normal' })).sd.min).toBeGreaterThan(0)
    expect(readNormal(raw({ mean: 170, sd: 6, type: 'normal' }))).toMatchObject({ a: 164, b: 176, mean: { max: 188, min: 152, value: 170 } })
  })

  it('takes 30% and 30 for 0.3', () => {
    expect(['30%', 30, 0.3].map(p => readBinomial(raw({ n: 10, p, type: 'binomial' })).p.value)).toEqual([0.3, 0.3, 0.3])
    expect(readBinomial(raw({ n: 1e9, p: 0.5, type: 'binomial' })).n.value).toBe(500)
  })
})

describe('labels', () => {
  it('writes a unit the way it is said', () => expect([measure(80, '점'), measure(5, 'kg'), measure(3, '%'), measure(1200)]).toEqual(['80점', '5 kg', '3%', '1,200']))

  it('breaks at spaces and clips the last line', () => {
    expect(wrapText('전문 지식의 깊이', 70)).toEqual(['전문 지식의', '깊이'])
    expect(wrapText(LONG, 60, 2)).toHaveLength(2)
    expect(wrapText('', 60)).toEqual([])
    expect(wrapText('점심 11시~14시', 75)).toEqual(['점심', '11시~14시'])
    expect(wrapText('Late afternoon', 70)).toEqual(['Late', 'afternoon'])
  })

  it('moves touching labels apart', () => expect(spread([10, 12, 14], [20, 20, 20], 0, 100, 5)).toEqual([10, 35, 60]))
})

describe('in use', () => {
  it('counts again with another number of bins', () => {
    const { container } = draw({ bins: 5, data: [55, 62, 68, 71, 73, 74, 78, 81, 83, 85, 88, 90, 92, 95, 99], type: 'histogram' })
    expect(container.querySelectorAll('rect')).toHaveLength(5)
    expect(summary(container)).toContain('표준편차(표본)')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '9' } })
    expect(container.querySelectorAll('rect')).toHaveLength(9)
  })

  it('shades another area when a bound moves', () => {
    const { container } = draw({ area: [-1, 1], mean: [0, -5, 5], sd: [1, 0.2, 3], type: 'normal' })
    expect(summary(container)).toContain('0.6827')
    fireEvent.change(screen.getByLabelText('오른쪽 경계'), { target: { value: '2' } })
    expect(summary(container)).toContain('0.8186')
    // Past the other one: still the stretch between them.
    fireEvent.change(screen.getByLabelText('오른쪽 경계'), { target: { value: '-2' } })
    expect(summary(container)).toContain('−2 ≤ X ≤ −1')
    expect(summary(container)).toContain('0.1359')
    fireEvent.click(screen.getByRole('button', { name: '처음으로' }))
    expect(summary(container)).toContain('0.6827')
  })

  it('lets a bound be dragged in the picture', () => {
    const { container } = draw({ area: [-1, 1], mean: [0, -5, 5], sd: [1, 0.2, 3], type: 'normal' })
    const picture = screen.getByRole('img')
    // 640 wide, 8 of air on each side, from -4 to 4: x = 1 stands at 398, x = 2 at 476.
    fireEvent(picture, new MouseEvent('pointerdown', { bubbles: true, clientX: 398 }))
    fireEvent(picture, new MouseEvent('pointermove', { bubbles: true, clientX: 476 }))
    fireEvent(picture, new MouseEvent('pointerup', { bubbles: true, clientX: 476 }))
    expect(summary(container)).toContain('−1 ≤ X ≤ 2')
    expect(summary(container)).toContain('0.8186')
  })

  it.each(['radar', 'histogram', 'box', 'heatmap', 'funnel', 'waterfall', 'gauge', 'normal', 'binomial'] as const)('%s speaks English to an English reader', name => {
    const block = { data: name === 'heatmap' ? [[1, 2], [3, 4]] : [5, 3, 2, 9], n: 10, p: 0.5, target: 80, type: name, value: 72 }
    const { kind, raw: fields, type } = readDrawings(JSON.stringify(block))[0]!
    const Drawing = DRAW[kind as Name]
    const { container } = render(
      <DrawKorean value={false}>
        <Drawing raw={fields} type={type} />
      </DrawKorean>
    )
    expect(container.innerHTML).not.toMatch(/[가-힣]/)
  })

  it('walks the bars of a binomial by key', () => {
    const { container } = draw({ n: 10, p: 0.5, type: 'binomial' })
    fireEvent.keyDown(screen.getByRole('img'), { key: 'ArrowRight' })
    fireEvent.keyDown(screen.getByRole('img'), { key: 'ArrowRight' })
    expect(container.querySelector('.chart-tip')!.textContent).toContain('P(X ≤ 1)0.0107')
    expect(summary(container)).toContain('1.581')
  })

  it('hides a series of a radar but never the last one', () => {
    const { container } = draw(GOOD.radar[0]!)
    fireEvent.click(screen.getByRole('button', { name: '전사' }))
    fireEvent.click(screen.getByRole('button', { name: '마법사' }))
    expect(container.querySelectorAll('.chart-off')).toHaveLength(1)
  })

  it('tells the cell under the arrow keys', () => {
    const { container } = draw(GOOD.heatmap[0]!)
    const picture = screen.getByRole('img')
    fireEvent.keyDown(picture, { key: 'ArrowDown' })
    fireEvent.keyDown(picture, { key: 'ArrowRight' })
    expect(container.querySelector('.chart-tip')!.textContent).toBe('오전화5')
  })

  it.each(['box', 'funnel', 'waterfall', 'radar'] as const)('%s follows the keys and shows its table', name => {
    const { container } = draw(GOOD[name][0]!)
    fireEvent.keyDown(screen.getByRole('img'), { key: 'ArrowRight' })
    expect(container.innerHTML).not.toMatch(/NaN|undefined/)
    fireEvent.click(screen.getByRole('button', { name: '표로 보기' }))
    expect(screen.getAllByRole('row').length).toBeGreaterThan(1)
  })

  it('says the change of a figure in words', () => {
    const { container } = draw(GOOD.stat[0]!)
    expect(container.querySelector('.draw-stat-change')!.textContent).toBe('8% 증가')
  })

  it('gives a meter its value', () => {
    draw(GOOD.gauge[1]!)
    expect(screen.getAllByRole('meter').map(entry => entry.getAttribute('aria-valuenow'))).toEqual(['80', '55'])
  })
})
