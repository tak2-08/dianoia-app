import { describe, expect, it } from 'vitest'

import { compileExpression } from '../chart/expression'

import { list, number, pairs, point, pretty, readParams, show, span, tidy, withUnit } from './fields'
import { isWhole, readLoose } from './loose'

describe('text written carelessly', () => {
  const wanted = { data: [1, 2], title: 'A' }

  it.each([
    '{"title":"A","data":[1,2]}',
    "{'title': 'A', 'data': [1, 2,],}",
    '{title: "A", data: [1 2]}',
    '{“title”: “A”, “data”: [1, 2]}',
    '{"title":"A" "data":[1,,2]',
    '{"title":"A", // name\n "data":[1,2 /* two */]}',
    'spec = {"title":"A","data":[1,2]} trailing words',
    'title: A\ndata: [1, 2]',
    'title: A\ndata:\n  - 1\n  - 2',
    '\uFEFF{"title":"A","data":[1,2]}}}'
  ])('%s', source => expect(readLoose(source)).toEqual(wanted))

  it.each([
    '차트입니다:\n{"title":"A","data":[1,2]}',
    'json\n{"title":"A","data":[1,2]}',
    'json {"title":"A","data":[1,2]}',
    'Here is the chart:\n\n{"title":"A","data":[1,2]}\nHope it helps',
  ])('finds the block behind other words: %j', source => expect(readLoose(source)).toEqual(wanted))

  it('leaves lines with fields alone when one of them opens a bracket', () => {
    expect(readLoose('title: A\ndata:\n  {"a": 1}')).not.toEqual({ a: 1 })
    expect(readLoose('type: bar\ndata:\n[1, 2]')).toMatchObject({ type: 'bar' })
  })

  it.each(['theta', 'times', 'tan', 'frac', 'beta', 'rho', 'text'])('keeps \\%s written with one backslash', word => {
    expect(readLoose(`{"series":["2\\${word}(x)"]}`)).toEqual({ series: [`2\\${word}(x)`] })
    expect(readLoose(`{"series":["2\\\\${word}(x)"]}`)).toEqual({ series: [`2\\${word}(x)`] })
    expect(readLoose(`{series:["2\\${word}(x)"]}`)).toEqual({ series: [`2\\${word}(x)`] })
    expect(readLoose(`{series:[2\\${word}(x)]}`)).toEqual({ series: [`2\\${word}(x)`] })
  })

  it('keeps real line breaks and tabs', () => expect(readLoose('{"a":"x\\ny\\tz"}')).toEqual({ a: 'x\ny\tz' }))

  it('is not held up by a model caught in a repetition', () => {
    const began = performance.now()
    const blanks = ' '.repeat(50_000)
    expect(readLoose(`{type:bar, x:[a${blanks}z], data:[1,2]}`)).toEqual({ data: [1, 2], type: 'bar', x: ['a z'] })
    expect(number('1'.repeat(30_000) + '만!')).toBeNull()
    expect(number('1'.repeat(59) + '!')).toBeNull()
    span(blanks + 'x')
    pairs((readLoose(`{"a":"b${'\\n'.repeat(20_000)}c"}`) as { a: string }).a)
    expect(performance.now() - began).toBeLessThan(500)
  })

  it('keeps quotes and slashes that belong to a sentence', () => {
    expect(readLoose(`{"a":"he said "hi" there","b":"http://x.y//z","c":'it's',}`)).toEqual({ a: 'he said "hi" there', b: 'http://x.y//z', c: "it's" })
  })

  it('ends an answer that was cut off', () => {
    expect(readLoose('{"type":"steps","steps":[["a","b"],["c","half a sent')).toEqual({ steps: [['a', 'b'], ['c', 'half a sent']], type: 'steps' })
    expect(isWhole('{"type":"steps"')).toBe(false)
    expect(isWhole('{"type":"steps"}')).toBe(true)
  })

  it('reads lists of things by indentation', () => {
    expect(readLoose('type: quiz\nquestions:\n  - q: 1+1?\n    options: ["1", "2"]\n    answer: 2\n  - q: x\n')).toEqual({
      questions: [{ answer: 2, options: ['1', '2'], q: '1+1?' }, { q: 'x' }],
      type: 'quiz'
    })
  })

  it('puts back the bracket that opens a row', () => {
    const rows = [['1392', 'a', 'b'], ['1443', 'c', 'd'], ['1446', 'e', 'f']]
    expect(readLoose('{"events":[["1392","a","b"],"1443","c","d"],"1446","e","f"]}')).toEqual({ events: rows })
    expect(readLoose('{"events":[["1392","a","b"],"1443","c","d","1446","e","f"],"type":"timeline"}')).toEqual({ events: rows, type: 'timeline' })
    expect(readLoose('{"sets":["a","b"],"only":[["x","y"],["z"],"both":["w"]]')).toEqual({ both: ['w'], only: [['x', 'y'], ['z']], sets: ['a', 'b'] })
    expect(readLoose('{"events":[["1392","a","b"],"1443","c","d"],["1446","e","f"]],}')).toEqual({ events: rows })
  })

  it('keeps a bare formula whole, with its commas', () => {
    expect(readLoose('{series: [max(x, 2), sin(x)], ok: True, no: None}')).toEqual({ no: null, ok: true, series: ['max(x, 2)', 'sin(x)'] })
  })

  it.each(['', '[', '{', '{{{{', '[[[[[', '"', '{"a":', '}{', ':::', '- - -', '['.repeat(500), '{"a":'.repeat(500)])('never hangs on %j', source => {
    try {
      readLoose(source)
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
    }
  })
})

describe('fields', () => {
  it('takes other names for the same field, but leaves the letters of sliders alone', () => {
    expect(tidy({ X_Label: 'a', 제목: 'b', params: { V_max: [1, 2, 3], R: { value: 1 } } })).toEqual({ params: { R: { value: 1 }, V_max: [1, 2, 3] }, title: 'b', xlabel: 'a' })
  })

  it.each([['1,200', 1200], ['35%', 35], ['₩3만', 30000], ['2/3', 2 / 3], ['pi/2', Math.PI / 2], ['5 cm', 5], ['1.2억', 1.2e8], ['a', null], ['', null], [true, null]] as [unknown, null | number][])('number %j', (given, wanted) => {
    wanted === null ? expect(number(given)).toBeNull() : expect(number(given)).toBeCloseTo(wanted, 9)
  })

  it.each([
    ...[['70kg', 70], ['5km', 5], ['3 km', 3], ['5km/h', 5], ['100kcal', 100], ['5MB', 5], ['100Mbps', 100], ['20 kHz', 20], ['3kWh', 3]],
    ...[['$1.2M', 1.2e6], ['$800K', 8e5], ['2k', 2000], ['8K', 8000], ['3B', 3e9], ['1.5 million', 1.5e6], ['300 thousand', 3e5], ['$2bn', 2e9], ['-$40', -40]],
    ...[['2pi', 2 * Math.PI], ['-2pi', -2 * Math.PI], ['3pi/2', 1.5 * Math.PI], ['2pi/3', (2 * Math.PI) / 3], ['3 pi', 3 * Math.PI], ['2e-3', 0.002]],
    ...[['1234.5', 1234.5], ['2080.2', 2080.2], ['2024-01', null], ['2024-01-05', null], ['2024.1.5', null], ['2024. 1. 5.', null], ['1/5/2024', null]],
    ...[['30-40', null], ['30~40%', null], ['2023-2024', null], ['10대-20대', null], ['1 1/2', 1.5], ['-1 1/2', -1.5], ['12 345', 12345], ['3 4', null]],
    ...[['36.5°C', 36.5], ['-3°C', -3], ['20℃', 20], ['12㎡', 12], ['▲3%', 3], ['▼2%', -2], ['△2%', -2], ['−4', -4]],
    ...[['약 60만원', 6e5], ['약 1000명', 1000], ['about 50', 50], ['≈3', 3], ['100+', 100], ['300명 이상', 300], ['90만원 (추정)', 9e5], ['1천 명 정도', 1000], ['많음', null]]
  ] as [string, null | number][])('the figure in %j', (given, wanted) => {
    wanted === null ? expect(number(given)).toBeNull() : expect(number(given)).toBeCloseTo(wanted, 9)
  })

  it('writes money in front', () => {
    expect([withUnit('900', '$'), withUnit('+1,200', '$k'), withUnit('-40', '€'), withUnit('80', '점'), withUnit('5', 'kg'), withUnit('5')]).toEqual(['$900', '+$1,200k', '-€40', '80점', '5 kg', '5'])
  })

  it('reads lists, points, ranges and pairs in their usual forms', () => {
    expect(list('a, b,c')).toEqual(['a', 'b', 'c'])
    expect(point('(1, -2)')).toEqual([1, -2])
    expect(point({ x: 1, y: '1/2' })).toEqual([1, 0.5])
    expect(span('0 ~ 2*pi')).toEqual([0, 2 * Math.PI])
    expect(span({ min: 3, max: 1 })).toEqual([1, 3])
    expect(pairs({ a: 1 })).toEqual([['a', 1]])
    expect(pairs(['a: 1', ['b', 2], { name: 'c', value: 3 }])).toEqual([['a', '1'], ['b', 2], ['c', 3]])
  })

  it('reads sliders however the bounds are given', () => {
    const read = (value: unknown) => readParams(value).map(({ max, min, value: start }) => [start, min, max])
    expect(read({ a: [2, 0, 10] })).toEqual([[2, 0, 10]])
    expect(read({ a: [0, 10, 2] })).toEqual([[2, 0, 10]])
    expect(read({ a: [0, 10] })).toEqual([[5, 0, 10]])
    expect(read({ a: { min: 0, max: 4 } })).toEqual([[2, 0, 4]])
    expect(read([{ name: 'a', value: 1, min: 0, max: 2 }])).toEqual([[1, 0, 2]])
    expect(read({ a: 3, x: 1, 'b c': 2 })).toEqual([[3, 0, 9]])
    expect(readParams({ V: [12, 0, 24, '전압 V'] })[0]).toMatchObject({ label: '전압 V', value: 12 })
  })

  it('writes numbers and formulas for people', () => {
    expect([show(0.1 + 0.2), show(5888), show(45, '°'), show(2, 'cm'), show(1 / 0), show(0.00123)]).toEqual(['0.3', '5,888', '45°', '2 cm', '–', '0.00123'])
    expect(pretty('a*x^2-4*x+3')).toBe('ax² − 4x + 3')
  })
})

describe('maths as it is typed', () => {
  const at = (source: string, values: Record<string, number> = {}) => compileExpression(source, Object.keys(values))(values)

  it.each([
    ['sin^2(x) + cos^2(x)', { x: 1.3 }, 1],
    ['\\frac{1}{2}x^2', { x: 4 }, 8],
    ['\\sqrt{x+1} \\cdot 2', { x: 8 }, 6],
    ['x < 0 ? -x : x^2', { x: -3 }, 3],
    ['x < 0 ? -x : x^2', { x: 3 }, 9],
    ['5!', {}, 120],
    ['nCr(5,2)', {}, 10],
    ['√(x)', { x: 9 }, 3],
    ['x⁴', { x: 2 }, 16],
    ['2sin(theta)', { theta: Math.PI / 2 }, 2],
    ['normalcdf(1.96)', {}, 0.975],
    ['g(x) = x+1', { x: 1 }, 2],
    ['sin^-1(1)', {}, Math.PI / 2]
  ] as [string, Record<string, number>, number][])('%s', (source, values, wanted) => expect(at(source, values)).toBeCloseTo(wanted, 3))
})
