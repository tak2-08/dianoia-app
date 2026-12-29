import { show as write } from '../fields'

/** Plane geometry for the figures: what is drawn is measured here, never taken from the block. */

export type Pt = readonly [number, number]

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]]
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]]
export const times = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k]
export const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1]
export const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0]
export const size = (a: Pt) => Math.hypot(a[0], a[1])
export const distance = (a: Pt, b: Pt) => size(sub(a, b))
export const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
export const middle = (a: Pt, b: Pt) => mix(a, b, 0.5)
export const toDegrees = (radians: number) => (radians * 180) / Math.PI
export const toRadians = (degrees: number) => (degrees * Math.PI) / 180
export const near = (a: number, b: number, tolerance = 1e-6) => Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b))

/** The same length and direction, one unit long; a point has none. */
export const unit = (a: Pt): Pt => {
  const long = size(a)

  return long > 0 ? times(a, 1 / long) : [0, 0]
}

const after = <T,>(points: readonly T[], index: number) => points[(index + 1) % points.length]!
const before = <T,>(points: readonly T[], index: number) => points[(index + points.length - 1) % points.length]!

/** Twice the area, positive when the corners run counter-clockwise. */
const turning = (points: readonly Pt[]) => points.reduce((sum, corner, index) => sum + cross(corner, after(points, index)), 0)

export const areaOf = (points: readonly Pt[]) => Math.abs(turning(points)) / 2
export const sidesOf = (points: readonly Pt[]) => points.map((corner, index) => distance(corner, after(points, index)))
export const isClockwise = (points: readonly Pt[]) => turning(points) < 0

/** The inside angle at each corner, in degrees; more than 180 where the figure is dented. */
export function anglesOf(points: readonly Pt[]): number[] {
  const way = isClockwise(points) ? -1 : 1

  return points.map((corner, index) => {
    const next = sub(after(points, index), corner)
    const last = sub(before(points, index), corner)
    const angle = toDegrees(Math.atan2(cross(next, last) * way, dot(next, last)))

    return angle < 0 ? angle + 360 : angle
  })
}

/** Whether two sides that do not share a corner cross; such a figure has no plain area. */
export function crossesItself(points: readonly Pt[]): boolean {
  const count = points.length

  return points.some((a, i) =>
    points.some((c, j) => {
      if (j <= i + 1 || (i === 0 && j === count - 1)) {
        return false
      }

      const b = after(points, i)
      const d = after(points, j)
      const [one, two] = [cross(sub(b, a), sub(c, a)), cross(sub(b, a), sub(d, a))]
      const [three, four] = [cross(sub(d, c), sub(a, c)), cross(sub(d, c), sub(b, c))]

      return one * two < 0 && three * four < 0
    })
  )
}

/** Where the perpendicular from a point meets the line through a and b. */
export function footOf(from: Pt, a: Pt, b: Pt): Pt {
  const along = sub(b, a)

  return add(a, times(along, dot(sub(from, a), along) / (dot(along, along) || 1)))
}

export function incircle([a, b, c]: readonly Pt[]): { center: Pt; r: number } {
  const [opposite, second, third] = [distance(b!, c!), distance(c!, a!), distance(a!, b!)]
  const round = opposite + second + third

  return {
    center: times(add(add(times(a!, opposite), times(b!, second)), times(c!, third)), 1 / round),
    r: (2 * areaOf([a!, b!, c!])) / round
  }
}

export function circumcircle([a, b, c]: readonly Pt[]): { center: Pt; r: number } {
  const [u, v] = [sub(b!, a!), sub(c!, a!)]
  const twice = 2 * cross(u, v)
  const offset: Pt = [(v[1] * dot(u, u) - u[1] * dot(v, v)) / twice, (u[0] * dot(v, v) - v[0] * dot(u, u)) / twice]

  return { center: add(a!, offset), r: size(offset) }
}

/** Where the bisector of the angle at `corner` meets the side across it. */
export function bisectorFoot(points: readonly Pt[], corner: number): Pt {
  const [at, next, last] = [points[corner]!, points[(corner + 1) % 3]!, points[(corner + 2) % 3]!]
  const [one, two] = [distance(at, next), distance(at, last)]

  return mix(next, last, one / (one + two))
}

/** Circumference of an ellipse, by the arithmetic-geometric mean: exact to the last digit shown. */
export function ellipseLength(a: number, b: number): number {
  let [x, y] = [Math.max(a, b), Math.min(a, b)]

  if (y <= 0) {
    return 4 * x
  }

  let sum = x * x - (x * x - y * y) / 2
  let power = 0.5

  for (let round = 0; round < 12 && Math.abs(x - y) > 1e-14 * x; round += 1) {
    const difference = (x - y) / 2
    ;[x, y] = [(x + y) / 2, Math.sqrt(x * y)]
    power *= 2
    sum -= power * difference * difference
  }

  return (4 * Math.PI * sum) / (x + y)
}

export const regular = (sides: number, side: number): Pt[] => {
  const r = side / (2 * Math.sin(Math.PI / sides))
  // Standing on a side.
  const first = -Math.PI / 2 - Math.PI / sides

  return Array.from({ length: sides }, (_value, index): Pt => [r * Math.cos(first + (2 * Math.PI * index) / sides), r * Math.sin(first + (2 * Math.PI * index) / sides)])
}

export interface Named {
  en: string
  ko: string
}

const name = (ko: string, en: string): Named => ({ en, ko })

/** What a triangle with these sides and angles is called: by its sides, then by its angles. */
export function triangleNames(points: readonly Pt[]): Named[] {
  const [a, b, c] = sidesOf(points) as [number, number, number]
  const widest = Math.max(...anglesOf(points))
  const equal = [near(a, b), near(b, c), near(c, a)].filter(Boolean).length
  const right = near(widest, 90)

  if (equal >= 2) {
    return [name('정삼각형', 'Equilateral triangle')]
  }

  if (equal === 1) {
    return right ? [name('직각이등변삼각형', 'Right isosceles triangle')] : [name('이등변삼각형', 'Isosceles triangle'), widest > 90 ? name('둔각삼각형', 'obtuse') : name('예각삼각형', 'acute')]
  }

  return [right ? name('직각삼각형', 'Right triangle') : widest > 90 ? name('둔각삼각형', 'Obtuse triangle') : name('예각삼각형', 'Acute triangle')]
}

export function quadName(points: readonly Pt[]): Named {
  const [a, b, c, d] = sidesOf(points) as [number, number, number, number]
  const sides = points.map((corner, index) => sub(after(points, index), corner))
  const parallel = (one: Pt, two: Pt) => Math.abs(cross(unit(one), unit(two))) < 1e-6
  const square = anglesOf(points).every(angle => near(angle, 90))
  const pairs = [parallel(sides[0]!, sides[2]!), parallel(sides[1]!, sides[3]!)].filter(Boolean).length

  if (crossesItself(points)) {
    return name('변이 엇갈린 사각형', 'Crossed quadrilateral')
  }

  if (near(a, b) && near(b, c) && near(c, d)) {
    return square ? name('정사각형', 'Square') : name('마름모', 'Rhombus')
  }

  if (square) {
    return name('직사각형', 'Rectangle')
  }

  if (pairs === 2) {
    return name('평행사변형', 'Parallelogram')
  }

  if (pairs === 1) {
    return near(a, c) || near(b, d) ? name('등변사다리꼴', 'Isosceles trapezoid') : name('사다리꼴', 'Trapezoid')
  }

  return (near(a, b) && near(c, d)) || (near(b, c) && near(d, a)) ? name('연꼴', 'Kite') : name('사각형', 'Quadrilateral')
}

const COUNTS = ['오', '육', '칠', '팔', '구', '십', '십일', '십이']
const GREEK = ['Pentagon', 'Hexagon', 'Heptagon', 'Octagon', 'Nonagon', 'Decagon', '11-gon', '12-gon']

export function polygonNames(points: readonly Pt[]): Named[] {
  if (points.length === 3) {
    return triangleNames(points)
  }

  if (points.length === 4) {
    return [quadName(points)]
  }

  const count = points.length
  const sides = sidesOf(points)
  const angles = anglesOf(points)
  const even = sides.every(side => near(side, sides[0]!)) && angles.every(angle => near(angle, angles[0]!))
  const english = GREEK[count - 5] ?? `${count}-gon`

  return [even ? name(`정${COUNTS[count - 5] ?? count}각형`, `Regular ${english.toLowerCase()}`) : name(`${COUNTS[count - 5] ?? count}각형`, english)]
}

export function angleName(degrees: number): Named {
  if (near(degrees, 90)) {
    return name('직각', 'Right angle')
  }

  if (near(degrees, 180)) {
    return name('평각', 'Straight angle')
  }

  if (near(degrees, 360) || near(degrees, 0)) {
    return degrees > 1 ? name('한 바퀴', 'Full turn') : name('0°', 'Zero angle')
  }

  return degrees < 90 ? name('예각', 'Acute angle') : degrees < 180 ? name('둔각', 'Obtuse angle') : name('180°보다 큰 각', 'Reflex angle')
}

/** 53.1°; an angle that is nearly but not quite a right one keeps enough digits to say so. */
export function showAngle(degrees: number): string {
  if (!Number.isFinite(degrees)) {
    return '–'
  }

  const off = Math.abs(degrees - 90)

  if (off > 1e-6 && off < 0.05) {
    const digits = off >= 0.005 ? 2 : off >= 0.0005 ? 3 : 0

    return digits ? `${degrees.toFixed(digits)}°` : '90°'
  }

  return `${Number(degrees.toFixed(1))}°`
}

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/** A figure for the page; a huge or tiny one as 5.04 × 10¹⁹, the way it is written by hand. */
export const show = (value: number, measure = '') =>
  write(value, measure).replace(/e([+-])(\d+)/, (_all, sign: string, power: string) => ` × 10${sign === '-' ? '⁻' : ''}${[...power].map(digit => RAISED[Number(digit)]).join('')}`)

/** Whether three decimals say all of it. */
export const isExact = (value: number) => Math.abs(value) < 1e12 && Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6 * Math.max(1, Math.abs(value))

/** "= 6 cm²" when that is all of it, "≈ 5.831 cm" when it is rounded. */
export const equals = (value: number, measure = '') => `${isExact(value) ? '=' : '≈'} ${show(value, measure)}`

/** The same without the sign for an exact figure: "6", "≈ 5.831". */
export const about = (value: number, measure = '') => `${isExact(value) ? '' : '≈ '}${show(value, measure)}`

/** A multiple of π as it is taught: "= 25π ≈ 78.54". */
export function equalsPi(times: number, measure = ''): string {
  const value = show(times * Math.PI, measure)

  if (isExact(times)) {
    return `= ${near(times, 1, 1e-12) ? '' : show(times)}π ≈ ${value}`
  }

  return isExact(times * 3) ? `= ${near(times * 3, 1, 1e-12) ? '' : show(times * 3)}π/3 ≈ ${value}` : `≈ ${value}`
}

export const squared = (measure: string) => (measure ? `${measure}²` : '')
export const cubed = (measure: string) => (measure ? `${measure}³` : '')
