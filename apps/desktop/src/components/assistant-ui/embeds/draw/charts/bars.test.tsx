import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { chartTable, niceTicks, readChart, toCsv } from '../../chart/spec'
import DrawRenderer from '../../draw-embed'
import { tidy } from '../fields'
import { readDrawings } from '../index'
import { isRaw, readLoose } from '../loose'
import { isDrawing, isPage } from '../names'

const downloadTextFile = vi.hoisted(() => vi.fn())
const submit = vi.hoisted(() => vi.fn(() => true))
vi.mock('@/lib/download-text', () => ({ downloadTextFile }))
vi.mock('@/app/chat/composer/focus', () => ({ requestComposerSubmit: submit }))

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))

afterEach(() => {
  cleanup()
  downloadTextFile.mockClear()
  submit.mockClear()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

const chart = (source: string, type = '') => {
  const read = tidy(readLoose(source))

  return readChart(isRaw(read) ? read : {}, type)
}

describe('numbers over names', () => {
  const wanted = { labels: ['a', 'b'], series: [{ data: [1, 2] }] }

  it.each([
    '{"type":"bar","x":["a","b"],"series":[{"name":"","data":[1,2]}]}',
    '{"type":"bar","labels":["a","b"],"data":[1,2]}',
    '{"type":"bar","x":["a","b"],"series":[[1,2]]}',
    '{"type":"bar","x":["a","b"],"series":[1,2]}',
    '{"type":"bar","data":{"a":1,"b":2}}',
    '{"type":"bar","data":[["a",1],["b",2]]}',
    '{"type":"bar","data":[{"name":"a","value":"1"},{"name":"b","value":"2"}]}',
    '{"type":"bar","values":["a: 1","b: 2"],"items":null}',
    '{"type":"bar","data":{"labels":["a","b"],"datasets":[{"label":"","data":[1,2]}]}}',
    '{"type":"bar","series":[{"data":[{"x":"a","y":1},{"x":"b","y":2}]}]}',
    '{"type":"bar","x":"a, b","series":[{"data":"1, 2"}]}'
  ])('%s', source => expect(chart(source)).toMatchObject(wanted))

  const named = (source: string) => {
    const { labels, series, type } = chart(source, readDrawings(source)[0]!.type)

    return [type, labels, series.map(entry => [entry.name, entry.data])]
  }

  it.each([
    ['{"type":"bar","x":["a","b"],"y":[3,5]}', ['bar', ['a', 'b'], [['', [3, 5]]]]],
    ['{"type":"line","x":["a","b"],"y":{"P":[1,2],"Q":[3,4]}}', ['line', ['a', 'b'], [['P', [1, 2]], ['Q', [3, 4]]]]],
    ['{"data":[{"x":["A","B","C"],"y":[1,3,2],"type":"bar"}]}', ['bar', ['A', 'B', 'C'], [['', [1, 3, 2]]]]],
    ['{"type":"pie","data":[{"category":"식비","value":60},{"category":"주거","value":90}]}', ['pie', ['식비', '주거'], [['', [60, 90]]]]],
    ['{"type":"bar","data":[{"month":"1월","value":60},{"month":"2월","value":90}]}', ['bar', ['1월', '2월'], [['', [60, 90]]]]],
    ['{"type":"bar","data":[{"과일":"사과","판매량":3},{"과일":"배","판매량":5}]}', ['bar', ['사과', '배'], [['', [3, 5]]]]],
    ['{"type":"bar","data":[{"분기 이름":"1분기","매출":"3만원"},{"분기 이름":"2분기","매출":"5만원"}]}', ['bar', ['1분기', '2분기'], [['', [30000, 50000]]]]],
    ['{"type":"bar","data":[{"month":"1월","sales":3,"cost":2},{"month":"2월","sales":4}]}', ['bar', ['1월', '2월'], [['sales', [3, 4]], ['cost', [2, null]]]]],
    ['{"type":"bar","data":[{"year":2023,"sales":3},{"year":2024,"sales":4}]}', ['bar', ['2023', '2024'], [['', [3, 4]]]]],
    ['{"type":"pie","series":[{"name":"a","value":1},{"name":"b","value":2}]}', ['pie', ['a', 'b'], [['', [1, 2]]]]],
    ['{"type":"pie","series":[{"name":"a","data":[1]},{"name":"b","data":[2]}]}', ['pie', ['a', 'b'], [['', [1, 2]]]]],
    ['{"type":"bar","data":[["월","매출","비용"],["1월",3,2],["2월",4,1]]}', ['bar', ['1월', '2월'], [['매출', [3, 4]], ['비용', [2, 1]]]]],
    ['{"type":"bar","series":["2023","2024"],"x":["A","B"],"data":[[1,2],[3,4]]}', ['bar', ['A', 'B'], [['2023', [1, 2]], ['2024', [3, 4]]]]],
    ['{"type":"bar","series":["2023년","2024년"],"x":["A","B","C"],"data":[[1,2],[3,4],[5,6]]}', ['bar', ['A', 'B', 'C'], [['2023년', [1, 3, 5]], ['2024년', [2, 4, 6]]]]],
    ['{"type":"line","series":["매출"],"x":["1월","2월"],"data":[3,4]}', ['line', ['1월', '2월'], [['매출', [3, 4]]]]],
    ['{"xAxis":{"type":"category","data":["월","화"]},"yAxis":{"type":"value"},"series":[{"data":[120,200],"type":"line"}]}', ['line', ['월', '화'], [['', [120, 200]]]]],
    ['{"type":"bar","x축":["사과","배"],"데이터":[3,5],"단위":"개"}', ['bar', ['사과', '배'], [['', [3, 5]]]]],
    ['{"type":"bar","항목":["사과","배"],"값":[3,5]}', ['bar', ['사과', '배'], [['', [3, 5]]]]],
    ['{"type":"line","series":[{"name":"P","data":[{"x":"1월","y":1},{"x":"2월","y":2}]},{"name":"Q","data":[{"x":"2월","y":5}]}]}', ['line', ['1월', '2월'], [['P', [1, 2]], ['Q', [null, 5]]]]]
  ])('%s', (source, wanted) => expect(named(source)).toEqual(wanted))

  it.each([
    '{"type":"scatter","x":[160,170],"y":[55,65]}',
    '{"type":"scatter","x":[160,170],"series":[{"name":"몸무게","data":[55,65]}]}',
    '{"type":"scatter","series":[{"name":"A","x":[160,170],"y":[55,65]}]}',
    '{"type":"scatter","series":[{"x":160,"y":55},{"x":170,"y":65}]}'
  ])('puts dots at x and y: %s', source => expect(chart(source, 'scatter').series[0]!.points.map(({ x, y }) => [x, y])).toEqual([[160, 55], [170, 65]]))

  it('takes the title out of its object', () => expect(readDrawings('{"type":"bar","title":{"text":"이차트"},"data":[1]}')[0]!.raw.title).toBe('이차트'))

  it('names what it could not read and what it does not draw', () => {
    expect(chart('{"type":"pie","data":{"집":"30~40%","학교":"50%","빚":-3}}', 'pie').unread).toEqual(['집', '빚'])
    expect(chart('{"type":"line","x":["a","b","c"],"data":[1,"많음","-"]}', 'line').unread).toEqual(['b'])
    const seven = chart(JSON.stringify({ series: Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map(at => [`s${at}`, [at, at]])), type: 'line', x: ['a', 'b'] }), 'line')
    expect([seven.series.length, seven.rest.map(entry => entry.name)]).toEqual([6, ['s7']])
    expect(chartTable(seven).head).toContain('s7')
    expect(chartTable(seven).rows[0]).toHaveLength(8)
  })

  it('reads units, gaps, points and several series', () => {
    expect(chart('{"type":"line","x":["1월","2월"],"series":{"A":[1,null],"B":["1,200","35%"]},"unit":"만원"}')).toMatchObject({ series: [{ data: [1, null], name: 'A' }, { data: [1200, 35], name: 'B' }], unit: '만원' })
    expect(chart('{"type":"bubble","data":[[1,2,30,"서울"],{"x":3,"y":4,"size":5}]}', 'bubble').series[0]!.points).toEqual([{ label: '서울', size: 30, x: 1, y: 2 }, { label: '', size: 5, x: 3, y: 4 }])
  })

  it('says what is missing', () => {
    expect(() => chart('{"type":"bar"}')).toThrow(/"series"/)
    expect(() => chart('{"type":"scatter","data":["a"]}', 'scatter')).toThrow(/points/)
  })

  it('rounds the axis and writes a table no spreadsheet will run', () => {
    expect(niceTicks(0, 97)).toEqual([0, 20, 40, 60, 80, 100])
    expect(chartTable(chart('{"type":"bar","data":{"a":1}}')).rows).toEqual([['a', '1']])
    expect(toCsv({ head: ['a', '=1+1'], rows: [['-3', 'say "hi"']] })).toBe('\uFEFF"a","\'=1+1"\r\n"-3","say ""hi"""')
  })
})

describe('which blocks are drawings', () => {
  it.each([
    ['chart', '{', true],
    ['json', '{"type":"triangle","sides":[3,4,5]}', true],
    ['json', '{"type":"object","properties":{}}', false],
    ['json', '{"type":"bar","data":{"datasets":[]}}', false],
    ['json', '{"name":"x","type":"module"}', false],
    ['timeline', '{"events":[]}', true],
    ['timeline', 'title History\n 1392 : x', false],
    ['tree', 'src/\n  app/', false],
    ['python', '{"type":"bar"}', false],
    [undefined, '{"type":"bar"}', false],
    ['yaml', 'type: quiz\nquestions: []', true],
    ['yaml', 'type: string', false]
  ])('%s %s', (fence, code, wanted) => expect(isDrawing(fence, code)).toBe(wanted))

  it('finds the kind by type, by fence and by fields', () => {
    const kinds = (source: string, fence = 'chart') => readDrawings(source, fence).map(entry => [entry.kind, entry.type])
    expect(kinds('{"type":"Pie Chart","data":{"a":1}}')).toEqual([['bars', 'piechart']])
    expect(kinds('{"events":[["1392","x"]]}')).toEqual([['timeline', 'timeline']])
    expect(kinds('{"items":[]}', 'compare')).toEqual([['compare', 'compare']])
    expect(kinds('{"chart":{"type":"line","data":[1]}}')).toEqual([['bars', 'line']])
    expect(kinds('{"type":"chart","series":["x^2"]}')).toEqual([['plane', 'function']])
    expect(kinds('{"type":"graph","x":["a"],"series":[{"data":[1]}]}')).toEqual([['bars', 'bar']])
    expect(kinds('[{"type":"pie","data":{"a":1}},{"type":"quiz"}]')).toEqual([['bars', 'pie'], ['quiz', 'quiz']])
    expect(() => readDrawings('{"type":"hologram"}')).toThrow(/hologram/)
    expect(() => readDrawings('hello')).toThrow()
  })
})

describe('the block in a message', () => {
  const show = (code: string, streaming = false) => render(<DrawRenderer code={code} streaming={streaming} />)

  it('is drawn as soon as it is whole, while the answer goes on', async () => {
    const { rerender } = show('{"type":"bar","title":"과일","data":{"a":1', true)
    expect(screen.getByRole('status')).toBeTruthy()
    rerender(<DrawRenderer code='{"type":"bar","title":"과일","data":{"a":1}}' streaming />)
    expect(await screen.findByText('과일')).toBeTruthy()
  })

  it('hides a series but never the last one, and saves the table', async () => {
    const { container } = show('{"type":"line","title":"T/1","x":["a","b"],"series":[{"name":"A","data":[1,2]},{"name":"B","data":[3,4]}]}')
    fireEvent.click(await screen.findByRole('button', { name: 'A' }))
    fireEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(container.querySelectorAll('.chart-off')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Show as table' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save data (CSV)' }))
    expect(downloadTextFile).toHaveBeenCalledWith('T 1.csv', expect.stringContaining('"a","1","3"'), 'text/csv')
  })

  const CITIES = ['서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시', '대전광역시', '울산광역시', '세종특별자치시', '경기도', '강원특별자치도']

  it.each([340, 560, 720])('names every bar at %d', async width => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: width })
    show(JSON.stringify({ stacked: width === 560, series: [{ data: CITIES.map((_city, at) => at + 1), name: 'A' }, { data: CITIES.map((_city, at) => at + 2), name: 'B' }], type: 'bar', x: CITIES }))
    const words = (await screen.findByRole('img')).textContent!
    CITIES.forEach(city => expect(words).toContain(city))
  })

  it('leaves months whole on a narrow bar chart', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 340 })
    show(JSON.stringify({ data: Array.from({ length: 12 }, () => 3_000_000), type: 'bar', x: Array.from({ length: 12 }, (_month, at) => `${at + 1}월`) }))
    expect([...(await screen.findByRole('img')).querySelectorAll('text')].map(entry => entry.textContent)).toContain('1월')
  })

  it('says which series and values are missing from the picture', async () => {
    const { container } = show(JSON.stringify({ series: Object.fromEntries('ABCDEFG'.split('').map(name => [name, [1, 2]])), type: 'line', x: ['a', 'b'] }))
    await screen.findByRole('img')
    expect(container.querySelector('.draw-summary')!.textContent).toContain('Not drawn: G')
    cleanup()
    const pie = show('{"type":"pie","data":{"집":"30~40%","학교":"50%","놀이":"10%"}}').container
    await screen.findByRole('img')
    expect(pie.querySelector('.draw-summary')!.textContent).toContain('집')
    expect(pie.querySelector('svg[role=img]')!.textContent).not.toContain('83%')
  })

  it('gives a pie whole names and an "other" that says what it is', async () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 340 })
    show('{"type":"pie","data":{"식비와 외식":65,"월세와 관리비":90,"교통비":18,"통신비":9,"문화생활과 취미":24,"보험료":15,"저축":60,"기타":7},"unit":"$"}')
    const words = (await screen.findByRole('img')).textContent!
    ;['월세와 관리비', '문화생활과 취미', '3 others', '$288', '$90 · 31%'].forEach(part => expect(words).toContain(part))
  })

  it('writes large numbers in the language of the app', async () => {
    show('{"type":"bar","x":["서울","부산"],"data":[9411000,3293000]}')
    const words = (await screen.findByRole('img')).textContent!
    expect(words).toContain('10M')
    expect(words).not.toContain('만')
  })

  it('walks the points of a scatter chart by key', async () => {
    const { container } = show('{"type":"scatter","data":[[181,80],[160,55],[172,68]]}')
    const picture = await screen.findByRole('img')
    fireEvent.keyDown(picture, { key: 'ArrowRight' })
    expect(container.querySelector('.chart-tip')!.textContent).toContain('160')
    fireEvent.keyDown(picture, { key: 'ArrowRight' })
    expect(container.querySelector('.chart-tip')!.textContent).toContain('172')
  })

  it.each(['{"type":"hologram"}', '{"type":"bar"}', 'nothing at all'])('offers a way on when it cannot be drawn: %s', async code => {
    show(code)
    fireEvent.click(await screen.findByRole('button', { name: 'Ask for a fix' }))
    expect(submit).toHaveBeenCalledWith(expect.stringContaining('could not draw'), expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'Show source' }))
    expect(screen.getByText(code)).toBeTruthy()
  })

  it.each([
    '{"type":"line","x":["a","b","c"],"series":[{"data":[1,null,3]}]}',
    '{"type":"area","data":[1,2]}',
    '{"type":"bar","stacked":true,"series":[{"data":[1,-2]},{"data":[3,4]}]}',
    '{"type":"bar","horizontal":true,"data":{"a":1,"b":-2}}',
    '{"type":"pie","data":{"only":5}}',
    '{"type":"pie","data":{"a":0,"b":0}}',
    '{"type":"scatter","data":[[1,2]]}',
    '{"type":"bubble","data":[[1,2,3],[4,5,0]]}',
    '{"type":"bar","data":[0,0]}'
  ])('has no broken number: %s', async code => {
    const { container } = show(code)
    await screen.findByRole('img')
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })
})

describe('pages the model writes', () => {
  it.each([
    ['visual', '<p>x</p>', true],
    ['html', '<div id="a"></div><script>1</script>', true],
    ['html', '<!doctype html><html><script>1</script></html>', false],
    ['html', '<p>just text</p>', false],
    ['js', '<script>', false]
  ])('%s %s', (fence, code, wanted) => expect(isPage(fence, code)).toBe(wanted))
})
