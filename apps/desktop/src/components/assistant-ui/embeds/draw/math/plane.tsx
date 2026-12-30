import { type KeyboardEvent, type PointerEvent, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import { niceTicks } from '../../chart/spec'
import { show, showPi } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders, type Values } from '../frame'
import type { DrawProps } from '../index'
import { clip, FONT, GRID, INK, Label, MUTED, seriesColor, textWidth } from '../plot'

import { approaches, type Box, comfortable, contour, crossings, derivative, type Dot, features, type Field, type Fn, integral, type Line, polesWithin, region, settle, sharpen, slopeAt, trace, traceParametric } from './plane-maths'
import { type Curve, OWN, type PlaneSpec, readPlane } from './plane-read'

const HEIGHT = 340
const PAD = 10
const PER_CURVE = 14

type Mark = { at: Dot; kind: 'cross' | 'given' | 'high' | 'low' | 'root' | 'start' | 'vertex'; label?: string; /** Of a parabola's vertex. */ opens?: 'down' | 'up'; /** Shares its place with a mark before it: said in words, not drawn twice. */ twin?: boolean }

interface Drawn {
  color: string
  curve: Curve
  dashed: boolean
  /** Zero on the curve; for crossings and for reading the pointer. */
  field: Field | null
  fn: Fn | null
  lines: Line[]
  poles: number[]
  shapes: Line[]
}

/** Also run together, as in sinx; not sinh or arcsin. */
const TRIG = /(?<![a-zA-Z])x?(?:sin|cos|tan|sec|csc|cot)(?!h)/

type Explicit = Extract<Curve, { form: 'explicit' }>

/** Half the width of the plane looked over for curves given by equations, nearest first. */
const REACHES = [12, 40, 150, 1000]

/** A window that shows what matters: the turns of a wave, a closed curve whole, a parabola with its roots. */
function firstBox(spec: PlaneSpec, values: Values, ratio: number): Box {
  const explicit = spec.curves.filter(curve => curve.form === 'explicit')
  const shaped = spec.curves.some(curve => curve.form === 'implicit' || curve.form === 'parametric' || curve.form === 'region')
  let x = spec.domain

  if (!x && shaped) {
    return aroundShapes(spec, values, ratio)
  }

  if (!x && explicit.length > 0) {
    const { keep, window } = aroundFeatures(explicit, values)
    x = withAsked(explicit.some(curve => TRIG.test(curve.source)) ? [-2 * Math.PI, 2 * Math.PI] : beforeItRunsOff(explicit, values, window, keep), askedFor(spec, values))
  }

  x ??= aroundPoints(spec, values, 0)

  if (spec.yRange) {
    return { x, y: spec.yRange }
  }

  if (shaped) {
    const half = (x[1] - x[0]) / ratio / 2

    return { x, y: [-half, half] }
  }

  // Over the sliders' whole reach, not where they stand: an axis that followed a slider would hide what it changes.
  const ranges = spec.params.filter(param => !Object.values(OWN).includes(param.name))
  const settings = [values, ...ranges.flatMap(({ max, min, name }) => [{ ...values, [name]: min }, { ...values, [name]: max }])]
  const samples = settings.flatMap(setting => explicit.flatMap(curve => Array.from({ length: 81 }, (_value, step) => curve.evaluate({ ...setting, x: x![0] + ((x![1] - x![0]) * step) / 80 }))))
  const dots = spec.points.flatMap(point => (point.y ? [point.y(values)] : []))
  // ... but not so far out that the curve as it begins is a flat line.
  const began = comfortable(samples.slice(0, explicit.length * 81))
  const tall = (began[1] - began[0]) * 0.35
  const near = samples.filter(sample => sample > began[0] - tall && sample < began[1] + tall)

  if (samples.length === 0) {
    return { x, y: aroundPoints(spec, values, 1) }
  }

  const y = aroundTurns(comfortable([...near, ...dots]), explicit, values, x)

  // What was asked for is in the picture, as long as the curve does not run off to infinity there.
  const onCurve = askedFor(spec, values)
    .flatMap(place => explicit.map(curve => curve.evaluate({ ...values, x: place })))
    .filter(value => Math.abs(value) < 60 * Math.max(1e-9, y[1] - y[0]))
  // The derivative of |x| is −1 on its left half: in view too, unless it is far taller than the curve.
  const slopes = spec.derivative && explicit[0] ? Array.from({ length: 21 }, (_value, step) => derivative(fnOf(explicit[0]!, values)!)(x![0] + ((x![1] - x![0]) * (step + 0.5)) / 21)).filter(value => Math.abs(value) < 1.5 * (y[1] - y[0])) : []
  const wanted = [...dots, ...onCurve, ...slopes, ...spec.segments.flatMap(line => [line.from[1](values), line.to[1](values)])].filter(Number.isFinite)
  const [low, high] = [Math.min(...wanted, y[0]), Math.max(...wanted, y[1])]
  const air = (high - low) * 0.1

  return { x, y: [low < y[0] ? low - air : low, high > y[1] ? high + air : high] }
}

/** Places on the x axis the block names: points, the tangent, the ends of an area, upright lines. */
const askedFor = (spec: PlaneSpec, values: Values): number[] =>
  [
    ...spec.points.map(point => point.x(values)),
    ...spec.segments.flatMap(line => [line.from[0](values), line.to[0](values)]),
    ...(spec.tangent ? [spec.tangent(values)] : []),
    ...(spec.area ? spec.area.map(end => end(values)) : []),
    ...spec.curves.flatMap(curve => (curve.form === 'vertical' ? [curve.evaluate(values)] : []))
  ].filter(Number.isFinite)

/** The window made wider, where needed, to hold the places asked for, with some air beyond them. */
function withAsked([from, to]: [number, number], asked: readonly number[]): [number, number] {
  const edge = (to - from) * 0.05
  const [low, high] = [Math.min(from + edge, ...asked), Math.max(to - edge, ...asked)]
  const air = (high - low) * 0.15

  return [low < from + edge ? low - air : from, high > to - edge ? high + air : to]
}

/** Closed curves whole; for lines and others that run on, where they cut the axes and one another. */
function aroundShapes(spec: PlaneSpec, values: Values, ratio: number): Box {
  const places: Dot[] = []
  const running: Curve[] = []

  for (const curve of spec.curves) {
    if (curve.form === 'parametric') {
      places.push(...traceOf(curve, values).flat())
    } else if (curve.form === 'implicit' || curve.form === 'region') {
      const field = fieldOf(curve, values)!
      const whole = REACHES.map(reach => [reach, contour(field, { x: [-reach, reach], y: [-reach, reach] }).flat()] as const).find(([reach, dots]) => dots.length > 0 && dots.every(dot => Math.max(Math.abs(dot[0]), Math.abs(dot[1])) < reach * 0.98))

      if (whole) {
        places.push(...whole[1])
      } else {
        running.push(curve)
      }
    }
  }

  const tight = places.length > 0 && running.length === 0
  places.push(...running.flatMap(curve => landmarks(fieldOf(curve, values)!)))

  if (spec.curves.length > 1 && !tight) {
    places.push(...meetings(spec, values))
  }

  for (const place of askedFor(spec, values)) {
    places.push([place, 0])
  }

  spec.points.forEach(point => places.push([point.x(values), point.y?.(values) ?? 0]))

  const wide = places.filter(dot => Number.isFinite(dot[0] + dot[1]))
  const [across, up] = [0, 1].map(axis => [Math.min(0, ...wide.map(dot => dot[axis]!)), Math.max(0, ...wide.map(dot => dot[axis]!))]) as [[number, number], [number, number]]

  if (!tight && Math.max(-across[0], across[1]) < 5.4 * ratio && Math.max(-up[0], up[1]) < 5.4) {
    return { x: [-6 * ratio, 6 * ratio], y: spec.yRange ?? [-6, 6] }
  }

  const reach = Math.max((across[1] - across[0]) / ratio, up[1] - up[0], 1e-6) * (tight ? 1.24 : 1.4)
  const [cx, cy] = [(across[0] + across[1]) / 2, (up[0] + up[1]) / 2]

  return { x: [cx - (reach * ratio) / 2, cx + (reach * ratio) / 2], y: spec.yRange ?? [cy - reach / 2, cy + reach / 2] }
}

/** Where a curve that never closes cuts the axes, or where it comes nearest to the origin. */
function landmarks(field: Field): Dot[] {
  for (const reach of REACHES) {
    const cuts: Dot[] = [...features(x => field(x, 0), -reach, reach).roots.map((x): Dot => [x, 0]), ...features(y => field(0, y), -reach, reach).roots.map((y): Dot => [0, y])]

    if (cuts.length > 0) {
      return cuts.length <= 8 ? cuts : []
    }
  }

  for (const reach of REACHES) {
    const dots = contour(field, { x: [-reach, reach], y: [-reach, reach] }).flat()

    if (dots.length > 0) {
      return [dots.reduce((best, dot) => (Math.hypot(...dot) < Math.hypot(...best) ? dot : best))]
    }
  }

  return []
}

/** Where any two of the curves cross, looked for ever further out until there are some. */
function meetings(spec: PlaneSpec, values: Values): Dot[] {
  const pairs = spec.curves.flatMap((one, index) => spec.curves.slice(index + 1).map(two => [one, two] as const))

  return pairs.flatMap(pair => {
    for (const reach of REACHES) {
      const box: Box = { x: [-reach, reach], y: [-reach, reach] }
      const [one, two] = pair.map(curve => linesOf(curve, values, box))
      const found = crossings(one!, two!)

      if (found.length > 0) {
        return found.length <= 8 ? found : []
      }
    }

    return []
  })
}

function linesOf(curve: Curve, values: Values, box: Box): Line[] {
  if (curve.form === 'explicit') {
    const f = fnOf(curve, values)!
    const { jumps, poles } = features(f, box.x[0], box.x[1])

    return trace(f, box, [...poles, ...jumps].sort((a, b) => a - b))
  }

  if (curve.form === 'vertical') {
    const x = curve.evaluate(values)

    return Number.isFinite(x) ? [[[x, box.y[0]], [x, box.y[1]]]] : []
  }

  return curve.form === 'parametric' ? traceOf(curve, values) : contour(fieldOf(curve, values)!, box)
}

/** 2ˣ up to x = 10 is a flat line and then a wall: closer in, both of its halves show. What must stay in view is `keep`. */
function beforeItRunsOff(curves: Explicit[], values: Values, x: [number, number], keep: [number, number]): [number, number] {
  const highest = ([from, to]: [number, number]) =>
    Math.max(...curves.flatMap(curve => Array.from({ length: 41 }, (_value, step) => Math.abs(curve.evaluate({ ...values, x: from + ((to - from) * step) / 40 })))).filter(Number.isFinite), 0)
  let shown = x

  for (let turn = 0; turn < 3; turn += 1) {
    const closer: [number, number] = [Math.min(shown[0] / 2, keep[0]), Math.max(shown[1] / 2, keep[1])]
    const high = highest(shown)

    // Only what climbs faster than any low power does; a steep line is as steep from close by.
    if (shown[0] >= 0 || shown[1] <= 0 || high < 4 * (shown[1] - shown[0]) || highest([shown[0] / 2, shown[1] / 2]) * 12 > high) {
      break
    }

    shown = [Math.max(shown[0], closer[0]), Math.min(shown[1], closer[1])]
  }

  return shown
}

/** A cubic runs off steeply at both ends: its turns decide the height, or they would be a flat line. */
function aroundTurns([low, high]: [number, number], curves: Explicit[], values: Values, x: [number, number]): [number, number] {
  const peaks: number[] = []

  const places = curves.flatMap(curve => {
    const { maxima, minima, poles } = features(at => curve.evaluate({ ...values, x: at }), x[0], x[1])

    // A narrow peak over a long flat stretch is what the picture is about.
    if (poles.length === 0 && maxima.length + minima.length <= 4) {
      peaks.push(...[...maxima, ...minima].map(dot => dot[1]))
    }

    return maxima.length + minima.length > 1 ? [...maxima, ...minima].map(dot => dot[1]) : []
  })

  const [bottom, top] = [Math.min(...places), Math.max(...places)]
  const reach = top - bottom

  if (places.length > 1 && reach > 0 && high - low > reach * 5) {
    return [Math.max(low, bottom - reach * 1.3), Math.min(high, top + reach * 1.3)]
  }

  const [least, most] = [Math.min(...peaks, low), Math.max(...peaks, high)]
  const air = (most - least) * 0.07

  return least < low || most > high ? [least < low || Math.abs(low) < air * 0.1 ? least - air : low, most > high ? most + air : high] : [low, high]
}

function aroundPoints(spec: PlaneSpec, values: Values, axis: 0 | 1): [number, number] {
  const places = [...(axis === 0 ? askedFor(spec, values) : []), ...spec.points.map(point => (axis === 0 ? point.x(values) : (point.y?.(values) ?? 0))), ...spec.segments.flatMap(line => [line.from[axis](values), line.to[axis](values)]), 0].filter(Number.isFinite)
  const [low, high] = [Math.min(...places), Math.max(...places)]
  const air = Math.max(1, (high - low) * 0.2)

  return [low - air, high + air]
}

/** Wide enough for the roots, turning points, ends and asymptotes nearest the origin, with air on both sides; `keep` holds them alone. */
function aroundFeatures(curves: Explicit[], values: Values): { keep: [number, number]; window: [number, number] } {
  const kept: number[] = [0]

  const fns = curves.map(curve => fnOf(curve, values)!)

  // Where two curves meet is what the block is about.
  const meet = fns.flatMap((one, index) =>
    fns.slice(index + 1).flatMap(two => {
      const found = [20, 200, 2000].map(reach => features(x => one(x) - two(x), -reach, reach).roots).find(roots => roots.length > 0) ?? []

      return found.length <= 8 ? found : []
    })
  )
  kept.push(...meet)

  const places = fns.flatMap(f => {
    // Nothing to the left of zero (ln x, √x): do not show half an empty picture.
    if (meet.length === 0 && [-8, -5, -3, -1, -0.5].every(x => !Number.isFinite(f(x))) && Number.isFinite(f(1)) && Math.abs(f(10)) < 40) {
      return [-1, 10]
    }

    for (const reach of [20, 200, 2000]) {
      const { edges, jumps, maxima, minima, poles, roots } = features(f, -reach, reach)
      const found = [...roots, ...maxima.map(dot => dot[0]), ...minima.map(dot => dot[0]), ...edges, ...jumps]
      // Beyond an asymptote is the other branch.
      const beyond = poles.flatMap(pole => [pole - Math.max(4, Math.abs(pole) / 2), pole + Math.max(4, Math.abs(pole) / 2)])

      if (found.length + poles.length > 8) {
        break
      }

      if (found.length + poles.length > 0) {
        kept.push(...found, ...beyond)

        return [...found, ...beyond]
      }
    }

    return []
  })

  // Straight up everywhere, or flat: any stretch will do.
  if (places.length + meet.length === 0) {
    places.push(-5, 5)
  }

  const [low, high] = [Math.min(...places, ...meet, 0), Math.max(...places, ...meet, 0)]
  const air = Math.max(2, (high - low) * 0.45)
  const [first, last] = [Math.min(...kept), Math.max(...kept)]
  const least = (last - first) * 0.2

  return { keep: [first - least, last + least], window: [Math.floor(low - air), Math.ceil(high + air)] }
}

const fnOf = (curve: Curve, values: Values): Fn | null => (curve.form === 'explicit' ? x => curve.evaluate({ ...values, x }) : null)

function fieldOf(curve: Curve, values: Values): Field | null {
  if (curve.form === 'explicit') {
    return (x, y) => y - curve.evaluate({ ...values, x })
  }

  if (curve.form === 'vertical') {
    return x => x - curve.evaluate(values)
  }

  return curve.form === 'parametric' ? null : (x, y) => curve.evaluate({ ...values, x, y })
}

const traceOf = (curve: Extract<Curve, { form: 'parametric' }>, values: Values) =>
  traceParametric(
    t => curve.x({ ...values, [curve.letter]: t }),
    t => curve.y({ ...values, [curve.letter]: t }),
    curve.from(values),
    curve.to(values)
  )

function drawCurves(spec: PlaneSpec, values: Values, box: Box): Drawn[] {
  // Past the frame on every side, so nothing ends just short of the edge.
  const past = ([low, high]: [number, number]): [number, number] => [low - (high - low) * 0.05, high + (high - low) * 0.05]
  const wide: Box = { x: past(box.x), y: past(box.y) }

  const drawn = spec.curves.map((curve, index): Drawn => {
    const base = { color: seriesColor(index), curve, dashed: curve.form === 'region' && curve.strict, field: fieldOf(curve, values), fn: fnOf(curve, values), poles: [] as number[], shapes: [] as Line[] }

    if (curve.form === 'region') {
      return { ...base, lines: linesOf(curve, values, wide), shapes: region([base.field!], wide) }
    }

    return { ...base, lines: linesOf(curve, values, wide), poles: base.fn ? features(base.fn, wide.x[0], wide.x[1]).poles : [] }
  })

  const first = drawn.find(entry => entry.fn)

  if (spec.derivative && first && drawn.length < 6) {
    const f = first.fn!
    const slope = derivative(f)
    // At a corner there is no slope, and near an end there is none on one side.
    const fn: Fn = x => (Number.isFinite(f(x)) ? slope(x) : NaN)
    const blur = 4e-5 * Math.max(1, ...wide.x.map(Math.abs))
    const { jumps } = features(fn, wide.x[0], wide.x[1], blur)
    drawn.push({ color: seriesColor(drawn.length), curve: { evaluate: v => fn(v.x!), form: 'explicit', name: 'y′', source: '' }, dashed: true, field: (x, y) => y - fn(x), fn, lines: trace(fn, wide, [...first.poles, ...jumps].sort((a, b) => a - b), blur), poles: [], shapes: [] })
  }

  return drawn
}

/** Where two curves given by equations cross or touch. */
function met(one: Drawn, two: Drawn, near: number): Dot[] {
  const seen = crossings(one.lines, two.lines)
  const [f, g] = [one.field, two.field]

  if (!f || !g) {
    return seen
  }

  const vanishes = (field: Field, [x, y]: Dot) => {
    const h = near * 0.01
    const steep = Math.hypot(field(x + h, y) - field(x - h, y), field(x, y + h) - field(x, y - h)) / (2 * h)

    return Math.abs(field(x, y)) <= steep * near * 1e-3
  }

  const touching = approaches(one.lines, two.lines, near * 3)
    .map(at => sharpen(f, g, at))
    .filter(at => vanishes(f, at) && vanishes(g, at))

  return [...seen.map(at => sharpen(f, g, at)), ...touching]
}

/** Roots, turning points, the y-intercept and crossings: what a teacher would mark. */
function findMarks(spec: PlaneSpec, drawn: readonly Drawn[], values: Values, box: Box): Mark[] {
  const given = spec.points.flatMap((point): Mark[] => {
    const x = point.x(values)
    const y = point.y ? point.y(values) : (drawn.find(entry => entry.fn)?.fn?.(x) ?? 0)

    return Number.isFinite(x) && Number.isFinite(y) ? [{ at: [settle(x), settle(y)], kind: 'given', label: point.label }] : []
  })

  if (!spec.marks) {
    return given
  }

  const slack = (box.x[1] - box.x[0]) * 2e-7
  const inside = ([x, y]: Dot) => x >= box.x[0] - slack && x <= box.x[1] + slack && y >= box.y[0] && y <= box.y[1]
  const explicit = drawn.filter(entry => entry.fn && !(spec.derivative && entry.dashed))

  const own = explicit.slice(0, 3).flatMap((entry): Mark[] => {
    const f = entry.fn!
    const { maxima, minima, roots } = features(f, box.x[0], box.x[1])
    const quadratic = maxima.length + minima.length === 1 && isQuadratic(f, box)
    const zero = f(0)

    const marks: Mark[] = [
      ...roots.map((x): Mark => ({ at: [x, 0], kind: 'root' })),
      ...maxima.map((at): Mark => (quadratic ? { at, kind: 'vertex', opens: 'down' } : { at, kind: 'high' })),
      ...minima.map((at): Mark => (quadratic ? { at, kind: 'vertex', opens: 'up' } : { at, kind: 'low' })),
      ...(explicit.length === 1 && Number.isFinite(zero) ? [{ at: [0, settle(zero)] as Dot, kind: 'start' as const }] : [])
    ]

    return marks.length <= PER_CURVE ? marks : []
  })

  const crossed = drawn.flatMap((one, index) =>
    drawn.slice(index + 1).flatMap((two): Mark[] => {
      if (spec.derivative && (one.dashed || two.dashed)) {
        return []
      }

      const near = (box.x[1] - box.x[0]) / 400

      // y = f(x) and y = g(x) meet where f − g is zero, also where they only touch or where one of them begins.
      const exact = one.fn && two.fn ? features(x => one.fn!(x) - two.fn!(x), box.x[0], box.x[1]).roots.map((x): Dot => [x, settle(one.fn!(x), 10)]) : met(one, two, near)

      return exact.filter((at, order) => exact.findIndex(other => Math.hypot(other[0] - at[0], other[1] - at[1]) < near) === order).map((at): Mark => ({ at, kind: 'cross' }))
    })
  )

  // Where curves meet is the question; the rest would only crowd it.
  const all = [...given, ...(crossed.length > 0 && crossed.length <= PER_CURVE ? crossed : own)].filter(mark => inside(mark.at))
  const near = [(box.x[1] - box.x[0]) / 120, (box.y[1] - box.y[0]) / 60]

  // The vertex on the axis is one point with one label, the more telling one.
  const close = (mark: Mark) => (other: Mark) => Math.abs(other.at[0] - mark.at[0]) < near[0]! && Math.abs(other.at[1] - mark.at[1]) < near[1]!

  return all.flatMap((mark, order): Mark[] => {
    const before = all.slice(0, order).filter(close(mark))

    return before.length === 0 ? [mark] : before.some(other => other.kind === mark.kind) || mark.kind === 'start' ? [] : [{ ...mark, twin: true }]
  })
}

function isQuadratic(f: Fn, box: Box): boolean {
  const [from, to] = box.x
  const second = [0.2, 0.35, 0.5, 0.65, 0.8].map(share => {
    const x = from + (to - from) * share

    return f(x - 0.5) - 2 * f(x) + f(x + 0.5)
  })

  return second.every(value => Number.isFinite(value) && Math.abs(value - second[0]!) < 1e-6 * Math.max(1, Math.abs(second[0]!))) && Math.abs(second[0]!) > 1e-9
}

const pair = ([x, y]: Dot, wave = false) => `(${wave ? showPi(x) : show(x)}, ${show(y)})`.replace(/-/g, '−')

/** The same facts in words, for reading and for whoever cannot see the picture. */
function describe(marks: readonly Mark[], ko: boolean, wave: boolean): [string, string][] {
  const of = (kind: Mark['kind']) => marks.filter(mark => mark.kind === kind)
  const rows: [string, string][] = []
  const add = (name: string, found: readonly Mark[], write: (mark: Mark) => string) => found.length > 0 && rows.push([name, found.slice(0, 6).map(write).join(', ')])

  add(say(ko, '만나는 점', 'Crossings'), of('cross'), mark => pair(mark.at, wave))
  add(say(ko, '근 x =', 'Roots x ='), of('root'), mark => (wave ? showPi(mark.at[0]) : show(mark.at[0]).replace(/-/g, '−')))
  add(say(ko, '꼭짓점', 'Vertex'), of('vertex'), mark => pair(mark.at, wave))
  // Which way it opens is what a model gets wrong most easily; here it is worked out.
  const [top, another] = of('vertex')

  if (top?.opens && !another) {
    add(top.opens === 'up' ? say(ko, '아래로 볼록, 최솟값', 'Opens upward, minimum') : say(ko, '위로 볼록, 최댓값', 'Opens downward, maximum'), [top], mark => show(mark.at[1]).replace(/-/g, '−'))
  }

  add(say(ko, '극대', 'Maxima'), of('high'), mark => pair(mark.at, wave))
  add(say(ko, '극소', 'Minima'), of('low'), mark => pair(mark.at, wave))
  add(say(ko, 'y절편', 'y-intercept'), of('start'), mark => show(mark.at[1]).replace(/-/g, '−'))

  return rows
}

/** Multiples of π when the curve is a wave, round numbers otherwise. */
function ticks(from: number, to: number, count: number, wave: boolean): { at: number; name: string }[] {
  if (wave && to - from > Math.PI && to - from < 16 * Math.PI) {
    const step = to - from > 5 * Math.PI ? 2 : 1
    const first = Math.ceil(from / (Math.PI / 2) - 1e-9)
    const last = Math.floor(to / (Math.PI / 2) + 1e-9)

    return Array.from({ length: last - first + 1 }, (_value, index) => first + index)
      .filter(half => half % step === 0)
      .map(half => ({ at: (half * Math.PI) / 2, name: half === 0 ? '0' : half % 2 === 0 ? `${half / 2 === 1 ? '' : half / 2 === -1 ? '−' : String(half / 2).replace('-', '−')}π` : `${Math.abs(half) === 1 ? (half < 0 ? '−' : '') : String(half).replace('-', '−')}π/2` }))
  }

  return niceTicks(from, to, count).filter(tick => tick >= from && tick <= to).map(tick => ({ at: tick, name: show(tick).replace('-', '−') }))
}

const pathOf = (line: Line, x: (value: number) => number, y: (value: number) => number, closed = false) => `M${line.map(dot => `${x(dot[0]).toFixed(1)} ${y(dot[1]).toFixed(1)}`).join('L')}${closed ? 'Z' : ''}`

export default function Plane({ raw, type }: DrawProps) {
  const ko = useKo()
  const spec = useMemo(() => readPlane(raw, type, ko), [ko, raw, type])
  const sliders = useSliders(spec.params)
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())
  const [box, setBox] = useState<Box | null>(null)
  const [facts, setFacts] = useState<{ marks: Mark[]; rows: [string, string][] }>({ marks: [], rows: [] })

  const toggle = (index: number) =>
    setHidden(current => {
      const next = new Set(current)

      if (!next.delete(index)) {
        next.add(index)
      }

      return next.size === spec.curves.length ? current : next
    })

  const legend = spec.curves.length + Number(spec.derivative) > 1 && (
    <div className="chart-legend">
      {[...spec.curves.map(curve => curve.name), ...(spec.derivative ? [say(ko, 'y′ (도함수)', 'y′ (derivative)')] : [])].map((name, index) => (
        <button aria-pressed={!hidden.has(index)} className={cn(hidden.has(index) && 'chart-off')} disabled={index >= spec.curves.length} key={index} onClick={() => toggle(index)} type="button">
          <span className="chart-swatch" style={{ background: seriesColor(index) }} />
          {name}
        </button>
      ))}
    </div>
  )

  const explicit = spec.curves.filter(curve => curve.form === 'explicit')
  const moved = box !== null

  return (
    <DrawFrame
      controls={spec.params.length > 0 && <Sliders onChange={sliders.set} params={spec.params} values={sliders.values} />}
      legend={legend}
      note={spec.note}
      onReset={(sliders.onReset || moved) && (() => (setBox(null), sliders.onReset && sliders.onReset()))}
      summary={
        facts.rows.length > 0 && (
          <>
            {facts.rows.map(([name, value]) => (
              <span key={name}>
                {name} <b>{value}</b>
              </span>
            ))}
          </>
        )
      }
      table={
        explicit.length > 0
          ? () => {
              const [from, to] = box?.x ?? firstBox(spec, sliders.values, 2).x

              return {
                head: ['x', ...explicit.map(curve => curve.name)],
                rows: Array.from({ length: 21 }, (_value, index) => settle(from + ((to - from) * index) / 20, 10)).map(x => [String(Number(x.toPrecision(6))), ...explicit.map(curve => tidyNumber(curve.evaluate({ ...sliders.values, x })))])
              }
            }
          : undefined
      }
      title={spec.title || (spec.curves.length === 1 ? spec.curves[0]!.name : '')}
    >
      {width => <Picture box={box} hidden={hidden} ko={ko} onBox={setBox} onFacts={setFacts} spec={spec} values={sliders.values} width={width} />}
    </DrawFrame>
  )
}

const tidyNumber = (value: number) => (Number.isFinite(value) ? String(Number(value.toPrecision(8))) : '')

interface PictureProps {
  box: Box | null
  hidden: ReadonlySet<number>
  ko: boolean
  onBox: (box: Box | null) => void
  onFacts: (facts: { marks: Mark[]; rows: [string, string][] }) => void
  spec: PlaneSpec
  values: Values
  width: number
}

function Picture({ box: moved, hidden, ko, onBox, onFacts, spec, values, width }: PictureProps) {
  const height = Math.round(Math.min(HEIGHT, Math.max(260, width * 0.72)))
  const [at, setAt] = useState<Dot | null>(null)
  const drag = useRef<null | { box: Box; from: Dot }>(null)
  const ratio = (width - PAD * 2) / (height - PAD * 2)
  // Where the sliders began decides the window, so it holds still while they move.
  const first = useMemo(() => firstBox(spec, Object.fromEntries(spec.params.map(param => [param.name, param.value])), ratio), [ratio, spec])
  const box = moved ?? first
  const drawn = useMemo(() => drawCurves(spec, values, box), [box, spec, values])
  const shown = useMemo(() => drawn.filter((_entry, index) => !hidden.has(index)), [drawn, hidden])
  const every = useMemo(() => findMarks(spec, shown, values, box), [box, shown, spec, values])
  const marks = useMemo(() => every.filter(mark => !mark.twin), [every])
  // The derivative drawn along with a curve is not a second curve of the block.
  const [main = null, second = null] = useMemo(() => shown.filter(entry => entry.fn && spec.curves.includes(entry.curve)).map(entry => entry.fn), [shown, spec])

  const x = (value: number) => PAD + ((value - box.x[0]) / (box.x[1] - box.x[0])) * (width - PAD * 2)
  const y = (value: number) => height - PAD - ((value - box.y[0]) / (box.y[1] - box.y[0])) * (height - PAD * 2)
  const back = (px: number, py: number): Dot => [box.x[0] + ((px - PAD) / (width - PAD * 2)) * (box.x[1] - box.x[0]), box.y[0] + ((height - PAD - py) / (height - PAD * 2)) * (box.y[1] - box.y[0])]

  // The axes stay in view: at zero when zero is in the window, else along the edge.
  const axisX = Math.min(height - PAD, Math.max(PAD, y(0)))
  const axisY = Math.min(width - PAD, Math.max(PAD, x(0)))
  const wave = spec.curves.some(curve => curve.form === 'explicit' && TRIG.test(curve.source))
  const xTicks = ticks(box.x[0], box.x[1], width < 480 ? 5 : 9, wave)
  const yTicks = ticks(box.y[0], box.y[1], 6, false)

  const area = useArea(spec, values, main, second, ko)
  const tangent = useTangent(spec, values, main)
  const rows = useMemo(() => {
    const found = describe(every, ko, wave)

    if (area) {
      found.unshift([say(ko, second ? '두 곡선 사이 넓이' : '정적분 값', second ? 'Area between' : 'Integral'), area.problem || show(area.value).replace('-', '−')])

      if (area.blocks.length > 0) {
        found.splice(1, 0, [say(ko, `직사각형 ${area.blocks.length}개의 합`, `Sum of ${area.blocks.length} rectangles`), show(area.sum).replace('-', '−')])
      }
    }

    if (tangent) {
      found.unshift([say(ko, '접선의 기울기', 'Slope of the tangent'), tangent.slope === 'none' ? say(ko, '없음 (이 점에서는 접선을 그을 수 없어요)', 'none (there is no tangent at this point)') : tangent.slope === 'upright' ? say(ko, '없음 (접선이 세로로 서 있어요)', 'none (the tangent is upright)') : show(settle(tangent.slope, 100)).replace('-', '−')])
    }

    return found
  }, [area, every, ko, second, tangent, wave])

  // Handed up after drawing; the same facts twice are not a change.
  const told = useRef('')
  const facts = JSON.stringify(rows)

  if (told.current !== facts) {
    told.current = facts
    queueMicrotask(() => onFacts({ marks, rows }))
  }

  const zoom = (factor: number, centre: Dot = [(box.x[0] + box.x[1]) / 2, (box.y[0] + box.y[1]) / 2]) => {
    const scale = ([low, high]: [number, number], middle: number): [number, number] => [middle - (middle - low) * factor, middle + (high - middle) * factor]
    const next = { x: scale(box.x, centre[0]), y: scale(box.y, centre[1]) }

    if (next.x[1] - next.x[0] > 1e-4 && next.x[1] - next.x[0] < 1e5) {
      onBox(next)
    }
  }

  const place = (event: PointerEvent<SVGSVGElement>): Dot => {
    const area = event.currentTarget.getBoundingClientRect()
    const scale = area.width / width || 1

    return [(event.clientX - area.left) / scale, (event.clientY - area.top) / scale]
  }

  const keys = (event: KeyboardEvent) => {
    const step = (box.x[1] - box.x[0]) / 100
    const move = { ArrowLeft: -step, ArrowRight: step }[event.key]

    if (move) {
      event.preventDefault()
      const next = Math.min(box.x[1], Math.max(box.x[0], (at?.[0] ?? (box.x[0] + box.x[1]) / 2) + move))
      setAt([next, main?.(next) ?? at?.[1] ?? 0])
    } else if (event.key === '+' || event.key === '=') {
      zoom(0.8)
    } else if (event.key === '-') {
      zoom(1.25)
    } else if (event.key === 'Escape') {
      setAt(null)
    }
  }

  const readout = at ? shown.flatMap(entry => (entry.fn ? [{ color: entry.color, name: entry.curve.name, y: entry.fn(at[0]) }] : [])) : []
  const near = at && marks.map(mark => ({ gap: Math.hypot(x(mark.at[0]) - x(at[0]), y(mark.at[1]) - y(at[1])), mark })).sort((a, b) => a.gap - b.gap)[0]
  const caught = near && near.gap < 14 ? near.mark : null
  const labels = placeLabels(marks.length <= 9 ? marks : marks.filter(mark => mark.label), wave, x, y, width, height)
  // A tick gives way to a point's own label.
  const open = (px: number, py: number) => labels.every(label => Math.abs(label.y - py) > 13 || Math.abs((label.anchor === 'start' ? label.x + 24 : label.anchor === 'end' ? label.x - 24 : label.x) - px) > 34)
  const clipId = `plane-${width}-${height}`
  const regions = shown.filter(entry => entry.curve.form === 'region' && entry.field)
  const common = (regions.length > 1 ? region(regions.map(entry => entry.field!), { x: [back(-4, 0)[0], back(width + 4, 0)[0]], y: [back(0, height + 4)[1], back(0, -4)[1]] }) : [])

  return (
    <div className="chart-plot">
      <svg
        aria-label={[spec.title || spec.curves.map(curve => curve.name).join(', '), ...rows.map(row => row.join(' '))].join('. ')}
        height={height}
        onBlur={() => setAt(null)}
        onKeyDown={keys}
        onPointerDown={event => {
          event.currentTarget.setPointerCapture?.(event.pointerId)
          drag.current = { box, from: place(event) }
        }}
        onPointerLeave={() => setAt(null)}
        onPointerMove={event => {
          const now = place(event)

          if (!drag.current) {
            setAt(back(...now))

            return
          }

          const { box: began, from } = drag.current
          const [dx, dy] = [((from[0] - now[0]) / (width - PAD * 2)) * (began.x[1] - began.x[0]), ((now[1] - from[1]) / (height - PAD * 2)) * (began.y[1] - began.y[0])]

          if (Math.hypot(from[0] - now[0], from[1] - now[1]) > 3) {
            setAt(null)
            onBox({ x: [began.x[0] + dx, began.x[1] + dx], y: [began.y[0] + dy, began.y[1] + dy] })
          }
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onWheel={event => {
          // Plain scrolling belongs to the conversation.
          if (event.ctrlKey || event.metaKey) {
            const area = event.currentTarget.getBoundingClientRect()
            zoom(event.deltaY > 0 ? 1.12 : 0.89, back(event.clientX - area.left, event.clientY - area.top))
          }
        }}
        role="img"
        style={{ cursor: drag.current ? 'grabbing' : 'crosshair' }}
        tabIndex={0}
        viewBox={`0 0 ${width} ${height}`}
        width={width}
      >
        <defs>
          <clipPath id={clipId}>
            <rect height={height} rx={8} width={width} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          {xTicks.map(tick => (
            <line key={`x${tick.at}`} stroke={GRID} x1={x(tick.at)} x2={x(tick.at)} y1={0} y2={height} />
          ))}
          {yTicks.map(tick => (
            <line key={`y${tick.at}`} stroke={GRID} x1={0} x2={width} y1={y(tick.at)} y2={y(tick.at)} />
          ))}
          {regions.map((entry, index) => (
            <path d={entry.shapes.map(shape => pathOf(shape, x, y, true)).join('')} fill={entry.color} fillOpacity={regions.length > 1 ? 0.07 : 0.16} key={index} />
          ))}
          {common.length > 0 && <path d={common.map(shape => pathOf(shape, x, y, true)).join('')} fill="var(--chart-1)" fillOpacity={0.22} />}
          {area && <path d={area.path(x, y)} fill="var(--chart-1)" fillOpacity={area.blocks.length > 0 ? 0.08 : 0.2} />}
          {area?.blocks.map((block, index) => (
            <rect
              fill="var(--chart-1)"
              fillOpacity={0.22}
              height={Math.max(0.5, Math.abs(y(block.y) - y(0)))}
              key={index}
              stroke="var(--chart-1)"
              strokeOpacity={0.6}
              width={Math.abs(x(block.to) - x(block.from))}
              x={Math.min(x(block.from), x(block.to))}
              y={Math.min(y(block.y), y(0))}
            />
          ))}
          <line stroke={MUTED} strokeWidth={1.25} x1={0} x2={width} y1={axisX} y2={axisX} />
          <line stroke={MUTED} strokeWidth={1.25} x1={axisY} x2={axisY} y1={0} y2={height} />
          {shown.map((entry, index) => (
            <g key={index}>
              {entry.poles.map(pole => (
                <line key={pole} stroke={MUTED} strokeDasharray="4 5" x1={x(pole)} x2={x(pole)} y1={0} y2={height} />
              ))}
              <path d={entry.lines.map(line => pathOf(line, x, y)).join('')} fill="none" stroke={entry.color} strokeDasharray={entry.dashed ? '7 5' : undefined} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.25} />
            </g>
          ))}
          {spec.segments.map((line, index) => {
            const [a, b] = [line.from, line.to].map(end => [x(end[0](values)), y(end[1](values))] as const) as [Dot, Dot]

            return (
              <g key={index}>
                <line stroke={INK} strokeWidth={1.75} x1={a[0]} x2={b[0]} y1={a[1]} y2={b[1]} />
                {line.label && (
                  <Halo x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2 - 7}>
                    {line.label}
                  </Halo>
                )}
              </g>
            )
          })}
          {tangent && (
            <>
              {tangent.slope === 'upright' && <line stroke="var(--chart-2)" strokeWidth={2} x1={x(tangent.at[0])} x2={x(tangent.at[0])} y1={0} y2={height} />}
              {typeof tangent.slope === 'number' && (
                <line stroke="var(--chart-2)" strokeWidth={2} x1={x(box.x[0])} x2={x(box.x[1])} y1={y(tangent.at[1] + tangent.slope * (box.x[0] - tangent.at[0]))} y2={y(tangent.at[1] + tangent.slope * (box.x[1] - tangent.at[0]))} />
              )}
              <circle cx={x(tangent.at[0])} cy={y(tangent.at[1])} fill="var(--chart-2)" r={5.5} stroke="var(--chart-surface)" strokeWidth={2} />
            </>
          )}
          {xTicks.map(tick =>
            Math.abs(x(tick.at) - axisY) > 12 && x(tick.at) > 14 && x(tick.at) < width - 26 && open(x(tick.at), axisX > height - 26 ? axisX - 7 : axisX + 15) ? (
              <Halo key={`l${tick.at}`} x={x(tick.at)} y={axisX > height - 26 ? axisX - 7 : axisX + 15}>
                {tick.name}
              </Halo>
            ) : null
          )}
          {yTicks.map(tick =>
            Math.abs(y(tick.at) - axisX) > 10 && y(tick.at) > 26 && y(tick.at) < height - 10 && open(axisY < 40 ? axisY + 16 : axisY - 16, y(tick.at) + 4) ? (
              <Halo anchor={axisY < 40 ? 'start' : 'end'} key={`m${tick.at}`} x={axisY < 40 ? axisY + 7 : axisY - 7} y={y(tick.at) + 4}>
                {tick.name}
              </Halo>
            ) : null
          )}
          <Halo anchor="end" x={width - 6} y={axisX - 7}>
            {spec.xLabel || 'x'}
          </Halo>
          <Halo anchor="start" x={Math.min(width - 16, axisY + 7)} y={13}>
            {spec.yLabel || 'y'}
          </Halo>
          {marks.map((mark, index) => (
            <circle cx={x(mark.at[0])} cy={y(mark.at[1])} fill={mark.kind === 'given' ? 'var(--chart-2)' : INK} key={index} r={caught === mark ? 6 : 4} stroke="var(--chart-surface)" strokeWidth={2} />
          ))}
          {labels.map((label, index) => (
            <Halo anchor={label.anchor} ink key={index} x={label.x} y={label.y}>
              {label.text}
            </Halo>
          ))}
          {at && !caught && readout.length > 0 && <line stroke={MUTED} strokeDasharray="3 3" x1={x(at[0])} x2={x(at[0])} y1={0} y2={height} />}
          {!caught &&
            readout.map((row, index) => (Number.isFinite(row.y) ? <circle cx={x(at![0])} cy={y(row.y)} fill={row.color} key={index} r={4.5} stroke="var(--chart-surface)" strokeWidth={2} /> : null))}
        </g>
      </svg>
      {at && (caught || readout.length > 0) && (
        <Tooltip caught={caught} ko={ko} readout={readout} wave={wave} width={width} x={x(caught?.at[0] ?? at[0])} xValue={at[0]} y={caught ? y(caught.at[1]) : Math.max(8, Math.min(height - 8, ...readout.filter(row => Number.isFinite(row.y)).map(row => y(row.y))))} />
      )}
      <div className="chart-zoom draw-zoom">
        <button aria-label={say(ko, '확대', 'Zoom in')} onClick={() => zoom(0.7)} type="button">
          +
        </button>
        <button aria-label={say(ko, '축소', 'Zoom out')} onClick={() => zoom(1 / 0.7)} type="button">
          −
        </button>
      </div>
    </div>
  )
}

/** Text over lines, with the surface showing through around it. */
function Halo({ anchor = 'middle', children, ink = false, x, y }: { anchor?: 'end' | 'middle' | 'start'; children: string; ink?: boolean; x: number; y: number }) {
  return ink ? (
    <text fill={INK} fontSize={12} fontWeight={600} paintOrder="stroke" stroke="var(--chart-surface)" strokeLinejoin="round" strokeWidth={4} textAnchor={anchor} x={x} y={y}>
      {children}
    </text>
  ) : (
    <g paintOrder="stroke" stroke="var(--chart-surface)" strokeLinejoin="round" strokeWidth={3}>
      <Label anchor={anchor} x={x} y={y}>
        {children}
      </Label>
    </g>
  )
}

interface Placed {
  anchor: 'end' | 'middle' | 'start'
  text: string
  x: number
  y: number
}

/** Coordinates beside their points, in the first of eight places that is free. */
function placeLabels(marks: readonly Mark[], wave: boolean, x: (value: number) => number, y: (value: number) => number, width: number, height: number): Placed[] {
  const taken: [number, number, number, number][] = marks.map(mark => [x(mark.at[0]) - 6, y(mark.at[1]) - 6, x(mark.at[0]) + 6, y(mark.at[1]) + 6])
  const placed: Placed[] = []

  for (const mark of marks) {
    const written = clip(mark.label ? (mark.kind === 'given' ? `${mark.label} ${pair(mark.at, wave)}` : mark.label) : pair(mark.at, wave), 200)
    const wide = textWidth(written) * (12 / FONT) + 4
    const [px, py] = [x(mark.at[0]), y(mark.at[1])]

    const spots: Placed[] = [
      { anchor: 'start', text: written, x: px + 9, y: py - 8 },
      { anchor: 'end', text: written, x: px - 9, y: py - 8 },
      { anchor: 'start', text: written, x: px + 9, y: py + 18 },
      { anchor: 'end', text: written, x: px - 9, y: py + 18 },
      { anchor: 'middle', text: written, x: px, y: py - 13 },
      { anchor: 'middle', text: written, x: px, y: py + 24 },
      { anchor: 'start', text: written, x: px + 11, y: py + 4 },
      { anchor: 'end', text: written, x: px - 11, y: py + 4 }
    ]

    const cover = (spot: Placed): [number, number, number, number] => {
      const left = spot.anchor === 'start' ? spot.x : spot.anchor === 'end' ? spot.x - wide : spot.x - wide / 2

      return [left, spot.y - 12, left + wide, spot.y + 3]
    }

    const free = spots.find(spot => {
      const [l, t, r, b] = cover(spot)

      return l > 2 && r < width - 2 && t > 2 && b < height - 2 && taken.every(([l2, t2, r2, b2], index) => marks[index] === mark || r < l2 || l > r2 || b < t2 || t > b2)
    })

    if (free) {
      taken.push(cover(free))
      placed.push(free)
    }
  }

  return placed
}

const KIND: Record<Mark['kind'], [string, string]> = {
  cross: ['만나는 점', 'Crossing'],
  given: ['점', 'Point'],
  high: ['극대', 'Maximum'],
  low: ['극소', 'Minimum'],
  root: ['근', 'Root'],
  start: ['y절편', 'y-intercept'],
  vertex: ['꼭짓점', 'Vertex']
}

function Tooltip({ caught, ko, readout, wave, width, x, xValue, y }: { caught: Mark | null; ko: boolean; readout: { color: string; name: string; y: number }[]; wave: boolean; width: number; x: number; xValue: number; y: number }) {
  return (
    <div aria-live="polite" className="chart-tip" style={{ left: Math.min(Math.max(x, 80), width - 80), top: y, transform: `translate(-50%, ${y < 90 ? '14px' : 'calc(-100% - 12px)'})` }}>
      {caught ? (
        <>
          <div className="chart-tip-title">{caught.label || say(ko, ...KIND[caught.kind])}</div>
          <b>{pair(caught.at, wave)}</b>
        </>
      ) : (
        <>
          <div className="chart-tip-title">x = {show(xValue).replace('-', '−')}</div>
          {readout.map((row, index) => (
            <div className="chart-tip-row" key={index}>
              <span className="chart-swatch" style={{ background: row.color }} />
              <span className="chart-tip-name">{row.name}</span>
              <span className="chart-tip-value">{show(row.y).replace('-', '−')}</span>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

/** The shaded area, its value, and the rectangles that approach it. */
function useArea(spec: PlaneSpec, values: Values, one: Fn | null, two: Fn | null, ko: boolean) {
  return useMemo(() => {
    if (!spec.area || !one) {
      return null
    }

    const [a, b] = spec.area.map(end => end(values)) as [number, number]
    const floor: Fn = two ?? (() => 0)
    const count = Math.round(spec.riemann?.(values) ?? 0)
    const step = (b - a) / Math.max(1, count)
    const blocks = Array.from({ length: Math.min(100, count) }, (_value, index) => ({ from: a + step * index, to: a + step * (index + 1), y: one(a + step * (index + 0.5)) })).filter(block => Number.isFinite(block.y))
    const height: Fn = two ? x => Math.abs(one(x) - two(x)) : one
    const value = settle(integral(height, a, b), 1e2)
    const defined = Number.isFinite(value)
    const [pole] = defined ? [] : polesWithin(height, a, b)

    return {
      blocks: two || !defined ? [] : blocks,
      path: (x: (value: number) => number, y: (value: number) => number) => {
        const xs = Array.from({ length: 121 }, (_value, index) => a + ((b - a) * index) / 120)
        const top = xs.map((at): Dot => [at, one(at)]).filter(dot => Number.isFinite(dot[1]))
        const bottom = xs.map((at): Dot => [at, floor(at)]).filter(dot => Number.isFinite(dot[1]))

        return defined && top.length > 1 && bottom.length > 1 ? pathOf([...top, ...bottom.reverse()], x, y, true) : ''
      },
      /** Why there is no value, in words. */
      problem: defined
        ? ''
        : pole === undefined
          ? say(ko, '정해지지 않아요 (이 구간 전체에서 정의된 곡선이 아니에요)', 'not defined (the curve is not defined all the way)')
          : say(ko, `정해지지 않아요 (x = ${showPi(pole)}에서 곡선이 끝없이 커지거나 작아져요)`, `not defined (the curve runs off to infinity at x = ${showPi(pole)})`),
      sum: blocks.reduce((total, block) => total + block.y * step, 0),
      value
    }
  }, [ko, one, spec, two, values])
}

function useTangent(spec: PlaneSpec, values: Values, f: Fn | null) {
  return useMemo(() => {
    if (!spec.tangent || !f) {
      return null
    }

    const x = spec.tangent(values)
    const y = f(x)

    return Number.isFinite(y) ? { at: [x, y] as Dot, slope: slopeAt(f, x) } : null
  }, [f, spec, values])
}

