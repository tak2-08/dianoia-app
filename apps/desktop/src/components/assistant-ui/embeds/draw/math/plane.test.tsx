import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { tidy } from '../fields'
import { DrawKorean } from '../frame'
import { isRaw, readLoose } from '../loose'

import Plane from './plane'
import { contour, crossings, derivative, features, integral, region, sharpen, slopeAt, trace } from './plane-maths'
import { readCurve, readPlane } from './plane-read'

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

const block = (source: string) => {
  const read = tidy(readLoose(source))

  return isRaw(read) ? read : {}
}

const draw = (source: string, type = 'function') =>
  render(
    <DrawKorean value={true}>
      <Plane raw={block(source)} type={type} />
    </DrawKorean>
  )

const summary = (container: HTMLElement) => container.querySelector('.draw-summary')?.textContent ?? ''

describe('what a curve has', () => {
  it('finds roots, turning points and poles', () => {
    expect(features(x => x ** 2 - 4 * x + 3, -5, 8)).toMatchObject({ maxima: [], minima: [[2, -1]], poles: [], roots: [1, 3] })
    const cubic = features(x => x ** 3 - 3 * x, -4, 4)
    expect(cubic.maxima).toEqual([[-1, 2]])
    expect(cubic.minima).toEqual([[1, -2]])
    expect(cubic.roots.map(root => Number(root.toFixed(6)))).toEqual([-1.732051, 0, 1.732051])
    expect(features(x => 1 / (x - 1), -4, 4)).toMatchObject({ poles: [1], roots: [] })
    expect(features(Math.tan, -4, 4).poles).toHaveLength(2)
    // Touches without crossing; a straight and a flat line have no turning point.
    expect(features(x => (x - 2) ** 2, -5, 5).roots).toEqual([2])
    expect(features(x => 2 * x + 1, -5, 5)).toMatchObject({ maxima: [], minima: [], roots: [-0.5] })
    expect(features(() => 3, -5, 5)).toEqual({ edges: [], jumps: [], maxima: [], minima: [], poles: [], roots: [] })
    expect(features(() => 0, -5, 5).roots).toEqual([])
  })

  it.each([
    ['a zero stretch', (x: number) => Math.max(0, 1 - x), { maxima: [], minima: [], roots: [1] }],
    ['a step', (x: number) => (x < 0 ? 0 : 1), { jumps: [0], maxima: [], minima: [], roots: [] }],
    ['a saw', (x: number) => x - Math.floor(x), { maxima: [], minima: [] }],
    ['an even pole', (x: number) => 1 / x ** 2, { maxima: [], minima: [], poles: [0], roots: [] }],
    ['a peak that fades to nothing', (x: number) => Math.exp(-x * x), { maxima: [[0, 1]], minima: [], roots: [] }],
    ['a half circle', (x: number) => Math.sqrt(9 - x * x), { edges: [-3, 3], maxima: [[0, 3]], roots: [-3, 3] }],
    ['a root at both ends', (x: number) => x ** 2 - 1600, { roots: [-40, 40] }],
    ['a steep but whole curve', (x: number) => Math.tanh(200 * x), { jumps: [], roots: [0] }],
    ['a curve that grows past all numbers', (x: number) => Math.exp(30 * x), { edges: [], poles: [], roots: [] }]
  ] as const)('%s', (_name, f, wanted) => expect(features(f, -40, 40)).toMatchObject(wanted))

  it('gives no slope and no area where there is none', () => {
    expect([slopeAt(Math.abs, 0), slopeAt(x => Math.abs(x - 2), 2), slopeAt(Math.cbrt, 0), slopeAt(Math.floor, 1)]).toEqual(['none', 'none', 'upright', 'none'])
    expect(slopeAt(x => x ** 2, 3)).toBeCloseTo(6, 6)
    expect([integral(x => 1 / x, -1, 2), integral(Math.tan, 0, 3), integral(x => 1 / x ** 2, -1, 2), integral(Math.sqrt, -1, 1)]).toEqual([NaN, NaN, NaN, NaN])
    expect(integral(Math.floor, 0, 3.5)).toBeCloseTo(4.5, 6)
    expect(integral(x => x, 2, 0)).toBeCloseTo(-2, 8)
  })

  it('measures areas and slopes', () => {
    expect(integral(x => x ** 2, 0, 2)).toBeCloseTo(8 / 3, 10)
    expect(integral(Math.sin, 0, Math.PI)).toBeCloseTo(2, 8)
    expect(derivative(x => x ** 3)(2)).toBeCloseTo(12, 5)
  })

  it('traces a circle as one closed line and finds where a line cuts it', () => {
    const box = { x: [-6, 6] as [number, number], y: [-6, 6] as [number, number] }
    const circle = (x: number, y: number) => x * x + y * y - 25
    const line = (x: number, y: number) => y - x - 1
    const [ring, ...more] = contour(circle, box)
    expect(more).toHaveLength(0)
    expect(ring!.every(([x, y]) => Math.abs(Math.hypot(x, y) - 5) < 0.01)).toBe(true)
    const seen = crossings([ring!], trace(x => x + 1, box)).map(dot => sharpen(circle, line, dot))
    expect(seen.sort((a, b) => a[0] - b[0])).toEqual([[-4, -3], [3, 4]])
  })

  it('fills the side of a line that is asked for', () => {
    const shapes = region([(x, y) => x + y - 1], { x: [0, 2], y: [0, 2] })
    const area = shapes.reduce((sum, shape) => sum + Math.abs(shape.reduce((twice, [x, y], index) => twice + x * shape[(index + 1) % shape.length]![1] - y * shape[(index + 1) % shape.length]![0], 0)) / 2, 0)
    expect(area).toBeCloseTo(0.5, 2)
  })
})

describe('what a formula is', () => {
  it.each([
    ['x^2-4', 'explicit'],
    ['y = 2x+1', 'explicit'],
    ['f(x)=x^2', 'explicit'],
    ['x < 0 ? -x : x', 'explicit'],
    ['x^2+y^2=25', 'implicit'],
    ['x^2+y^2-25', 'implicit'],
    ['2x+3y=6', 'implicit'],
    ['x = 3', 'vertical'],
    ['r = 2*sin(3θ)', 'parametric'],
    ['r=1+cos(theta)', 'parametric'],
    ['(cos(t), sin(t))', 'parametric'],
    ['y > x+1', 'region'],
    ['x^2+y^2 <= 9', 'region'],
    ['-1 < x < 2', 'region'],
    ['$y = \\frac{1}{x}$', 'explicit'],
    ['y ≥ x²', 'region'],
    ['(y > x+1)', 'region'],
    ['x^2*(x>0)', 'explicit']
  ])('%s is %s', (source, form) => expect(readCurve(source, []).form).toBe(form))

  it('knows which side of an inequality is meant', () => {
    const side = (source: string, x: number, y: number) => {
      const curve = readCurve(source, [])

      return curve.form === 'region' && curve.evaluate({ x, y }) < 0
    }

    expect([side('y > x', 0, 1), side('y > x', 0, -1), side('x < y', 0, 1), side('-1 < x < 2', 0, 9), side('-1 < x < 2', 3, 0), side('2 > x > -1', 0, 0)]).toEqual([true, false, true, true, false, true])
  })

  it('draws a limited curve only where it counts', () => {
    const at = (source: string, x: number) => {
      const curve = readCurve(source, [])

      return curve.form === 'explicit' ? curve.evaluate({ x }) : null
    }

    expect([at('y = x^2 (x >= 0)', -1), at('y = x^2 (x >= 0)', 0), at('x^2, x>0', 0), at('x^2 for 0 < x < 2', 1), at('x^2 for 0 < x < 2', 3), at('1/x (x != 0)', 0)]).toEqual([NaN, 0, NaN, 1, NaN, NaN])
    // A product with a condition stays a product.
    expect([at('x^2*(x>0)', -1), at('max(0, x>1)', 3), at('X^2', 3), at("f'(x) = 2x", 3)]).toEqual([0, 1, 9, 6])
    expect(at('d/dx(x^2)', 3)).toBeCloseTo(6, 6)
    expect(at('\\frac{d}{dx} x^3', 2)).toBeCloseTo(12, 5)
    expect(() => readCurve('x + d/dx(x^2)', [])).toThrow(/"derivative":true/)
    expect(() => readCurve('sinq(x)', [])).toThrow(/Cannot read the formula "sinq\(x\)".*sin\(2\*x\)/)
  })

  it('takes one text with several formulas apart, and only then', () => {
    const forms = (series: unknown) => readPlane({ series }, 'function', true).curves.map(curve => curve.name)
    expect(forms('x^2, x^3')).toEqual(['y = x²', 'y = x³'])
    expect(forms('1,000x')).toHaveLength(1)
    expect(forms('max(x, 2), x')).toHaveLength(2)
    expect(forms('x^2, x >= 0')).toHaveLength(1)
    expect(forms('\\frac{x^{2}}{2}')).toEqual(['y = x²/2'])
  })

  it.each([
    ['{"expr":"cos(2θ)","domain":[0,6.28]}', 6.28],
    ['{"expr":"θ","domain":[0,12.566]}', 12.566],
    ['{"expr":"θ","domain":[0,360]}', 2 * Math.PI],
    ['{"expr":"1+cos(θ)","domain":[-3,3]}', 2 * Math.PI]
  ])('%s runs to %d', (source, to) => {
    const { curves } = readPlane(block(source), 'polar', true)
    const [curve] = curves
    expect(curve!.form === 'parametric' && curve!.to({})).toBeCloseTo(to, 3)
  })

  it('gives a letter nobody explained its own slider', () => {
    expect(readPlane(block('{"series":["y = ax + b"]}'), 'function', true).params.map(param => param.name)).toEqual(['a', 'b'])
    expect(readPlane(block('{"series":["a*sin(b*x)"],"params":{"a":[2,0,4]}}'), 'function', true).params.map(param => [param.name, param.value])).toEqual([['a', 2], ['b', 1]])
    expect(readPlane(block('{"series":["x^2 - 4x + 3"],"params":{"a":[1,-3,3],"b":[0,-5,5]}}'), 'function', true).params).toEqual([])
    expect(readPlane(block('{"series":["x"],"points":[["a",1]],"params":{"a":[1,-3,3]}}'), 'function', true).params).toHaveLength(1)
    expect(readPlane(block('{"series":["r = 2*cos(2θ)"]}'), 'function', true).params).toEqual([])
    expect(readPlane(block('{"series":["x^2+y^2=r^2"],"params":{"r":[5,1,9]}}'), 'function', true).params.map(param => param.name)).toEqual(['r'])
  })
})

describe('the picture', () => {
  it.each([
    ['{"series":["x^2-4x+3"]}', '근 x = 1, 3꼭짓점 (2, −1)아래로 볼록, 최솟값 −1y절편 3'],
    ['{"series":["-x^2+4"]}', '근 x = −2, 2꼭짓점 (0, 4)위로 볼록, 최댓값 4'],
    ['{"expr":"x^2+y^2=25","series":["x^2+y^2=25","y=x+1"]}', '만나는 점 (−4, −3), (3, 4)'],
    ['{"equation":"y = sin(x)"}', '근 x = −2π, −π, 0, π, 2π극대 (−3π/2, 1), (π/2, 1)극소 (−π/2, −1), (3π/2, −1)'],
    ['type: function\nseries:\n  - x^2\narea: [0, 2]', '정적분 값 2.667근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["x^2"],"tangent":3}', '접선의 기울기 6근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["x^2","2x"],"area":[0,2]}', '두 곡선 사이 넓이 1.333만나는 점 (0, 0), (2, 4)'],
    ['{"functions":[{"expression":"x+1","name":"직선"}]}', '근 x = −1y절편 1'],
    ['{"series":["sin(x)"],"domain":[0,6.283185307179586]}', '근 x = 0, π, 2π극대 (π/2, 1)극소 (3π/2, −1)'],
    ['{"series":["x^3-4x"]}', '근 x = −2, 0, 2극대 (−1.155, 3.079)극소 (1.155, −3.079)'],
    ['{"series":["x^4-5x^2+4"]}', '근 x = −2, −1, 1, 2극대 (0, 4)극소 (−1.581, −2.25), (1.581, −2.25)'],
    ['{"series":["2x+3y=60","x+y=25"]}', '만나는 점 (15, 10)'],
    ['{"series":["x+y=10","x-y=30"]}', '만나는 점 (20, −10)'],
    ['{"series":["x^2+y^2=169","y=x+7"]}', '만나는 점 (−12, −5), (5, 12)'],
    ['{"series":["y = x^2","y = 4x - 4"]}', '만나는 점 (2, 4)'],
    ['{"series":["x^2+y^2=25","3x+4y=25"]}', '만나는 점 (3, 4)'],
    ['{"series":["y=sqrt(x)","y=x"]}', '만나는 점 (0, 0), (1, 1)'],
    ['{"series":["y=x+1","x=3"]}', '만나는 점 (3, 4)'],
    ['{"series":["x=10","y=x^2"]}', '만나는 점 (10, 100)'],
    ['{"series":["x^2"],"area":[0,1],"derivative":true}', '정적분 값 0.333근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["1/x"],"area":[-1,2],"riemann":4}', '정적분 값 정해지지 않아요 (x = 0에서 곡선이 끝없이 커지거나 작아져요)'],
    ['{"series":["abs(x)"],"tangent":0}', '접선의 기울기 없음 (이 점에서는 접선을 그을 수 없어요)근 x = 0극소 (0, 0)'],
    ['{"series":["x^2"],"tangent":"x=1"}', '접선의 기울기 2근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["x^2"],"tangent":[1,1]}', '접선의 기울기 2근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["x^2"],"tangent":"(1,1)"}', '접선의 기울기 2근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["x^2"],"tangent":"어딘가"}', '근 x = 0꼭짓점 (0, 0)아래로 볼록, 최솟값 0'],
    ['{"series":["a*x^2+b"],"a":2,"b":-1}', '근 x = −0.707, 0.707꼭짓점 (0, −1)아래로 볼록, 최솟값 −1'],
    ['{"series":["exp(-x^2)"],"domain":[-40,40]}', '극대 (0, 1)']
  ])('%s says %s', async (source, wanted) => {
    const { container } = draw(source)
    await screen.findByRole('img')
    expect(summary(container)).toBe(wanted)
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })

  it.each(['{"series":["1/x"]}', '{"series":["ln(x)"]}', '{"series":["tan(x)"]}', '{"series":["sqrt(-1)"]}', '{"series":["0"]}', '{"series":["1e9*x"]}', '{"points":[[1,2,"A"],[3,4]]}', '{"series":["x"],"domain":[0,0]}', '{"series":["y>x","y<3"]}', '{"series":[{"x":"3cos(t)","y":"2sin(t)"}]}', '{"series":["x!"]}'])('%s has no broken number', async source => {
    const { container } = draw(source)
    await screen.findByRole('img')
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('works out its facts again when a slider moves', async () => {
    const { container } = draw('{"series":["x^2-a"],"params":{"a":[4,0,9]}}')
    await screen.findByRole('img')
    expect(summary(container)).toContain('근 x = −2, 2')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '9' } })
    await screen.findByText('−3, 3')
  })

  it('shows more rectangles closer to the area', async () => {
    const { container } = draw('{"series":["x^2"],"area":[0,3],"riemann":4}')
    await screen.findByRole('img')
    expect(container.querySelectorAll('.chart-plot rect[fill="var(--chart-1)"]')).toHaveLength(4)
    expect(summary(container)).toContain('직사각형 4개의 합 8.859')
  })

  it('refuses words that are no formula', () => {
    expect(() => readPlane(block('{"series":["alert(1)"]}'), 'function', true)).toThrow(/alert/)
    expect(() => readPlane({}, 'function', true)).toThrow(/"series"/)
  })
})

/** The marks on the x axis that are written out tell how far the window goes. */
it.each([
  ['{"series":["(2x+1)/(x-3)"]}', ['10']],
  ['{"series":["x^2"],"tangent":4}', ['4']],
  ['{"series":["x^2"],"area":[0,5]}', ['5']],
  ['{"series":["x^2"],"points":[[5,25,"A"]]}', ['A (5, 25)']],
  ['{"series":["x^2+y^2=400"]}', ['−20', '20']],
  ['{"series":["x=3"]}', ['3']],
  ['{"series":["|x|"],"derivative":true}', ['−1', '1']]
])('%s has %j in its window', (source, wanted) => {
  const { container } = draw(source)
  const texts = [...container.querySelectorAll('svg[role="img"] text')].map(entry => entry.textContent)
  wanted.forEach(entry => expect(texts).toContain(entry))
})

it('breaks a step, and the slope at a corner, instead of joining the levels', () => {
  const pieces = (source: string, index: number) => draw(source).container.querySelectorAll('svg[role="img"] g > g > path')[index]!.getAttribute('d')!.match(/M/g)
  expect(pieces('{"series":["x<0?0:1"]}', 0)).toHaveLength(2)
  expect(pieces('{"series":["|x|"],"derivative":true}', 1)).toHaveLength(2)
})

it('names a turning point that is also a root', async () => {
  const { container } = draw('{"series":["x^4-2x^2"]}')
  await screen.findByRole('img')
  expect(summary(container)).toContain('극대 (0, 0)')
})

it('comes closer to a curve that climbs like a wall', () => {
  const { container } = draw('{"series":["2^x"]}')
  expect(container.textContent).not.toMatch(/[3-9]00/)
})
