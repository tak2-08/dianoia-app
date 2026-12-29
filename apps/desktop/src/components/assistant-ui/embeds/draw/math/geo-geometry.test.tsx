import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type Raw, tidy } from '../fields'
import { readLoose } from '../loose'

import { anglesOf, areaOf, bisectorFoot, circumcircle, crossesItself, distance, ellipseLength, equalsPi, footOf, incircle, near, polygonNames, type Pt, regular, show, showAngle, sidesOf } from './geo-maths'
import { angleOf, heightOf, measureOne } from './geo-measure'
import { besideLine, contains, gridStep, labelSize, makePlacer, makeView } from './geo-place'
import { fromAngles, fromSides, readGeometry } from './geo-read'
import Geometry from './geometry'

const block = (source: string) => tidy(readLoose(source)) as Raw
const planOf = (source: string) => {
  const raw = block(source)

  return readGeometry(raw, String(raw.type ?? 'geometry').toLowerCase())
}
const figureOf = (source: string) => {
  const plan = planOf(source)

  return plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value])))
}
const cornersOf = (source: string) => figureOf(source).items[0]!.at
const draw = (source: string) => {
  const raw = block(source)

  return render(<Geometry raw={raw} type={String(raw.type ?? 'geometry').toLowerCase()} />)
}
const sorted = (values: readonly number[]) => [...values].sort((a, b) => a - b)
const closeTo = (found: readonly number[], wanted: readonly number[], digits = 6) => {
  expect(found).toHaveLength(wanted.length)
  found.forEach((value, index) => expect(value).toBeCloseTo(wanted[index]!, digits))
}

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

describe('triangles', () => {
  it('knows the 3-4-5 triangle by heart', () => {
    const at = fromSides(3, 4, 5)
    // a = BC, b = CA, c = AB.
    closeTo([distance(at[1]!, at[2]!), distance(at[2]!, at[0]!), distance(at[0]!, at[1]!)], [3, 4, 5])
    closeTo(anglesOf(at), [36.869898, 53.130102, 90], 5)
    expect(areaOf(at)).toBeCloseTo(6)
    expect(incircle(at).r).toBeCloseTo(1)
    expect(circumcircle(at).r).toBeCloseTo(2.5)
    expect(heightOf(at, 'all').long).toBeCloseTo(2.4)
    expect(polygonNames(at)[0]!.ko).toBe('직각삼각형')
  })

  it('takes angles, two sides and an angle, corners, a base and a height', () => {
    closeTo(anglesOf(cornersOf('{"type":"triangle","angles":[50,60,70]}')), [50, 60, 70])
    closeTo(anglesOf(cornersOf('{"type":"triangle","angles":[50,60]}')), [50, 60, 70])
    // Third side by the law of cosines: √(25 + 49 − 35) = √39.
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","sides":[5,7],"angle":60}'))), [5, Math.sqrt(39), 7])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","legs":[3,4]}'))), [3, 4, 5])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","a":3,"b":4,"c":5}'))), [3, 4, 5])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","sides":"3, 4, 5"}'))), [3, 4, 5])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","sides":["3 cm","4 cm","5 cm"]}'))), [3, 4, 5])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","leg":1,"sides":[3],"hypotenuse":5}'))), [3, 3, 3])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","base":6,"side":5}'))), [5, 5, 6])
    closeTo(sorted(sidesOf(cornersOf('{"type":"triangle","base":3,"height":4,"right":true}'))), [3, 4, 5])
    expect(areaOf(cornersOf('{"type":"triangle","base":6,"height":4}'))).toBeCloseTo(12)
    expect(cornersOf('{"type":"triangle","A":[0,0],"B":[4,0],"C":[1,3]}')).toEqual([[0, 0], [4, 0], [1, 3]])
    expect(cornersOf('{"type":"triangle","points":{"P":[0,0],"Q":[4,0],"R":[1,3]}}')).toEqual([[0, 0], [4, 0], [1, 3]])
    expect(cornersOf('{"type":"triangle","points":[0,0,4,0,1,3]}')).toEqual([[0, 0], [4, 0], [1, 3]])
  })

  it.each([
    ['{"type":"triangle","sides":[3,4,5],"angles":[37,53,90]}', [3, 4, 5]],
    ['{"type":"triangle","sides":[7,8,9],"angles":[48,58,73]}', [7, 8, 9]],
    ['{"type":"righttriangle","a":3,"c":5}', [3, 4, 5]],
    ['{"type":"righttriangle","b":4,"c":5}', [3, 4, 5]],
    ['{"type":"triangle","shape":"right","a":3,"c":5}', [3, 4, 5]],
    ['{"type":"triangle","a":3,"c":5,"angle":90}', [3, 4, 5]],
    ['{"type":"righttriangle","a":3,"b":4}', [3, 4, 5]],
    ['{"type":"righttriangle","leg":3,"hypotenuse":5}', [3, 4, 5]],
    ['{"type":"righttriangle","sides":[3,4]}', [3, 4, 5]],
    // a = BC lies across from 30°: b = a √3, c = 2a.
    ['{"type":"triangle","a":1,"angles":[30,60,90]}', [1, Math.sqrt(3), 2]]
  ])('%s has the sides a, b, c', (source, wanted) => {
    const [a, b, c] = cornersOf(source) as [Pt, Pt, Pt]
    closeTo([distance(b, c), distance(c, a), distance(a, b)], wanted)
  })

  it('asks for more when a right triangle has only one side', () => {
    expect(() => planOf('{"type":"righttriangle","c":5}')).toThrow(/two sides and an angle/)
    expect(() => planOf('{"type":"righttriangle","a":5,"c":3}')).toThrow(/longest side/)
  })

  it('writes no label over the centre of a circle', () => {
    const { container } = draw('{"type":"triangle","sides":[5,7,8],"show":["height","incircle","circumcircle"]}')
    const height = [...container.querySelectorAll('svg text')].find(text => text.textContent === 'h = 4.33')!
    const box = labelSize('h = 4.33', 12)
    const centres = [...container.querySelectorAll('svg g > circle')].filter(circle => Number(circle.getAttribute('r')) < 5)
    expect(centres.length).toBeGreaterThanOrEqual(5)
    centres.forEach(dot => {
      const [across, down] = [Math.abs(Number(dot.getAttribute('cx')) - Number(height.getAttribute('x'))), Math.abs(Number(dot.getAttribute('cy')) - Number(height.getAttribute('y')))]
      expect(across > box.width / 2 || down > box.height / 2).toBe(true)
    })
  })

  it('says no more than the block does when only the angles are known', () => {
    const { items, known } = figureOf('{"type":"triangle","angles":[30,60,90]}')
    const facts = measureOne(items[0]!, known, new Set(), '', true)
    expect(known).toBe('shape')
    expect(facts.some(fact => /넓이|둘레|^변 /.test(fact.name))).toBe(false)
    expect(facts.find(fact => fact.name === 'BC : CA : AB')!.value).toBe('1 : 1.732 : 2')
  })

  it.each([
    ['{"type":"triangle","sides":[1,2,9]}', /1 \+ 2.*longer than 9/],
    ['{"type":"triangle","sides":[3,4,7]}', /No triangle/],
    ['{"type":"triangle","sides":[0,4,5]}', /longer than 0/],
    ['{"type":"triangle","sides":[-3,4,5]}', /longer than 0/],
    ['{"type":"triangle","angles":[60,60,70]}', /add up to 190/],
    ['{"type":"triangle","angles":[120,70]}', /add up to 180/],
    ['{"type":"triangle","sides":[5,7]}', /angle between them/],
    ['{"type":"triangle","sides":[5,7],"angle":200}', /between 0 and 180/],
    ['{"type":"triangle","points":[[0,0],[1,1],[2,2]]}', /one line/],
    ['{"type":"triangle"}', /"sides":\[3,4,5\]/],
    ['{"type":"polygon","sides":[2,3,4,5]}', /"points"/],
    ['{"type":"rectangle","width":6}', /"height":4/],
    ['{"type":"rectangle","width":-6,"height":2}', /greater than 0/],
    ['{"type":"circle"}', /"radius":5/],
    ['{"type":"geometry"}', /"type":"triangle"/],
    ['{"type":"geometry","shapes":[{"blob":3}]}', /No shape could be read/],
    ['{"type":"polygon","sides":2}', /3 to 60/]
  ])('refuses %s in words a model can act on', (source, words) => expect(() => planOf(source)).toThrow(words))
})

describe('other figures', () => {
  const facts = (source: string) => {
    const { items, known } = figureOf(source)

    return Object.fromEntries(measureOne(items[0]!, known, new Set(['diagonal'] as const), '', true).map(fact => [fact.name, fact.value]))
  }

  it('measures them', () => {
    expect(facts('{"type":"rectangle","width":6,"height":4}')).toMatchObject({ '대각선 AC': '≈ 7.211', 넓이: '24', 둘레: '20', 종류: '직사각형' })
    expect(facts('{"type":"square","side":3}')).toMatchObject({ 넓이: '9', 둘레: '12', 종류: '정사각형' })
    expect(facts('{"type":"parallelogram","base":6,"height":3,"angle":60}')).toMatchObject({ '∠B': '60°', 넓이: '18', 종류: '평행사변형' })
    expect(facts('{"type":"trapezoid","top":3,"bottom":6,"height":4}')).toMatchObject({ 넓이: '18', 종류: '등변사다리꼴' })
    expect(facts('{"type":"rhombus","diagonals":[6,4]}')).toMatchObject({ '대각선 AC': '4', '대각선 BD': '6', 넓이: '12', 종류: '마름모' })
    // 6 · √3/4 · 2² = 6√3.
    expect(facts('{"type":"polygon","sides":6,"side":2}')).toMatchObject({ 넓이: '≈ 10.392', 둘레: '12', 종류: '정육각형' })
    expect(facts('{"type":"circle","radius":5}')).toMatchObject({ 넓이: '25π ≈ 78.54', 둘레: '10π ≈ 31.416', 지름: '10' })
    expect(facts('{"type":"circle","diameter":10}')).toMatchObject({ 반지름: '5' })
    expect(facts('{"type":"circle","radius":6,"angle":60}')).toMatchObject({ '부채꼴 넓이': '6π ≈ 18.85', '호의 길이': '2π ≈ 6.283' })
    expect(facts('{"type":"ellipse","a":5,"b":3}')).toMatchObject({ 넓이: '15π ≈ 47.124', 둘레: '≈ 25.527', 이심률: '0.8', '중심에서 초점까지': '4' })
    expect(facts('{"type":"angle","degrees":60}')).toMatchObject({ 각: '60°', 보각: '120°', 여각: '30°', 종류: '예각' })
    expect(facts('{"type":"geometry","shape":"정오각형","side":2}')).toMatchObject({ 종류: '정오각형' })
  })

  it('reads several shapes, by name or by coordinates, and sets loose ones in a row', () => {
    const scene = figureOf('{"type":"geometry","shapes":[{"circle":[0,0],"r":3},{"polygon":[[0,0],[4,0],[0,3]],"labels":["A","B","C"]},{"segment":[[0,0],[1,2]],"label":"a"},{"point":[1,2],"label":"P"},{"line":[[0,0],[1,1]]}]}')
    expect(scene.items.map(item => item.kind)).toEqual(['circle', 'polygon', 'segment', 'point', 'line'])
    expect(scene.items[0]!.r).toEqual([3, 3])

    const other = figureOf('{"type":"geometry","points":{"A":[0,0],"B":[4,0],"C":[0,3]},"shapes":[{"type":"circle","center":"A","radius":"2"},{"type":"segment","from":"A","to":"C"},{"segment":"AB"},{"angle":["B","A","C"]}]}')
    expect(other.items.map(item => item.kind)).toEqual(['circle', 'segment', 'segment', 'angle', 'point', 'point', 'point'])
    expect(other.items[2]!.at).toEqual([[0, 0], [4, 0]])
    expect(angleOf(other.items[3]!)).toBeCloseTo(90)

    const row = figureOf('{"type":"geometry","shapes":[{"type":"circle","radius":3},{"type":"square","side":4}]}')
    expect(row.coordinates).toBe(false)
    expect(Math.min(...row.items[1]!.at.map(corner => corner[0]))).toBeGreaterThan(6)

    // One shape by its measures alone is that figure.
    expect(figureOf('{"type":"geometry","shapes":[{"type":"triangle","sides":[3,4,5]}]}')).toMatchObject({ coordinates: false, known: 'all' })
    expect(figureOf('{"type":"geometry","triangle":{"sides":[3,4,5]}}').items).toHaveLength(1)
  })

  it('turns triples and formulas into sliders', () => {
    const plan = planOf('{"type":"rectangle","width":[6,1,10],"height":"a/2","params":{"a":[4,2,8]}}')
    expect(plan.params.map(param => param.name)).toEqual(['a', 'width'])
    closeTo(sidesOf(plan.build({ a: 8, width: 3 }).items[0]!.at), [4, 3, 4, 3])
  })
})

describe('measuring and writing', () => {
  it('agrees with known values', () => {
    expect(ellipseLength(5, 5)).toBeCloseTo(10 * Math.PI, 10)
    // Complete elliptic integral, from published tables: a = 5, b = 3.
    expect(ellipseLength(5, 3)).toBeCloseTo(25.52699886339813, 9)
    expect(areaOf(regular(6, 2))).toBeCloseTo(6 * Math.sqrt(3))
    expect(footOf([1, 3], [0, 0], [4, 0])).toEqual([1, 0])
    // The bisector cuts the far side in the ratio of the near ones.
    const [a, b, c]: Pt[] = [[0, 0], [6, 0], [0, 3]]
    const foot = bisectorFoot([a!, b!, c!], 0)
    expect(distance(foot, b!) / distance(foot, c!)).toBeCloseTo(2)
    expect(crossesItself([[0, 0], [2, 2], [2, 0], [0, 2]])).toBe(true)
    expect(anglesOf([[0, 0], [4, 0], [5, 3], [2, 1], [0, 4]]).reduce((sum, angle) => sum + angle, 0)).toBeCloseTo(540)
    expect(fromAngles([30, 60, 90], 2)).toHaveLength(3)
  })

  it('never calls an almost right angle right', () => {
    expect(showAngle(90)).toBe('90°')
    expect(showAngle(89.98)).toBe('89.98°')
    expect(showAngle(53.13010235)).toBe('53.1°')
    expect(near(89.98, 90)).toBe(false)
    expect(equalsPi(25)).toBe('= 25π ≈ 78.54')
    expect(equalsPi(5 / 3)).toBe('= 5π/3 ≈ 5.236')
    expect(show(5.04e19)).toBe('5.04 × 10¹⁹')
  })

  it('keeps labels off lines and off each other', () => {
    const side = { from: [20, 100] as Pt, to: [380, 100] as Pt }
    const placer = makePlacer(400, 200, [side])
    const box = labelSize('12.345 cm', 12)
    const one = placer.place(box, besideLine(side.from, side.to, [0, 1], box))
    const two = placer.place(box, besideLine(side.from, side.to, [0, 1], box))
    expect([one.cost, two.cost]).toEqual([0, 0])
    expect(one.at[1] - box.height / 2).toBeGreaterThan(100)
    expect(Math.abs(one.at[0] - two.at[0]) > box.width || Math.abs(one.at[1] - two.at[1]) > box.height).toBe(true)
  })

  it('keeps the height inside, where it cannot be taken for a side', () => {
    const { container } = draw('{"type":"triangle","sides":[3,4,5],"show":["height","incircle"]}')
    const at = (words: string) => Number([...container.querySelectorAll('svg text')].find(text => text.textContent === words)!.getAttribute('y'))
    expect(at('h = 2.4')).toBeLessThan(at('3') - 10)
    expect(contains([[0, 0], [4, 0], [0, 4]], [1, 1])).toBe(true)
    expect(contains([[0, 0], [4, 0], [0, 4]], [3, 3])).toBe(false)
  })

  it('uses one scale for both directions', () => {
    const view = makeView(600, { high: [10, 2], low: [0, 0] })
    expect(distance(view.to([0, 0]), view.to([1, 0]))).toBeCloseTo(distance(view.to([0, 0]), view.to([0, 1])))
    expect(view.invert(view.to([3, 1])).map(value => Number(value.toFixed(9)))).toEqual([3, 1])
    expect([gridStep(100), gridStep(20), gridStep(0.01)]).toEqual([0.5, 2, 5000])
  })
})

describe('the drawing', () => {
  it.each([
    '{"type":"triangle","sides":[3,4,5]}',
    '{"type":"triangle","angles":[50,60,70],"show":["height","median","incircle","circumcircle","bisector"]}',
    '{"type":"triangle","angles":[1,1,178]}',
    '{"type":"triangle","sides":[1e9,1e9,1]}',
    '{"type":"triangle","sides":[0.0003,0.0004,0.0005]}',
    '{"type":"polygon","sides":60,"side":1}',
    '{"type":"polygon","points":[[0,0],[2,2],[2,0],[0,2]]}',
    '{"type":"geometry","shapes":[{"point":[5,5],"label":"P"}]}',
    '{"type":"geometry","shapes":[{"line":[[0,0],[0,0]]},{"ray":[[0,0],[1,0]]},{"arrow":[[0,0],[1,3]]},{"ellipse":[0,0],"a":2,"b":1}]}',
    '{"type":"circle","radius":5,"angle":270}',
    '{"type":"angle","degrees":0}',
    '{"type":"angle","degrees":360}',
    '{"type":"ellipse","a":2,"b":7}',
    '{type: triangle, sides: [3, 4, 5], labels: [가나다라마바사아자차카타파하 광장, B, C], unit: cm, title: 제목}'
  ])('is whole: %s', source => {
    const { container } = draw(source)
    expect(screen.getByRole('img')).toBeTruthy()
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('writes sides, a right-angle mark and the results', () => {
    const { container } = draw('{"type":"triangle","sides":[3,4,5],"unit":"cm"}')
    const words = [...container.querySelectorAll('svg text')].map(text => text.textContent)
    expect(words).toEqual(expect.arrayContaining(['3 cm', '4 cm', '5 cm', '36.9°', '53.1°', 'A', 'B', 'C']))
    expect(container.textContent).toContain('6 cm²')
    expect(container.textContent).toContain('12 cm')
  })

  it('moves a corner by keyboard, measures again and goes back', () => {
    const { container } = draw('{"type":"triangle","points":[[0,0],[4,0],[0,3]]}')
    const corner = screen.getByRole('button', { name: /꼭짓점 B \(4, 0\)/ })
    fireEvent.keyDown(corner, { key: 'ArrowRight', shiftKey: true })
    expect(container.textContent).not.toContain('넓이6 ')
    const [, moved] = /꼭짓점 B \(([\d.]+), 0\)/.exec(screen.getByRole('button', { name: /꼭짓점 B/ }).getAttribute('aria-label')!)!
    expect(container.textContent).toContain(`넓이${show((Number(moved) * 3) / 2)}`)
    fireEvent.click(screen.getByRole('button', { name: '처음으로' }))
    expect(screen.getByRole('button', { name: /꼭짓점 B \(4, 0\)/ })).toBeTruthy()
  })

  it('drags a corner with the pointer', () => {
    draw('{"type":"triangle","points":[[0,0],[4,0],[0,3]]}')
    const corner = screen.getByRole('button', { name: /꼭짓점 B/ })
    fireEvent.pointerDown(corner, { clientX: 0, clientY: 0, pointerId: 1 })
    fireEvent.pointerMove(corner, { clientX: -40, clientY: -30, pointerId: 1 })
    fireEvent.pointerUp(corner, { pointerId: 1 })
    const there = screen.getByRole('button', { name: /꼭짓점 B/ }).getAttribute('aria-label')
    fireEvent.pointerMove(corner, { clientX: 90, clientY: 90, pointerId: 1 })
    expect(there).not.toContain('(4, 0)')
    expect(screen.getByRole('button', { name: /꼭짓점 B/ }).getAttribute('aria-label')).toBe(there)
  })

  it('says what is wrong when a slider leaves the possible, and keeps the slider', () => {
    const { container } = draw('{"type":"triangle","sides":[[3,1,20],4,5]}')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '15' } })
    expect(container.textContent).toContain('두 변의 합보다 짧아야')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(container.textContent).toContain('직각삼각형')
  })

  it('switches the incircle on and tells its radius', () => {
    const { container } = draw('{"type":"triangle","sides":[3,4,5]}')
    fireEvent.click(screen.getByRole('button', { name: '내접원' }))
    expect(container.textContent).toContain('내접원 반지름1')
  })
})
