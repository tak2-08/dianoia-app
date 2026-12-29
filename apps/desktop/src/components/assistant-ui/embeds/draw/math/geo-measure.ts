import { about, angleName, anglesOf, areaOf, bisectorFoot, circumcircle, crossesItself, distance, ellipseLength, equals, equalsPi, footOf, incircle, middle, type Named, polygonNames, type Pt, show, showAngle, sidesOf, squared, toDegrees } from './geo-maths'
import type { Extra, Item, Known } from './geo-read'

export interface Measured {
  /** Said under the drawing too, not only in the table. */
  main?: boolean
  name: string
  value: string
}

/** The angle from the first arm to the second, counter-clockwise, 0 to 360. */
export function angleOf({ at: [corner, one, two] }: Item): number {
  const turn = toDegrees(Math.atan2(two![1] - corner![1], two![0] - corner![0]) - Math.atan2(one![1] - corner![1], one![0] - corner![0]))

  return turn < -1e-9 ? turn + 360 : Math.max(0, turn)
}

/** The angle between the arms of a mark in a figure: the smaller one. */
export const markedAngle = (item: Item) => Math.min(angleOf(item), 360 - angleOf(item))

/** The corner whose height is drawn: the one across from the longest side, so the foot lies inside. */
export function heightCorner(points: readonly Pt[], known: Known): number {
  if (known === 'height') {
    return 0
  }

  const sides = sidesOf(points)
  // Equal sides: keep the corner on top.
  const longest = sides.reduce((best, side, index) => (side > sides[best]! * (1 + 1e-9) || (index === 1 && side >= sides[best]! * (1 - 1e-9)) ? index : best), 0)

  return (longest + 2) % 3
}

export function heightOf(points: readonly Pt[], known: Known) {
  const corner = heightCorner(points, known)
  const [from, a, b] = [points[corner]!, points[(corner + 1) % 3]!, points[(corner + 2) % 3]!]
  const foot = footOf(from, a, b)

  return { a, b, foot, from, long: distance(from, foot) }
}

const listed = (names: readonly Named[], ko: boolean) => names.map(name => (ko ? name.ko : name.en)).join(' · ')

/** Everything that can be said about a figure standing alone. */
export function measureOne(item: Item, known: Known, extras: ReadonlySet<Extra>, unit: string, ko: boolean): Measured[] {
  const word = (korean: string, english: string) => (ko ? korean : english)
  const area = squared(unit)

  if (item.kind === 'angle') {
    const degrees = angleOf(item)

    return [
      { main: true, name: word('각', 'Angle'), value: showAngle(degrees) },
      { main: true, name: word('종류', 'Kind'), value: listed([angleName(degrees)], ko) },
      ...(degrees > 0 && degrees < 90 ? [{ main: true, name: word('여각', 'Complement'), value: showAngle(90 - degrees) }] : []),
      ...(degrees > 0 && degrees < 180 ? [{ main: true, name: word('보각', 'Supplement'), value: showAngle(180 - degrees) }] : []),
      { name: word('라디안', 'Radians'), value: `${about((degrees * Math.PI) / 180)}` }
    ]
  }

  if (item.kind === 'circle') {
    const [r] = item.r

    return [
      { main: true, name: word('반지름', 'Radius'), value: about(r, unit) },
      { main: true, name: word('지름', 'Diameter'), value: about(2 * r, unit) },
      { main: true, name: word('둘레', 'Circumference'), value: equalsPi(2 * r, unit).replace(/^= /, '') },
      { main: true, name: word('넓이', 'Area'), value: equalsPi(r * r, area).replace(/^= /, '') },
      ...(item.slice
        ? [
            { main: true, name: word('중심각', 'Angle'), value: showAngle(item.slice) },
            { main: true, name: word('호의 길이', 'Arc length'), value: equalsPi((2 * r * item.slice) / 360, unit).replace(/^= /, '') },
            { main: true, name: word('부채꼴 넓이', 'Sector area'), value: equalsPi((r * r * item.slice) / 360, area).replace(/^= /, '') }
          ]
        : [])
    ]
  }

  if (item.kind === 'ellipse') {
    const [a, b] = item.r
    const focal = Math.sqrt(Math.abs(a * a - b * b))

    return [
      { main: true, name: word('넓이', 'Area'), value: equalsPi(a * b, area).replace(/^= /, '') },
      { main: true, name: word('둘레', 'Perimeter'), value: `≈ ${show(ellipseLength(a, b), unit)}` },
      { main: true, name: word('중심에서 초점까지', 'Centre to focus'), value: about(focal, unit) },
      { main: true, name: word('이심률', 'Eccentricity'), value: about(focal / Math.max(a, b)) },
      { name: word('긴 축', 'Major axis'), value: about(2 * Math.max(a, b), unit) },
      { name: word('짧은 축', 'Minor axis'), value: about(2 * Math.min(a, b), unit) }
    ]
  }

  return item.kind === 'polygon' ? measurePolygon(item, known, extras, unit, ko) : []
}

function measurePolygon({ at, names }: Item, known: Known, extras: ReadonlySet<Extra>, unit: string, ko: boolean): Measured[] {
  const word = (korean: string, english: string) => (ko ? korean : english)
  const sides = sidesOf(at)
  const angles = anglesOf(at)
  const plain = !crossesItself(at)
  const corner = (index: number) => names[index % at.length]!
  const kind = { main: true, name: word('종류', 'Kind'), value: listed(polygonNames(at), ko) }
  const found: Measured[] = []

  if (known === 'height') {
    const { long } = heightOf(at, known)

    return [
      { main: true, name: word('넓이', 'Area'), value: `½ × ${show(sides[1]!)} × ${show(long)} ${equals((sides[1]! * long) / 2, squared(unit))}` },
      { name: word('밑변', 'Base'), value: about(sides[1]!, unit) },
      { name: word('높이', 'Height'), value: about(long, unit) }
    ]
  }

  found.push(kind)

  if (known === 'all') {
    found.push(
      { main: true, name: word('넓이', 'Area'), value: plain ? about(areaOf(at), squared(unit)) : word('변이 엇갈려 정할 수 없음', 'none: the sides cross') },
      { main: true, name: word('둘레', 'Perimeter'), value: about(sides.reduce((sum, side) => sum + side, 0), unit) }
    )
  } else if (at.length === 3) {
    const least = Math.min(...sides)
    // Written in the order the corners are, each side by the corner across from it.
    found.push({ main: true, name: `${corner(1)}${corner(2)} : ${corner(2)}${corner(0)} : ${corner(0)}${corner(1)}`, value: [1, 2, 0].map(index => show(Number((sides[index]! / least).toFixed(3)))).join(' : ') })
  }

  if (at.length > 4 && plain) {
    found.push({ main: true, name: word('내각의 합', 'Sum of angles'), value: `${(at.length - 2) * 180}°` })
  }

  const measure = known === 'all'

  if (at.length === 3 && measure) {
    if (extras.has('height')) {
      const { a, b, long } = heightOf(at, known)
      found.push({ main: true, name: word('높이', 'Height'), value: `${about(long, unit)} (${word('밑변', 'on')} ${corner(at.indexOf(a))}${corner(at.indexOf(b))})` })
    }

    if (extras.has('median')) {
      at.forEach((point, index) => found.push({ name: `${word('중선', 'Median')} ${corner(index)}`, value: about(distance(point, middle(at[(index + 1) % 3]!, at[(index + 2) % 3]!)), unit) }))
    }

    if (extras.has('bisector')) {
      at.forEach((point, index) => found.push({ name: `${word('각의 이등분선', 'Bisector')} ${corner(index)}`, value: about(distance(point, bisectorFoot(at, index)), unit) }))
    }

    if (extras.has('incircle')) {
      found.push({ main: true, name: word('내접원 반지름', 'Inradius'), value: about(incircle(at).r, unit) })
    }

    if (extras.has('circumcircle')) {
      found.push({ main: true, name: word('외접원 반지름', 'Circumradius'), value: about(circumcircle(at).r, unit) })
    }
  }

  if (at.length === 4 && measure && extras.has('diagonal')) {
    found.push(...[0, 1].map(index => ({ main: true, name: `${word('대각선', 'Diagonal')} ${corner(index)}${corner(index + 2)}`, value: about(distance(at[index]!, at[index + 2]!), unit) })))
  }

  if (measure) {
    sides.forEach((side, index) => found.push({ name: `${word('변', 'Side')} ${corner(index)}${corner(index + 1)}`, value: about(side, unit) }))
  }

  if (plain) {
    angles.forEach((angle, index) => found.push({ name: `∠${corner(index)}`, value: showAngle(angle) }))
  }

  return found
}

/** What there is to say about each part of a drawing made of several. */
export function measureScene(items: readonly Item[], unit: string, ko: boolean): Measured[] {
  const word = (korean: string, english: string) => (ko ? korean : english)
  const seen = new Map<string, number>()
  const kindOf = (item: Item) => (item.kind === 'polygon' ? polygonNames(item.at)[0]!.en : item.kind)

  const titled = (item: Item, korean: string, english: string) => {
    const own = item.label || item.names.filter(Boolean).join('')

    if (own) {
      // "원 O", but "내접원" by itself.
      return item.label.length > 2 ? own : `${word(korean, english)} ${own}`
    }

    const count = (seen.get(kindOf(item)) ?? 0) + 1
    seen.set(kindOf(item), count)

    return items.filter(other => kindOf(other) === kindOf(item) && !other.label && !other.names.some(Boolean)).length > 1 ? `${word(korean, english)} ${count}` : word(korean, english)
  }

  return items.flatMap((item): Measured[] => {
    if (item.kind === 'circle') {
      const [r] = item.r
      const name = titled(item, '원', 'Circle')

      return [
        { main: true, name: `${name} ${word('넓이', 'area')}`, value: equalsPi(r * r, squared(unit)).replace(/^= /, '') },
        { name: `${name} ${word('반지름', 'radius')}`, value: about(r, unit) },
        { name: `${name} ${word('둘레', 'circumference')}`, value: equalsPi(2 * r, unit).replace(/^= /, '') }
      ]
    }

    if (item.kind === 'ellipse') {
      const name = titled(item, '타원', 'Ellipse')

      return [
        { main: true, name: `${name} ${word('넓이', 'area')}`, value: equalsPi(item.r[0] * item.r[1], squared(unit)).replace(/^= /, '') },
        { name: `${name} ${word('둘레', 'perimeter')}`, value: `≈ ${show(ellipseLength(...item.r), unit)}` }
      ]
    }

    if (item.kind === 'polygon') {
      const name = titled(item, polygonNames(item.at)[0]!.ko, polygonNames(item.at)[0]!.en)

      return [
        ...(crossesItself(item.at) ? [] : [{ main: true, name: `${name} ${word('넓이', 'area')}`, value: about(areaOf(item.at), squared(unit)) }]),
        { name: `${name} ${word('둘레', 'perimeter')}`, value: about(sidesOf(item.at).reduce((sum, side) => sum + side, 0), unit) }
      ]
    }

    if (item.kind === 'segment' || item.kind === 'arrow') {
      return [{ main: true, name: `${titled(item, item.kind === 'arrow' ? '화살표' : '선분', item.kind === 'arrow' ? 'Arrow' : 'Segment')} ${word('길이', 'length')}`, value: about(distance(item.at[0]!, item.at[1]!), unit) }]
    }

    if (item.kind === 'angle') {
      return [{ main: true, name: titled(item, '각', 'Angle'), value: showAngle(markedAngle(item)) }]
    }

    return item.kind === 'point' ? [{ name: titled(item, '점', 'Point'), value: `(${show(item.at[0]![0])}, ${show(item.at[0]![1])})` }] : []
  })
}
