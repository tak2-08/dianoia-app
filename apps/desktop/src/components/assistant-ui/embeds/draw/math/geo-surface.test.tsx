import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Raw, tidy } from '../fields'
import { readLoose } from '../loose'

import { boxFor, heightFormula, meshFor, peaks, readSurface, tidyFormula } from './geo-surface'
import Surface from './surface'

const block = (source: string) => tidy(readLoose(source)) as Raw

const measured = (source: string) => {
  const plan = readSurface(block(source))
  const values = Object.fromEntries(plan.params.map(param => [param.name, param.value]))
  const mesh = meshFor(plan, values, 36)

  return { mesh, plan, values, ...peaks(plan, values, mesh) }
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 })
  // jsdom has no canvas.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

describe('reading a surface', () => {
  it('takes the formula and the range in their usual forms', () => {
    expect(heightFormula('z = x^2 - y^2')).toBe('x^2 - y^2')
    expect(heightFormula('f(x, y) = x*y')).toBe('x*y')
    expect(heightFormula('x^2 + y^2 = z')).toBe('x^2 + y^2')
    expect(readSurface(block('{"type":"surface","expr":"x*y","domain":[-3,3]}'))).toMatchObject({ x: [-3, 3], y: [-3, 3] })
    expect(readSurface(block('{"type":"surface","expression":"x*y","domain":[[-3,3],[0,2]]}'))).toMatchObject({ x: [-3, 3], y: [0, 2] })
    expect(readSurface(block('{"type":"surface","function":"x*y","x":[-1,1],"y":"0 ~ 2"}'))).toMatchObject({ x: [-1, 1], y: [0, 2] })
    expect(readSurface(block('type: surface\nexpr: x*y')).x).toEqual([-4, 4])
  })

  it('gives a letter without a slider one', () => {
    expect(readSurface(block('{"type":"surface","expr":"a*x^2+b*y","params":{"a":[2,0,4]}}')).params.map(param => param.name)).toEqual(['a', 'b'])
  })

  it('writes the formula with its brackets', () => {
    expect(tidyFormula('sqrt(9-x^2-y^2)')).toBe('√(9 − x² − y²)')
  })

  it.each([
    ['{"type":"surface"}', /no formula/],
    ['{"type":"surface","expr":"x^2+y^2+z^2=9"}', /does not say what z is/],
    ['{"type":"surface","expr":"wobble(x)"}', /Cannot read the formula/]
  ])('refuses %s', (source, words) => expect(() => readSurface(block(source))).toThrow(words))

  it('refuses a range without values', () => {
    expect(() => measured('{"type":"surface","expr":"sqrt(-1-x^2-y^2)"}')).toThrow(/Choose another "domain"/)
  })
})

describe('the shape', () => {
  it('finds the summit and the pit', () => {
    const wave = measured('{"type":"surface","expr":"sin(x)*cos(y)"}')
    expect(wave.high.z).toBeCloseTo(1, 6)
    expect(wave.low.z).toBeCloseTo(-1, 6)
    expect(Math.abs(wave.high.x)).toBeCloseTo(Math.PI / 2, 2)
    expect(measured('{"type":"surface","expr":"3-(x-1)^2-(y+2)^2"}').high).toMatchObject({ x: 1, y: -2, z: 3 })
    expect(measured('{"type":"surface","expr":"x^2-y^2","domain":[-2,2]}')).toMatchObject({ high: { z: 4 }, low: { z: -4 } })
  })

  it('says a pole has no summit, and does not let it flatten the rest', () => {
    const { high, low, mesh } = measured('{"type":"surface","expr":"1/(x*y)"}')
    expect([high.endless, low.endless]).toEqual([true, true])
    expect(mesh.high).toBeLessThan(100)
  })

  it('ends a dome on its rim, not in teeth', () => {
    const { mesh } = measured('{"type":"surface","expr":"sqrt(9-x^2-y^2)"}')
    const cut = mesh.faces.flat().filter(corner => !mesh.points.includes(corner))
    expect(cut.length).toBeGreaterThan(20)
    cut.forEach(corner => expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(3, 3))
  })

  it('takes a table of heights, exact on the figures given', () => {
    const { plan } = measured('{"type":"surface","data":[[1,2,3],[2,4,6],[3,6,9]]}')
    expect([plan.at({ x: 2, y: 2 }), plan.at({ x: 1, y: 1 }), plan.at({ x: 0.5, y: 0 })]).toEqual([9, 4, 1.5])
  })

  it('stays inside its box', () => {
    const { mesh, plan } = measured('{"type":"surface","expr":"exp(x)","domain":[-4,4]}')
    const { half, place } = boxFor(plan, mesh)
    mesh.faces.flat().forEach(corner => place(corner.x, corner.y, corner.z).forEach((value, axis) => expect(Math.abs(value)).toBeLessThanOrEqual(half[axis]! + 1e-9)))
  })
})

describe('the drawing', () => {
  it.each(['{"type":"surface","expr":"sin(x)*cos(y)","domain":[-4,4]}', '{"type":"surface","expr":"5"}', '{"type":"surface","expr":"1/x","title":"벽"}', '{"type":"surface","expr":"a*x","params":{"a":[1,0,2]}}'])('is whole: %s', source => {
    const { container } = render(<Surface raw={block(source)} type="surface" />)
    expect(screen.getByRole('img').tagName).toBe('CANVAS')
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
  })

  it('follows a slider and shows its figures as a table', () => {
    const { container } = render(<Surface raw={block('{"type":"surface","expr":"a*x","domain":[0,1],"params":{"a":[1,0,4]}}')} type="surface" />)
    expect(container.textContent).toContain('가장 높은 곳1 (1')
    fireEvent.change(screen.getByRole('slider'), { target: { value: '3' } })
    expect(container.textContent).toContain('가장 높은 곳3 (1')
    fireEvent.click(screen.getByRole('button', { name: '표로 보기' }))
    expect(container.querySelectorAll('tbody tr')).toHaveLength(7)
  })
})
