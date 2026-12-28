import { describe, expect, it } from 'vitest'

import { compileExpression } from './expression'
import { chartTable, niceTicks, parseChartSpec, toCsv } from './spec'

const at = (source: string, values: Record<string, number>) => compileExpression(source, Object.keys(values))(values)

describe('expressions', () => {
  it.each([
    ['2x + 1', { x: 3 }, 7],
    ['-x^2', { x: 3 }, -9],
    ['2^3^2', { x: 0 }, 512],
    ['a*sin(b x)', { a: 2, b: 0.5, x: Math.PI }, 2],
    ['ax^2 + bx', { a: 1, b: 2, x: 3 }, 15],
    ['y = |x - 5| / 2', { x: 1 }, 2],
    ['2|x|', { x: -4 }, 8],
    ['(x+1)(x-1)', { x: 4 }, 15],
    ['e^x', { x: 0 }, 1],
    ['log(100) + ln(e)', { x: 0 }, 3],
    ['Math.sqrt(x) ** 2', { x: 9 }, 9],
    ['x² − 1', { x: 3 }, 8],
    ['1.5e2 x', { x: 2 }, 300]
  ] as [string, Record<string, number>, number][])('%s', (source, values, expected) => {
    expect(at(source, values)).toBeCloseTo(expected, 9)
  })

  it.each(['', 'x +', 'alert(1)', 'constructor', 'x.constructor', 'window', '(x', 'x)', '__proto__', '"a"', 'x;x', 'toString(x)'])(
    'refuses %j',
    source => {
      expect(() => compileExpression(source, ['x'])).toThrow()
    }
  )
})

describe('chart text', () => {
  it('reads the short form', () => {
    const spec = parseChartSpec('{"type":"line","title":"매출","x":["1월","2월"],"series":[{"name":"A","data":["1,200",null]}],"unit":"만원"}')
    expect(spec).toMatchObject({ labels: ['1월', '2월'], title: '매출', type: 'line', unit: '만원' })
    expect(spec.series[0]).toMatchObject({ data: [1200, null], name: 'A' })
  })

  it('reads the Chart.js form, comments and trailing commas', () => {
    const spec = parseChartSpec('{"type":"doughnut", // share\n "data":{"labels":["http://a","b"],"datasets":[{"label":"s","data":[1,2,],}]},}')
    expect(spec).toMatchObject({ labels: ['http://a', 'b'], type: 'pie' })
    expect(spec.series[0]!.data).toEqual([1, 2])
  })

  it('reads rows of name and value', () => {
    expect(parseChartSpec('{"type":"pie","data":[{"name":"x","value":3},{"name":"y","value":1}]}')).toMatchObject({ labels: ['x', 'y'] })
  })

  it('reads a function with sliders and fixes a range that leaves out the start', () => {
    const spec = parseChartSpec('{"type":"function","series":["a*x"],"params":{"a":[5,0,3],"x":[1,0,2]},"domain":[-1,1]}')
    expect(spec.params).toEqual([{ max: 5, min: 0, name: 'a', step: 0.05, value: 5 }])
    expect(chartTable(spec, { a: 2 }).rows.at(-1)).toEqual(['1', '2'])
  })

  it.each(['[]', '{"type":"radar"}', '{"type":"line","series":[]}', '{"type":"function","series":["q(x)"]}', 'not json'])('refuses %s', source => {
    expect(() => parseChartSpec(source)).toThrow()
  })
})

it('rounds the axis', () => {
  expect(niceTicks(0, 97)).toEqual([0, 20, 40, 60, 80, 100])
  expect(niceTicks(-3, 3)).toEqual([-4, -2, 0, 2, 4])
  expect(niceTicks(5, 5)).toEqual([5])
})

it('writes a table no spreadsheet will run', () => {
  expect(toCsv({ head: ['a', '=1+1'], rows: [['-3', 'say "hi"']] })).toBe('\uFEFF"a","\'=1+1"\r\n"-3","say ""hi"""')
})
