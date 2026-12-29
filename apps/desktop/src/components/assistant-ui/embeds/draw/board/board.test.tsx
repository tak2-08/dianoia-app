// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type DrawProps, readDrawings } from '../index'

import Compare from './compare'
import Cycle, { readCycle } from './cycle'
import Flow from './flow'
import ProsCons from './proscons'
import Quadrant from './quadrant'
import Schedule from './schedule'
import Steps from './steps'
import Table from './table'
import Timeline from './timeline'
import Tree from './tree'
import Venn from './venn'

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

const KINDS: Record<string, ComponentType<DrawProps>> = { compare: Compare, cycle: Cycle, flow: Flow, proscons: ProsCons, quadrant: Quadrant, schedule: Schedule, steps: Steps, table: Table, timeline: Timeline, tree: Tree, venn: Venn }

/** The block as a model writes it, through the real reader. */
function draw(source: string) {
  const { kind, raw, type } = readDrawings(source)[0]!
  const Kind = KINDS[kind]!

  return render(<Kind raw={raw} type={type} />).container
}

const sound = (container: HTMLElement) => {
  expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined|\[object/)
  expect(container.textContent!.length).toBeGreaterThan(1)
}

describe('every block a model may write is drawn', () => {
  it.each([
    ['table', '{"type":"table","columns":["행성","지름(km)"],"rows":[["수성",4879],["금성",12104]]}', ['수성', '12,104', '지름(km)']],
    ['table of objects', '{"type":"table","rows":[{"name":"수성","size":"4,879 km"},{"name":"금성"}]}', ['수성', '4,879 km', 'size']],
    ['table by column', '{"type":"table","data":{"행성":["수성","금성"],"위성":[0,0]}}', ['행성', '금성']],
    ['table as text', '{"type":"table","rows":"| 행성 | 지름 |\\n|---|---|\\n| 수성 | 4879 |"}', ['행성', '수성', '4879']],
    ['table with column objects', '{"type":"table","columns":[{"key":"p","title":"행성"},{"key":"d","label":"지름","unit":"km"}],"data":[{"p":"수성","d":null}]}', ['행성', '지름 (km)', '수성']],
    ['table with one row, flat', '{"type":"table","headers":["가","나"],"rows":["1","2"]}', ['가', '2']],
    ['compare', '{"type":"compare","items":["전기차","하이브리드"],"rows":[["연료비","낮음","중간"],["충전소 필요","예","아니요"]],"best":"전기차"}', ['연료비', '추천', '아니요']],
    ['compare by item', '{"type":"versus","items":[{"name":"전기차","연료비":"낮음"},{"name":"수소차","연료비":"높음"}]}', ['연료비', '수소차', '높음']],
    ['compare by row object', '{"type":"compare","items":["A","B"],"rows":[{"feature":"값","values":[3,-2]},{"name":"색","a":"빨강","b":"파랑"}]}', ['색', '빨강', '-2']],
    ['compare as lines', '{"type":"compare","columns":["항목","A","B"],"rows":["속도: 빠름 | 느림"]}', ['속도', '느림']],
    ['compare left and right', '{"type":"compare","left":{"name":"A","items":["싸다","가볍다"]},"right":{"name":"B","items":["오래간다"]}}', ['가볍다', '오래간다']],
    ['proscons', '{"type":"proscons","pros":["통근 시간 절약"],"cons":["소통이 줄어듦"]}', ['장점', '통근 시간 절약', '단점']],
    ['proscons in Korean', '{"type":"proscons","장점":"싸다, 빠르다","단점":{"소음":"크다"}}', ['빠르다', '소음', '크다']],
    ['proscons of one side', '{"pros":[{"point":"조용함","detail":"40 dB"}]}', ['조용함', '40 dB']],
    ['proscons per option', '{"type":"proscons","options":[{"name":"버스","pros":["쌈"],"cons":["느림"]}]}', ['버스', '느림']],
    ['quadrant', '{"type":"quadrant","x":["쉬움","어려움"],"y":["효과 작음","효과 큼"],"items":[["자동화",0.3,0.9]]}', ['자동화', '어려움', '효과 큼']],
    ['quadrant in words', '{"type":"quadrant","x":"난이도","y":"효과","items":["자동화: 낮음, 높음",{"name":"보고서","x":"높음","y":"낮음"}]}', ['난이도', '보고서']],
    ['quadrant with large figures', '{"type":"quadrant","items":{"가":[120,-3],"나":["80","4"]}}', ['가', '나']],
    ['quadrant of lists', '{"type":"quadrant","fields":[{"name":"바로","items":["전화"]},{"name":"계획","items":["운동"]}]}', ['바로', '운동']],
    ['swot', '{"type":"quadrant","strengths":["단골"],"weaknesses":["자리"],"opportunities":["단지"],"threats":["임대료"]}', ['강점', '임대료']],
    ['venn', '{"type":"venn","sets":["포유류","바다 동물"],"only":[["개","사자"],["상어"]],"both":["고래","돌고래"]}', ['포유류', '개', '고래']],
    ['venn of whole sets', '{"type":"venn","sets":{"A":["1","2"],"B":["2","3"],"C":["2"]}}', ['A', '3']],
    ['venn of long lists', `{"type":"venn","sets":["A","B"],"both":[${Array.from({ length: 20 }, (_none, at) => `"아주 긴 공통점 ${at}"`).join(',')}]}`, ['20', '아주 긴 공통점 19']],
    ['steps', '{"type":"steps","steps":[["물 끓이기","냄비에 물 500ml"],["면 넣기","4분"]]}', ['물 끓이기', '4분']],
    ['steps as numbered lines', '{"type":"steps","steps":["1. 물 끓이기: 500ml","2단계: 면 넣기"]}', ['물 끓이기', '500ml', '면 넣기']],
    ['one step', '{"type":"steps","steps":"문을 연다"}', ['문을 연다']],
    ['timeline', '{"type":"timeline","events":[["1392","조선 건국","이성계"],["1443","훈민정음 창제"]]}', ['1392', '이성계', '51년']],
    ['timeline as lines', '{"type":"timeline","events":["1443 훈민정음 창제","기원전 57년: 신라 건국"]}', ['기원전 57', '신라 건국']],
    ['timeline of objects', '{"type":"timeline","items":[{"year":1969,"event":"달 착륙"},{"date":"옛날","name":"이야기"}]}', ['달 착륙', '옛날']],
    ['flow', '{"type":"flow","links":["주문 -> 결제","결제 -> 포장: 승인","결제 -> 취소: 실패"]}', ['주문', '승인', '취소']],
    ['flow of nodes and edges', '{"type":"flowchart","nodes":[{"id":"a","label":"시작"},{"id":"b","label":"확인?"}],"edges":[{"source":"a","target":"b","label":"바로"},{"from":"b","to":"b"}]}', ['시작', '확인?', '바로']],
    ['flow of steps', '{"type":"flow","steps":["가","나","다"]}', ['가', '다']],
    ['tree', '{"type":"tree","root":"동물","children":[{"name":"척추동물","children":["포유류","조류"]},"무척추동물"]}', ['동물', '조류']],
    ['tree of paths', '{"type":"tree","paths":["동물 > 척추동물 > 포유류","동물 > 무척추동물"]}', ['포유류', '무척추동물']],
    ['mind map', '{"type":"mindmap","title":"여행","root":"여행","children":["짐","표: 비행기, 기차"]}', ['짐', '기차']],
    ['org chart', '{"type":"org","nodes":[{"id":1,"name":"대표"},{"id":2,"name":"개발","parent":1}]}', ['대표', '개발']],
    ['cycle', '{"type":"cycle","steps":["증발","응결","강수","집수"]}', ['증발', '집수']],
    ['cycle as a chain', '{"type":"cycle","steps":"봄 -> 여름 -> 가을 -> 겨울 -> 봄"}', ['봄', '겨울', '1 / 4']],
    ['cycle of one', '{"type":"cycle","steps":[{"name":"쉬기","text":"다시 쉬기"}]}', ['쉬기']],
    ['schedule', '{"type":"schedule","tasks":[["설계",0,3],["개발",3,10]],"unit":"일"}', ['설계', '7일', '10일']],
    ['schedule in dates', '{"type":"gantt","tasks":[{"name":"설계","start":"2026-01-05","end":"2026-01-09"},{"task":"개발","after":"설계","duration":"3일"}]}', ['5일', '3일', '8일']],
    ['schedule of the clock', '{"type":"schedule","tasks":["수학: 09:00-10:30","영어: 10:30-12:00"]}', ['1시간 30분', '09:00']]
  ])('%s', (_name, source, words) => {
    const container = draw(source)
    sound(container)
    words.forEach(word => expect(container.textContent).toContain(word))
  })
})

describe('a block that cannot be drawn says what to write', () => {
  it.each(Object.keys(KINDS))('%s', kind => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    for (const block of [`{"type":"${kind}"}`, `{"type":"${kind}","title":"x","items":[],"rows":null,"steps":[[],{}]}`]) {
      expect(() => draw(block)).toThrow(/\{"type":"/)
    }

    vi.restoreAllMocks()
  })
})

describe('what a reader can do', () => {
  const column = (container: HTMLElement, at: number) => [...container.querySelectorAll(`tbody tr > :nth-child(${at})`)].map(cell => cell.textContent)

  it('sorts a table by its figures and gives the order back', () => {
    const container = draw('{"type":"table","columns":["길","길이"],"rows":[["가","1.2 km"],["나","900 m"],["다",""],["라","2 km"],["합계","4.1 km"]]}')
    const press = () => fireEvent.click(screen.getByRole('button', { name: '길이' }))
    press()
    expect(column(container, 1)).toEqual(['나', '가', '라', '다', '합계'])
    press()
    expect(column(container, 1)).toEqual(['라', '가', '나', '다', '합계'])
    press()
    expect(column(container, 1)).toEqual(['가', '나', '다', '라', '합계'])
  })

  it('finds rows and draws bars in a table', () => {
    const rows = Array.from({ length: 200 }, (_none, at) => [`역 ${at}`, at - 50])
    const container = draw(JSON.stringify({ columns: ['역', '값'], rows, type: 'table' }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '역 19' } })
    expect(column(container, 1)).toHaveLength(15)
    expect(container.textContent).toContain('15 / 200')
    fireEvent.click(screen.getByRole('switch'))
    expect(container.querySelectorAll('.draw-cell-bar')).toHaveLength(15)
    sound(container)
  })

  it('leaves only the differences of a comparison', () => {
    const rows = ['가', '나', '다', '라', '마', '바'].map((name, at) => [name, '같음', at % 2 ? '다름' : '같음'])
    const container = draw(JSON.stringify({ items: ['A', 'B'], rows, type: 'compare' }))
    fireEvent.click(screen.getByRole('switch'))
    expect([...container.querySelectorAll('tbody th')].map(cell => cell.textContent)).toEqual(['나', '라', '바'])
  })

  it('goes through steps one at a time', () => {
    const container = draw('{"type":"steps","steps":["가","나","다"]}')
    fireEvent.click(screen.getByRole('button', { name: '하나씩' }))
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(container.querySelector('[data-now]')!.textContent).toBe('2나')
  })

  it('spaces a timeline by real time', () => {
    const container = draw('{"type":"timeline","events":[["1900","가"],["1910","나"],["2000","다"]]}')
    fireEvent.click(screen.getByRole('switch'))
    const [first, second, third] = [...container.querySelectorAll('svg[role=img] circle')].map(dot => Number(dot.getAttribute('cy')))
    expect((second! - first!) / (third! - first!)).toBeCloseTo(0.1, 5)
    sound(container)
  })

  it('folds a branch and says how much it hides', () => {
    const container = draw('{"type":"tree","root":"동물","children":[{"name":"척추동물","children":["포유류","조류"]},"무척추동물"]}')
    const branch = screen.getByRole('treeitem', { name: '척추동물' })
    fireEvent.keyDown(branch, { key: 'Enter' })
    expect(container.textContent).not.toContain('포유류')
    expect(within(screen.getByRole('treeitem', { name: '척추동물' })).getByText('2')).toBeTruthy()
  })

  it('walks round a cycle', () => {
    const container = draw('{"type":"cycle","steps":["증발: 물이 수증기로","응결: 구름이 됨","강수: 비"]}')
    expect(container.textContent).toContain('물이 수증기로')
    fireEvent.click(screen.getByRole('button', { name: '다음' }))
    expect(container.textContent).toContain('구름이 됨')
    expect(container.textContent).toContain('2 / 3')
  })

  it.each([
    ['schedule', '{"type":"schedule","tasks":[["설계",0,3],["개발",3,10]]}', '0 – 3'],
    ['quadrant', '{"type":"quadrant","x":"난이도","items":[["자동화",0.3,0.9]]}', '낮음']
  ])('reads out a %s with the arrow keys', (_name, source, words) => {
    const container = draw(source)
    fireEvent.keyDown(container.querySelector('svg[role=img]')!, { key: 'ArrowRight' })
    expect(container.querySelector('.chart-tip')!.textContent).toContain(words)
  })

  it('marks what a pointed-at box is tied to', () => {
    const container = draw('{"type":"flow","links":["가 -> 나","다 -> 라"]}')
    fireEvent.keyDown(container.querySelector('svg[role=img]')!, { key: 'ArrowRight' })
    expect([...container.querySelectorAll('.draw-fades')].map(entry => entry.getAttribute('opacity'))).toEqual(['1', '0.25', '1', '1', '0.35', '0.35'])
  })
})

describe('odd widths and sizes', () => {
  const long = '아주아주긴이름을띄어쓰기없이이어서쓴다음에도그림이무너지지않아야한다'

  it.each(Object.keys(KINDS))('%s with twelve long names, 280 to 1100 wide', kind => {
    const names = Array.from({ length: 12 }, (_none, at) => `${long}${at}`)

    const block = {
      columns: names,
      cons: names,
      events: names.map((name, at) => [`${1900 + at * at}`, name, name]),
      items: kind === 'quadrant' ? names.map((name, at) => [name, at * 1e9, -at]) : kind === 'compare' ? names.slice(0, 8) : undefined,
      links: names.map((name, at) => `${name} -> ${names[(at * 5 + 1) % 12]}: ${name}`),
      pros: names,
      rows: names.map(name => [name, ...names.map((_name, at) => (at % 3 ? 1e15 * at : null))]),
      sets: names.slice(0, 3).map((name, at) => ({ items: names.slice(at, at + 9), name })),
      steps: names.map(name => [name, name]),
      tasks: names.map((name, at) => [name, at, at + 0.001]),
      type: kind
    }

    for (const width of [280, 360, 720, 1100]) {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: width })
      const container = draw(JSON.stringify(kind === 'tree' ? { paths: names.map((name, at) => names.slice(at).join(' > ') || name), type: 'tree' } : block))
      sound(container)
      cleanup()
    }
  })
})

it('drops the return to the first step of a cycle', () => {
  expect(readCycle({ steps: ['A', 'B', 'C', 'A'] }).map(entry => entry.name)).toEqual(['A', 'B', 'C'])
})

describe('what small models got wrong', () => {
  it('reads a list with a stray quote in front of it', () => {
    const container = draw('{"type":"venn","sets":["포유류","바다 동물"],"only":[["자연 번식"],["수중 생활"],"["공통"],["특성"]],"both":["동물성"]}')
    expect(container.textContent).toContain('동물성')
  })

  it('never puts a criterion over a column', () => {
    const container = draw('{"type":"compare","title":"전기차 vs 하이브리드차","items":["연료 비용","유연성"],"rows":[["연료 비용","저렴","비쌈"],["유연성","낮음","높음"]]}')
    expect([...container.querySelectorAll('thead th')].map(cell => cell.textContent)).toEqual(expect.arrayContaining(['전기차', '하이브리드차']))
  })
})
