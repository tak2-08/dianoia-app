import { isRaw, list, number, numbers, type Param, pick, point, type Raw, reading, text } from '../fields'

import { cornerName, type Dim, type Dims, Impossible, readDims, readUnit } from './geo-dims'
import { add, cross, distance, type Pt, regular, size, sub, times, toRadians } from './geo-maths'

export type ItemKind = 'angle' | 'arrow' | 'circle' | 'ellipse' | 'line' | 'point' | 'polygon' | 'ray' | 'segment'

/** One thing of a figure. `at` holds the points that define it: corners, both ends, or the middle of a round one. */
export interface Item {
  at: Pt[]
  kind: ItemKind
  label: string
  names: string[]
  /** Half-width and half-height of an ellipse; a circle has the same twice. */
  r: Pt
  /** A slice of a circle, in degrees from its start. */
  slice?: number
}

/** What the block says about sizes: everything, only the shape (angles alone), or only a base and a height. */
export type Known = 'all' | 'height' | 'shape'

export interface Figure {
  /** The writer gave coordinates, so the plane they live in is shown. */
  coordinates: boolean
  items: Item[]
  known: Known
}

export type Extra = 'bisector' | 'circumcircle' | 'diagonal' | 'height' | 'incircle' | 'median'

export interface GeometryPlan {
  build: (values: Readonly<Record<string, number>>) => Figure
  extras: Extra[]
  note: string
  params: Param[]
  title: string
  unit: string
}

const FORMS: Record<string, string> = {
  각: 'angle',
  각도: 'angle',
  다각형: 'polygon',
  마름모: 'rhombus',
  반원: 'semicircle',
  부채꼴: 'sector',
  사각형: 'rectangle',
  사다리꼴: 'trapezoid',
  삼각형: 'triangle',
  원: 'circle',
  직각삼각형: 'righttriangle',
  직사각형: 'rectangle',
  정사각형: 'square',
  정삼각형: 'equilateral',
  타원: 'ellipse',
  평행사변형: 'parallelogram',
  이등변삼각형: 'triangle',
  arc: 'sector',
  disc: 'circle',
  equilateraltriangle: 'equilateral',
  isosceles: 'triangle',
  isoscelestriangle: 'triangle',
  oval: 'ellipse',
  pie: 'sector',
  quad: 'quadrilateral',
  rect: 'rectangle',
  regularpolygon: 'polygon',
  rhomboid: 'parallelogram',
  trapezium: 'trapezoid'
}

const REGULAR: Record<string, number> = { decagon: 10, dodecagon: 12, heptagon: 7, hexagon: 6, nonagon: 9, octagon: 8, pentagon: 5, 정오각형: 5, 정육각형: 6, 정칠각형: 7, 정팔각형: 8, 오각형: 5, 육각형: 6, 팔각형: 8 }
const KNOWN_FORMS = new Set(['angle', 'circle', 'ellipse', 'equilateral', 'kite', 'parallelogram', 'polygon', 'quadrilateral', 'rectangle', 'rhombus', 'righttriangle', 'sector', 'semicircle', 'square', 'trapezoid', 'triangle', ...Object.keys(REGULAR)])

const HELP = 'Write for example {"type":"triangle","sides":[3,4,5]}, {"type":"circle","radius":5} or {"type":"geometry","shapes":[{"circle":[0,0],"r":3}]}.'

const formOf = (value: unknown): string => {
  const plain = text(value).toLowerCase().replace(/[\s_-]+/g, '')
  const form = Object.hasOwn(FORMS, plain) ? FORMS[plain]! : plain

  return KNOWN_FORMS.has(form) ? form : ''
}

const item = (kind: ItemKind, at: Pt[], more: Partial<Item> = {}): Item => ({ at, kind, label: '', names: [], r: [0, 0], ...more })

/** Turned so it rests on a side, the first corner on top where that leaves the foot of the height inside. */
function settle(points: readonly Pt[]): Pt[] {
  const [a, b, c] = points as [Pt, Pt, Pt]
  const flat = (from: Pt, to: Pt) => [sub(a, from), sub(b, from), sub(c, from)].map((p): Pt => {
    const along = times(sub(to, from), 1 / distance(from, to))

    return [p[0] * along[0] + p[1] * along[1], along[0] * p[1] - along[1] * p[0]]
  })
  const [ab, bc, ca] = [distance(a, b), distance(b, c), distance(c, a)]
  const inside = (side: number, one: number, two: number) => one ** 2 <= two ** 2 + side ** 2 * (1 + 1e-9) && two ** 2 <= one ** 2 + side ** 2 * (1 + 1e-9)

  return inside(bc, ab, ca) ? flat(b, c) : inside(ca, bc, ab) ? flat(c, a) : flat(a, b)
}

/** Corners from three sides: a is across from A, as in every textbook. */
export function fromSides(a: number, b: number, c: number): Pt[] {
  if (!(a > 0 && b > 0 && c > 0)) {
    throw new Impossible('Every side of a triangle must be longer than 0', '변의 길이는 0보다 커야 해요')
  }

  const [short, mid, long] = [a, b, c].sort((one, two) => one - two) as [number, number, number]

  if (short + mid <= long * (1 + 1e-12)) {
    throw new Impossible(
      `No triangle has the sides ${a}, ${b}, ${c}: the two shorter ones (${short} + ${mid}) must be longer than ${long}. Use for example "sides":[3,4,5]`,
      '가장 긴 변이 나머지 두 변의 합보다 짧아야 삼각형이 돼요'
    )
  }

  // A at the start, B along the axis, C above.
  const x = (b * b + c * c - a * a) / (2 * c)

  return settle([[0, 0], [c, 0], [x, Math.sqrt(Math.max(0, b * b - x * x))]])
}

export function fromAngles(given: readonly number[], side = 1): Pt[] {
  const [a, b] = given as [number, number]
  const third = given[2] ?? 180 - a - b
  const sum = a + b + third

  if (!(a > 0 && b > 0 && third > 0) || Math.abs(sum - 180) > 1) {
    throw new Impossible(`The angles of a triangle must be above 0 and add up to 180; these add up to ${Number((given.length < 3 ? a + b : sum).toFixed(3))}. Use for example "angles":[50,60,70]`, '삼각형의 세 각은 0°보다 크고 합이 180°여야 해요')
  }

  const [sa, sb, sc] = [a, b, third].map(angle => Math.sin(toRadians((angle * 180) / sum))) as [number, number, number]

  return fromSides((side * sa) / sc, (side * sb) / sc, side)
}

function fromTwoSides(a: number, b: number, degrees: number): Pt[] {
  if (!(degrees > 0 && degrees < 180)) {
    throw new Impossible('The angle between two sides must be between 0 and 180', '두 변 사이의 각은 0°와 180° 사이여야 해요')
  }

  // The third side computed for a right angle must come out exactly right.
  const cos = degrees === 90 ? 0 : Math.cos(toRadians(degrees))

  return fromSides(a, b, Math.sqrt(a * a + b * b - 2 * a * b * cos))
}

interface Built {
  coordinates?: boolean
  items: Item[]
  known?: Known
}

type Builder = (values: Readonly<Record<string, number>>) => Built

/** The corner names of a figure, from "labels" or the names its points were given. */
const namesOf = (raw: Raw, count: number, given: readonly string[] = []) => {
  const labels = list(pick(raw, 'labels', 'names', 'vertexlabels')).map(text)

  return Array.from({ length: count }, (_value, index) => cornerName(labels[index] || given[index], index))
}

/** Corners as [[x, y], …], {A: [x, y]}, or a flat run of numbers; a coordinate may be a formula. */
function readPoints(value: unknown, sliders: readonly string[]): { at: (values: Readonly<Record<string, number>>) => Pt[]; names: string[] } | null {
  const names = isRaw(value) ? Object.keys(value) : []
  let entries = list(value)

  if (entries.length >= 4 && entries.length % 2 === 0 && entries.every(entry => number(entry) !== null)) {
    entries = entries.flatMap((entry, index) => (index % 2 ? [] : [[entry, entries[index + 1]]]))
  }

  const read = entries.map(entry => readPoint(entry, sliders))

  if (read.length === 0 || read.some(entry => !entry)) {
    return null
  }

  return {
    at: values => read.map(entry => entry!(values)),
    names: names.length > 0 ? names : entries.map(entry => (isRaw(entry) ? text(pick(entry, 'name', 'label', 'id')) : ''))
  }
}

function readPoint(value: unknown, sliders: readonly string[]): ((values: Readonly<Record<string, number>>) => Pt) | null {
  const plain = point(isRaw(value) && !('x' in value) ? pick(value, 'at', 'point', 'position', 'xy', 'coordinates', 'coords') : value)

  if (plain) {
    return () => plain
  }

  const [x, y] = (isRaw(value) ? [value.x, value.y] : list(typeof value === 'string' ? value.replace(/^\s*[([]|[)\]]\s*$/g, '') : value)).map(entry => reading(entry, sliders))

  return x && y ? values => [x(values), y(values)] : null
}

const need = (dim: Dim | null, message: string): Dim => {
  if (!dim) {
    throw new Error(message)
  }

  return dim
}

const positive = (value: number, what: string, ko: string) => {
  if (!(value > 0) || !Number.isFinite(value)) {
    throw new Impossible(`${what} must be greater than 0`, `${ko} 0보다 커야 해요`)
  }

  return value
}

const isRight = (raw: Raw, form: string) => form === 'righttriangle' || raw.right === true || raw.rightangle === true || /right|직각/i.test(`${text(raw.shape)} ${text(raw.kind)} ${text(raw.name)} ${text(raw.title)} ${text(raw.angle)}`)

const LETTERS = ['a', 'b', 'c'] as const

function triangle(raw: Raw, form: string, { dim }: Dims): Builder {
  // [[3,1,8],4,5] arrives with its plain numbers gathered in a row of their own.
  const given = list(pick(raw, 'sides', 'side', 'lengths', 'edges')).flatMap(value => (Array.isArray(value) && value.length === 2 ? value : [value]))
  // [0, 0] under "a" is a corner, not a side.
  const letters = LETTERS.map(letter => raw[letter]).map(value => (value !== undefined && !(Array.isArray(value) && value.length === 2) ? value : undefined))
  const read = (given.length > 0 ? given : letters).map((value, index) => (value === undefined ? null : dim(value, LETTERS[index] ?? `s${index}`, { label: ['BC', 'CA', 'AB'][index] })))
  const right = isRight(raw, form) || number(raw.angle) === 90
  // c is across from the right angle at C, so with one of a and b it is the longest side.
  const across = right && given.length === 0 && !(read[0] && read[1]) ? read[2] : null
  const sides = read.filter(value => value !== null && value !== across) as Dim[]
  // Three sides fix a triangle; angles beside them say nothing new.
  const angles = sides.length >= 3 ? [] : (isRaw(raw.angles) ? Object.values(raw.angles) : list(raw.angles)).map((value, index) => dim(value, ['α', 'β', 'γ'][index] ?? `t${index}`, { label: `∠${'ABC'[index] ?? ''}`, max: 179, unit: '°' })).filter(value => value !== null)
  const names = namesOf(raw, 3)
  const one = (corners: Pt[], known: Known = 'all'): Built => ({ items: [item('polygon', corners, { names })], known })

  if (form === 'equilateral' || (sides.length === 1 && !right && angles.length === 0 && raw.angle === undefined && raw.base === undefined)) {
    const side = sides.at(0)

    return values => one(side ? fromSides(side(values), side(values), side(values)) : fromSides(1, 1, 1), side ? 'all' : 'shape')
  }

  if (angles.length >= 2) {
    const side = sides.at(0) ?? dim(raw.base, 'c', { label: `${names[0]}${names[1]}` })

    // A side given by its letter is that side; one without a name is AB.
    const letter = given.length === 0 && side ? read.indexOf(side) : 2

    return values => {
      const turns = angles.map(angle => angle(values))
      const shape = letter === 0 || letter === 1 ? fromAngles(turns) : null
      const part = shape ? distance(shape[(letter + 1) % 3]!, shape[(letter + 2) % 3]!) : 1

      return one(fromAngles(turns, side ? side(values) / part : 1), side ? 'all' : 'shape')
    }
  }

  if (sides.length >= 3) {
    return values => one(fromSides(sides[0]!(values), sides[1]!(values), sides[2]!(values)))
  }

  const angle = angles[0] ?? dim(isRaw(raw.angle) ? pick(raw.angle, 'value', 'degrees') ?? raw.angle : raw.angle, 'angle', { label: ['각', 'angle'], unit: '°', max: 179 })
  const base = dim(pick(raw, 'base', 'width', 'bottom'), 'base', { label: ['밑변', 'base'] })
  const height = dim(pick(raw, 'height', 'h'), 'height', { label: ['높이', 'height'] })
  const long = dim(pick(raw, 'hypotenuse', 'hyp'), 'hypotenuse', { label: ['빗변', 'hypotenuse'] }) ?? across
  const legs = (sides.length > 0 ? sides : list(raw.legs ?? raw.leg).map((value, index) => dim(value, `leg${index + 1}`)).filter(value => value !== null)) as Dim[]
  const leg = legs[0] ?? base ?? height

  if (long && leg) {
    return values => {
      const [c, a] = [long(values), leg(values)]

      if (a >= c) {
        throw new Impossible('The hypotenuse must be the longest side', '빗변은 가장 긴 변이어야 해요')
      }

      const other = Math.sqrt(c * c - a * a)

      return one(across && !read[0] && read[1] ? fromSides(other, a, c) : fromSides(a, other, c))
    }
  }

  if (legs.length === 2 && angle) {
    return values => one(fromTwoSides(legs[0]!(values), legs[1]!(values), angle(values)))
  }

  if (legs.length === 2 && base) {
    return values => one(fromSides(base(values), legs[0]!(values), legs[1]!(values)))
  }

  if (legs.length === 2 && (right || raw.legs !== undefined)) {
    return values => one(fromTwoSides(legs[0]!(values), legs[1]!(values), 90))
  }

  if (legs.length === 1 && base) {
    return values => one(angle ? fromTwoSides(base(values), legs[0]!(values), angle(values)) : fromSides(base(values), legs[0]!(values), legs[0]!(values)))
  }

  if (base && height) {
    return values => {
      const [b, h] = [positive(base(values), 'The base', '밑변은'), positive(height(values), 'The height', '높이는')]

      return right ? one(fromTwoSides(b, h, 90)) : one([[b * 0.36, h], [0, 0], [b, 0]], 'height')
    }
  }

  if (legs.length === 2) {
    throw new Error('Two sides do not fix a triangle: add the angle between them, {"type":"triangle","sides":[5,7],"angle":60}, or a third side, {"type":"triangle","sides":[3,4,5]}')
  }

  throw new Error('A triangle needs {"type":"triangle","sides":[3,4,5]}, or "angles":[50,60,70], or two sides and an angle, or three "points"')
}

function quad(raw: Raw, form: string, { dim }: Dims): Builder {
  const names = namesOf(raw, 4)
  const one = (corners: Pt[]): Built => ({ items: [item('polygon', corners, { names })] })
  const both = list(pick(raw, 'sides', 'side', 'size', 'dimensions', 'lengths'))
  const diagonals = list(pick(raw, 'diagonals', 'diagonal')).map((value, index) => dim(value, `d${index + 1}`, { label: [`대각선 ${index + 1}`, `diagonal ${index + 1}`] })).filter(value => value !== null)
  const first = pick(raw, 'width', 'base', 'a', 'length', 'w') ?? both[0]
  const second = pick(raw, 'height', 'h', 'b', 'depth') ?? both[1]

  if (form === 'square') {
    const side = dim(both.length > 0 ? (both.length === 3 && both.every(value => number(value) !== null) ? both : both[0]) : first ?? second, 'side', { label: ['한 변', 'side'] })
    const across = diagonals[0]
    const read = need(side ?? across ?? null, 'A square needs its side: {"type":"square","side":3}')

    return values => {
      const a = positive(side ? read(values) : read(values) / Math.SQRT2, 'The side', '변은')

      return one([[0, a], [0, 0], [a, 0], [a, a]])
    }
  }

  if (form === 'rectangle') {
    const width = need(dim(first, 'width', { label: ['가로', 'width'] }), 'A rectangle needs {"type":"rectangle","width":6,"height":4}')
    const height = need(dim(second, 'height', { label: ['세로', 'height'] }), 'A rectangle needs {"type":"rectangle","width":6,"height":4}')

    return values => {
      const [w, h] = [positive(width(values), 'The width', '가로는'), positive(height(values), 'The height', '세로는')]

      return one([[0, h], [0, 0], [w, 0], [w, h]])
    }
  }

  if (form === 'rhombus' || form === 'kite') {
    if (diagonals.length >= 2) {
      const at = form === 'kite' ? 0.7 : 0.5

      return values => {
        const [across, up] = diagonals.map(value => positive(value(values), 'A diagonal', '대각선은')) as [number, number]

        return one([[0, up * (1 - at)], [-across / 2, 0], [0, -up * at], [across / 2, 0]])
      }
    }

    const side = need(dim(both[0] ?? first, 'side', { label: ['한 변', 'side'] }), 'A rhombus needs {"type":"rhombus","diagonals":[6,4]} or {"type":"rhombus","side":5,"angle":60}')
    const angle = dim(raw.angle, 'angle', { label: ['각', 'angle'], unit: '°', max: 179 })

    return values => leaning(names, positive(side(values), 'The side', '변은'), side(values), angle ? angle(values) : 60)
  }

  if (form === 'parallelogram') {
    const base = need(dim(first, 'base', { label: ['밑변', 'base'] }), 'A parallelogram needs {"type":"parallelogram","base":6,"height":3,"angle":60}')
    const height = dim(pick(raw, 'height', 'h'), 'height', { label: ['높이', 'height'] })
    const slanted = dim(pick(raw, 'b', 'slant') ?? both[1] ?? (raw.base === undefined ? undefined : both[0]), 'side', { label: ['옆변', 'side'] })
    const angle = dim(raw.angle, 'angle', { label: ['각', 'angle'], unit: '°', max: 179 })

    if (!height && !slanted) {
      throw new Error('A parallelogram needs a height or a second side: {"type":"parallelogram","base":6,"height":3,"angle":60}')
    }

    return values => {
      const lean = angle ? angle(values) : 60
      const side = height ? positive(height(values), 'The height', '높이는') / Math.sin(toRadians(lean)) : slanted!(values)

      return leaning(names, positive(base(values), 'The base', '밑변은'), side, lean)
    }
  }

  if (form === 'trapezoid') {
    const help = 'A trapezoid needs {"type":"trapezoid","top":3,"bottom":6,"height":4}'
    const bases = list(raw.bases)
    const top = need(dim(pick(raw, 'top', 'upper', 'a') ?? bases[0] ?? both[0], 'top', { label: ['윗변', 'top'] }), help)
    const bottom = need(dim(pick(raw, 'bottom', 'lower', 'base', 'b') ?? bases[1] ?? both[1], 'bottom', { label: ['아랫변', 'bottom'] }), help)
    const height = need(dim(pick(raw, 'height', 'h') ?? both[2], 'height', { label: ['높이', 'height'] }), help)
    const right = isRight(raw, form)

    return values => {
      const [a, b, h] = [positive(top(values), 'The top', '윗변은'), positive(bottom(values), 'The bottom', '아랫변은'), positive(height(values), 'The height', '높이는')]
      const start = right ? 0 : (b - a) / 2

      return one([[start, h], [0, 0], [b, 0], [start + a, h]])
    }
  }

  throw new Error('A quadrilateral needs four "points": {"type":"polygon","points":[[0,0],[5,0],[6,3],[1,4]]}')
}

function leaning(names: string[], base: number, side: number, degrees: number): Built {
  if (!(degrees > 0 && degrees < 180)) {
    throw new Impossible('The angle must be between 0 and 180', '각은 0°와 180° 사이여야 해요')
  }

  // cos 90° is not quite 0 to a computer; a right angle must be one.
  const along: Pt = [degrees === 90 ? 0 : side * Math.cos(toRadians(degrees)), side * Math.sin(toRadians(degrees))]

  return { items: [item('polygon', [along, [0, 0], [base, 0], add([base, 0], along)], { names })] }
}

function round(raw: Raw, form: string, { dim }: Dims): Builder {
  if (form === 'ellipse') {
    const wide = dim(pick(raw, 'width'), 'width', { label: ['가로 폭', 'width'] })
    const tall = dim(pick(raw, 'height'), 'height', { label: ['세로 폭', 'height'] })
    const radii = list(pick(raw, 'radii', 'axes', 'semiaxes'))
    const a = need(dim(pick(raw, 'a', 'rx', 'semimajor') ?? radii[0], 'a') ?? (wide && (values => wide(values) / 2)), 'An ellipse needs its half axes: {"type":"ellipse","a":5,"b":3}')
    const b = need(dim(pick(raw, 'b', 'ry', 'semiminor') ?? radii[1], 'b') ?? (tall && (values => tall(values) / 2)), 'An ellipse needs its half axes: {"type":"ellipse","a":5,"b":3}')

    return values => ({ items: [item('ellipse', [[0, 0]], { r: [positive(a(values), 'a', 'a는'), positive(b(values), 'b', 'b는')] })] })
  }

  const across = dim(pick(raw, 'diameter', 'd'), 'd', { label: ['지름', 'diameter'] })
  const area = dim(raw.area, 'area', { label: ['넓이', 'area'], unit: '' })
  const length = dim(pick(raw, 'circumference', 'perimeter'), 'length', { label: ['둘레', 'circumference'] })
  const r =
    dim(pick(raw, 'radius', 'r', 'size'), 'r', { label: ['반지름', 'radius'] }) ??
    (across ? (values: Readonly<Record<string, number>>) => across(values) / 2 : area ? (values: Readonly<Record<string, number>>) => Math.sqrt(area(values) / Math.PI) : length ? (values: Readonly<Record<string, number>>) => length(values) / (2 * Math.PI) : null)
  const radius = need(r, 'A circle needs its radius: {"type":"circle","radius":5}')
  const slice = form === 'semicircle' ? () => 180 : dim(pick(raw, 'angle', 'degrees', 'centralangle', 'sector'), 'angle', { label: ['각', 'angle'], unit: '°', max: 360 })

  if (form === 'sector' && !slice) {
    throw new Error('A sector needs its angle: {"type":"circle","radius":5,"angle":60}')
  }

  return values => {
    const degrees = slice?.(values)

    if (degrees !== undefined && !(degrees > 0 && degrees <= 360)) {
      throw new Impossible('The angle of a sector must be between 0 and 360', '부채꼴의 각은 0°와 360° 사이여야 해요')
    }

    const long = positive(radius(values), 'The radius', '반지름은')

    return { items: [item('circle', [[0, 0]], { names: namesOf(raw, 1, ['O']), r: [long, long], slice: degrees === 360 ? undefined : degrees })] }
  }
}

function polygon(raw: Raw, form: string, dims: Dims): Builder {
  const { dim } = dims
  const given = pick(raw, 'sides', 'n', 'count', 'corners')
  const count = REGULAR[form] ?? (Array.isArray(given) && given.length !== 1 ? null : number(Array.isArray(given) ? given[0] : given))

  if (count === null && Array.isArray(given)) {
    if (given.length === 3) {
      return triangle(raw, 'triangle', dims)
    }

    throw new Error('Side lengths alone do not fix a polygon with four or more sides: give its corners, {"type":"polygon","points":[[0,0],[5,0],[6,3],[1,4]]}, or a regular one, {"type":"polygon","sides":6,"side":2}')
  }

  if (count === null || count < 3 || count > 60) {
    throw new Error('A polygon needs 3 to 60 sides: {"type":"polygon","sides":6,"side":2}, or its corners in "points"')
  }

  const whole = Math.round(count)
  const side = dim(pick(raw, 'side', 'length', 'sidelength', 'a', 'size') ?? (REGULAR[form] && !Array.isArray(given) ? given : undefined), 'a', { label: ['한 변', 'side'] })
  const radius = dim(pick(raw, 'radius', 'r'), 'r', { label: ['반지름', 'radius'] })

  return values => {
    const long = side ? side(values) : radius ? 2 * radius(values) * Math.sin(Math.PI / whole) : 1

    return { items: [item('polygon', regular(whole, positive(long, 'The side', '변은')), { names: namesOf(raw, whole) })], known: side || radius ? 'all' : 'shape' }
  }
}

function angle(raw: Raw, { dim }: Dims): Builder {
  const degrees = need(dim(pick(raw, 'degrees', 'angle', 'value', 'size', 'deg', 'measure') ?? (raw.radians === undefined ? undefined : (number(raw.radians) ?? 0) * (180 / Math.PI)), 'angle', { label: ['각', 'angle'], unit: '°', max: 360 }), 'An angle needs its size: {"type":"angle","degrees":60}')
  const labels = list(pick(raw, 'labels', 'names')).map(text)

  return values => {
    const wide = degrees(values)

    if (!(wide >= 0 && wide <= 360)) {
      throw new Impossible('An angle must be between 0 and 360 degrees', '각은 0°와 360° 사이여야 해요')
    }

    const end = toRadians(wide)

    return { items: [item('angle', [[0, 0], [1, 0], [Math.cos(end), Math.sin(end)]], { names: [labels[1] || 'O', labels[0] || 'A', labels[2] || 'B'] })] }
  }
}

/** One figure from its measures or corners. Null when the block names none. */
function single(raw: Raw, form: string, dims: Dims): Builder | null {
  const sliders = dims.params().map(param => param.name)
  const named = ['a', 'b', 'c', 'd', 'e', 'f'].filter(letter => Array.isArray(raw[letter]) && (raw[letter] as unknown[]).length === 2 && point(raw[letter]))
  const corners = pick(raw, 'points', 'vertices', 'corners', 'coordinates', 'coords') ?? (named.length >= 3 ? Object.fromEntries(named.map(letter => [letter, raw[letter]])) : undefined)
  const isRound = ['circle', 'ellipse', 'sector', 'semicircle'].includes(form)

  if (!isRound && form !== 'angle' && corners !== undefined && number(corners) === null) {
    const read = readPoints(corners, sliders)

    if (!read || read.at(Object.fromEntries(dims.params().map(param => [param.name, param.value]))).length < 3) {
      throw new Error(`"points" must be three or more pairs of numbers: {"type":"${form || 'polygon'}","points":[[0,0],[4,0],[1,3]]}`)
    }

    const names = namesOf(raw, Math.min(60, list(corners).length), read.names)

    return values => {
      const at = read.at(values).slice(0, 60)

      const wide = Math.max(...at.map(corner => distance(corner, at[0]!)))

      if (at.every(one => at.every(two => Math.abs(cross(sub(one, at[0]!), sub(two, at[0]!))) <= 1e-9 * wide * wide))) {
        throw new Impossible('The points lie on one line, so there is no figure. Use for example "points":[[0,0],[4,0],[1,3]]', '점들이 한 직선 위에 있어 도형이 되지 않아요')
      }

      return { coordinates: true, items: [item('polygon', at, { names })] }
    }
  }

  if (!form) {
    return null
  }

  if (form === 'triangle' || form === 'righttriangle' || form === 'equilateral') {
    return triangle(raw, form, dims)
  }

  if (isRound) {
    const middle = readPoint(raw.center, sliders)
    const build = round(raw, form, dims)

    return values => {
      const built = build(values)

      return middle ? { ...built, coordinates: true, items: built.items.map(entry => ({ ...entry, at: [middle(values)] })) } : built
    }
  }

  return form === 'angle' ? angle(raw, dims) : form === 'polygon' || Object.hasOwn(REGULAR, form) ? polygon(raw, form, dims) : quad(raw, form, dims)
}

const LINES: Record<string, ItemKind> = { arrow: 'arrow', edge: 'segment', line: 'line', ray: 'ray', segment: 'segment', vector: 'arrow' }

interface Part {
  build: Builder
  /** It has a place of its own; the others are set in a row. */
  placed: boolean
}

/** One entry of "shapes", in whichever of the usual ways it is written. */
function readPart(value: unknown, dims: Dims, known: ReadonlyMap<string, (values: Readonly<Record<string, number>>) => Pt>): Part | null {
  if (!isRaw(value)) {
    return null
  }

  const sliders = dims.params().map(param => param.name)
  const kind = ['angle', 'arrow', 'circle', 'dot', 'ellipse', 'edge', 'line', 'point', 'polygon', 'ray', 'rectangle', 'segment', 'square', 'triangle', 'vector', 'quadrilateral'].find(name => value[name] !== undefined && text(value.type) !== name) ?? ''
  const form = kind || text(value.type || value.shape).toLowerCase().replace(/[\s_-]+/g, '')
  const body = kind ? value[kind] : undefined
  const label = text(pick(value, 'label', 'name', 'text'))
  const names = list(value.labels).map(text)
  const spot = (given: unknown) => known.get(text(given).toUpperCase()) ?? readPoint(given, sliders)

  const spots = (given: unknown): ((values: Readonly<Record<string, number>>) => Pt)[] => {
    const word = text(given).toUpperCase()

    // "AB" is the segment between the points A and B.
    if (word && !known.has(word) && word.length < 9 && [...word].every(letter => known.has(letter))) {
      return [...word].map(letter => known.get(letter)!)
    }

    const entries = isRaw(given) ? Object.values(given) : list(given)
    const flat = entries.length >= 4 && entries.length % 2 === 0 && entries.every(entry => number(entry) !== null) ? entries.flatMap((entry, index) => (index % 2 ? [] : [[entry, entries[index + 1]]])) : entries

    return flat.map(spot).filter(entry => entry !== null)
  }

  const cornersOf = (given: unknown) => {
    const found = spots(given)

    return found.length > 0 ? found : spots(pick(value, 'points', 'vertices', 'corners', 'coordinates', 'ends'))
  }

  if (form === 'point' || form === 'dot') {
    const at = spot(body) ?? spot(pick(value, 'at', 'position', 'coords', 'coordinates')) ?? spot(value)

    return at && { build: values => ({ items: [item('point', [at(values)], { label })] }), placed: true }
  }

  if (Object.hasOwn(LINES, form)) {
    const [from, to] = [spot(pick(value, 'from', 'start', 'p1')), spot(pick(value, 'to', 'end', 'p2'))]
    const ends = from && to ? [from, to] : cornersOf(body)

    return ends.length >= 2 ? { build: values => ({ items: [item(LINES[form]!, [ends[0]!(values), ends[1]!(values)], { label, names })] }), placed: true } : null
  }

  if (form === 'angle') {
    const three = cornersOf(body)

    // [A, B, C] is the angle at B, the usual way to write it.
    return three.length >= 3 ? { build: values => ({ items: [item('angle', [three[1]!(values), three[0]!(values), three[2]!(values)], { label, names })] }), placed: true } : null
  }

  if (form === 'circle' || form === 'ellipse') {
    const at = spot(body) ?? spot(pick(value, 'center', 'at', 'position')) ?? (value.x !== undefined && value.y !== undefined ? spot({ x: value.x, y: value.y }) : null)
    const inner = isRaw(body) ? { ...value, ...body } : number(body) !== null ? { ...value, r: body } : value
    const make = round({ ...inner, type: form }, form, dims)
    const middle = at ?? spot(inner.center)

    return { build: values => ({ items: make(values).items.map(entry => ({ ...entry, at: middle ? [middle(values)] : entry.at, label, names: names.length > 0 ? names : [''] })) }), placed: Boolean(middle) }
  }

  const corners = cornersOf(body)

  if (corners.length >= 3) {
    return { build: values => ({ items: [item('polygon', corners.map(corner => corner(values)), { label, names })] }), placed: true }
  }

  const inner = isRaw(body) ? { ...value, ...body } : value

  // [x, y, width, height]
  const box = numbers(body)
  const start = box.length === 4 ? ([box[0]!, box[1]!] as Pt) : corners[0] ? corners[0]({}) : value.x !== undefined ? point(value) : null
  const make = single(box.length === 4 ? { height: box[3], width: box[2] } : inner, formOf(form), dims)

  return (
    make && {
      build: values => ({ items: make(values).items.map(entry => ({ ...entry, at: start ? entry.at.map(corner => add(corner, start)) : entry.at, label, names })) }),
      placed: Boolean(start)
    }
  )
}

const halfWidth = (entry: Item): [number, number] => {
  const xs = entry.at.map(corner => corner[0])

  return [Math.min(...xs) - entry.r[0], Math.max(...xs) + entry.r[0]]
}

function scene(raw: Raw, entries: unknown[], dims: Dims): Builder {
  const sliders = dims.params().map(param => param.name)
  const spots = isRaw(raw.points) ? raw.points : {}
  const known = new Map(Object.entries(spots).flatMap(([name, value]) => {
    const at = readPoint(value, sliders)

    return at ? [[name.toUpperCase(), at] as const] : []
  }))

  // Points named inside the list can be used by the shapes after them.
  for (const entry of entries) {
    if (isRaw(entry)) {
      const name = text(pick(entry, 'label', 'name', 'id')).toUpperCase()
      const at = readPoint(entry.point ?? (text(entry.type) === 'point' ? entry : undefined), sliders)

      if (name && at && !known.has(name)) {
        known.set(name, at)
      }
    }
  }

  const parts = entries.slice(0, 60).map(entry => readPart(entry, dims, known)).filter(entry => entry !== null)

  for (const [name, at] of Object.entries(spots).length > 0 ? known : []) {
    parts.push({ build: values => ({ items: [item('point', [at(values)], { label: name })] }), placed: true })
  }

  if (parts.length === 0) {
    throw new Error(`No shape could be read. ${HELP}`)
  }

  const row = parts.length > 1 && parts.every(part => !part.placed)

  return values => {
    const built = parts.map(part => part.build(values).items)
    const gap = 0.16 * Math.max(...built.flat().map(entry => halfWidth(entry)).map(([low, high]) => high - low))
    let right = 0

    const items = built.flatMap((entries, index) =>
      entries.map(entry => {
        if (!row) {
          return entry
        }

        const [low, high] = halfWidth(entry)
        const ground = Math.min(...entry.at.map(corner => corner[1])) - entry.r[1]
        const start = index === 0 ? 0 : right + gap
        right = start + high - low

        return { ...entry, at: entry.at.map(corner => sub(corner, [low - start, ground])) }
      })
    )

    return { coordinates: !row, items }
  }
}

const EXTRAS: [Extra, RegExp][] = [
  ['height', /height|altitude|높이|수선/],
  ['median', /median|centroid|중선|무게중심/],
  ['bisector', /bisect|이등분/],
  ['incircle', /inc|inscribed|내접|내심/],
  ['circumcircle', /circum|외접|외심/],
  ['diagonal', /diagonal|대각/]
]

export function readGeometry(raw: Raw, type: string, ko = true): GeometryPlan {
  const inside = Object.keys(raw).find(key => formOf(key) && isRaw(raw[key]))
  const block = inside && !formOf(type) ? { ...raw, ...(raw[inside] as Raw) } : raw
  const dims = readDims(block, ko)
  const shapes = list(pick(block, 'shapes', 'items', 'objects', 'elements', 'figures', 'data')).filter(isRaw)
  const alone = shapes.length === 1 && !block.points ? shapes[0]! : undefined
  // One shape with measures only is the figure itself, and gets everything a figure gets.
  const aloneForm = alone && formOf(alone.type ?? alone.shape ?? Object.keys(alone).find(key => formOf(key) && isRaw(alone[key])))
  const aloneBlock = aloneForm ? { ...block, ...alone, ...(isRaw(alone[aloneForm]) ? (alone[aloneForm] as Raw) : {}) } : undefined
  const form = formOf(type) || formOf(pick(block, 'shape', 'figure', 'form', 'name', 'kind')) || (inside ? formOf(inside) : '') || (block.radius !== undefined || block.r !== undefined || block.diameter !== undefined ? 'circle' : block.degrees !== undefined ? 'angle' : block.angles !== undefined ? 'triangle' : list(block.sides).length === 3 ? 'triangle' : block.width !== undefined && block.height !== undefined ? 'rectangle' : '')
  const direct = ['circle', 'polygon', 'segment', 'line', 'triangle', 'rectangle', 'point', 'ray'].some(key => Array.isArray(block[key]))
  const drawn = aloneBlock && aloneForm ? single(aloneBlock, aloneForm, dims) : shapes.length > 0 ? scene(block, shapes, dims) : direct ? scene(block, [block], dims) : single(block, form, dims)

  if (!drawn) {
    throw new Error(`No figure is named. ${HELP}`)
  }

  const params = dims.params()
  const show = [...list(pick(block, 'show', 'extras', 'draw', 'with')).map(text), ...Object.keys(block).filter(key => block[key] === true)].join(' ').toLowerCase()
  const build = (values: Readonly<Record<string, number>>): Figure => {
    const built = drawn(values)

    if (built.items.some(entry => [...entry.at.flat(), ...entry.r].some(value => !Number.isFinite(value) || Math.abs(value) > 1e12))) {
      throw new Impossible(`The figure has a size that is not a number. ${HELP}`, '이 값으로는 그릴 수 없어요')
    }

    return { coordinates: built.coordinates ?? false, items: built.items, known: built.known ?? 'all' }
  }

  // A block that cannot be drawn as written is refused at once; a slider that leads nowhere is not.
  build(Object.fromEntries(params.map(param => [param.name, param.value])))

  return { build, extras: EXTRAS.filter(([, words]) => words.test(show)).map(([extra]) => extra), note: text(raw.note), params, title: text(raw.title), unit: readUnit(block) }
}

/** The size of a figure across, for choosing a scale. */
export function reach(items: readonly Item[]): { high: Pt; low: Pt } {
  const dots = items.flatMap(entry => entry.at.flatMap((at): Pt[] => [sub(at, entry.r), add(at, entry.r)]))
  const xs = dots.map(dot => dot[0])
  const ys = dots.map(dot => dot[1])
  const [low, high]: [Pt, Pt] = [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]]
  const wide = size(sub(high, low))

  // A lone point still needs a window around it.
  return wide > 0 ? { high, low } : { high: add(high, [1, 1]), low: sub(low, [1, 1]) }
}
