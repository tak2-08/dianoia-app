import { isRaw, list, type Param, pick, type Raw, reading, text } from '../fields'

import { readDims } from './geo-dims'
import { about, equals, isExact, near, show, showAngle, toDegrees, toRadians } from './geo-maths'

export interface Vector {
  /** Where it starts; the origin unless the block says otherwise. */
  from: number[]
  name: string
  /** Its components, not its end. */
  way: number[]
}

export type With = 'cross' | 'difference' | 'projection' | 'sum'

export interface VectorPlan {
  build: (values: Readonly<Record<string, number>>) => Vector[]
  /** Three components each: drawn in space. */
  deep: boolean
  note: string
  params: Param[]
  title: string
  with: With[]
}

const HELP = 'Write {"type":"vectors","vectors":[[3,1],[1,2]],"labels":["a","b"],"sum":true}'
const MAX = 6

type Build = (values: Readonly<Record<string, number>>) => number[]

/** Two or three components, from a list, "(3, 1)", {x, y} or a length and an angle. */
function readWay(value: unknown, names: readonly string[]): Build | null {
  if (isRaw(value) && value.x === undefined) {
    const long = reading(pick(value, 'length', 'magnitude', 'r', 'size'), names)
    const turn = reading(pick(value, 'angle', 'direction', 'theta', 'degrees'), names)

    if (long && turn) {
      return values => [long(values) * Math.cos(toRadians(turn(values))), long(values) * Math.sin(toRadians(turn(values)))].map(part => Number(part.toFixed(10)))
    }

    return readWay(pick(value, 'components', 'vector', 'value', 'data', 'coords', 'coordinates', 'direction', 'v'), names)
  }

  const parts = isRaw(value) ? [value.x, value.y, ...(value.z === undefined ? [] : [value.z])] : list(typeof value === 'string' ? value.replace(/^[^([]*(?=[([])/, '').replace(/[()[\]<>]/g, '') : value)

  if (parts.length < 2 || parts.length > 3) {
    return null
  }

  const read = parts.map(part => (Array.isArray(part) ? null : reading(part, names)))

  return read.every(part => part !== null) ? values => read.map(part => part!(values)) : null
}

const minus = (a: readonly number[], b: readonly number[]) => a.map((part, index) => part - (b[index] ?? 0))
export const plus = (a: readonly number[], b: readonly number[]) => a.map((part, index) => part + (b[index] ?? 0))
export const dotOf = (a: readonly number[], b: readonly number[]) => a.reduce((sum, part, index) => sum + part * (b[index] ?? 0), 0)
export const lengthOf = (a: readonly number[]) => Math.hypot(...a)
export const crossOf = ([a, b, c]: readonly number[], [x, y, z]: readonly number[]) => [b! * z! - c! * y!, c! * x! - a! * z!, a! * y! - b! * x!]
export const sumOf = (vectors: readonly Vector[]) => vectors.reduce<number[]>((sum, { way }) => plus(way, sum), [0, 0, 0].slice(0, vectors[0]?.way.length ?? 2))
/** Where the arrows end when each is set at the tip of the one before. */
export const chainOf = (vectors: readonly Vector[]) => vectors.map((_vector, index) => sumOf(vectors.slice(0, index + 1)))
export const differenceOf = (vectors: readonly Vector[]) => minus(vectors[0]!.way, vectors[1]!.way)
/** The shadow of the first on the line of the second. */
export const projectionOf = ([one, two]: readonly Vector[]) => two!.way.map(part => (part * dotOf(one!.way, two!.way)) / (dotOf(two!.way, two!.way) || 1))

/** The angle between two arrows in degrees; null when one of them has no length. */
export function angleBetween(a: readonly number[], b: readonly number[]): null | number {
  const long = lengthOf(a) * lengthOf(b)

  if (!(long > 0)) {
    return null
  }

  // Steadier than the arc cosine near 0° and 180°.
  const across = a.length === 3 ? lengthOf(crossOf(a, b)) : Math.abs(a[0]! * b[1]! - a[1]! * b[0]!)

  return toDegrees(Math.atan2(across, dotOf(a, b)))
}

export function readVectors(raw: Raw): VectorPlan {
  const dims = readDims(raw)
  const params = dims.params()
  const names = params.map(param => param.name)
  const given = pick(raw, 'vectors', 'vector', 'items', 'data', 'arrows', 'series')
  const loose = Object.entries(raw).filter(([key, value]) => key.length <= 2 && !['x', 'y', 'z'].includes(key) && readWay(value, names))
  const flat = Array.isArray(given) && !given.some(entry => Array.isArray(entry) || isRaw(entry) || (typeof entry === 'string' && /[([,]/.test(entry)))
  const entries: [string, unknown][] =
    given === undefined
      ? loose.length > 0
        ? loose
        : raw.x !== undefined && raw.y !== undefined
          ? [['', raw]]
          : []
      : flat || typeof given === 'string'
        ? [['', given]]
        : isRaw(given)
          ? given.x !== undefined || given.length !== undefined
            ? [['', given]]
            : Object.entries(given)
          : list(given).map(entry => [isRaw(entry) ? text(pick(entry, 'name', 'label')) : typeof entry === 'string' ? (/^\s*(\w+)\s*[=:(]/.exec(entry)?.[1] ?? '') : '', entry])
  const labels = list(pick(raw, 'labels', 'names')).map(text)

  const read = entries.slice(0, MAX).flatMap(([name, entry], index) => {
    const start = isRaw(entry) ? readWay(pick(entry, 'from', 'start', 'origin', 'tail'), names) : null
    const end = isRaw(entry) ? readWay(pick(entry, 'to', 'end', 'tip', 'head'), names) : null
    const way = end ?? readWay(entry, names)

    return way ? [{ end: Boolean(end), name: labels[index] || name || String.fromCharCode(97 + index), start, way }] : []
  })

  if (read.length === 0) {
    throw new Error(`No vector could be read. ${HELP}`)
  }

  const first = Object.fromEntries(params.map(param => [param.name, param.value]))
  const deep = read.some(({ way }) => way(first).length === 3)
  const full = (parts: number[]) => (deep && parts.length === 2 ? [...parts, 0] : parts)

  const build = (values: Readonly<Record<string, number>>) =>
    read.map(({ end, name, start, way }): Vector => {
      const from = full(start ? start(values) : deep ? [0, 0, 0] : [0, 0])
      const parts = full(way(values))

      return { from, name, way: end ? minus(parts, from) : parts }
    })

  if (build(first).some(({ from, way }) => [...from, ...way].some(part => !Number.isFinite(part) || Math.abs(part) > 1e12))) {
    throw new Error(`A vector has a component that is not a number. ${HELP}`)
  }

  const words = [...list(pick(raw, 'show', 'with', 'operation', 'op')).map(text), ...Object.keys(raw).filter(key => raw[key] === true || text(raw[key]) === 'true')].join(' ').toLowerCase()
  const wanted: [With, RegExp][] = [
    ['sum', /sum|add|result|합|덧셈|\+/],
    ['difference', /diff|sub|차|뺄셈/],
    ['projection', /proj|정사영/],
    ['cross', /cross|외적/]
  ]

  return { build, deep, note: text(raw.note), params, title: text(raw.title), with: read.length < 2 ? [] : wanted.filter(([, test]) => test.test(words)).map(([one]) => one) }
}

export const asTuple = (parts: readonly number[]) => `(${parts.map(part => show(part)).join(', ')})`

/** √10 ≈ 3.162 where the square is a whole number; else the figure alone. */
export function lengthText(way: readonly number[]): string {
  const square = dotOf(way, way)
  const long = Math.sqrt(square)

  return !isExact(long) && Math.abs(square - Math.round(square)) < 1e-9 && square < 1e6 ? `√${Math.round(square)} ≈ ${show(long)}` : about(long)
}

export interface VectorFact {
  main?: boolean
  name: string
  value: string
}

export function vectorFacts(vectors: readonly Vector[], on: ReadonlySet<With>, ko: boolean): VectorFact[] {
  const word = (korean: string, english: string) => (ko ? korean : english)
  const [one, two] = vectors
  const facts: VectorFact[] = vectors.map(({ name, way }) => ({ main: true, name: `|${name}|`, value: lengthText(way) }))

  if (one && two) {
    const angle = angleBetween(one.way, two.way)
    const product = dotOf(one.way, two.way)
    const relation = angle === null ? '' : near(angle, 90) ? word(' (수직)', ' (at right angles)') : angle < 1e-6 ? word(' (같은 방향)', ' (same direction)') : near(angle, 180) ? word(' (반대 방향)', ' (opposite)') : ''
    facts.push(
      { main: true, name: `${one.name} · ${two.name}`, value: `${one.way.map((part, index) => `${show(part)}×${signed(two.way[index]!)}`).join(' + ')} ${equals(product)}` },
      { main: true, name: word(`${one.name}, ${two.name}의 사잇각`, `Angle between ${one.name} and ${two.name}`), value: angle === null ? word('길이가 0이라 없음', 'none: one has no length') : `${showAngle(angle)}${relation}` }
    )

    const derived: [With, string, () => number[]][] = [
      ['sum', vectors.map(vector => vector.name).join(' + '), () => sumOf(vectors)],
      ['difference', `${one.name} − ${two.name}`, () => differenceOf(vectors)],
      ['projection', word(`${one.name}의 ${two.name} 방향 정사영`, `${one.name} projected on ${two.name}`), () => projectionOf(vectors)],
      ['cross', `${one.name} × ${two.name}`, () => crossOf(one.way, two.way)]
    ]

    for (const [kind, name, make] of derived) {
      if (on.has(kind) && (kind !== 'cross' || one.way.length === 3)) {
        const way = make()
        facts.push({ main: true, name, value: `${asTuple(way)}, ${word('길이', 'length')} ${lengthText(way)}` })
      }
    }
  }

  return [...vectors.map(({ name, way }) => ({ name, value: asTuple(way) })), ...facts]
}

const signed = (value: number) => (value < 0 ? `(${show(value)})` : show(value))

