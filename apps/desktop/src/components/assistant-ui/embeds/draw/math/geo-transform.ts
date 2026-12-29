import { isRaw, list, number, type Param, pick, type Raw, reading, readParams, roundStep, text } from '../fields'

import { degreesFrom, degreesToRadians, saysDegrees } from './geo-angles'
import { near, type Pt, regular, toRadians } from './geo-maths'

/** Rows of a 2 by 2 matrix: [[a, b], [c, d]]. */
export type Matrix = readonly [number, number, number, number]

export interface TransformPlan {
  build: (values: Readonly<Record<string, number>>) => Matrix
  note: string
  params: Param[]
  /** What is moved: the corners of a figure; the unit square when the block gives none. */
  shape: Pt[] | null
  title: string
  /** A single point or vector to follow. */
  vector: null | Pt
}

export const IDENTITY: Matrix = [1, 0, 0, 1]
const HELP = 'Write {"type":"transform","matrix":[[1,1],[0,1]]}'
export const ENTRIES = ['a', 'b', 'c', 'd'] as const

export const apply = ([a, b, c, d]: Matrix, [x, y]: Pt): Pt => [a * x + b * y, c * x + d * y]
export const determinant = ([a, b, c, d]: Matrix) => a * d - b * c

/** On the way from standing still to the whole matrix. */
export const between = (to: Matrix, part: number): Matrix => to.map((entry, index) => IDENTITY[index]! + (entry - IDENTITY[index]!) * part) as unknown as Matrix

export interface Eigen {
  /** Their directions, where they are real. */
  directions: Pt[]
  imaginary: number
  values: [number, number]
}

export function eigen([a, b, c, d]: Matrix): Eigen {
  const half = (a + d) / 2
  const inside = ((a - d) / 2) ** 2 + b * c
  const scale = Math.max(1e-12, Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d))

  if (inside < -1e-12 * scale * scale) {
    return { directions: [], imaginary: Math.sqrt(-inside), values: [half, half] }
  }

  const off = Math.sqrt(Math.max(0, inside))
  const values: [number, number] = [half + off, half - off]
  const same = near(values[0], values[1], 1e-9)

  // Every direction is kept by a plain scaling; none stands out.
  if (Math.abs(b) + Math.abs(c) < 1e-12 * scale && same) {
    return { directions: [], imaginary: 0, values }
  }

  const direction = (value: number): Pt => {
    const [one, two]: [Pt, Pt] = [
      [b, value - a],
      [value - d, c]
    ]
    const long = Math.hypot(...one) >= Math.hypot(...two) ? one : two
    const size = Math.hypot(...long) || 1
    const sign = long[0] < 0 || (long[0] === 0 && long[1] < 0) ? -1 : 1

    return [(long[0] / size) * sign + 0, (long[1] / size) * sign + 0]
  }

  return { directions: (same ? [values[0]] : values).map(direction), imaginary: 0, values }
}

const exact = (value: number) => (Math.abs(value - Math.round(value)) < 1e-12 ? Math.round(value) + 0 : value)
const turned = (degrees: number): Matrix => [Math.cos(toRadians(degrees)), -Math.sin(toRadians(degrees)), Math.sin(toRadians(degrees)), Math.cos(toRadians(degrees))].map(exact) as unknown as Matrix

/** "rotate": 90, "scale": 2, "shear": 1, "reflect": "x" and the like. */
function named(raw: Raw): Matrix | null {
  const word = [raw.name, raw.kind, raw.shape, raw.operation, raw.transform, raw.matrix].map(text).join(' ').toLowerCase()
  const radians = number(raw.radians)
  const turn = degreesFrom(pick(raw, 'rotate', 'rotation', 'angle', 'degrees')) ?? (radians === null ? null : (radians * 180) / Math.PI) ?? (/rotat|회전/.test(word) ? (degreesFrom(raw.value) ?? 90) : null)

  if (turn !== null) {
    return turned(turn)
  }

  const scale = pick(raw, 'scale', 'scaling', 'factor') ?? (/scal|확대|축소/.test(word) ? (raw.value ?? 2) : undefined)

  if (scale !== undefined) {
    const [x, y] = list(scale).map(number)

    return typeof x === 'number' ? [x, 0, 0, y ?? x] : null
  }

  const shear = number(raw.shear) ?? (/shear|skew|층밀림|전단/.test(word) ? (number(raw.value) ?? 1) : null)

  if (shear !== null) {
    return [1, shear, 0, 1]
  }

  const mirror = text(pick(raw, 'reflect', 'reflection', 'mirror')) || (/reflect|mirror|대칭|반사/.test(word) ? text(raw.axis) || word : '')

  return mirror ? mirrored(mirror.replace(/[−–]/g, '-')) : null
}

/** Over an axis, the origin, or any line through it: "y=x", "y=-x", "y=2x". */
function mirrored(over: string): Matrix {
  const line = /([xy])\s*=\s*(.*)$/.exec(over)
  const sloped = line && new RegExp(`^([-+]?)\\s*([\\d./]*)\\s*\\*?\\s*${line[1] === 'y' ? 'x' : 'y'}(?![\\w(]|\\s*[-+*/^])`).exec(line[2]!)

  if (sloped) {
    const slope = (sloped[2] ? (number(sloped[2]) ?? NaN) : 1) * (sloped[1] === '-' ? -1 : 1)
    // The direction of the line; x = 2y runs the other way round.
    const [x, y] = line[1] === 'y' ? [1, slope] : [slope, 1]
    const long = x * x + y * y

    return [(x * x - y * y) / long + 0, (2 * x * y) / long + 0, (2 * x * y) / long + 0, (y * y - x * x) / long + 0]
  }

  if (line && !/^0(?![.\d])/.test(line[2]!)) {
    throw new Error(`"${over.slice(0, 40)}" is not a line through the origin, so no 2 by 2 matrix reflects over it. Write "reflect":"x", "y", "origin", "y=x" or "y=-x"`)
  }

  if (line) {
    return line[1] === 'y' ? [1, 0, 0, -1] : [-1, 0, 0, 1]
  }

  return /diagonal/.test(over) ? [0, 1, 1, 0] : /origin|원점/.test(over) ? [-1, 0, 0, -1] : /y/.test(over) ? [-1, 0, 0, 1] : [1, 0, 0, -1]
}

/** The angle of a plain turn, or null for every other matrix. */
export const turnOf = ([a, b, c, d]: Matrix): null | number =>
  Math.abs(a - d) < 1e-9 && Math.abs(b + c) < 1e-9 && Math.abs(a * d - b * c - 1) < 1e-9 && Math.abs(a - 1) > 1e-12 ? (Math.atan2(c, a) * 180) / Math.PI : null

/** Four entries, row by row, from any of the usual ways to write them. */
function entriesOf(value: unknown): unknown[] | null {
  if (isRaw(value)) {
    const found = ENTRIES.map(name => value[name])

    return found.every(entry => entry !== undefined) ? found : null
  }

  const rows = typeof value === 'string' ? value.replace(/[[\]()]+/g, ' ; ').split(/[;\n|]/).map(row => row.trim().split(/[\s,]+/).filter(Boolean)).filter(row => row.length > 0) : list(value).map(row => (Array.isArray(row) ? row : typeof row === 'string' && /[\s,]/.test(row.trim()) ? row.trim().split(/[\s,]+/) : [row]))
  const flat = rows.flat()

  if (flat.length !== 4) {
    if (flat.length > 4) {
      throw new Error(`Only a 2 by 2 matrix can be drawn on the plane; this one has ${flat.length} entries. ${HELP}`)
    }

    return null
  }

  return flat
}

export function readTransform(raw: Raw, ko = true): TransformPlan {
  const given = entriesOf(pick(raw, 'matrix', 'm', 'data', 'values', 'rows')) ?? entriesOf(raw)
  const own = readParams(raw.params, [])
  const names = own.map(param => param.name)
  const known = given ? null : named(raw)

  if (!given && !known) {
    throw new Error(`The matrix needs two rows of two numbers. ${HELP}`)
  }

  // A slider up to 90 under sin and cos counts degrees.
  const angles = own.filter(param => !/rad/i.test(`${param.label} ${param.unit}`) && (saysDegrees(`${param.label} ${param.unit}`) || param.max >= 45)).map(param => param.name)
  const entry = (value: unknown) => (typeof value === 'string' ? degreesToRadians(value, angles) : value)
  const read = given ? given.map(value => reading(entry(Array.isArray(value) ? value[0] : value), names)) : known!.map(entry => () => entry)

  const turning = angles.filter(name => given?.some(value => typeof value === 'string' && degreesToRadians(value, [name]) !== degreesToRadians(value, [])))

  if (read.some(entry => entry === null)) {
    throw new Error(`An entry of the matrix is not a number. ${HELP}`)
  }

  const at = (values: Readonly<Record<string, number>>) => read.map(entry => entry!(values)) as unknown as Matrix
  const first = at(Object.fromEntries(own.map(param => [param.name, param.value])))

  if (first.some(entry => !Number.isFinite(entry) || Math.abs(entry) > 1e6)) {
    throw new Error(`An entry of the matrix is not a usable number. ${HELP}`)
  }

  const most = Math.max(3, Math.ceil(Math.max(...first.map(Math.abs)) * 1.5))
  const places: [string, string][] = [
    ['1행 1열 a', 'row 1, col 1: a'],
    ['1행 2열 b', 'row 1, col 2: b'],
    ['2행 1열 c', 'row 2, col 1: c'],
    ['2행 2열 d', 'row 2, col 2: d']
  ]
  const entries = ENTRIES.map((name, index): Param => ({ label: places[index]![ko ? 0 : 1], max: most, min: -most, name, step: Math.max(0.05, roundStep(most / 50)), unit: '', value: first[index]! }))
  const corners = list(pick(raw, 'points', 'shape', 'polygon', 'figure')).map(corner => (Array.isArray(corner) ? corner.map(number) : [])).filter((corner): corner is [number, number] => corner.length === 2 && corner.every(value => value !== null))
  const follow = pick(raw, 'vector', 'point', 'v')
  const vector = isRaw(follow) ? [number(follow.x), number(follow.y)] : list(follow).map(number)
  const word = text(pick(raw, 'shape', 'figure')).toLowerCase()

  return {
    // Sliders of the block's own keep the matrix a formula of them; otherwise each entry gets one.
    build: own.length > 0 ? at : values => ENTRIES.map((name, index) => values[name] ?? first[index]!) as unknown as Matrix,
    note: text(raw.note),
    params: own.length > 0 ? own.map(param => (turning.includes(param.name) && !saysDegrees(`${param.label} ${param.unit}`) ? { ...param, unit: '°' } : param)) : entries,
    shape: corners.length >= 3 ? corners.slice(0, 40) : /triangle|삼각/.test(word) ? regular(3, 1.6).map(([x, y]): Pt => [x + 1, y + 0.6]) : null,
    title: text(raw.title),
    vector: vector.length === 2 && vector.every(value => typeof value === 'number') ? (vector as [number, number]) : null
  }
}
