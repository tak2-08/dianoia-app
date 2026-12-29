import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { tidy } from '../fields'
import type { Raw } from '../loose'

import Fractions from './fraction'
import { fromDecimal, lcm, mixedParts, readFraction, readFractions } from './fraction-read'
import NumberLineBoard, { inRows } from './numberline'
import { describeSet, holds, intersect, readNumberLine, readSet, unite, viewOf } from './numberline-read'
import UnitCircle from './unitcircle'
import { exactCos, exactSin, exactTan, inPi, readAngle } from './unitcircle-read'

const raw = (block: object) => tidy(block) as Raw
const BROKEN = /NaN|Infinity|undefined|\[object/

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

/** The number an exact form like "(√6 − √2)/4" stands for. */
const worth = (exact: string) => {
  const plain = exact.replace(/−/g, '-').replace(/√(\d+)/g, (_all, digits: string) => String(Math.sqrt(Number(digits))))
  const inner = /^(-?)\(?([^()]+)\)?\/?(\d+)?$/.exec(plain) ?? []
  const sum = (inner[2] ?? '').split(' ').join('').match(/[+-]?[\d.]+/g)!
  const [top, below] = (inner[2] ?? '').includes('/') ? [Number(inner[2]!.split('/')[0]), Number(inner[2]!.split('/')[1])] : [sum.reduce((all, part) => all + Number(part), 0), Number(inner[3] ?? 1)]

  return (inner[1] ? -1 : 1) * (top / below)
}

describe('unit circle', () => {
  it('writes exact values that equal the real ones for every 15 degrees', () => {
    for (let angle = -360; angle <= 720; angle += 15) {
      const turn = (angle * Math.PI) / 180
      expect(worth(exactSin(angle))).toBeCloseTo(Math.sin(turn), 9)
      expect(worth(exactCos(angle))).toBeCloseTo(Math.cos(turn), 9)

      if (exactTan(angle) === '∅') {
        expect(Math.abs(Math.cos(turn))).toBeLessThan(1e-9)
      } else {
        expect(worth(exactTan(angle))).toBeCloseTo(Math.tan(turn), 9)
      }
    }

    expect([exactSin(20), exactCos(20), exactTan(20)]).toEqual(['', '', ''])
    expect([inPi(30), inPi(210), inPi(-90), inPi(360), inPi(0), inPi(1.5)]).toEqual(['π/6', '7π/6', '−π/2', '2π', '0', ''])
  })

  it.each([
    [{ angle: 30 }, 30],
    [{ angle: '45°' }, 45],
    [{ angle: [60, 0, 360] }, 60],
    [{ angle: 'pi/6' }, 30],
    [{ radians: 'π/2' }, 90],
    [{ angle: 0.7854, }, 45.000105],
    [{ angle: '1 rad' }, 57.29578],
    [{ params: { angle: [120, 0, 360] } }, 120],
    [{ value: '60도' }, 60],
    [{}, 30],
    [{ angle: 'abc' }, 30]
  ])('reads the angle of %j', (block, wanted) => expect(readAngle(raw(block)).value).toBeCloseTo(wanted, 4))

  it('shows exact values, says when the tangent does not exist and follows the slider', () => {
    const { container } = render(<UnitCircle raw={raw({ angle: 30 })} type="unitcircle" />)
    expect(container.textContent).toContain('1/2 = 0.5')
    expect(container.textContent).toContain('√3/2 ≈ 0.866')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '90' } })
    expect(container.textContent).toContain('정의되지 않아요')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '89' } })
    expect(container.innerHTML).not.toMatch(BROKEN)
    fireEvent.click(screen.getByRole('button', { name: /tan/ }))
    expect(screen.getByRole('button', { name: /tan/ }).getAttribute('aria-pressed')).toBe('false')
  })
})

describe('fractions', () => {
  it.each([
    ['1/2', 1, 2],
    ['1 1/2', 3, 2],
    ['-3/4', -3, 4],
    ['3분의 2', 2, 3],
    ['½', 1, 2],
    ['2¼', 9, 4],
    ['\\frac{2}{5}', 2, 5],
    ['40%', 2, 5],
    [0.75, 3, 4],
    ['0.125', 1, 8],
    [0.3333, 1, 3],
    [0.142857, 1, 7],
    ['0.6667', 2, 3],
    ['0.1429', 1, 7],
    ['0.121212', 4, 33],
    ['0.1234', 617, 5000],
    ['12.34%', 617, 5000],
    ['0.0375', 3, 80],
    ['0.2525', 101, 400],
    [2, 2, 1],
    [[3, 8], 3, 8],
    [{ numerator: 5, denominator: 6 }, 5, 6],
    [{ n: '1', d: '4' }, 1, 4]
  ])('reads %j', (given, top, bottom) => expect(readFraction(given)).toMatchObject({ bottom, top }))

  it.each(['1/0', 'abc', '', null, [1, 2, 3], {}, '1/2/3', Infinity])('leaves out %j', given => expect(readFraction(given)).toBeNull())

  it('finds the common denominator, wholes and all spellings of the list', () => {
    expect(lcm([2, 3, 4])).toBe(12)
    expect(lcm([6, 4, 10])).toBe(60)
    expect(mixedParts({ bottom: 4, said: '', top: 7 })).toEqual([1, 3])
    expect(mixedParts({ bottom: 2, said: '', top: 4 })).toBeNull()
    expect(fromDecimal(0.5)).toMatchObject({ bottom: 2, top: 1 })
    for (const block of [{ values: '1/2, 1/3' }, { fractions: ['1/2', '1/3'] }, { data: [[1, 2], [1, 3]] }, { values: '1/2 vs 1/3' }, { items: [{ value: '1/2' }, { value: '1/3' }] }]) {
      expect(readFractions(raw(block)).map(entry => [entry.top, entry.bottom])).toEqual([[1, 2], [1, 3]])
    }
  })

  it('orders them, and cuts them over one denominator', () => {
    const { container } = render(<Fractions raw={raw({ values: ['1/2', '1/3', '3/4'] })} type="fraction" />)
    expect(container.textContent).toContain('1/3 < 1/2 < 3/4')
    expect(container.textContent).toContain('6/12, 4/12, 9/12')
    fireEvent.click(screen.getByRole('button', { name: '분모를 12로 같게' }))
    expect([...container.querySelectorAll('svg[role="img"] text')].map(entry => entry.textContent)).toEqual(['6', '12', '0.5', '4', '12', '0.333', '9', '12', '0.75'])
    fireEvent.click(screen.getByRole('button', { name: '원으로 보기' }))
    expect(container.innerHTML).not.toMatch(BROKEN)
  })

  it('says nearly for a repeating decimal, and equals only where it is so', () => {
    const tell = (value: string) => render(<Fractions raw={raw({ values: [value] })} type="fraction" />).container.textContent
    expect(tell('0.3333')).toContain('1/3 ≈ 0.3333')
    expect(tell('0.1234')).toContain('617/5,000 = 0.1234')
    expect(tell('1/3')).toContain('1/3 ≈ 0.333')
    expect(tell('1/4')).toContain('1/4 = 0.25')
  })

  it('stays whole with odd values, and says what to write without any', () => {
    const { container } = render(<Fractions raw={raw({ values: ['-1/2', '99/7', '1/997', '1000000', '7/4', 'x'], as: 'circle' })} type="fraction" />)
    expect(container.innerHTML).not.toMatch(BROKEN)
    expect(() => readFractions(raw({ values: ['a', 'b'] }))).toThrow(/"values".*Example/)
  })
})

describe('number line sets', () => {
  const tell = (words: string, unknown = 'x') => {
    const set = readSet(words, unknown)

    return set && describeSet(set, unknown, 'or', { all: 'all', none: 'none' })
  }

  it.each([
    ['x>=2', 'x ≥ 2'],
    ['x ≤ -1/2', 'x ≤ −0.5'],
    ['2 < x', 'x > 2'],
    ['-3<x<1', '−3 < x < 1'],
    ['5 >= x > 0', '0 < x ≤ 5'],
    ['x != 2', 'x ≠ 2'],
    ['x = 3', 'x = 3'],
    ['x < 2 or x > 5', 'x < 2 or x > 5'],
    ['x>1 and x<=4', '1 < x ≤ 4'],
    ['[0, 1)', '0 ≤ x < 1'],
    ['(-∞, 3]', 'x ≤ 3'],
    ['(-inf, inf)', 'all'],
    ['2 이상 5 미만', '2 ≤ x < 5'],
    ['0 ~ 4', '0 ≤ x ≤ 4'],
    ['2x+1 > 5', 'x > 2'],
    ['-2x > 4', 'x < −2'],
    ['|x| < 3', '−3 < x < 3'],
    ['|x-1| >= 2', 'x ≤ −1 or x ≥ 3'],
    ['x^2 - 4 < 0', '−2 < x < 2'],
    ['x² ≥ 9', 'x ≤ −3 or x ≥ 3'],
    ['x^2 <= 0', 'x = 0'],
    ['x^2 + 1 < 0', 'none'],
    ['(x-1)^2 > 0', 'x ≠ 1'],
    ['x^3 - x > 0', '−1 < x < 0 or x > 1'],
    ['x < 1 or x >= 1', 'all'],
    ['1 < x < 0', 'none'],
    ['|x-20|<5', '15 < x < 25'],
    ['|x-500|<=5', '495 ≤ x ≤ 505'],
    ['|x|<500', '−500 < x < 500'],
    ['|x-1000001|<5', '999,996 < x < 1,000,006'],
    ['|x-20|>=0', 'all'],
    ['1/x>0', 'x > 0'],
    ['1/x<1', 'x < 0 or x > 1'],
    ['1/x>=2', '0 < x ≤ 0.5'],
    ['1/x^2>=4', '−0.5 ≤ x < 0 or 0 < x ≤ 0.5'],
    ['log(x)>0', 'x > 1'],
    ['log(x)<=2', '0 < x ≤ 100'],
    ['sqrt(x)<3', '0 ≤ x < 9'],
    ['sqrt(3x-1)<=2', '0.333 ≤ x ≤ 1.667'],
    ['sqrt(x)>500', 'x > 250,000'],
    ['e^x>5', 'x > 1.609'],
    ['x^3<=2000000', 'x ≤ 125.992'],
    ['floor(x)>=2', 'x ≥ 2'],
    ['max(x,0)<=0', 'x ≤ 0'],
    ['(x+1)^2 >= x^2+2x+1', 'all'],
    ['(x-1)^2*(x-3)^2 > 0', 'x < 1 or 1 < x < 3 or x > 3'],
    ['sin(x)>2', 'none']
  ])('%s', (words, wanted) => expect(tell(words)).toBe(wanted))

  it('says so when the set repeats without end', () => {
    expect(() => readNumberLine(raw({ ranges: ['sin(x)>0'] }))).toThrow(/sin\(x\)>0.*repeat/)
  })

  it('uses the letter that is there', () => {
    const line = readNumberLine(raw({ ranges: ['a > 3'] }))
    expect(line.unknown).toBe('a')
    expect(holds(line.ranges[0]!.set, 4)).toBe(true)
  })

  it.each(['', 'abc', '<', 'x >', '>>>', 'x < y', '['])('does not take %j for a set', words => expect(readSet(words, 'x')).toBeNull())

  it('joins and overlaps like a truth test at many places', () => {
    const [a, b] = [readSet('x<=1 or x>4', 'x')!, readSet('0<x<4.5', 'x')!]
    for (let x = -2; x <= 6; x += 0.25) {
      expect(holds(intersect(a, b), x)).toBe(holds(a, x) && holds(b, x))
      expect(holds(unite(a, b), x)).toBe(holds(a, x) || holds(b, x))
    }
  })

  it.each([
    [{ points: [2, [-1, 'A']], ranges: ['x>=2', '-3<x<1', [0, 1]] }, 2, 3],
    [{ points: { A: -1, B: 2 } }, 2, 0],
    [{ points: ['A: -1', 'B=2', '√2'] }, 3, 0],
    [{ points: '1, 2, 3' }, 3, 0],
    [{ inequality: 'x > 3' }, 0, 1],
    [{ range: [0, 4] }, 0, 1],
    [{ ranges: [0, 4] }, 0, 1],
    [{ ranges: [{ from: 0, to: 1, open: true }, { min: 2 }] }, 0, 2],
    [{ points: ['x>2', 1] }, 1, 1],
    [{ data: [1, 2, 3] }, 3, 0],
    [{ expr: '|x| < 3', points: [0] }, 1, 1],
    [{ ranges: [[null, 3]] }, 0, 1]
  ])('reads %j', (block, points, ranges) => {
    const line = readNumberLine(raw(block))
    expect([line.points.length, line.ranges.length]).toEqual([points, ranges])
  })

  it('names points, and keeps an open range open', () => {
    expect(readNumberLine(raw({ points: { A: -1 } })).points[0]).toMatchObject({ label: 'A', x: -1 })
    expect(readNumberLine(raw({ ranges: [{ from: 0, to: 1, open: true }] })).ranges[0]!.set).toEqual([{ hasHigh: false, hasLow: false, high: 1, low: 0 }])
    expect(() => readNumberLine(raw({ ranges: ['banana'] }))).toThrow(/"points" or "ranges".*Example/)
  })

  it('shows zero when it is near and keeps a view that was asked for', () => {
    const [low, high] = viewOf(readNumberLine(raw({ points: [2, 5] })))
    expect(low).toBeLessThan(0)
    expect(high).toBeGreaterThan(5)
    expect(viewOf(readNumberLine(raw({ points: [1], range: [-5, 5] })))).toEqual([-5, 5])
  })

  it('puts labels that would touch into rows', () => {
    const rows = inRows([
      { text: 'long label', x: 100 },
      { text: 'long label', x: 110 },
      { text: 'long label', x: 300 }
    ])
    expect(rows.map(row => row.level)).toEqual([0, 1, 0])
  })

  it('draws the taught block and answers for a place on the line', () => {
    const { container } = render(<NumberLineBoard raw={raw({ points: [2, [-1, 'A']], ranges: ['x>=2', '-3<x<1', [0, 1]] })} type="numberline" />)
    expect(container.textContent).toContain('x ≥ 2')
    expect(container.textContent).toContain('−3 < x < 1')
    expect(container.textContent).toContain('0 ≤ x ≤ 1')
    expect(container.textContent).toContain('없음')
    fireEvent.keyDown(container.querySelector('svg[role="img"]')!, { key: 'ArrowRight' })
    expect(container.querySelector('.chart-tip')!.textContent).toMatch(/맞아요|아니에요/)
    expect(container.innerHTML).not.toMatch(BROKEN)
  })

  it.each([{ points: [0] }, { points: [1e9, -1e9, 1e-9] }, { ranges: ['x > 1e12'] }, { ranges: ['x < x + 1'] }, { points: Array.from({ length: 60 }, (_value, index) => [index, `이름이 꽤 긴 점 ${index}`]) }])('stays whole with %#', block => {
    const { container } = render(<NumberLineBoard raw={raw(block)} type="numberline" />)
    expect(container.innerHTML).not.toMatch(BROKEN)
  })
})
