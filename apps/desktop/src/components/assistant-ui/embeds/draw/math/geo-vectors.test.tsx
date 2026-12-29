import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type Raw, tidy } from '../fields'
import { readLoose } from '../loose'

import { apply, between, determinant, eigen, IDENTITY, type Matrix, readTransform } from './geo-transform'
import { angleBetween, crossOf, lengthText, projectionOf, readVectors, sumOf } from './geo-vectors'
import Transform from './transform'
import Vectors from './vectors'

const block = (source: string) => tidy(readLoose(source)) as Raw

const vectorsOf = (source: string) => {
  const plan = readVectors(block(source))

  return plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value])))
}

const matrixOf = (source: string) => {
  const plan = readTransform(block(source))

  return plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value])))
}

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

describe('vectors', () => {
  it('reads them however they are written', () => {
    const wanted = [
      { name: 'a', way: [3, 1] },
      { name: 'b', way: [1, 2] }
    ]

    for (const source of [
      '{"type":"vectors","vectors":[[3,1],[1,2]],"labels":["a","b"],"sum":true}',
      '{"type":"vectors","vectors":{"a":[3,1],"b":"(1, 2)"}}',
      '{"type":"vectors","a":[3,1],"b":[1,2]}',
      '{"type":"vectors","vectors":["a = (3, 1)","b = (1, 2)"]}',
      '{"type":"vectors","vectors":[{"name":"a","x":"3","y":1},{"label":"b","components":[1,2]}]}',
      '{"type":"vectors","vectors":[{"from":[1,1],"to":[4,2]},{"to":[1,2]}]}'
    ]) {
      expect(vectorsOf(source), source).toMatchObject(wanted)
    }

    expect(vectorsOf('{"type":"vector","vector":[3,1]}')).toHaveLength(1)
    expect(vectorsOf('{"type":"vector","x":3,"y":1}')[0]!.way).toEqual([3, 1])
    expect(vectorsOf('{"type":"vectors","vectors":[{"length":2,"angle":90}]}')[0]!.way).toEqual([0, 2])
    expect(vectorsOf('{"type":"vectors","vectors":[["k",1],[1,2]],"params":{"k":[2,0,4]}}')[0]!.way).toEqual([2, 1])
  })

  it('computes with them', () => {
    const pair = vectorsOf('{"type":"vectors","vectors":[[3,4],[2,0]]}')
    expect(sumOf(pair)).toEqual([5, 4])
    expect(projectionOf(pair)).toEqual([3, 0])
    expect(angleBetween([1, 0], [1, 1])).toBeCloseTo(45)
    expect(angleBetween([1, 0], [-1, 0])).toBeCloseTo(180)
    expect(angleBetween([1, 0], [0, 0])).toBeNull()
    expect(crossOf([1, 2, 3], [3, 0, 1])).toEqual([2, 8, -6])
    expect(angleBetween([1, 2, 3], [3, 0, 1])).toBeCloseTo((Math.acos(6 / Math.sqrt(140)) * 180) / Math.PI)
    expect([lengthText([3, 1]), lengthText([3, 4])]).toEqual(['√10 ≈ 3.162', '5'])
  })

  it.each(['{"type":"vectors"}', '{"type":"vectors","vectors":["up","down"]}', '{"type":"vectors","vectors":[]}'])('refuses %s', source => expect(() => vectorsOf(source)).toThrow(/"vectors":\[\[3,1\],\[1,2\]\]/))

  it.each(['{"type":"vectors","vectors":[[3,1],[1,2]],"sum":true}', '{"type":"vectors","vectors":[[0,0],[1,2]]}', '{"type":"vectors","vectors":[[1,2,3],[3,0,1]],"show":["sum","cross","difference","projection"]}', '{"type":"vectors","vectors":[[1e8,-1e8]]}', '{"type":"vectors","vectors":[[3,1],[1,2],[-4,1],[0,-3],[1,1],[2,2],[5,5]],"show":["sum","difference","projection"]}'])('is whole: %s', source => {
    const { container } = render(<Vectors raw={block(source)} type="vectors" />)
    expect(screen.getByRole('img')).toBeTruthy()
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('measures again when a tip is moved', () => {
    const { container } = render(<Vectors raw={block('{"type":"vectors","vectors":[[3,1],[1,2]],"sum":true}')} type="vectors" />)
    expect(container.textContent).toContain('a · b3×1 + 1×2 = 5')
    fireEvent.keyDown(screen.getByRole('button', { name: /벡터 a/ }), { key: 'ArrowUp' })
    expect(container.textContent).not.toContain('a · b3×1 + 1×2 = 5')
    fireEvent.click(screen.getByRole('button', { name: '처음으로' }))
    fireEvent.click(screen.getByRole('button', { name: '차' }))
    expect(container.textContent).toMatch(/a − b\(2, [-−]1\), 길이 √5 ≈ 2\.236/)
  })
})

describe('matrices', () => {
  it('reads them however they are written', () => {
    for (const source of ['{"type":"transform","matrix":[[1,2],[3,4]]}', '{"type":"transform","matrix":[1,2,3,4]}', '{"type":"matrix","matrix":"1 2; 3 4"}', '{"type":"matrix","matrix":"[[1,2],[3,4]]"}', '{"type":"transform","matrix":{"a":1,"b":2,"c":3,"d":4}}', '{"type":"transform","a":1,"b":2,"c":3,"d":4}', '{"type":"transform","rows":["1 2","3 4"]}']) {
      expect(matrixOf(source), source).toEqual([1, 2, 3, 4])
    }

    expect(matrixOf('{"type":"transform","rotate":90}')).toEqual([0, -1, 1, 0])
    expect(matrixOf('{"type":"transform","name":"reflection","axis":"x"}')).toEqual([1, 0, 0, -1])
    expect(matrixOf('{"type":"transform","scale":[2,3]}')).toEqual([2, 0, 0, 3])
    const turning = readTransform(block('{"type":"transform","matrix":[["cos(t)","-sin(t)"],["sin(t)","cos(t)"]],"params":{"t":[0,0,6.28]}}'))
    expect(turning.build({ t: 0 }).map(entry => entry + 0)).toEqual([1, 0, 0, 1])
  })

  it.each([
    ['"reflect":"y=-x"', [0, -1, -1, 0]],
    ['"reflect":"y = −x"', [0, -1, -1, 0]],
    ['"reflect":"y=x"', [0, 1, 1, 0]],
    ['"reflect":"x=y"', [0, 1, 1, 0]],
    // Over y = 2x: (3, 4) and (4, -3) fifths.
    ['"reflect":"y=2x"', [-0.6, 0.8, 0.8, 0.6]],
    ['"reflect":"y=0"', [1, 0, 0, -1]],
    ['"reflect":"y-axis"', [-1, 0, 0, 1]],
    ['"rotate":"pi/2"', [0, -1, 1, 0]],
    ['"rotate":"π/4"', [Math.SQRT1_2, -Math.SQRT1_2, Math.SQRT1_2, Math.SQRT1_2]],
    ['"rotate":"90°"', [0, -1, 1, 0]],
    ['"matrix":[["cos(90)","-sin(90)"],["sin(90)","cos(90)"]]', [0, -1, 1, 0]],
    ['"matrix":[["cos(pi/2)","-sin(pi/2)"],["sin(pi/2)","cos(pi/2)"]]', [0, -1, 1, 0]],
    ['"matrix":[["cos(t)","-sin(t)"],["sin(t)","cos(t)"]],"params":{"t":[90,0,360]}', [0, -1, 1, 0]]
  ])('takes %s as it is meant', (source, wanted) => {
    const found = matrixOf(`{"type":"transform",${source}}`)
    found.forEach((entry, index) => expect(entry).toBeCloseTo(wanted[index]!, 9))
  })

  it('names the angle of a turn, and refuses a mirror no matrix can be', () => {
    const { container } = render(<Transform raw={block('{"type":"transform","matrix":[["cos(30)","-sin(30)"],["sin(30)","cos(30)"]]}')} type="transform" />)
    expect(container.textContent).toContain('회전30°')
    expect(() => matrixOf('{"type":"transform","reflect":"y=x+1"}')).toThrow(/through the origin.*"y=-x"/)
  })

  it.each([['{"type":"transform"}', /two rows of two/], ['{"type":"transform","matrix":[[1,2,3],[4,5,6],[7,8,9]]}', /Only a 2 by 2/], ['{"type":"transform","matrix":[["wide","b"],[1,2]]}', /not a number/]])('refuses %s', (source, words) => expect(() => matrixOf(source)).toThrow(words))

  it('finds determinant, eigenvalues and the directions kept', () => {
    const symmetric: Matrix = [2, 1, 1, 2]
    const { directions, values } = eigen(symmetric)
    expect(determinant(symmetric)).toBe(3)
    expect(values).toEqual([3, 1])
    directions.forEach((way, index) => {
      const [x, y] = apply(symmetric, way)
      expect(x).toBeCloseTo(way[0] * values[index]!)
      expect(y).toBeCloseTo(way[1] * values[index]!)
    })
    expect(eigen([0, -1, 1, 0])).toEqual({ directions: [], imaginary: 1, values: [0, 0] })
    expect(eigen([1, 1, 0, 1]).directions).toEqual([[1, 0]])
    expect(eigen([2, 0, 0, 2]).directions).toEqual([])
    expect(eigen([1, 0, 0, -1]).directions).toEqual([[1, 0], [0, 1]])
    expect(between([3, 2, 0, 5], 0)).toEqual(IDENTITY)
    expect(between([3, 2, 0, 5], 1)).toEqual([3, 2, 0, 5])
  })

  it.each(['[[1,1],[0,1]]', '[[0,0],[0,0]]', '[[1,2],[2,4]]', '[[-100,3],[2,0.001]]', '[[0,-1],[1,0]]'])('is whole: %s', matrix => {
    const { container } = render(<Transform raw={block(`{"type":"transform","matrix":${matrix},"vector":[1,2]}`)} type="transform" />)
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
    expect(container.querySelectorAll('svg[role="img"] line').length).toBeLessThan(400)
  })

  it('answers to the sliders and can be shown before the change', () => {
    const { container } = render(<Transform raw={block('{"type":"transform","matrix":[[1,1],[0,1]]}')} type="transform" />)
    expect(container.textContent).toContain('행렬식1 (넓이 1배)')
    const [part, first] = screen.getAllByRole('slider')
    fireEvent.change(part!, { target: { value: '0' } })
    expect(container.textContent).toContain('j (0, 1)')
    fireEvent.change(first!, { target: { value: '-2' } })
    expect(container.textContent).toMatch(/행렬식[-−]2 \(넓이 2배, 뒤집힘\)/)
  })
})
