import { type Dim, Impossible } from './geo-dims'

/** Sizes of a solid that the block leaves open but fixes by another measure: a slanted length or the volume. */

type Values = Readonly<Record<string, number>>

/** A size that was worked out, with the rule it came from ('' where that would be too long to write). */
export interface Solved {
  name: 'a' | 'b' | 'c' | 'h' | 'r'
  rule: string
}

/** The base of a cylinder, cone, prism or pyramid, for a width (radius or side) of 1. */
interface Base {
  area: (values: Values) => number
  name: 'a' | 'r'
  /** How the height and the width follow from the volume. */
  rules: { tall: string; wide: string }
  /** 3 for a solid with a tip, whose volume is a third of the upright one. */
  share: 1 | 3
}

/** A line from the tip down to the base. `inner` is how far from the middle it ends, for a width of 1. */
export interface Slant {
  inner: (values: Values) => number
  long: Dim
  rules: { tall: string; wide: string }
}

interface Given {
  tall: Dim | null
  volume: Dim | null
  wide: Dim | null
}

/** The other leg of a right triangle with this long side. */
export function legOf(long: number, leg: number): number {
  if (!(long > leg)) {
    throw new Impossible(`The slanted length ${Number(long.toPrecision(6))} is too short: it must be longer than ${Number(leg.toPrecision(6))}. Use for example {"type":"cone","r":3,"slant":5}`, '비스듬한 길이가 너무 짧아서 입체가 되지 않아요')
  }

  return Math.sqrt(long * long - leg * leg)
}

/** Width and height, one of them worked out from the slanted length or the volume. Null when that is not enough. */
export function solveTall(base: Base, { tall, volume, wide }: Given, slant: null | Slant): { solved: null | Solved; tall: Dim; wide: Dim } | null {
  if (wide && tall) {
    return { solved: null, tall, wide }
  }

  if (slant && wide) {
    return { solved: { name: 'h', rule: slant.rules.tall }, tall: values => legOf(slant.long(values), wide(values) * slant.inner(values)), wide }
  }

  if (slant && tall) {
    return { solved: { name: base.name, rule: slant.rules.wide }, tall, wide: values => legOf(slant.long(values), tall(values)) / slant.inner(values) }
  }

  if (volume && wide) {
    return { solved: { name: 'h', rule: base.rules.tall }, tall: values => (base.share * volume(values)) / (base.area(values) * wide(values) ** 2), wide }
  }

  if (volume && tall) {
    return { solved: { name: base.name, rule: base.rules.wide }, tall, wide: values => Math.sqrt((base.share * volume(values)) / (base.area(values) * tall(values))) }
  }

  return null
}
