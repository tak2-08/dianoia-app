import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { tidy } from '../fields'
import { DrawKorean } from '../frame'
import { readDrawings } from '../index'
import type { Raw } from '../loose'

import CalcBoard, { apart, axisName, curveRange } from './calc'
import { computeAll, filled, readCalc, spoken } from './calc-read'
import Cards, { shuffled } from './cards'
import { readCards } from './cards-read'
import Quiz, { judge } from './quiz'
import { accepts, placeOf, readQuiz } from './quiz-read'
import Search from './search'
import { compareItems, type Item, readItems, searchSentence, searchSteps } from './search-steps'
import Sort from './sort'
import { methodNamed, METHODS, readNumbers, sortSentence, sortSteps } from './sort-steps'
import { byHand, josa } from './words'

const raw = (block: object) => tidy(block) as Raw
const BROKEN = /NaN|Infinity|undefined|\[object/

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

/** Random numbers that are the same on every run. */
function dice(seed: number) {
  let state = seed

  return () => (state = (state * 48271) % 2147483647) / 2147483647
}

describe('Korean particles', () => {
  it.each([
    ['5', '과/와', '5와'],
    ['1', '과/와', '1과'],
    ['10', '을/를', '10을'],
    ['1.2', '이/가', '1.2가'],
    ['0', '은/는', '0은'],
    ['7', '으로/로', '7로'],
    ['3', '으로/로', '3으로'],
    ['12', '으로/로', '12로'],
    ['사과', '을/를', '사과를'],
    ['책', '을/를', '책을'],
    ['서울', '으로/로', '서울로'],
    ['R', '을/를', 'R을'],
    ['V', '을/를', 'V를']
  ] as const)('%s + %s', (word, particle, wanted) => expect(josa(word, particle)).toBe(wanted))
})

it('writes powers of ten by hand', () => {
  expect(['8.99e+22', '1.00e+12', '1.50e-7 J', '12', '3.05e-10'].map(byHand)).toEqual(['8.99 × 10²²', '1 × 10¹²', '1.5 × 10⁻⁷ J', '12', '3.05 × 10⁻¹⁰'])
})

describe('sort', () => {
  it('sorts random lists with every method, one honest step at a time', () => {
    const random = dice(11)

    for (let round = 0; round < 60; round += 1) {
      const values = Array.from({ length: Math.floor(random() * 14) + 1 }, () => Math.floor(random() * 20) - 8)

      for (const method of METHODS) {
        for (const down of [false, true]) {
          const steps = sortSteps(values, method, down)
          const last = steps.at(-1)!
          expect(last.order.map(index => values[index])).toEqual([...values].sort((a, b) => (down ? b - a : a - b)))
          expect(last.done).toHaveLength(values.length)
          const final = last.order.map(index => values[index])

          for (const step of steps) {
            expect([...step.order].sort((a, b) => a - b)).toEqual(values.map((_value, index) => index))
            // What is called in place really holds its last value already.
            step.done.forEach(at => expect(values[step.order[at]!]).toBe(final[at]))
            expect(sortSentence(step, values.length, true, down)).not.toMatch(BROKEN)
            expect(sortSentence(step, values.length, false, down)).not.toMatch(/[가-힣]|undefined/)
          }

          steps.slice(1).forEach((step, index) => {
            expect(step.comparisons - steps[index]!.comparisons).toBeGreaterThanOrEqual(0)
            expect(step.comparisons - steps[index]!.comparisons).toBeLessThanOrEqual(1)
          })
        }
      }
    }
  })

  it('counts what the textbook counts', () => {
    const last = (values: number[], method: (typeof METHODS)[number]) => sortSteps(values, method).at(-1)!
    // Reversed: n(n−1)/2 of both. Sorted: one round, no swap.
    expect(last([5, 4, 3, 2, 1], 'bubble')).toMatchObject({ comparisons: 10, moves: 10 })
    expect(last([1, 2, 3, 4, 5], 'bubble')).toMatchObject({ comparisons: 4, moves: 0 })
    expect(last([5, 4, 3, 2, 1], 'selection')).toMatchObject({ comparisons: 10, moves: 2 })
    expect(last([1, 2, 3, 4, 5], 'insertion')).toMatchObject({ comparisons: 4, moves: 0 })
    expect(last([5, 4, 3, 2, 1], 'insertion')).toMatchObject({ comparisons: 10, moves: 10 })
    expect(last([1, 2, 3, 4], 'merge')).toMatchObject({ comparisons: 4, moves: 8 })
  })

  it('keeps equal numbers in their order where the method promises it', () => {
    for (const method of ['bubble', 'insertion', 'merge'] as const) {
      expect(sortSteps([2, 1, 2, 1], method).at(-1)!.order).toEqual([1, 3, 0, 2])
    }
  })

  it('says it in natural Korean', () => {
    const steps = sortSteps([5, 2, 9, 1, 7], 'bubble')
    expect(sortSentence(steps[1]!, 5, true)).toBe('5와 2를 비교해요. 5가 더 커서 자리를 바꿔요.')
    expect(sortSentence(steps[2]!, 5, true)).toBe('5와 9를 비교해요. 순서가 맞으니 그대로 둬요.')
    expect(sortSentence(sortSteps([3, 1], 'merge')[2]!, 2, true)).toBe('두 묶음의 맨 앞 1과 3을 비교해요. 1이 더 작아서 먼저 놓아요.')
    expect(sortSentence(sortSteps([3, 1], 'merge')[1]!, 2, true)).toBe('정렬된 두 묶음 [3]과 [1]을 하나로 합쳐요.')
    expect(sortSentence(sortSteps([3, 1], 'selection')[1]!, 2, true)).toBe('1을 지금까지 가장 작은 3과 비교해요. 1이 더 작아요. 이제 가장 작은 수는 1이에요.')
    expect(sortSentence(sortSteps([3, 1], 'selection')[1]!, 2, false)).toBe('Compare 1 with 3, the smallest so far. 1 is smaller, so it takes over.')
  })

  it.each([
    [{ data: '5, 2, 9' }, [5, 2, 9]],
    [{ data: '5 2 9' }, [5, 2, 9]],
    [{ array: ['5', '2', 'x', null] }, [5, 2]],
    [{ values: { a: 5, b: 2 } }, [5, 2]],
    [{ items: [{ name: 'a', value: 5 }, { name: 'b', value: 2 }] }, [5, 2]],
    [{ data: 7 }, [7]],
    [{ data: ['a'] }, []]
  ])('reads %j', (block, wanted) => expect(readNumbers(raw(block))).toEqual(wanted))

  it('knows the methods by their names', () => {
    expect(['quicksort', '버블 정렬', 'Merge Sort', 'insertion-sort', '선택', 'x'].map(methodNamed)).toEqual(['quick', 'bubble', 'merge', 'insertion', 'selection', undefined])
  })

  it('draws, steps and switches the method', () => {
    const { container } = render(<Sort raw={raw({ data: [5, 2, 9, 1, 7], method: 'bubble' })} type="sort" />)
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(container.textContent).toContain('5와 2를 비교해요. 5가 더 커서 자리를 바꿔요.')
    expect(container.textContent).toContain('비교 1번')
    fireEvent.click(screen.getByRole('button', { name: '퀵' }))
    expect(container.textContent).toContain('퀵 정렬')
    expect(container.textContent).toContain('비교 0번')
    cleanup()
    const odd = render(<Sort raw={raw({ data: [0, 0, 0] })} type="sort" />)
    expect(odd.container.innerHTML).not.toMatch(BROKEN)
  })

  it('says what to write without numbers', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Sort raw={{}} type="sort" />)).toThrow(/"data".*Example/)
  })
})

describe('search', () => {
  it('finds what is there, and nothing else, in random lists', () => {
    const random = dice(5)

    for (let round = 0; round < 200; round += 1) {
      const items = Array.from({ length: Math.floor(random() * 20) + 1 }, () => Math.floor(random() * 30)).sort((a, b) => a - b)
      const target = Math.floor(random() * 32)

      for (const way of ['binary', 'linear'] as const) {
        const looks = searchSteps(items, target, way)
        const last = looks.at(-1)!
        expect(last.at === undefined ? undefined : items[last.at]).toBe(items.includes(target) ? target : undefined)
        // It is never thrown away while it is there.
        looks.filter(look => look.at !== undefined && way === 'binary').forEach(look => expect(!items.includes(target) || items.slice(look.low, look.high + 1).includes(target)).toBe(true))
        expect(way === 'linear' || looks.length <= Math.floor(Math.log2(items.length)) + 3).toBe(true)
        looks.forEach((_look, step) => expect(searchSentence(looks, step, items, target, way, true)).not.toMatch(BROKEN))
      }
    }
  })

  it('says what it does', () => {
    const items = [3, 8, 15, 22, 27]
    const looks = searchSteps(items, 22, 'binary')
    expect(looks.map((_look, step) => searchSentence(looks, step, items, 22, 'binary', true))).toEqual([
      '22를 찾아요. 매번 가운데를 보고 절반을 버려요.',
      '가운데 15는 22보다 작아요. 오른쪽만 남겨요.',
      '찾았어요! 22는 4번째에 있어요.'
    ])
  })

  it('takes words as well as numbers', () => {
    expect(readItems(raw({ data: ['사과', '귤'] }))).toEqual(['사과', '귤'])
    expect(readItems(raw({ data: ['3', 8] }))).toEqual([3, 8])
    expect(readItems(raw({ list: '3, 8, 15' }))).toEqual([3, 8, 15])
    expect((['나', '가', '다'] as Item[]).sort(compareItems)).toEqual(['가', '나', '다'])
  })

  it('sorts first where it must and says so; the target can be typed', () => {
    const { container } = render(<Search raw={raw({ data: [9, 3, 7], method: 'binary', target: 7 })} type="search" />)
    expect(container.textContent).toContain('먼저 정렬했어요')
    const field = screen.getByLabelText('찾을 값')
    fireEvent.change(field, { target: { value: '5' } })
    fireEvent.change(field, { target: { value: '55' } })
    expect((field as HTMLInputElement).value).toBe('55')
    expect(container.textContent).toContain('55를 찾아요')
    fireEvent.click(screen.getByRole('button', { name: '순차 탐색' }))
    expect(container.textContent).toContain('맨 앞부터')
    expect(container.innerHTML).not.toMatch(BROKEN)
  })

  it.each([{ data: [5], target: 5 }, { data: [1, 2, 3] }, { data: [1, 2, 3], target: 'x' }, { data: Array.from({ length: 200 }, (_value, index) => index), target: 0 }])('stays whole with %#', block => {
    const { container } = render(<Search raw={raw(block)} type="search" />)
    expect(container.innerHTML).not.toMatch(BROKEN)
  })
})

describe('calc', () => {
  const values = (calc: ReturnType<typeof readCalc>) => computeAll(calc.results, Object.fromEntries(calc.params.map(param => [param.name, param.value])))

  it.each([
    [{ params: { R: [6, 1, 50, '저항 Ω'], V: [12, 0, 24, '전압 V'] }, plot: 'V', results: { I: 'V/R' }, units: { I: 'A' } }, [2]],
    [{ params: { R: 6, V: 12 }, results: ['I = V/R', 'P = V*I'] }, [2, 24]],
    [{ params: { R: 6, V: 12 }, results: [{ expr: 'V/R', name: 'I', unit: 'A' }] }, [2]],
    [{ params: { R: 6, V: 12 }, results: { I: ['V/R', 'A'] } }, [2]],
    [{ params: [{ name: 'V', value: 12 }, { name: 'R', value: 6 }], result: 'V/R' }, [2]],
    [{ params: { 저항: 6, 전압: 12 }, results: { 전류: '전압/저항', 전력: '전압*전류' } }, [2, 24]],
    [{ params: { '몸무게': 70, '키': 1.75 }, formula: 'BMI = 몸무게 / 키^2' }, [22.857142857]],
    [{ expr: '3*4+2' }, [14]],
    [{ params: { x: 3 }, results: { y: 'x^2' } }, [9]],
    [{ params: { r: 2 }, results: 'max(r, 1); pi*r^2' }, [2, Math.PI * 4]]
  ])('works out %j', (block, wanted) => {
    const found = values(readCalc(raw(block)))
    expect(found).toHaveLength(wanted.length)
    found.forEach((value, index) => expect(value).toBeCloseTo(wanted[index]!, 8))
  })

  it('names, units and the axis', () => {
    const calc = readCalc(raw({ params: { 기간: [10, 1, 40], 원금: 100 }, plot: '기간', results: { 이자: '원금*기간/100' }, units: { 기간: '년', 이자: '만 원' } }))
    expect(calc.symbols[calc.plot]).toBe('기간')
    expect(calc.params.map(param => [param.label, param.unit])).toEqual([['기간', '년'], ['원금', '']])
    expect(calc.results[0]).toMatchObject({ formula: '원금*기간/100', name: '이자', unit: '만 원' })
    expect(readCalc(raw({ params: { a: 1 }, plot: false, results: { b: 'a' } })).plot).toBe('')
  })

  it('leaves out what it cannot read, and explains when nothing is left', () => {
    expect(readCalc(raw({ params: { a: 1 }, results: { b: 'a+1', c: 'q*2' } }))).toMatchObject({ skipped: ['c'] })
    expect(() => readCalc(raw({ params: { a: 1 }, results: { c: 'q*2' } }))).toThrow(/"q\*2".*"params".*Example/)
    expect(() => readCalc(raw({ params: { a: 1 } }))).toThrow(/no formula.*Example/)
    expect(() => readCalc(raw({ results: { a: 'alert(1)' } }))).toThrow(/Example/)
  })

  it.each([
    // Degrees: by the label, by the unit, by the words, inside a sum, and what the writer turns himself.
    [{ params: { a: [30, 0, 90, '각도 °'], v: [20, 1, 50, '속도 m/s'] }, results: { R: 'v^2*sin(2*a)/9.8' } }, 35.3480, '20² × sin(2 × 30°) ÷ 9.8'],
    [{ params: { F: 10, a: [60, 0, 90] }, results: { x: 'F*cos(a)' }, units: { a: '°' } }, 5, '10 × cos(60°)'],
    [{ params: { F: 10, theta: [60, 0, 90, 'angle'] }, results: { x: 'F*cos(theta)' } }, 5, '10 × cos(60°)'],
    [{ params: { F: 10, a: [30, 0, 90, '각도 °'] }, results: { x: 'F*sin(a*pi/180)' } }, 5, null],
    [{ params: { F: 10, a: [30, 0, 90, '각도 °'] }, results: { x: 'F*sin(rad(a))' } }, 5, null],
    [{ params: { a: [30, 0, 90, '각도 °'] }, results: { x: 'sin^2(180-a)' } }, 0.25, null],
    [{ params: { a: [30, 0, 90, '각도 °'], t: 1 }, results: { x: 'sin(2*pi*t+a)' } }, 0.5, 'sin(2 × pi × 1 + 30°)'],
    [{ params: { a: [0.5, 0, 1.5, 'angle rad'] }, results: { x: 'sin(a)' } }, Math.sin(0.5), 'sin(0.5)'],
    [{ params: { t: [90, 0, 100, '시간 s'] }, results: { x: 'sin(t)' } }, Math.sin(90), 'sin(90)'],
    [{ params: { a: [30, 0, 90, '입사각 °'], n: 1.5 }, results: { b: 'asin(sin(a)/n)' }, units: { b: '°' } }, 19.4712, 'asin(sin(30°) ÷ 1.5)'],
    // Percentages.
    [{ params: { P: [100, 0, 1000], n: [10, 1, 30], r: [5, 0, 20, '이율 %'] }, results: { A: 'P*(1+r)^n' } }, 162.8895, '100 × (1 + 5%)¹⁰'],
    [{ params: { P: [100, 0, 1000], d: ['20%', 0, 100] }, results: { A: 'P*(1-d)' } }, 80, '100 × (1 − 20%)'],
    [{ params: { P: '100만원', n: '10년', r: '5%' }, results: { A: 'P*(1+r)^n' } }, 1628894.6268, null],
    [{ params: { P: [1000000, 0, 5000000, '원금 원'], n: [5, 1, 30, '년'], r: ['3%', '0%', '10%', '이율'] }, results: { A: 'P*(1+r)^n' } }, 1159274.0743, null],
    [{ params: { P: 100, n: 10, r: '5%' }, results: { I: 'Prn' } }, 50, null],
    [{ params: { P: 100, n: 10, r: '5%' }, results: { A: 'P*(1+r/100)^n' } }, 162.8895, '100 × (1 + 5 ÷ 100)¹⁰'],
    [{ params: { P: 100, d: '20%' }, results: { A: 'P*(100-d)/100' } }, 80, null],
    [{ params: { P: 100, r: [0.05, 0, 0.2, '이율 %'] }, results: { A: 'P*(1+r)' } }, 105, '100 × (1 + 0.05)'],
    [{ params: { r: '5%', s: '3%' }, results: { sum: 'r+s' }, units: { sum: '%' } }, 8, '5% + 3%'],
    [{ params: { 원금: 100, 이율: '5%' }, results: { 이자: '원금*이율' } }, 5, '100 × 5%']
  ])('takes %j as it is meant', (block, wanted, sum) => {
    const calc = readCalc(raw(block))
    const known = Object.fromEntries(calc.params.map(param => [param.name, param.value]))
    const [value] = computeAll(calc.results, known)
    const named = Object.fromEntries(calc.params.map(param => [calc.symbols[param.name]!, param.value]))
    expect(value).toBeCloseTo(wanted, 3)

    if (sum !== null) {
      expect(filled(calc.results[0]!.formula, named, value!, String, calc.results[0])).toBe(sum)
    }
  })

  it('goes on with a percentage it worked out, and shows the unit of the slider', () => {
    const calc = readCalc(raw({ params: { P: 1000, r: '12%' }, results: { i: 'r/12', A: 'P*(1+i)' }, units: { i: '%' } }))
    expect(computeAll(calc.results, { P: 1000, r: 12 }).map(value => Number(value.toFixed(6)))).toEqual([1, 1010])
    expect(calc.params[1]!.unit).toBe('%')
  })

  it.each(['toString', 'constructor', '__proto__'])('draws a result called %s', name => {
    const block = JSON.parse(`{"params":{"a":[2,0,5]},"results":{"${name}":"a*2"}}`) as object
    const { container } = render(<CalcBoard raw={raw(block)} type="calc" />)
    expect(container.querySelector('.draw-try-result-value')!.textContent).toBe('4')
  })

  it('names the axis by its words', () => {
    expect([axisName('Bill $', 'bill', ''), axisName('저항 Ω', 'R', ''), axisName('Loan term', 'n', ''), axisName('전압 V', 'V', ''), axisName('기간', 'n', '년'), axisName('힘 N', 'F', '')]).toEqual(['Bill ($)', '저항 R (Ω)', 'Loan term n', '전압 V', '기간 n (년)', '힘 F (N)'])
    expect([apart('속력 m/s'), apart('Loan rate'), apart('상환 기간')]).toEqual([['속력', 'm/s'], ['Loan rate', ''], ['상환 기간', '']])
    render(<CalcBoard raw={raw({ params: { P: [100, 0, 500, '대출 원금'], r: [5, 0, 20, '연 이자율 %'], n: [10, 1, 30] }, results: { A: 'P*(1+r)^n' } })} type="calc" />)
    expect(['대출 원금', '연 이자율', 'n'].map(name => Boolean(screen.getByRole('button', { name })))).toEqual([true, true, true])
  })

  it('writes the sum with its numbers only when it is the same sum', () => {
    expect(filled('V/R', { R: 6, V: 12 }, 2, String)).toBe('12 ÷ 6')
    expect(filled('2a+b', { a: 3, b: -1 }, 5, String)).toBe('2 × 3 + (-1)')
    expect(filled('원금*(1+이율/100)^기간', { 기간: 10, 원금: 100, 이율: 5 }, 100 * 1.05 ** 10, String)).toBe('100 × (1 + 5 ÷ 100)¹⁰')
    expect(filled('ab', { a: 2, b: 3 }, 6, String)).toBe('')
    expect(filled('sin(n)', { n: 2 }, Math.sin(2), String)).toBe('sin(2)')
    expect(spoken('a*-2')).toBe('a × -2')
  })

  it('does not let a pole flatten the curve', () => {
    const pole = Array.from({ length: 200 }, (_value, index) => 12 / (0.05 + index * 0.25))
    const [low, high] = curveRange(pole, 2)
    expect(low).toBe(0)
    expect(high).toBeLessThan(60)
    expect(curveRange(pole, 240)[1]).toBe(240)
    expect(curveRange([5, 5, 5], 5)).toEqual([2.5, 7.5])
    expect(curveRange([NaN, Infinity], NaN)).toEqual([0, 1])
  })

  it('draws, moves with the sliders and survives a division by zero', () => {
    const { container } = render(<CalcBoard raw={raw({ params: { R: [6, 0, 50, '저항 Ω'], V: [12, 0, 24, '전압 V'] }, results: { I: 'V/R', P: 'V*I' }, units: { I: 'A', P: 'W' } })} type="calc" />)
    expect(container.querySelector('.draw-try-result-value')!.textContent).toBe('2A')
    fireEvent.change(screen.getByLabelText('저항 Ω'), { target: { value: '0' } })
    expect(container.querySelector('.draw-try-result-value')!.textContent).toBe('–')
    expect(container.textContent).toContain('계산할 수 없어요')
    expect(container.innerHTML).not.toMatch(BROKEN)
    fireEvent.change(screen.getByLabelText('저항 Ω'), { target: { value: '3' } })
    fireEvent.click(screen.getAllByRole('button', { name: /^P/ })[0]!)
    expect(container.querySelector('.draw-try-results')!.textContent).toContain('48W')
    fireEvent.keyDown(container.querySelector('svg[role="img"]')!, { key: 'ArrowRight' })
    expect(container.innerHTML).not.toMatch(BROKEN)
  })
})

describe('quiz', () => {
  const OPTIONS = ['파리', '리옹', '니스']
  const place = (answer: unknown, options: string[] = OPTIONS) => readQuiz(raw({ questions: [{ answer, options, q: 'q' }] }))[0]!.correct

  it.each([
    ['파리', [0]],
    [' 리옹. ', [1]],
    [1, [0]],
    [3, [2]],
    ['2', [1]],
    [0, [0]],
    ['B', [1]],
    ['c)', [2]],
    ['B) 리옹', [1]],
    ['B. 리옹', [1]],
    ['2번', [1]],
    ['정답: 리옹', [1]],
    ['②', [1]],
    [['파리', 'C'], [0, 2]],
    ['A, C', [0, 2]],
    ['런던', []],
    [7, []],
    [null, []],
    ['', []],
    [undefined, []]
  ])('answer %j', (answer, wanted) => expect(place(answer)).toEqual(wanted))

  it('prefers the words over the place, and counts from 0 only where a 0 shows it', () => {
    expect(place(2, ['1', '2', '3'])).toEqual([1])
    expect(place(4, ['2', '4', '6'])).toEqual([1])
    const both = readQuiz(raw({ questions: [{ answer: 0, options: OPTIONS, q: 'a' }, { answer: 2, options: OPTIONS, q: 'b' }] }))
    expect(both.map(question => question.correct)).toEqual([[0], [2]])
    expect(readQuiz(raw({ questions: [{ answerIndex: 1, options: OPTIONS, q: 'a' }] }))[0]!.correct).toEqual([1])
    expect(placeOf('A', ['A형', 'B형'], [], false)).toBe(0)
  })

  it.each([
    [{ questions: [{ choices: { A: '파리', B: '리옹' }, correct_answer: 'B', question: 'q' }] }, 1],
    [{ questions: [{ options: ['A) 파리', 'B) 리옹'], answer: 'B) 리옹', q: 'q' }] }, 1],
    [{ questions: [{ options: ['1. 파리', '2. 리옹'], answer: '리옹', q: 'q' }] }, 1],
    [{ questions: [{ options: [{ text: '파리' }, { correct: true, text: '리옹' }], q: 'q' }] }, 1],
    [{ questions: [['q', ['파리', '리옹'], '리옹']] }, 1],
    [{ answer: '리옹', options: '파리, 리옹', q: 'q' }, 1],
    [{ question: 'q', options: ['파리', '리옹'], answer: 2 }, 1],
    [{ questions: { q: 'q', options: ['파리', '리옹'], answer: 2 } }, 1],
    [{ questions: [{ q: 'q', options: ['참', '거짓'], answer: false }] }, 1]
  ])('reads %j', (block, wanted) => {
    const [question] = readQuiz(raw(block))
    expect(question!.correct).toEqual([wanted])
    expect(question!.options[1]).toMatch(/^(?:리옹|거짓)$/)
  })

  it('takes yes-or-no and short answers', () => {
    expect(readQuiz(raw({ questions: [{ answer: true, q: 'a' }, { answer: 'X', q: 'b' }, { answer: '거짓', q: 'c' }] })).map(question => [question.truth, question.correct[0]])).toEqual([[true, 0], [true, 1], [true, 1]])
    const [short] = readQuiz(raw({ questions: [{ answer: '세종 / 세종대왕', q: '한글을 만든 왕은?' }] }))
    expect(['세종', ' 세종대왕 ', '세종 대왕.', '정조', ''].map(given => accepts(short!.expected, given))).toEqual([true, true, true, false, false])
    expect(accepts(['0.5'], '1/2')).toBe(true)
    expect(accepts(['1200'], '1,200')).toBe(true)
  })

  it('never calls a choice wrong when the key fits none of them', () => {
    const { container } = render(<Quiz raw={raw({ questions: [{ answer: '해왕성', options: ['지구', '목성'], q: '가장 큰 행성은?' }] })} type="quiz" />)
    fireEvent.click(screen.getByRole('button', { name: /목성/ }))
    expect(container.textContent).toContain('정답 표시가 분명하지 않아')
    expect(container.textContent).toContain('적혀 있는 답: 해왕성')
    expect(container.querySelector('[data-verdict="wrong"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '결과 보기' }))
    expect(container.textContent).toContain('0 / 0')
    expect(judge(readQuiz(raw({ questions: [{ options: ['a', 'b'], q: 'q' }] }))[0]!, [0], '')).toBe('unclear')
  })

  it('goes through the questions, scores them and repeats the missed ones', () => {
    const { container } = render(<Quiz raw={raw({ questions: [{ answer: '파리', options: OPTIONS, q: '수도는?', why: '까닭이에요' }, { answer: '4', q: '2+2는?' }, { answer: ['a', 'b'], options: ['a', 'b', 'c'], q: '둘 다' }] })} type="quiz" />)
    fireEvent.click(screen.getByRole('button', { name: /리옹/ }))
    expect(container.textContent).toContain('아쉬워요')
    expect(container.textContent).toContain('까닭이에요')
    // A second press changes nothing.
    fireEvent.click(screen.getByRole('button', { name: /파리/ }))
    expect(container.textContent).toContain('아쉬워요')
    expect(screen.getByRole('img', { name: '맞음 0, 틀림 1, 남음 2' }).querySelectorAll('[data-verdict="wrong"]')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '다음 문제' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(container.textContent).toContain('맞았어요')
    fireEvent.click(screen.getByRole('button', { name: '다음 문제' }))
    fireEvent.click(screen.getByRole('button', { name: /Ba|^Bb|b$/ }))
    fireEvent.click(screen.getByRole('button', { name: /a$/ }))
    fireEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(container.textContent).toContain('맞았어요')
    fireEvent.click(screen.getByRole('button', { name: '결과 보기' }))
    expect(container.textContent).toContain('2 / 3')
    fireEvent.click(screen.getByRole('button', { name: '틀린 문제만 다시' }))
    expect(container.textContent).toContain('수도는?')
    fireEvent.click(screen.getByRole('button', { name: /파리/ }))
    fireEvent.click(screen.getByRole('button', { name: '결과 보기' }))
    expect(container.textContent).toContain('1 / 1')
  })

  it.each([{}, { questions: [] }, { questions: 'abc' }, { questions: [1, null] }])('says what to write for %j', block => expect(() => readQuiz(raw(block))).toThrow(/"questions".*Example/))
})

describe('cards', () => {
  it.each([
    { cards: [['apple', '사과'], ['book', '책']] },
    { cards: [{ back: '사과', front: 'apple' }, { definition: '책', term: 'book' }] },
    { cards: ['apple: 사과', 'book - 책'] },
    { cards: { apple: '사과', book: '책' } },
    { cards: 'apple: 사과\nbook: 책' },
    { data: [{ apple: '사과' }, { book: '책' }] },
    { items: [{ q: 'apple', a: '사과' }, { 단어: 'book', 뜻: '책' }] }
  ])('reads %j', block => {
    expect(readCards(raw(block)).map(({ back, front }) => [front, back])).toEqual([['apple', '사과'], ['book', '책']])
  })

  it.each([{}, { cards: [] }, { cards: ['apple'] }, { cards: [['', '']] }])('says what to write for %j', block => expect(() => readCards(raw(block))).toThrow(/"cards".*Example/))

  it('shuffles without losing any', () => {
    const mixed = shuffled([0, 1, 2, 3, 4, 5, 6], dice(3))
    expect([...mixed].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(mixed).not.toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('keeps what can only be pressed out of a saved picture', () => {
    const { container } = render(<Cards raw={raw({ cards: [['apple', '사과'], ['book', '책'], ['sun', '해']] })} type="cards" />)
    container.querySelectorAll('[data-not-saved]').forEach(part => part.remove())
    expect(container.querySelector('.draw-body')!.textContent).not.toMatch(/눌러서|알아요|섞기|다시|›/)
    expect(container.querySelector('.draw-body')!.textContent).toContain('apple')
  })

  it('turns, goes on, and brings back the ones not known', () => {
    const { container } = render(<Cards raw={raw({ cards: [['apple', '사과'], ['book', '책']] })} type="cards" />)
    fireEvent.click(screen.getByRole('button', { name: /앞면: apple/ }))
    expect(screen.getByRole('button', { name: '뒷면: 사과' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '알아요' }))
    expect(screen.getByRole('button', { name: /앞면: book/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 볼래요' }))
    expect(container.textContent).toContain('1 / 2')
    fireEvent.click(screen.getByRole('button', { name: '모르는 카드만 다시' }))
    expect(screen.getByRole('button', { name: /앞면: book/ })).toBeTruthy()
  })
})

describe('whole blocks as a model writes them', () => {
  it.each([
    ["{type: 'quiz', questions: [{q: '1+1?', options: ['1','2'], answer: 2,}]}", 'quiz'],
    ['type: cards\ncards:\n  - apple: 사과\n  - book: 책', 'cards'],
    ['{"type":"bubble_sort","array":[3,1,2]}', 'sort'],
    ['{"type":"binary search","data":[1,2,3],"target":2}', 'search'],
    ['{"type":"calc","params":{"V":[12,0,24],"R":[6,1,50]},"results":{"I":"V/R"}', 'calc']
  ])('%s', (source, kind) => {
    const [drawing] = readDrawings(source)
    expect(drawing!.kind).toBe(kind)
    const Board = { calc: CalcBoard, cards: Cards, quiz: Quiz, search: Search, sort: Sort }[kind as 'calc']
    const { container } = render(
      <DrawKorean value={false}>
        <Board raw={drawing!.raw} type={drawing!.type} />
      </DrawKorean>
    )
    expect(container.innerHTML).not.toMatch(BROKEN)
  })
})
