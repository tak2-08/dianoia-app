import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type Raw, tidy } from '../fields'
import { readLoose } from '../loose'

import { drawSolid, readSolid, roomFor, type Sizes, solidFacts } from './geo-solid'
import { camera, dot3, type Vec } from './geo-space'
import Solid from './solid'

const block = (source: string) => tidy(readLoose(source)) as Raw
const typeOf = (raw: Raw) => String(raw.type ?? 'solid').toLowerCase()

const planOf = (source: string) => {
  const raw = block(source)

  return readSolid(raw, typeOf(raw))
}

const sizesOf = (source: string) => {
  const plan = planOf(source)

  return { ...plan, sizes: plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value]))) }
}

const draw = (source: string) => {
  const raw = block(source)

  return render(<Solid raw={raw} type={typeOf(raw)} />)
}

const sizes = (some: Partial<Sizes>): Sizes => ({ a: 0, b: 0, c: 0, h: 0, n: 3, r: 0, top: 0, ...some })

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

describe('volume and surface', () => {
  const both = (...args: Parameters<typeof solidFacts>) => {
    const { surface, volume } = solidFacts(...args)

    return [volume.value, surface.value]
  }

  it.each([
    ['cube', sizes({ a: 4 }), 64, 96],
    ['cuboid', sizes({ a: 5, b: 3, c: 4 }), 60, 94],
    ['cylinder', sizes({ h: 5, r: 3 }), 45 * Math.PI, 48 * Math.PI],
    // Slant 5: the 3-4-5 cone.
    ['cone', sizes({ h: 4, r: 3 }), 12 * Math.PI, 24 * Math.PI],
    ['sphere', sizes({ r: 3 }), 36 * Math.PI, 36 * Math.PI],
    // Base 6, height 4: slant 5.
    ['pyramid', sizes({ a: 6, h: 4, n: 4 }), 48, 96],
    ['prism', sizes({ a: 2, h: 5, n: 6 }), 30 * Math.sqrt(3), 12 * Math.sqrt(3) + 60],
    // A regular tetrahedron with side 6: 18√2 and 36√3.
    ['pyramid', sizes({ a: 6, h: 6 * Math.sqrt(2 / 3), n: 3 }), 18 * Math.SQRT2, 36 * Math.sqrt(3)],
    ['frustum', sizes({ h: 4, r: 6, top: 3 }), 84 * Math.PI, 90 * Math.PI]
  ] as const)('%s', (shape, given, volume, surface) => {
    const [v, s] = both(shape, given, '')
    expect(v).toBeCloseTo(volume, 8)
    expect(s).toBeCloseTo(surface, 8)
  })

  it('writes the rule out', () => {
    const { surface, volume } = solidFacts('cylinder', sizes({ h: 5, r: 3 }), 'cm')
    expect([volume.rule, volume.filled, volume.result]).toEqual(['πr²h', 'π × 3² × 5', '= 45π ≈ 141.372 cm³'])
    expect(surface.result).toBe('= 48π ≈ 150.796 cm²')
  })
})

describe('reading', () => {
  it('takes the usual names and forms', () => {
    expect(sizesOf('{"type":"cylinder","r":[3,1,8],"h":[5,1,10]}').sizes).toMatchObject({ h: 5, r: 3 })
    expect(sizesOf('{"type":"cylinder","radius":"3 cm","height":"5 cm"}')).toMatchObject({ sizes: { h: 5, r: 3 }, unit: 'cm' })
    expect(sizesOf('{"type":"cylinder","diameter":6,"height":5}').sizes.r).toBe(3)
    expect(sizesOf('{"type":"solid","shape":"cone","r":3,"h":4}').shape).toBe('cone')
    expect(sizesOf('{"type":"solid","shape":"정육면체","side":2}')).toMatchObject({ shape: 'cube', sizes: { a: 2 } })
    expect(sizesOf('{"type":"cuboid","length":5,"width":3,"height":4}').sizes).toMatchObject({ a: 5, b: 3, c: 4 })
    expect(sizesOf('{"type":"cuboid","dimensions":[5,3,4]}').sizes).toMatchObject({ a: 5, b: 3, c: 4 })
    expect(sizesOf('{"type":"solid","shape":"triangular prism","a":3,"h":5}').sizes.n).toBe(3)
    expect(sizesOf('{"type":"prism","sides":[6,3,10],"a":3,"h":5}').params.map(param => [param.name, param.step])).toContainEqual(['n', 1])
    expect(sizesOf('{type: cube}').sizes.a).toBeGreaterThan(0)
  })

  it.each([
    // Slanted lengths: the 3-4-5 triangle inside.
    ['{"type":"cone","r":3,"slant":5}', { h: 4, r: 3 }, 12 * Math.PI, 24 * Math.PI],
    ['{"type":"cone","r":3,"l":5}', { h: 4, r: 3 }, 12 * Math.PI, 24 * Math.PI],
    ['{"type":"원뿔","r":3,"모선":5}', { h: 4, r: 3 }, 12 * Math.PI, 24 * Math.PI],
    ['{"type":"cone","h":4,"slant":5}', { h: 4, r: 3 }, 12 * Math.PI, 24 * Math.PI],
    ['{"type":"cone","diameter":6,"slantHeight":5}', { h: 4, r: 3 }, 12 * Math.PI, 24 * Math.PI],
    ['{"type":"pyramid","a":6,"slant":5}', { a: 6, h: 4 }, 48, 96],
    ['{"type":"pyramid","h":4,"slant":5}', { a: 6, h: 4 }, 48, 96],
    // Half the diagonal of the base is 3√2: h² = 27 − 18.
    ['{"type":"pyramid","a":6,"lateral_edge":5.196152422706632}', { a: 6, h: 3 }, 36, 36 + 36 * Math.SQRT2],
    ['{"type":"frustum","bottom":6,"top":3,"slant":5}', { h: 4 }, 84 * Math.PI, 90 * Math.PI],
    // The one missing size, from the volume or the surface.
    ['{"type":"cube","volume":27}', { a: 3 }, 27, 54],
    ['{"type":"cube","surface_area":54}', { a: 3 }, 27, 54],
    ['{"type":"sphere","volume":36}', {}, 36, 36 * 3 / Math.cbrt(27 / Math.PI)],
    ['{"type":"cylinder","r":3,"volume":100}', { r: 3 }, 100, 18 * Math.PI + 200 / 3],
    ['{"type":"cylinder","h":4,"volume":100}', { h: 4 }, 100, 50 + 8 * Math.PI * Math.sqrt(25 / Math.PI)],
    ['{"type":"cone","r":3,"volume":37.69911184307752}', { h: 4 }, 12 * Math.PI, 24 * Math.PI],
    ['{"type":"pyramid","a":6,"volume":48}', { h: 4 }, 48, 96],
    ['{"type":"prism","sides":6,"a":2,"volume":51.96152422706632}', { h: 5 }, 30 * Math.sqrt(3), 12 * Math.sqrt(3) + 60],
    ['{"type":"cuboid","a":5,"b":3,"volume":60}', { a: 5, b: 3, c: 4 }, 60, 94],
    // A prism on a 3-4-5 triangle.
    ['{"type":"prism","sides":[3,4,5],"h":10}', { a: 3, b: 4, c: 5, h: 10, n: 3 }, 60, 132],
    ['{"type":"triangular prism","sides":[4,3,5],"h":10}', { a: 4, b: 3, c: 5 }, 60, 132],
    ['{"type":"삼각기둥","base":[3,4,5],"h":10}', { a: 3, b: 4, c: 5 }, 60, 132]
  ])('%s is taken at its word', (source, wanted, volume, surface) => {
    const { shape, sizes: found } = sizesOf(source)
    const facts = solidFacts(shape, found, '')
    Object.entries(wanted).forEach(([name, value]) => expect(found[name as keyof Sizes]).toBeCloseTo(value, 6))
    expect(facts.volume.value).toBeCloseTo(volume, 6)
    expect(facts.surface.value).toBeCloseTo(surface, 6)
  })

  it.each([
    ['{"type":"cone","r":5,"slant":4}', /too short.*"slant":5/],
    ['{"type":"cylinder","volume":100}', /One measure does not fix.*"volume":100/],
    ['{"type":"cuboid","volume":100}', /two of them and the volume/],
    ['{"type":"prism","sides":[3,4,5,6],"h":10}', /"sides":4,"a":4/],
    ['{"type":"prism","sides":[1,2,9],"h":10}', /No triangle/]
  ])('refuses %s, which would have to be guessed', (source, words) => expect(() => planOf(source)).toThrow(words))

  it.each([
    ['{"type":"solid"}', /"shape":"cone"/],
    ['{"type":"solid","shape":"donut"}', /Shapes:/],
    ['{"type":"cylinder","r":"wide"}', /number above 0/],
    ['{"type":"cube","a":-2}', /above 0/]
  ])('refuses %s', (source, words) => expect(() => planOf(source)).toThrow(words))
})

describe('seen from the side', () => {
  it('looks at the solid from where the eye is', () => {
    const { see, toEye } = camera({ pitch: 25, yaw: 40 })
    const at: Vec = [0.3, -1.2, 2]
    expect(Math.hypot(...toEye)).toBeCloseTo(1)
    expect(see(at).near).toBeCloseTo(dot3(at, toEye))
    expect(camera({ pitch: 90, yaw: 0 }).see([1, 2, 5]).at.map(value => Number(value.toFixed(9)))).toEqual([1, 2])
  })

  it('hides exactly the edges behind', () => {
    const count = (pitch: number, yaw: number) => drawSolid('cube', sizes({ a: 2 }), { pitch, yaw }).lines.filter(line => line.hidden).length
    // Three edges meet at the one corner out of sight.
    expect(count(22, 28)).toBe(3)
    expect(count(-30, 200)).toBe(3)
    const pyramid = drawSolid('pyramid', sizes({ a: 4, h: 5, n: 4 }), { pitch: 22, yaw: 28 })
    expect(pyramid.lines.filter(line => line.hidden)).toHaveLength(3)
    // From straight above, a pyramid hides nothing.
    expect(drawSolid('pyramid', sizes({ a: 4, h: 5, n: 4 }), { pitch: 90, yaw: 0 }).lines.some(line => line.hidden)).toBe(false)
  })

  it('stays inside its room however it is turned', () => {
    for (const [shape, size] of [['cone', sizes({ h: 4, r: 3 })], ['cuboid', sizes({ a: 9, b: 1, c: 2 })], ['cylinder', sizes({ h: 5, r: 3 })], ['frustum', sizes({ h: 5, r: 3, top: 1 })], ['prism', sizes({ a: 2, h: 5, n: 5 })], ['sphere', sizes({ r: 3 })]] as const) {
      const room = roomFor(shape, size) * (1 + 1e-9)

      for (const pitch of [-90, -40, 0, 22, 90]) {
        for (const yaw of [0, 33, 90, 215]) {
          const far = drawSolid(shape, size, { pitch, yaw }).lines.flatMap(line => line.points.map(point => Math.hypot(...point)))
          expect(Math.max(...far)).toBeLessThanOrEqual(room)
        }
      }
    }
  })
})

describe('the drawing', () => {
  it.each(['cube', 'cuboid', 'cylinder', 'cone', 'sphere', 'pyramid', 'prism', 'frustum'])('%s is whole from every side', shape => {
    const { container } = draw(`{"type":"solid","shape":"${shape}"}`)
    const stage = container.querySelector('.draw-geo-turn')!

    for (const key of ['ArrowUp', 'ArrowLeft', ...Array.from({ length: 30 }, () => 'ArrowDown')]) {
      fireEvent.keyDown(stage, { key })
      expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
    }
  })

  it('works out again when a slider moves, and goes back', () => {
    const { container } = draw('{"type":"cylinder","r":[3,1,8],"h":[5,1,10]}')
    expect(container.textContent).toContain('45π')
    fireEvent.change(screen.getAllByRole('slider')[0]!, { target: { value: '2' } })
    expect(container.textContent).toContain('20π')
    fireEvent.click(screen.getByRole('button', { name: '처음으로' }))
    expect(container.textContent).toContain('45π')
  })

  it('shows the height it worked out, and says so when a slider asks for the impossible', () => {
    const { container } = draw('{"type":"cone","r":3,"slant":5}')
    expect(container.querySelector('.draw-summary')!.textContent).toContain('높이h = √(l² − r²) = 4')
    fireEvent.change(screen.getByLabelText('모선 l'), { target: { value: '2' } })
    expect(container.querySelector('.draw-geo-empty')!.textContent).toContain('너무 짧아서')
    expect(container.innerHTML).not.toMatch(/NaN|Infinity|undefined/)
    fireEvent.change(screen.getByLabelText('모선 l'), { target: { value: '5' } })
    expect(container.textContent).toContain('12π')
  })

  it('writes every side of an uneven base from any side', () => {
    const { container } = draw('{"type":"prism","sides":[3,4,5],"h":10}')
    expect(['a = 3', 'b = 4', 'c = 5', 'h = 10'].filter(words => container.querySelector('svg[role="img"]')!.textContent!.includes(words)).length).toBeGreaterThanOrEqual(3)
    expect(container.textContent).toContain('2B + (a + b + c)h')
    expect(drawSolid('prism', sizes({ a: 3, b: 4, c: 5, h: 10 }), { pitch: 22, yaw: 28 }).lines).toHaveLength(9)
  })

  it('turns under the pointer', () => {
    const { container } = draw('{"type":"cube","a":2}')
    const before = container.querySelector('svg[role="img"]')!.innerHTML
    const stage = container.querySelector('.draw-geo-turn')!
    fireEvent.pointerDown(stage, { clientX: 0, clientY: 0, pointerId: 1 })
    fireEvent.pointerMove(stage, { clientX: 50, clientY: 20, pointerId: 1 })
    expect(container.querySelector('svg[role="img"]')!.innerHTML).not.toBe(before)
  })
})
