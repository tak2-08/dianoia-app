import { describe, expect, it } from 'vitest'

import { pretty, show } from '../draw/fields'

import { compileExpression, unknownLetters } from './expression'

const X = 0.7

describe('formulas without brackets', () => {
  it.each([
    ['sin 2x', Math.sin(2 * X)],
    ['\\sin 2x', Math.sin(2 * X)],
    ['cos 3x + 1', Math.cos(3 * X) + 1],
    ['2sin 3x', 2 * Math.sin(3 * X)],
    ['ln 2x', Math.log(2 * X)],
    ['sin πx', Math.sin(Math.PI * X)],
    ['sin 2*pi*x', Math.sin(2 * Math.PI * X)],
    ['sin x*2', Math.sin(X) * 2],
    ['sin x cos x', Math.sin(X) * Math.cos(X)],
    ['sin x e^x', Math.sin(X) * Math.exp(X)],
    ['sin x^2', Math.sin(X * X)],
    ['sinx', Math.sin(X)],
    ['cosx', Math.cos(X)],
    ['lnx', Math.log(X)],
    ['xlnx', X * Math.log(X)],
    ['sin2x', Math.sin(2 * X)],
    ['e^2x', Math.exp(2 * X)],
    ['e^-2x', Math.exp(-2 * X)],
    ['e^-x^2', Math.exp(-X * X)],
    ['2^3x', 2 ** (3 * X)],
    ['x^2x', X ** 3],
    ['2²x', 4 * X],
    ['10^2x', 100 * X],
    ['\\frac{x^{2}}{2}', (X * X) / 2],
    ['\\frac{1}{\\sqrt{x^{2}+1}}', 1 / Math.sqrt(X * X + 1)],
    ['\\log_{2}(x)', Math.log2(X)],
    ['log_2(x)', Math.log2(X)],
    ['log_2x', Math.log2(X)],
    ['log₂(x)', Math.log2(X)],
    ['PI*x', Math.PI * X],
    ['1,000x', 1000 * X],
    ['max(1,200)', 200],
    ['x^2 (포물선)', X * X],
    ['sin(x', Math.sin(X)],
    ['np.sin(x)', Math.sin(X)]
  ])('%s', (source, wanted) => expect(compileExpression(source, ['x'])({ x: X })).toBeCloseTo(wanted, 10))

  it.each(['sine', 'sine(x)', 'sin2(x)', 'alert(1)', 'xs', 'x2'])('refuses %s', source => expect(() => compileExpression(source, ['x'])).toThrow())

  it('finds the letters in them', () => {
    expect(unknownLetters('sinkx + lnx', ['x'])).toEqual(['k'])
    expect(unknownLetters('e^kx', ['x'])).toEqual(['k'])
    expect(compileExpression('e^kx', ['x', 'k'])({ k: 3, x: X })).toBeCloseTo(Math.exp(3 * X), 10)
  })
})

it('answers at once for very large binomials', () => {
  const of = (source: string) => compileExpression(source, [])({})
  const began = performance.now()
  expect(of('nCr(1000000000, 500000000)')).toBe(Infinity)
  expect(of('binom(100000, 50000, 0.5)')).toBeCloseTo(0.002523, 6)
  expect(performance.now() - began).toBeLessThan(200)
  expect([of('nCr(52,5)'), of('nCr(1000000,2)'), of('binom(10,3,0.5)'), of('nCr(3,5)')]).toEqual([2598960, 499999500000, 0.1171875, 0])
})

it.each([
  ['d/v*t', 'd/v·t'],
  ['a*b/c', 'ab/c'],
  ['1/2*sin(x)', '1/2·sin(x)'],
  ['1/2 + 3*x', '1/2 + 3x'],
  ['1/(2*x)', '1/(2x)'],
  ['arcsin(x)', 'arcsin(x)'],
  ['asin(x)', 'asin(x)'],
  ['a*sin(x)', 'a·sin(x)'],
  ['2*atan(x)', '2atan(x)'],
  ['a*cosh(x)', 'a·cosh(x)'],
  ['e^2x', 'e²ˣ'],
  ['e^-x', 'e⁻ˣ'],
  ['e^-x^2', 'e^-x²'],
  ['x^2x', 'x²x'],
  ['x^(2x)', 'x²ˣ'],
  ['10^2x', '10²x'],
  ['2^x', '2ˣ'],
  ['max(0,1-x)', 'max(0, 1 − x)'],
  ['1,000*x', '1,000x'],
  ['x<0?0:1', 'x < 0 ? 0 : 1'],
  ['x^10', 'x¹⁰']
])('%s is written %s', (source, wanted) => expect(pretty(source)).toBe(wanted))

it('writes what rounding leaves as 0, and a small figure as itself', () => {
  expect([show(4.440892098500626e-16), show(1 - 0.9999999999999999), show(1.602e-19), show(1e-15)]).toEqual(['0', '0', '1.6 × 10⁻¹⁹', '1 × 10⁻¹⁵'])
})
