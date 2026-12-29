import { isRaw, list, number, type Param, pick, type Raw, text } from '../fields'

import { type Dim, Impossible, readDims, readUnit } from './geo-dims'
import { areaOf, cubed, equals, equalsPi, type Pt, show, squared, sub } from './geo-maths'
import type { Turn } from './geo-parts'
import { fromSides } from './geo-read'
import { legOf, type Slant, type Solved, solveTall } from './geo-solve'
import { camera, cross3, dot3, hull, sub3, type Vec } from './geo-space'

export type Shape = 'cone' | 'cube' | 'cuboid' | 'cylinder' | 'frustum' | 'prism' | 'pyramid' | 'sphere'

/** The measures of a solid. `n` counts the sides of a base, `top` is the upper radius of a cut cone. A prism with b and c stands on a triangle with the sides a, b, c. */
export interface Sizes {
  a: number
  b: number
  c: number
  h: number
  n: number
  r: number
  top: number
}

type Values = Readonly<Record<string, number>>

export interface SolidPlan {
  build: (values: Values) => Sizes
  note: string
  params: Param[]
  shape: Shape
  solved: null | Solved
  title: string
  unit: string
}

const SHAPES: Record<string, Shape> = {
  각기둥: 'prism',
  각뿔: 'pyramid',
  공: 'sphere',
  구: 'sphere',
  박스: 'cuboid',
  사각기둥: 'cuboid',
  사각뿔: 'pyramid',
  삼각기둥: 'prism',
  삼각뿔: 'pyramid',
  오각기둥: 'prism',
  원기둥: 'cylinder',
  원뿔: 'cone',
  원뿔대: 'frustum',
  육각기둥: 'prism',
  육각뿔: 'pyramid',
  정사면체: 'pyramid',
  정육면체: 'cube',
  직육면체: 'cuboid',
  ball: 'sphere',
  box: 'cuboid',
  box3d: 'cuboid',
  cone: 'cone',
  cube: 'cube',
  cuboid: 'cuboid',
  cylinder: 'cylinder',
  frustum: 'frustum',
  hexagonalprism: 'prism',
  hexagonalpyramid: 'pyramid',
  pentagonalprism: 'prism',
  pentagonalpyramid: 'pyramid',
  prism: 'prism',
  pyramid: 'pyramid',
  rectangularprism: 'cuboid',
  sphere: 'sphere',
  squarepyramid: 'pyramid',
  tetrahedron: 'pyramid',
  triangularprism: 'prism',
  triangularpyramid: 'pyramid',
  truncatedcone: 'frustum',
  tube: 'cylinder'
}

const COUNTED: [RegExp, number][] = [
  [/tri|tetra|삼각|사면체/, 3],
  [/square|사각/, 4],
  [/penta|오각/, 5],
  [/hexa|육각/, 6]
]

const plainName = (value: unknown) => text(value).toLowerCase().replace(/[\s_-]+/g, '')

const HEIGHT = ['height', 'h', 'length', '높이']
const RADIUS = ['radius', 'r', 'r1', 'baseradius', '반지름']
const DIAMETER = ['diameter', 'd', '지름']
const SIDE = ['a', 'side', 'edge', 'base', 'size', 'width', 'length', 'sidelength']
const SLANT = ['slant', 'slantheight', 'l', 'apothem', '모선', '모선의 길이', '옆면의 높이']
const RIDGE = ['lateraledge', 'slantedge', '옆모서리']
const VOLUME = ['volume', 'v', '부피']
const SURFACE = ['surface', 'surfacearea', 'totalsurface', '겉넓이']

const HELP = 'Write {"type":"solid","shape":"cone","r":3,"h":5}. Shapes: cube a, cuboid a b c, cylinder r h, cone r h, sphere r, pyramid a h, prism sides a h.'

export function readSolid(raw: Raw, type: string, ko = true): SolidPlan {
  const named = [type, ...['shape', 'solid', 'name', 'form', 'figure', 'kind'].map(key => raw[key])].map(plainName).find(name => Object.hasOwn(SHAPES, name))
  const shape = named ? SHAPES[named] : undefined

  if (!named || !shape) {
    throw new Error(`No solid is named. ${HELP}`)
  }

  const { dim, params } = readDims(raw, ko)
  const measure = readUnit(raw)
  const has = (keys: readonly string[]) => pick(raw, ...keys) !== undefined

  /** One measure under any of its names; without one the solid gets a usual size and a slider. */
  const size = (name: string, label: [string, string], usual: number, keys: readonly string[]): Dim => {
    const value = pick(raw, ...keys)
    const read = dim(value ?? usual, name, { always: true, label })

    if (!read) {
      throw new Error(`"${keys[0]}" must be a number above 0 or [start,min,max], for example "${keys[0]}":${usual}`)
    }

    return read
  }

  const across = pick(raw, ...DIAMETER)
  const wide = !has(['radius', 'r', '반지름']) && across !== undefined ? dim(across, 'd', { always: true, label: ['지름', 'diameter'] }) : null
  const radius = () => (wide ? (values: Values) => wide(values) / 2 : size('r', ['반지름 r', 'radius r'], 3, RADIUS))
  const height = () => size('h', ['높이 h', 'height h'], 5, HEIGHT)
  const side = (usual = 4) => size('a', ['한 변 a', 'side a'], usual, SIDE)
  const optional = (name: string, label: [string, string], keys: readonly string[], unit = measure) => dim(pick(raw, ...keys), name, { always: true, label, unit })
  // Read only where a size is missing: a slider that changes nothing would puzzle.
  const readVolume = () => optional('V', ['부피 V', 'volume V'], VOLUME, cubed(measure))
  const readSurface = () => optional('S', ['겉넓이 S', 'surface S'], SURFACE, squared(measure))
  const sizes: Partial<Record<keyof Sizes, Dim>> = {}
  let solved: null | Solved = null

  const solve = (name: Solved['name'], rule: string, value: Dim) => {
    sizes[name] = value
    solved = { name, rule }
  }

  /** The base and the height of a solid that stands: as given, worked out, or a usual size. */
  const stand = (base: Parameters<typeof solveTall>[0], keys: readonly string[], width: () => Dim, slants: { keys: readonly string[]; label: [string, string]; line: Omit<Slant, 'long'> }[]) => {
    const both = has(keys) && has(HEIGHT)
    const slanted = both ? undefined : slants.find(entry => has(entry.keys))
    const given = has(keys) || (slanted && !has(HEIGHT)) ? width() : null
    const long = slanted && optional('l', slanted.label, slanted.keys)
    const volume = both || long ? null : readVolume()

    const found = solveTall(
      base,
      { tall: has(HEIGHT) ? height() : null, volume, wide: given },
      slanted && long ? { ...slanted.line, long } : null
    )

    if (!found && (volume || readSurface())) {
      throw new Error(`One measure does not fix this solid. Write its sizes, {"type":"${shape}","${base.name}":3,"h":5}, or one size and the volume, {"type":"${shape}","${base.name}":3,"volume":100}`)
    }

    sizes[base.name] = found?.wide ?? given ?? width()
    sizes.h = found?.tall ?? height()
    solved = found?.solved ?? null
  }

  if (shape === 'cube' || shape === 'sphere') {
    const [name, keys] = shape === 'cube' ? (['a', SIDE] as const) : (['r', [...RADIUS, ...DIAMETER]] as const)
    const volume = has(keys) ? null : readVolume()
    const surface = has(keys) || volume ? null : readSurface()

    if (volume) {
      solve(name, name === 'a' ? '∛V' : '∛(3V ÷ 4π)', values => Math.cbrt(volume(values) / (name === 'a' ? 1 : (4 / 3) * Math.PI)))
    } else if (surface) {
      solve(name, name === 'a' ? '√(S ÷ 6)' : '√(S ÷ 4π)', values => Math.sqrt(surface(values) / (name === 'a' ? 6 : 4 * Math.PI)))
    } else {
      sizes[name] = name === 'a' ? side() : radius()
    }
  } else if (shape === 'cuboid') {
    const three = list(pick(raw, 'dimensions', 'size', 'sizes', 'sides', 'edges'))
    const given = three.length >= 3 ? three : [pick(raw, 'a', raw.length !== undefined && raw.width !== undefined ? 'length' : 'width', 'w', 'length', 'l'), pick(raw, 'b', 'depth', 'd', 'width'), pick(raw, 'c', 'height', 'h')]
    const names = ['a', 'b', 'c'] as const
    const labels: [string, string][] = [['가로 a', 'width a'], ['세로 b', 'depth b'], ['높이 c', 'height c']]
    const open = names.filter((_name, index) => given[index] === undefined)
    const volume = open.length > 0 ? readVolume() : null

    if (volume ? open.length > 1 : open.length > 0 && readSurface()) {
      throw new Error('Write all three sizes, {"type":"cuboid","a":5,"b":3,"c":4}, or two of them and the volume, {"type":"cuboid","a":5,"b":3,"volume":60}')
    }

    names.forEach((name, index) => {
      if (!volume || name !== open[0]) {
        sizes[name] = measureOf(dim(given[index] ?? [5, 3, 4][index], name, { always: true, label: labels[index] }), name)
      }
    })

    if (volume) {
      const [one, two] = names.filter(name => name !== open[0]) as [Solved['name'], Solved['name']]
      solve(open[0]!, `V ÷ ${one}${two}`, values => volume(values) / (sizes[one]!(values) * sizes[two]!(values)))
    }
  } else if (shape === 'cylinder') {
    stand({ area: () => Math.PI, name: 'r', rules: { tall: 'V ÷ πr²', wide: '√(V ÷ πh)' }, share: 1 }, [...RADIUS, ...DIAMETER], radius, [])
  } else if (shape === 'cone') {
    stand({ area: () => Math.PI, name: 'r', rules: { tall: '3V ÷ πr²', wide: '√(3V ÷ πh)' }, share: 3 }, [...RADIUS, ...DIAMETER], radius, [
      { keys: SLANT, label: ['모선 l', 'slant height l'], line: { inner: () => 1, rules: { tall: '√(l² − r²)', wide: '√(l² − h²)' } } }
    ])
  } else if (shape === 'frustum') {
    const big = (sizes.r = size('R', ['아래 반지름 R', 'lower radius R'], 4, ['bottom', 'r1', 'radius', 'r']))
    const small = (sizes.top = size('r', ['위 반지름 r', 'upper radius r'], 2, ['top', 'r2']))
    const long = has(HEIGHT) ? null : optional('l', ['모선 l', 'slant height l'], SLANT)
    const volume = has(HEIGHT) || long ? null : readVolume()

    if (long) {
      solve('h', '√(l² − (R − r)²)', values => legOf(long(values), Math.abs(big(values) - small(values))))
    } else if (volume) {
      solve('h', '3V ÷ π(R² + Rr + r²)', values => (3 * volume(values)) / (Math.PI * (big(values) ** 2 + big(values) * small(values) + small(values) ** 2)))
    } else {
      sizes.h = height()
    }
  } else {
    const lengths = baseLengths(raw)

    if (lengths && (shape === 'pyramid' || lengths.length !== 3)) {
      throw new Error(`Only a regular base, or a prism on a triangle, can be drawn. Write how many sides the base has and how long one is: {"type":"${shape}","sides":${Math.min(12, lengths.length)},"a":4,"h":10}`)
    }

    const usual = COUNTED.find(([words]) => words.test(named))?.[1] ?? (shape === 'prism' ? 6 : 4)
    const count = (lengths ? null : dim(pick(raw, 'sides', 'n', 'count') ?? usual, 'n', { label: ['밑면의 변의 수', 'sides of the base'], max: 12, min: 3, whole: true })) ?? (() => (lengths ? 3 : usual))
    sizes.n = count

    if (lengths) {
      const names = ['a', 'b', 'c'] as const
      names.forEach((name, index) => (sizes[name] = measureOf(dim(lengths[index], name, { always: true, label: [`밑면의 변 ${name}`, `base side ${name}`] }), name)))
      const volume = has(HEIGHT) ? null : readVolume()

      if (volume) {
        solve('h', 'V ÷ B', values => volume(values) / areaOf(fromSides(sizes.a!(values), sizes.b!(values), sizes.c!(values))))
      } else {
        sizes.h = height()
      }
    } else if (/tetra|사면체/.test(named) && !has(HEIGHT)) {
      const volume = has(SIDE) ? null : readVolume()

      if (volume) {
        solve('a', '∛(6√2 V)', values => Math.cbrt(6 * Math.SQRT2 * volume(values)))
      } else {
        sizes.a = side()
      }

      const { a } = sizes
      sizes.h = values => a!(values) * Math.sqrt(2 / 3)
    } else {
      const corners = (values: Values) => Math.min(12, Math.max(3, Math.round(count(values))))
      const inner = (values: Values) => 1 / (2 * Math.tan(Math.PI / corners(values)))
      const square = corners({}) === 4 && !params().some(param => param.name === 'n')
      const third = shape === 'pyramid' ? '3' : ''

      stand(
        { area: values => (corners(values) * inner(values)) / 2, name: 'a', rules: { tall: `${third}V ÷ ${square ? 'a²' : 'B'}`, wide: square ? `√(${third}V ÷ h)` : '' }, share: shape === 'pyramid' ? 3 : 1 },
        SIDE,
        () => side(shape === 'prism' ? 3 : 4),
        shape === 'prism'
          ? []
          : [
              { keys: SLANT, label: ['옆면의 높이 l', 'slant height l'], line: { inner, rules: { tall: square ? '√(l² − (a/2)²)' : '√(l² − m²)', wide: square ? '2√(l² − h²)' : '' } } },
              { keys: RIDGE, label: ['옆모서리 e', 'slanted edge e'], line: { inner: values => Math.hypot(inner(values), 0.5), rules: { tall: square ? '√(e² − a²/2)' : '', wide: square ? '√(2(e² − h²))' : '' } } }
            ]
      )
    }
  }

  const build = (values: Values): Sizes => {
    const read = (name: keyof Sizes) => {
      const value = sizes[name]?.(values)

      if (value !== undefined && (!(value > 0) || value > 1e9)) {
        throw new Impossible(`Every size must be a number above 0. ${HELP}`, '크기는 0보다 커야 해요')
      }

      return value ?? 0
    }

    const found: Sizes = { a: read('a'), b: read('b'), c: read('c'), h: read('h'), n: Math.min(12, Math.max(3, Math.round(read('n')))), r: read('r'), top: read('top') }

    if (onTriangle(shape, found)) {
      // Refuses three lengths that make no triangle.
      fromSides(found.a, found.b, found.c)
    }

    return found
  }

  const found = params()
  build(Object.fromEntries(found.map(param => [param.name, param.value])))

  return { build, note: text(raw.note), params: found, shape, solved, title: text(raw.title), unit: measure }
}

/** The side lengths of a base, where "sides" or "base" lists them. [6, 3, 10] is a count from 3 to 10, [4, 1, 8] a length with its bounds. */
function baseLengths(raw: Raw): null | number[] {
  const listed = [raw.sides, raw.base, raw.edges].find(value => list(value).length > 2)
  const lengths = list(listed).map(number)

  if (isRaw(listed) || lengths.length < 3 || lengths.some(value => value === null)) {
    return null
  }

  const [start, low, high] = lengths as [number, number, number]
  const slides = lengths.length <= 4 && low < high && start >= low && start <= high

  if (!slides || (listed === raw.sides && raw.a === undefined && raw.side === undefined && !(low === 3 && high >= 6))) {
    return lengths as number[]
  }

  return null
}

function measureOf(read: Dim | null, name: string): Dim {
  if (!read) {
    throw new Error(`"${name}" must be a number above 0 or [start,min,max], for example {"type":"cuboid","a":5,"b":3,"c":4}`)
  }

  return read
}

export interface Line {
  /** Whether part of the solid stands before it. */
  hidden: boolean
  points: Pt[]
}

export interface Label {
  /** Drawn as a line of its own, with small ends, beside the solid. */
  beside?: boolean
  from: Pt
  /** Drawn inside the solid as a dashed line; otherwise it names an edge that is there. */
  inside?: boolean
  name: string
  to: Pt
  value: number
}

export interface Picture {
  dots: Pt[]
  /** Flat parts facing the reader, the darker the more they turn away from the light. */
  faces: { points: Pt[]; shade: number }[]
  labels: Label[]
  lines: Line[]
}

const LIGHT: Vec = [-0.35, 0.55, 0.76]

/** How a face looks: seen from the front and lit from above on the left, whatever way the solid is turned. */
function shadeOf(normal: Vec, turn: Turn): number {
  const { see } = camera(turn)
  const size = Math.hypot(...normal) || 1
  const { at, near: facing } = see(normal)

  return 1 - Math.max(0, (at[0] * LIGHT[0] + at[1] * LIGHT[1] + facing * LIGHT[2]) / size)
}

const RIM = 72

const ringOf = (r: number, z: number): Vec[] => Array.from({ length: RIM }, (_value, index): Vec => [r * Math.cos((2 * Math.PI * index) / RIM), r * Math.sin((2 * Math.PI * index) / RIM), z])

/** A closed run of points cut where it goes out of sight and comes back. */
function runs(points: readonly Pt[], shown: readonly boolean[]): Line[] {
  const count = points.length
  const start = shown.findIndex((state, index) => state !== shown[(index + count - 1) % count])

  if (start < 0) {
    return [{ hidden: !shown[0], points: [...points, points[0]!] }]
  }

  const found: Line[] = []

  for (let step = 0; step < count; step += 1) {
    const index = (start + step) % count
    const last = found.at(-1)

    if (last && last.hidden === !shown[index]) {
      last.points.push(points[index]!)
    } else {
      // The new run begins where the old one ended, so no gap opens between them.
      found.push({ hidden: !shown[index], points: last ? [last.points.at(-1)!, points[index]!] : [points[index]!] })
    }
  }

  found.at(-1)!.points.push(points[start]!)

  return found
}

export const heightOfSolid = (shape: Shape, { a, c, h, r }: Sizes) => (shape === 'cube' ? a : shape === 'cuboid' ? c : shape === 'sphere' ? 2 * r : h)

const baseRadius = ({ a, n }: Sizes) => a / (2 * Math.sin(Math.PI / n))

/** Whether a prism stands on a triangle with three lengths of its own. */
export const onTriangle = (shape: Shape, { b, c }: Sizes) => shape === 'prism' && b > 0 && c > 0

/** Its corners A, B, C round the middle of the circle through its longest reach, so that it turns in little room. */
function triangleBase({ a, b, c }: Sizes): Pt[] {
  const corners = fromSides(a, b, c)
  const middle = [0, 1].map(axis => (Math.min(...corners.map(corner => corner[axis]!)) + Math.max(...corners.map(corner => corner[axis]!))) / 2) as unknown as Pt

  return corners.map(corner => sub(corner, middle))
}

/** The radius of the ball the solid can turn in. */
export function roomFor(shape: Shape, sizes: Sizes): number {
  const wide = shape === 'cube' ? (sizes.a * Math.SQRT2) / 2 : shape === 'cuboid' ? Math.hypot(sizes.a, sizes.b) / 2 : onTriangle(shape, sizes) ? Math.max(...triangleBase(sizes).map(corner => Math.hypot(...corner))) : shape === 'prism' || shape === 'pyramid' ? baseRadius(sizes) : Math.max(sizes.r, sizes.top)

  return shape === 'sphere' ? sizes.r : Math.hypot(wide, heightOfSolid(shape, sizes) / 2)
}

export function drawSolid(shape: Shape, sizes: Sizes, turn: Turn): Picture {
  return shape === 'sphere' ? drawSphere(sizes, turn) : shape === 'cylinder' || shape === 'cone' || shape === 'frustum' ? drawRound(shape, sizes, turn) : drawFlat(shape, sizes, turn)
}

function drawSphere({ r }: Sizes, turn: Turn): Picture {
  const { see } = camera(turn)
  const equator = ringOf(r, 0).map(see)
  const edge = see([r * Math.cos(-0.9), r * Math.sin(-0.9), 0]).at
  const outline = Array.from({ length: RIM }, (_value, index): Pt => [r * Math.cos((2 * Math.PI * index) / RIM), r * Math.sin((2 * Math.PI * index) / RIM)])

  return {
    dots: [[0, 0], edge],
    faces: [{ points: outline, shade: 0.35 }],
    labels: [{ from: [0, 0], inside: true, name: 'r', to: edge, value: r }],
    lines: [
      { hidden: false, points: [...outline, outline[0]!] },
      ...runs(
        equator.map(point => point.at),
        equator.map(point => point.near > -1e-9)
      )
    ]
  }
}

/** Cylinder, cone and cut cone: two rims, and the two lines where the side turns away from the reader. */
function drawRound(shape: Shape, { h, r, top }: Sizes, turn: Turn): Picture {
  const { see, toEye } = camera(turn)
  const upper = shape === 'cylinder' ? r : shape === 'cone' ? 0 : top
  const [low, high] = [ringOf(r, -h / 2), ringOf(upper, h / 2)]
  const capUp = toEye[2] > 1e-9
  const capDown = toEye[2] < -1e-9
  const sideSeen = ([x, y]: Vec) => h * (x * toEye[0] + y * toEye[1]) + (r - upper) * Math.hypot(x, y) * toEye[2] > 1e-9 * h
  const rim = (points: Vec[], cap: boolean) => runs(points.map(point => see(point).at), points.map(point => cap || sideSeen(point)))
  const lines: Line[] = [...rim(low, capDown), ...(upper > 0 ? rim(high, capUp) : [])]
  const reach = h * Math.hypot(toEye[0], toEye[1])
  const lean = -(r - upper) * toEye[2]

  if (Math.abs(lean) < reach) {
    const middle = Math.atan2(toEye[1], toEye[0])
    const off = Math.acos(lean / reach)

    for (const at of [middle - off, middle + off]) {
      lines.push({ hidden: false, points: [see([r * Math.cos(at), r * Math.sin(at), -h / 2]).at, see([upper * Math.cos(at), upper * Math.sin(at), h / 2]).at] })
    }
  }

  const [foot, tip] = [see([0, 0, -h / 2]).at, see([0, 0, h / 2]).at]
  const flat = capUp && upper > 0 ? high : capDown ? low : null
  // The radius is written on the face one sees; on a cone it lies on the floor inside.
  const mark = shape === 'cylinder' && capUp ? h / 2 : -h / 2
  const edge = see([r * Math.cos(-0.35), r * Math.sin(-0.35), mark]).at
  const middle = mark > 0 ? tip : foot
  const small = see([upper * Math.cos(-0.35), upper * Math.sin(-0.35), h / 2]).at

  return {
    dots: [middle, ...(shape === 'cylinder' ? [] : [tip])],
    faces: [
      { points: hull([...low, ...high].map(point => see(point).at)), shade: 0.6 },
      ...(flat ? [{ points: flat.map(point => see(point).at), shade: shadeOf([0, 0, capUp ? 1 : -1], turn) }] : [])
    ],
    labels: [
      { from: middle, inside: true, name: shape === 'frustum' ? 'R' : 'r', to: edge, value: r },
      ...(shape === 'frustum' ? [{ from: tip, inside: true, name: 'r', to: small, value: upper }] : []),
      { beside: shape !== 'cone', from: foot, inside: shape === 'cone', name: 'h', to: tip, value: h }
    ],
    lines
  }
}

interface Mesh {
  /** Corner numbers, counter-clockwise seen from outside. */
  faces: number[][]
  points: Vec[]
}

function meshOf(shape: Shape, sizes: Sizes): Mesh {
  const { a, b, c, h, n } = sizes
  const [wide, deep, tall] = shape === 'cube' ? [a, a, a] : [a, b, c]
  const boxed = shape === 'cube' || shape === 'cuboid'
  const uneven = onTriangle(shape, sizes)
  const r = baseRadius(sizes)
  const count = boxed ? 4 : n
  const height = boxed ? tall : h

  const base: readonly Pt[] = boxed
    ? [
        [-wide / 2, -deep / 2],
        [wide / 2, -deep / 2],
        [wide / 2, deep / 2],
        [-wide / 2, deep / 2]
      ]
    : uneven
      ? triangleBase(sizes)
      : Array.from({ length: count }, (_value, index): Pt => {
        const at = -Math.PI / 2 - Math.PI / count + (2 * Math.PI * index) / count

        return [r * Math.cos(at), r * Math.sin(at)]
      })
  const bottom = base.map(([x, y]): Vec => [x, y, -height / 2])
  const floor = base.map((_corner, index) => count - 1 - index)

  if (shape === 'pyramid') {
    return { faces: [floor, ...base.map((_corner, index) => [index, (index + 1) % count, count])], points: [...bottom, [0, 0, height / 2]] }
  }

  return {
    faces: [floor, base.map((_corner, index) => count + index), ...base.map((_corner, index) => [index, (index + 1) % count, count + ((index + 1) % count), count + index])],
    points: [...bottom, ...base.map(([x, y]): Vec => [x, y, height / 2])]
  }
}

function drawFlat(shape: Shape, sizes: Sizes, turn: Turn): Picture {
  const { faces, points } = meshOf(shape, sizes)
  const { see, toEye } = camera(turn)
  const seen = points.map(point => see(point).at)
  const size = Math.max(...points.map(point => Math.hypot(...point)))
  const normals = faces.map(([one, two, three]) => cross3(sub3(points[two!]!, points[one!]!), sub3(points[three!]!, points[one!]!)))
  const shown = normals.map(normal => dot3(normal, toEye) > 1e-9 * Math.hypot(...normal))
  const edges = new Map<string, { faces: number[]; from: number; to: number }>()

  faces.forEach((face, index) =>
    face.forEach((from, step) => {
      const to = face[(step + 1) % face.length]!
      const key = `${Math.min(from, to)}-${Math.max(from, to)}`
      const edge = edges.get(key) ?? { faces: [], from: Math.min(from, to), to: Math.max(from, to) }
      edge.faces.push(index)
      edges.set(key, edge)
    })
  )

  const all = [...edges.values()]
  // An edge on the rim of what one sees: its label has room outside.
  const rim = all.filter(edge => edge.faces.filter(face => shown[face]).length === 1)
  const count = shape === 'cube' || shape === 'cuboid' ? 4 : sizes.n

  const named = (name: string, value: number, own: (from: number, to: number) => boolean, better: (from: Pt, to: Pt) => number): Label[] => {
    const best = rim
      .filter(edge => own(edge.from, edge.to))
      .map(edge => ({ from: seen[edge.from]!, to: seen[edge.to]! }))
      .sort((one, two) => better(two.from, two.to) - better(one.from, one.to))[0]

    return best && Math.hypot(...sub(best.from, best.to)) > size * 0.12 ? [{ ...best, name, value }] : []
  }

  const along = (axis: number) => (from: number, to: number) => Math.abs(sub3(points[to]!, points[from]!)[axis]!) > 1e-9 * size && [0, 1, 2].every(other => other === axis || Math.abs(sub3(points[to]!, points[from]!)[other]!) < 1e-9 * size)
  const lowest = (from: Pt, to: Pt) => -(from[1] + to[1])
  const widest = (from: Pt, to: Pt) => from[0] + to[0]
  // A front edge of the base, as wide on the page as they come.
  const flattest = (from: Pt, to: Pt) => Math.abs(from[0] - to[0]) - (from[1] + to[1]) * 0.5
  const [foot, tip] = [-1, 1].map(way => see([0, 0, (way * heightOfSolid(shape, sizes)) / 2]).at) as [Pt, Pt]

  const labels: Label[] =
    shape === 'cube'
      ? named('a', sizes.a, along(0), lowest)
      : shape === 'cuboid'
        ? [...named('a', sizes.a, along(0), lowest), ...named('b', sizes.b, along(1), lowest), ...named('c', sizes.c, along(2), widest)]
        : [
            // On an uneven triangle each side has its own length: a from B to C, b from C to A, c from A to B.
            ...(onTriangle(shape, sizes) ? ([['a', sizes.a, 1, 2], ['b', sizes.b, 0, 2], ['c', sizes.c, 0, 1]] as const).flatMap(([name, value, one, two]) => named(name, value, (from, to) => to - from < count && from % count === one && to % count === two, flattest)) : named('a', sizes.a, (from, to) => from < count && to < count, flattest)),
            { beside: shape === 'prism', from: foot, inside: shape === 'pyramid', name: 'h', to: tip, value: sizes.h }]

  return {
    dots: shape === 'pyramid' ? [foot] : [],
    faces: faces.flatMap((face, index) => (shown[index] ? [{ points: face.map(corner => seen[corner]!), shade: shadeOf(normals[index]!, turn) }] : [])),
    labels,
    lines: all.map(edge => ({ hidden: !edge.faces.some(face => shown[face]), points: [seen[edge.from]!, seen[edge.to]!] }))
  }
}


export interface Worked {
  /** The rule with the figures in it. */
  filled: string
  /** What comes out, with its sign: "= 45π ≈ 141.372". */
  result: string
  /** The rule, in letters. */
  rule: string
}

export interface SolidFacts {
  /** The slanted height, where the surface needs it. */
  slant: null | { rule: string; value: number }
  surface: Worked & { value: number }
  volume: Worked & { value: number }
}

const sq = (value: number) => `${show(value)}²`

/** Volume and surface with the rule written out, as in an exercise book. */
export function solidFacts(shape: Shape, { a, b, c, h, n, r, top }: Sizes, unit: string): SolidFacts {
  const [area, room] = [squared(unit), cubed(unit)]
  const s = show
  const plain = (rule: string, filled: string, value: number, measure: string) => ({ filled, result: equals(value, measure), rule, value })
  const round = (rule: string, filled: string, times: number, measure: string) => ({ filled, result: equalsPi(times, measure), rule, value: times * Math.PI })

  if (shape === 'cube') {
    return { slant: null, surface: plain('6a²', `6 × ${sq(a)}`, 6 * a * a, area), volume: plain('a³', `${s(a)}³`, a ** 3, room) }
  }

  if (shape === 'cuboid') {
    return {
      slant: null,
      surface: plain('2(ab + bc + ca)', `2 × (${s(a)}×${s(b)} + ${s(b)}×${s(c)} + ${s(c)}×${s(a)})`, 2 * (a * b + b * c + c * a), area),
      volume: plain('abc', `${s(a)} × ${s(b)} × ${s(c)}`, a * b * c, room)
    }
  }

  if (shape === 'sphere') {
    return { slant: null, surface: round('4πr²', `4π × ${sq(r)}`, 4 * r * r, area), volume: round('4/3 πr³', `4/3 × π × ${s(r)}³`, (4 / 3) * r ** 3, room) }
  }

  if (shape === 'cylinder') {
    return {
      slant: null,
      surface: round('2πr² + 2πrh', `2π × ${sq(r)} + 2π × ${s(r)} × ${s(h)}`, 2 * r * r + 2 * r * h, area),
      volume: round('πr²h', `π × ${sq(r)} × ${s(h)}`, r * r * h, room)
    }
  }

  if (shape === 'cone' || shape === 'frustum') {
    const small = shape === 'cone' ? 0 : top
    const slope = Math.hypot(h, r - small)
    const slant = { rule: shape === 'cone' ? '√(r² + h²)' : '√(h² + (R − r)²)', value: slope }

    return shape === 'cone'
      ? {
          slant,
          surface: round('πr² + πrl', `π × ${sq(r)} + π × ${s(r)} × ${s(slope)}`, r * r + r * slope, area),
          volume: round('⅓πr²h', `⅓ × π × ${sq(r)} × ${s(h)}`, (r * r * h) / 3, room)
        }
      : {
          slant,
          surface: round('πR² + πr² + π(R + r)l', `π × (${sq(r)} + ${sq(small)} + (${s(r)} + ${s(small)}) × ${s(slope)})`, r * r + small * small + (r + small) * slope, area),
          volume: round('⅓πh(R² + Rr + r²)', `⅓ × π × ${s(h)} × (${sq(r)} + ${s(r)}×${s(small)} + ${sq(small)})`, (h * (r * r + r * small + small * small)) / 3, room)
        }
  }

  if (onTriangle(shape, { a, b, c, h, n, r, top })) {
    const { area: floor } = baseFacts({ a, b, c, h, n, r, top })

    return {
      slant: null,
      surface: plain('2B + (a + b + c)h', `2 × ${s(floor)} + (${s(a)} + ${s(b)} + ${s(c)}) × ${s(h)}`, 2 * floor + (a + b + c) * h, area),
      volume: plain('Bh', `${s(floor)} × ${s(h)}`, floor * h, room)
    }
  }

  const inner = a / (2 * Math.tan(Math.PI / n))
  const base = (n * a * inner) / 2
  const floor = n === 4 ? a * a : base

  if (shape === 'prism') {
    return {
      slant: null,
      surface: plain(`2B + ${n}ah`, `2 × ${s(floor)} + ${n} × ${s(a)} × ${s(h)}`, 2 * floor + n * a * h, area),
      volume: plain('Bh', `${s(floor)} × ${s(h)}`, floor * h, room)
    }
  }

  const slope = Math.hypot(h, inner)
  const slant = { rule: n === 4 ? '√(h² + (a/2)²)' : '√(h² + m²)', value: slope }

  return n === 4
    ? { slant, surface: plain('a² + 2al', `${sq(a)} + 2 × ${s(a)} × ${s(slope)}`, a * a + 2 * a * slope, area), volume: plain('⅓a²h', `⅓ × ${sq(a)} × ${s(h)}`, (a * a * h) / 3, room) }
    : { slant, surface: plain(`B + ${n}al/2`, `${s(base)} + ${n} × ${s(a)} × ${s(slope)} / 2`, base + (n * a * slope) / 2, area), volume: plain('⅓Bh', `⅓ × ${s(base)} × ${s(h)}`, (base * h) / 3, room) }
}

/** The area of a base, and the distance from its middle to a side: B and m in the rules. */
export function baseFacts({ a, b, c, n }: Sizes) {
  const inner = a / (2 * Math.tan(Math.PI / n))

  if (b > 0 && c > 0) {
    return { area: areaOf(fromSides(a, b, c)), inner }
  }

  return { area: (n * a * inner) / 2, inner }
}

