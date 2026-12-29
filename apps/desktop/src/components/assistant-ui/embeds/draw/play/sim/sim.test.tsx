import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { tidy } from '../../fields'
import { DrawKorean } from '../../frame'
import type { Raw } from '../../loose'
import Sim, { simulationOf } from '../sim'

import { emptyTally, readChance, thrown } from './chance'
import { bend, eccentricAnomaly, exactPeriod, flight, image, oscillation, planet, planetSpeed, smallPeriod, swing, totals, waveAt } from './physics'
import { type Field, readFields, roomFor } from './read'

const raw = (block: object) => tidy(block) as Raw
const BROKEN = /NaN|Infinity|undefined|\[object/
const rad = (degrees: number) => (degrees * Math.PI) / 180

beforeEach(() => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 640 }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth')
})

describe('laws', () => {
  it('throws as far as v² sin 2a / g', () => {
    for (const [speed, angle, gravity] of [
      [20, 45, 9.8],
      [35, 20, 9.81],
      [12, 78, 1.62]
    ] as const) {
      const found = flight(speed, angle, gravity)
      expect(found.range).toBeCloseTo((speed ** 2 * Math.sin(2 * rad(angle))) / gravity, 9)
      expect(found.height).toBeCloseTo((speed * Math.sin(rad(angle))) ** 2 / (2 * gravity), 9)
      expect(found.where(found.time)[1]).toBeCloseTo(0, 9)
      expect(found.where(found.top)[1]).toBeCloseTo(found.height, 9)
    }

    expect(flight(20, 45, 9.8).range).toBeCloseTo(40.816, 3)
    expect(flight(20, 30, 9.8).range).toBeCloseTo(flight(20, 60, 9.8).range, 9)
    expect(flight(20, 90, 9.8).range).toBe(0)
    expect(flight(0, 45, 9.8)).toMatchObject({ height: 0, range: 0, time: 0 })
    // Dropped from 20 m: √(2h/g).
    expect(flight(10, 0, 9.8, 20)).toMatchObject({ height: 20 })
    expect(flight(10, 0, 9.8, 20).time).toBeCloseTo(Math.sqrt(40 / 9.8), 9)
  })

  it('swings a pendulum with the exact period, which the school formula only approaches', () => {
    expect(smallPeriod(1, 9.8)).toBeCloseTo(2.00709, 5)
    // 2K(sin(θ/2))/π from tables of the elliptic integral.
    expect(exactPeriod(1, 9.8, 90) / smallPeriod(1, 9.8)).toBeCloseTo(1.1803406, 6)
    expect(exactPeriod(1, 9.8, 60) / smallPeriod(1, 9.8)).toBeCloseTo(1.0731820, 6)
    expect(exactPeriod(1, 9.8, 1) / smallPeriod(1, 9.8)).toBeCloseTo(1, 4)
  })

  it.each([5, 30, 90, 150, 175])('integrates %d° into that same period', amplitude => {
    const [length, gravity] = [1.3, 9.81]
    // An own integration with small steps, timed at the first pass through the lowest point.
    let [theta, turning, time] = [rad(amplitude), 0, 0]
    const by = 1e-5

    while (theta > 0) {
      turning -= (gravity / length) * Math.sin(theta) * by
      theta += turning * by
      time += by
    }

    expect(exactPeriod(length, gravity, amplitude)).toBeCloseTo(time * 4, 3)
    const at = swing(length, gravity, amplitude)
    const period = exactPeriod(length, gravity, amplitude)
    expect(at(0)).toBeCloseTo(amplitude, 9)
    expect(at(period / 4)).toBeCloseTo(0, 1)
    expect(at(period / 2)).toBeCloseTo(-amplitude, 1)
    expect(at(period * 0.999999)).toBeCloseTo(amplitude, 1)
  })

  it('knows springs and waves', () => {
    expect(oscillation(1, 4 * Math.PI ** 2).period).toBeCloseTo(1, 12)
    expect(oscillation(2, 50)).toMatchObject({ omega: 5 })
    // One wavelength on, and one period later, the wave is the same; it runs with its speed.
    expect(waveAt(1.3 + 4, 0.7, 2, 4, 3)).toBeCloseTo(waveAt(1.3, 0.7, 2, 4, 3), 9)
    expect(waveAt(1.3, 0.7 + 4 / 3, 2, 4, 3)).toBeCloseTo(waveAt(1.3, 0.7, 2, 4, 3), 9)
    expect(waveAt(1.3 + 3 * 0.2, 0.2, 2, 4, 3)).toBeCloseTo(waveAt(1.3, 0, 2, 4, 3), 9)
    // Against each other: always still at the same places.
    for (const time of [0, 0.3, 0.9, 1.7]) {
      expect(waveAt(0, time, 1, 4, 2) + waveAt(0, time, 1, 4, 2, 0, -1)).toBeCloseTo(2 * waveAt(0, time, 1, 4, 2), 9)
      expect(waveAt(1, time, 1, 4, 2) + waveAt(1, time, 1, 4, 2, 0, -1)).toBeCloseTo(0, 9)
    }
  })

  it('bends light by Snell and holds it back past the critical angle', () => {
    expect(bend(40, 1, 1.5).out).toBeCloseTo(25.374, 3)
    expect(bend(30, 1.5, 1).out).toBeCloseTo(48.590, 3)
    expect(bend(41.8, 1.5, 1).out).not.toBeNull()
    expect(bend(41.9, 1.5, 1)).toMatchObject({ out: null, reflected: 1 })
    expect(bend(10, 1.5, 1).critical).toBeCloseTo(41.8103, 4)
    expect(bend(10, 1.33, 1).critical).toBeCloseTo(48.7535, 3)
    expect(bend(10, 1, 1.5).critical).toBeNull()
    expect(bend(0, 1, 1.5).reflected).toBeCloseTo(0.04, 9)
    // At Brewster's angle the light along the plane is not reflected at all: half of the other part stays.
    const brewster = (Math.atan(1.5) * 180) / Math.PI
    expect(bend(brewster, 1, 1.5).reflected).toBeCloseTo(((1 - 2.25) / (1 + 2.25)) ** 2 / 2, 9)
    expect(bend(25, 1.4, 1.4)).toMatchObject({ reflected: 0 })
  })

  it('finds images by 1/f = 1/d + 1/d′', () => {
    expect(image(10, 30)).toEqual({ distance: 15, size: -0.5 })
    expect(image(10, 20)).toEqual({ distance: 20, size: -1 })
    expect(image(10, 5)).toEqual({ distance: -10, size: 2 })
    expect(image(-10, 10)).toEqual({ distance: -5, size: 0.5 })
    expect(image(10, 10).distance).toBeNull()

    for (const [focal, distance] of [
      [7, 31],
      [7, 3],
      [-12, 40]
    ] as const) {
      expect(1 / distance + 1 / image(focal, distance).distance!).toBeCloseTo(1 / focal, 12)
    }
  })

  it.each([0, 0.0167, 0.5, 0.9, 0.95])('sweeps equal areas in equal times at eccentricity %d', eccentricity => {
    const [whole, parts] = [Math.PI * Math.sqrt(1 - eccentricity ** 2), 12]

    for (let part = 0; part < parts; part += 1) {
      let area = 0

      for (let step = 0; step < 4000; step += 1) {
        const [ax, ay] = planet((part + step / 4000) / parts, eccentricity)
        const [bx, by] = planet((part + (step + 1) / 4000) / parts, eccentricity)
        area += (ax * by - ay * bx) / 2
      }

      expect(area).toBeCloseTo(whole / parts, 5)
    }

    expect(planet(0, eccentricity)[0]).toBeCloseTo(1 - eccentricity, 12)
    expect(planet(0.5, eccentricity)[0]).toBeCloseTo(-1 - eccentricity, 9)
    // Speeds at the two ends are as (1 + e) to (1 − e).
    expect(planetSpeed(1 - eccentricity) / planetSpeed(1 + eccentricity)).toBeCloseTo((1 + eccentricity) / (1 - eccentricity), 9)
  })

  it('solves the equation of Kepler', () => {
    for (const eccentricity of [0, 0.3, 0.7, 0.95]) {
      for (let mean = 0; mean < 14; mean += 0.37) {
        const anomaly = eccentricAnomaly(mean, eccentricity)
        expect(anomaly - eccentricity * Math.sin(anomaly)).toBeCloseTo(mean, 9)
      }
    }
  })

  it('knows the chances of dice', () => {
    expect(totals(2, 6).map(chance => Math.round(chance * 36))).toEqual([1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1])
    expect(totals(3, 6)[7]! * 216).toBeCloseTo(27, 9)
    expect(totals(6, 6).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
  })
})

describe('values of a simulation', () => {
  const FIELD: Field = { en: 'Speed', ko: '속력', least: 0, max: 50, min: 1, most: 1000, name: 'speed', names: 'v v0 velocity', step: 0.5, unit: 'm/s', value: 20 }
  const read = (block: object) => {
    const { max, min, value } = readFields(raw(block), [FIELD], true)[0]!

    return [value, min, max]
  }

  it.each([
    [{}, [20, 1, 50]],
    [{ speed: 30 }, [30, 1, 50]],
    [{ v0: '30' }, [30, 1, 50]],
    [{ speed: '72 km/h' }, [20, 1, 50]],
    [{ speed: '15 m/s' }, [15, 1, 50]],
    [{ speed: [10, 0, 40] }, [10, 0, 40]],
    [{ speed: ['36 km/h', 0, '72 km/h'] }, [10, 0, 20]],
    [{ speed: '10, 0, 40' }, [10, 0, 40]],
    [{ params: { v: [10, 0, 40, '빠르기'] } }, [10, 0, 40]],
    [{ params: [{ name: 'velocity', value: 5, min: 1, max: 9 }] }, [5, 1, 9]],
    [{ speed: { value: 5, min: 1, max: 9 } }, [5, 1, 9]],
    [{ speed: 200 }, [200, 1, 300]],
    [{ speed: -5 }, [0, 0, 50]],
    [{ speed: 'fast' }, [20, 1, 50]],
    [{ speed: null }, [20, 1, 50]],
    [{ speed: [5, 5, 5] }, [5, 1, 50]]
  ])('%j', (block, wanted) => {
    const found = read(block)
    expect(found[0]).toBeCloseTo(wanted[0]!, 9)
    expect(found[1]).toBeLessThanOrEqual(found[0]!)
    expect(found[2]).toBeGreaterThanOrEqual(found[0]!)
    expect(found[2]! > found[1]!).toBe(true)

    if (JSON.stringify(block) !== '{"speed":[5,5,5]}') {
      expect(found.map(value => Number(value!.toFixed(6)))).toEqual(wanted)
    }
  })

  it('finds a round end above any value', () => {
    expect([41, 0.3, 1000, 1300, 0, NaN].map(roomFor)).toEqual([50, 0.3, 1000, 1500, 1, 1])
  })
})

describe('chance', () => {
  it('counts every throw once and tends to the mean', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const chance = readChance(raw({ count: 2 }), 'dice')
    const tally = thrown(thrown(emptyTally(chance), chance, 10, random), chance, 20_000, random)
    expect(tally.thrown).toBe(20_010)
    expect(tally.counts.reduce((a, b) => a + b, 0)).toBe(20_010)
    expect(tally.sum / tally.thrown).toBeCloseTo(7, 1)
    expect(tally.course.length).toBeLessThanOrEqual(802)
    expect(tally.course.at(-1)).toEqual([20_010, tally.sum / 20_010])
    chance.chances.forEach((share, index) => expect(tally.counts[index]! / tally.thrown).toBeCloseTo(share, 1))
  })

  it('tells dice from throws', () => {
    expect(readChance(raw({ count: 2 }), 'dice')).toMatchObject({ dice: 2, many: 100 })
    expect(readChance(raw({ count: 500 }), 'dice')).toMatchObject({ dice: 1, many: 500 })
    expect(readChance(raw({ rolls: 60, sides: 20 }), 'dice')).toMatchObject({ dice: 1, many: 60, sides: 20 })
    expect(readChance(raw({ count: 3 }), 'coin')).toMatchObject({ coin: true, many: 3 })
    expect(readChance(raw({ p: 0.7 }), 'coin').chances[0]).toBeCloseTo(0.7)
    expect(readChance(raw({ count: 'many', sides: -4 }), 'dice')).toMatchObject({ dice: 1, sides: 2 })
  })
})

describe('simulations drawn', () => {
  const NAMES = ['projectile', 'pendulum', 'spring', 'wave', 'refraction', 'lens', 'orbit', 'dice', 'coin']

  it.each(NAMES)('%s draws without any value, in both languages', type => {
    const { container } = render(<Sim raw={{}} type={type} />)
    expect(container.querySelector('svg[role="img"]')).not.toBeNull()
    expect(container.innerHTML).not.toMatch(BROKEN)
    cleanup()
    const english = render(
      <DrawKorean value={false}>
        <Sim raw={{}} type={type} />
      </DrawKorean>
    )
    expect(english.container.textContent).not.toMatch(/[가-힣]/)
  })

  it.each(NAMES)('%s stays whole with extreme and odd values', type => {
    const odd = [0, -3, 1e9, 1e-9, 'x', null, [], {}, [3, 1], '∞']

    for (const value of odd) {
      // For a wave, f would be a frequency that contradicts the other two.
      const block = Object.fromEntries(['speed', 'angle', 'gravity', 'height', 'length', 'mass', 'k', 'amplitude', 'wavelength', 'amplitude2', 'n1', 'n2', ...(type === 'wave' ? [] : ['f']), 'distance', 'eccentricity', 'a', 'count', 'sides'].map(name => [name, value]))
      const { container } = render(<Sim raw={raw(block)} type={type} />)
      expect(container.innerHTML, `${type} ${JSON.stringify(value)}`).not.toMatch(BROKEN)
      cleanup()
    }
  })

  it.each([
    [{ type: 'sim', name: 'Pendulum' }, 'sim', 'pendulum'],
    [{ title: '진자의 운동' }, 'simulation', 'pendulum'],
    [{ params: { n1: 1, n2: 1.5 } }, 'sim', 'refraction'],
    [{ speed: 20, angle: 30 }, 'sim', 'projectile'],
    [{ simulation: 'double wave' }, 'sim', 'wave'],
    [{ simulation: { type: 'spring', mass: 2 } }, 'sim', 'spring'],
    [{}, 'waves', 'wave'],
    [{}, 'coins', 'coin'],
    [{ foo: 1 }, 'sim', undefined]
  ])('names %j', (block, type, wanted) => expect(simulationOf(raw(block), type)).toBe(wanted))

  it.each([
    [{ kind: 'wave', type: 'sim' }, '파동'],
    [{ amplitude: 1, frequency: 2, type: 'wave', wavelength: 3 }, '진동수 v/λ 2 Hz', '6 m/s'],
    [{ amplitude: 1, frequency: 2, type: 'wave' }, '진동수 v/λ 2 Hz'],
    [{ period: 0.5, speed: 10, type: 'wave' }, '진동수 v/λ 2 Hz', '파장 5 m'],
    [{ mass: 1, period: 2, type: 'spring' }, '주기 2π√(m/k) 2초', '9.87 N/m'],
    [{ frequency: 0.5, k: 20, type: 'spring' }, '주기 2π√(m/k) 2초', '2.026 kg'],
    [{ period: 2, type: 'pendulum' }, '주기 2초', '0.992 m'],
    [{ angle: 40, length: 1, period: 2, type: 'pendulum' }, '주기 2초', '10.49'],
    [{ distance: 25, f: 10, kind: 'concave', type: 'lens' }, '오목 렌즈', '허상'],
    [{ distance: 25, f: 10, kind: 'convex', title: '오목 렌즈와 비교', type: 'lens' }, '거꾸로 선 실상'],
    [{ angle: 'pi/4', speed: 20, type: 'projectile' }, '40.82 m', '45°'],
    [{ angle: ['π/6', 0, 'π/2'], speed: 20, type: 'projectile' }, '35.35 m', '30°'],
    [{ a: 1, b: 0.6, type: 'orbit' }, '이심률 0.8', '0.2 AU'],
    [{ aphelion: 3, perihelion: 1, type: 'orbit' }, '이심률 0.5', '3 AU']
  ])('takes %j at its word', (block, ...words) => {
    const { container } = render(<Sim raw={raw(block)} type={block.type} />)
    const label = container.querySelector('svg[role="img"]')!.getAttribute('aria-label')
    const seen = `${label} ${container.innerHTML.replace(/<[^>]+>/g, ' ')}`.replace(/\s+/g, ' ')
    words.forEach(word => expect(seen).toContain(word))
  })

  it.each([
    { frequency: 2, speed: 2, type: 'wave', wavelength: 3 },
    { k: 20, mass: 1, period: 5, type: 'spring' },
    { gravity: 9.8, length: 1, period: 5, type: 'pendulum' }
  ])('does not draw what contradicts itself: %j', block => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Sim raw={raw(block)} type={block.type} />)).toThrow(/do not fit together.*Leave one/)
  })

  it('stands still while it is scrolled out of sight and goes on where it was', () => {
    const frames = new Map<number, FrameRequestCallback>()
    let count = 0
    const watching: ((entries: { isIntersecting: boolean }[]) => void)[] = []
    let now = 0
    vi.stubGlobal('requestAnimationFrame', (call: FrameRequestCallback) => (frames.set((count += 1), call), count))
    vi.stubGlobal('cancelAnimationFrame', (index: number) => frames.delete(index))
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: (typeof watching)[number]) {
          watching.push(tell)
        }
        disconnect() {}
        observe() {}
      }
    )
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const { container } = render(<Sim raw={{}} type="pendulum" />)
    const clock = () => container.querySelector('.draw-try-run output')!.textContent
    const waiting = () => frames.size

    const frame = (at: number) => {
      now = at
      const [[index, next]] = [...frames] as [[number, FrameRequestCallback]]
      frames.delete(index)
      act(() => next(at))
    }

    fireEvent.click(container.querySelector('.draw-try-run button')!)
    frame(1000)
    expect(clock()).toBe('1.00초')
    act(() => watching.at(-1)!([{ isIntersecting: false }]))
    expect(waiting()).toBe(0)
    now = 9000
    act(() => watching.at(-1)!([{ isIntersecting: true }]))
    frame(9500)
    expect(clock()).toBe('1.50초')
    fireEvent.click(container.querySelector('.draw-try-run button')!)
    expect(waiting()).toBe(0)

    // The sweep of a slider likewise.
    fireEvent.click(screen.getByRole('button', { name: '움직이기: 놓는 각도' }))
    expect(waiting()).toBe(1)
    act(() => watching.at(-1)!([{ isIntersecting: false }]))
    expect(waiting()).toBe(0)
  })

  it('says which simulations there are when it cannot tell', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => render(<Sim raw={{ foo: 1 }} type="sim" />)).toThrow(/projectile, pendulum.*Example/)
  })

  it('works out the taught throw, and again when a slider moves', () => {
    const { container } = render(<Sim raw={raw({ angle: [45, 0, 90], speed: [20, 1, 50] })} type="projectile" />)
    const summary = () => container.querySelector('.draw-summary')!.textContent
    expect(summary()).toContain('40.82 m')
    fireEvent.change(screen.getByLabelText('각도'), { target: { value: '90' } })
    expect(summary()).toContain('날아간 거리 0 m')
    fireEvent.click(screen.getByRole('button', { name: '처음으로' }))
    expect(summary()).toContain('40.82 m')
  })

  it('stands still until Play, then moves and stops at the end', () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (call: FrameRequestCallback) => frames.push(call))
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
    vi.spyOn(performance, 'now').mockReturnValue(0)
    const { container } = render(<Sim raw={{}} type="projectile" />)
    const clock = () => container.querySelector('.draw-try-run output')!.textContent
    expect(frames).toHaveLength(0)
    expect(clock()).toBe('0.00초')
    fireEvent.click(container.querySelector('.draw-try-run button')!)
    act(() => frames.at(-1)!(1000))
    expect(clock()).toBe('1.00초')
    act(() => frames.at(-1)!(60_000))
    expect(clock()).toBe('2.89초')
    expect(container.querySelector('.draw-try-run button')!.getAttribute('aria-pressed')).toBe('false')
  })

  it('tells total reflection, adds a second wave, turns a hollow lens and throws dice', () => {
    const light = render(<Sim raw={raw({ angle: 50, n1: '유리', n2: 'air' })} type="refraction" />)
    expect(light.container.textContent).toContain('전반사')
    expect(light.container.textContent).toContain('41.8°')
    cleanup()
    const wave = render(<Sim raw={{}} type="wave" />)
    fireEvent.click(screen.getByRole('button', { name: '파동 하나 더' }))
    fireEvent.click(screen.getByRole('button', { name: '서로 마주 보고 진행' }))
    expect(wave.container.textContent).toContain('정상파')
    cleanup()
    const lens = render(<Sim raw={raw({ distance: 10, f: 10, lens: 'concave' })} type="lens" />)
    expect(lens.container.textContent).toContain('오목 렌즈')
    expect(lens.container.textContent).toContain('5 cm')
    cleanup()
    const dice = render(<Sim raw={raw({ count: 2 })} type="dice" />)
    fireEvent.click(screen.getByRole('button', { name: '100번 던지기' }))
    expect(dice.container.textContent).toContain('던진 횟수 100번')
    expect(dice.container.innerHTML).not.toMatch(BROKEN)
  })
})
