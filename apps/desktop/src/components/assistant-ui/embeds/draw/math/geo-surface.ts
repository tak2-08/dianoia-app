import { compileExpression, type Evaluate, plainMaths, unknownLetters } from '../../chart/expression'
import { isRaw, list, number, type Param, pick, pretty, type Raw, readParams, span, text } from '../fields'

import type { Vec } from './geo-space'

export interface SurfacePlan {
  at: Evaluate
  label: string
  note: string
  params: Param[]
  title: string
  x: [number, number]
  xLabel: string
  y: [number, number]
  yLabel: string
  zLabel: string
}

export interface Mesh {
  /** Cells along one side. */
  cells: number
  /** What the floor and the ceiling of the picture stand for. */
  high: number
  low: number
  /** The cells as they are drawn; one at the edge of where the formula has a value is cut along that edge. */
  faces: Peak[][]
  /** Places row by row (y up, x across); null where the formula has no value. */
  points: (null | Peak)[]
}

export interface Peak {
  x: number
  y: number
  z: number
}

const HELP = 'Write z as a formula of x and y: {"type":"surface","expr":"sin(x)*cos(y)","domain":[-4,4]}'
const usualRange: [number, number] = [-4, 4]

/** The right side of z = …, f(x, y) = … or … = z. */
export function heightFormula(given: string): string {
  const source = plainMaths(given).trim()
  const sides = source.split(/(?<![<>!=])=(?!=)/).map(side => side.trim())

  if (sides.length === 1) {
    return source
  }

  const isHeight = (side: string) => /^(?:z|[a-zA-Z]\w?\s*\(\s*x\s*,\s*y\s*\))$/.test(side)
  const [left, right] = sides as [string, string]

  if (sides.length === 2 && (isHeight(left) || isHeight(right))) {
    return isHeight(left) ? right : left
  }

  throw new Error(`"${given.slice(0, 60)}" does not say what z is. ${HELP}`)
}

/** Heights given as rows of numbers instead of a formula. */
function fromRows(rows: number[][]): Evaluate {
  const cell = (row: number, column: number) => rows[row]?.[column] ?? NaN

  // Straight between the figures given, exact on them.
  return ({ x, y }) => {
    const [column, row] = [Math.min(Math.max(...rows.map(line => line.length)) - 2, Math.floor(x!)), Math.min(rows.length - 2, Math.floor(y!))]
    const [right, up] = [x! - column, y! - row]

    return (cell(row, column) * (1 - right) + cell(row, column + 1) * right) * (1 - up) + (cell(row + 1, column) * (1 - right) + cell(row + 1, column + 1) * right) * up
  }
}

export function readSurface(raw: Raw): SurfacePlan {
  const given = pick(raw, 'expr', 'expression', 'function', 'formula', 'equation', 'z', 'f', 'functions', 'series')
  const first = Array.isArray(given) && given.some(entry => typeof entry === 'string' || isRaw(entry)) ? given[0] : given
  const source = text(isRaw(first) ? pick(first, 'expr', 'expression', 'function', 'formula', 'value', 'data') : first)
  const table = [raw.data, raw.values, raw.z, raw.heights].find(value => Array.isArray(value) && value.length > 1 && value.every(row => Array.isArray(row) && row.length > 1)) as undefined | unknown[][]
  const words = { note: text(raw.note), title: text(raw.title), xLabel: text(raw.xlabel) || 'x', yLabel: text(raw.ylabel) || 'y', zLabel: text(raw.zlabel) || 'z' }

  if (!source && table) {
    const rows = table.slice(0, 200).map(row => row.slice(0, 200).map(value => number(value) ?? NaN))

    return { ...words, at: fromRows(rows), label: '', params: [], x: [0, Math.max(...rows.map(row => row.length)) - 1], y: [0, rows.length - 1] }
  }

  if (!source) {
    throw new Error(`The surface has no formula. ${HELP}`)
  }

  const formula = heightFormula(source)
  const params = readParams(raw.params)
  const names = ['x', 'y', ...params.map(param => param.name)]
  // A letter with no slider gets one, so the surface can be drawn and the letter tried out.
  const missing = readParams(Object.fromEntries(unknownLetters(formula, names).slice(0, 4).map(name => [name, [1, -3, 3]])))

  const both = pick(raw, 'domain', 'range')
  const [left, right] = Array.isArray(both) && both.length === 2 && both.some(entry => Array.isArray(entry) || isRaw(entry) || (typeof entry === 'string' && span(entry))) ? both.map(span) : isRaw(both) && (both.x || both.y) ? [span(both.x), span(both.y)] : list(both).length === 4 ? [span(list(both).slice(0, 2)), span(list(both).slice(2))] : [span(both), span(both)]
  const own = (...keys: string[]) => span(pick(raw, ...keys))
  let at: Evaluate

  try {
    at = compileExpression(formula, [...names, ...missing.map(param => param.name)])
  } catch (error) {
    throw new Error(`Cannot read the formula "${source.slice(0, 60)}": ${error instanceof Error ? error.message : ''}. ${HELP}`)
  }

  return {
    ...words,
    at,
    label: `z = ${tidyFormula(formula)}`,
    params: [...params, ...missing],
    x: own('xdomain', 'xrange', 'x', 'xlim') ?? left ?? usualRange,
    y: own('ydomain', 'yrange', 'y', 'ylim') ?? right ?? left ?? usualRange
  }
}

/** `pretty` takes the bracket after a power for its own; a space keeps it. */
export const tidyFormula = (formula: string) => pretty(formula.replace(/\)/g, ' )')).replace(/ \)/g, ')')

const along = ([low, high]: [number, number], part: number) => low + (high - low) * part

export function meshFor(plan: SurfacePlan, values: Readonly<Record<string, number>>, cells: number): Mesh {
  const spot = (x: number, y: number): null | Peak => {
    const z = plan.at({ ...values, x, y })

    return Number.isFinite(z) ? { x, y, z } : null
  }

  const places = Array.from({ length: (cells + 1) ** 2 }, (_value, index): [number, number] => [along(plan.x, (index % (cells + 1)) / cells), along(plan.y, Math.floor(index / (cells + 1)) / cells)])
  const points = places.map(([x, y]) => spot(x, y))
  const sorted = points.flatMap(point => (point ? [point.z] : [])).sort((a, b) => a - b)

  if (sorted.length === 0) {
    throw new Error(`The formula has no value anywhere between x ${plan.x.join(' and ')}, y ${plan.y.join(' and ')}. Choose another "domain".`)
  }

  const part = (share: number) => sorted[Math.round((sorted.length - 1) * share)]!
  let [low, high] = [sorted[0]!, sorted.at(-1)!]
  const usual = part(0.95) - part(0.05)

  // A pole would press everything else flat: the picture is cut a little above what is usual.
  if (usual > 0 && high - low > usual * 8) {
    ;[low, high] = [Math.max(low, part(0.05) - usual), Math.min(high, part(0.95) + usual)]
  }

  if (high - low < 1e-9 * Math.max(1, Math.abs(high))) {
    const room = Math.max(1, Math.abs(high) * 0.1)
    ;[low, high] = [low - room, high + room]
  }

  /** The last place with a value on the way from one that has one to one that has none. */
  const rim = (from: Peak, [toX, toY]: [number, number]): Peak => {
    let [start, end, best] = [0, 1, from]

    for (let round = 0; round < 14; round += 1) {
      const part = (start + end) / 2
      const found = spot(from.x + (toX - from.x) * part, from.y + (toY - from.y) * part)

      if (found) {
        ;[start, best] = [part, found]
      } else {
        end = part
      }
    }

    return best
  }

  const faces: Peak[][] = []

  for (let index = 0; index < cells * (cells + 1); index += 1) {
    if (index % (cells + 1) === cells) {
      continue
    }

    const corners = [index, index + 1, index + cells + 2, index + cells + 1]

    const face = corners.flatMap((corner, step): Peak[] => {
      const next = corners[(step + 1) % 4]!
      const [one, two] = [points[corner], points[next]]

      return [...(one ? [one] : []), ...(one && !two ? [rim(one, places[next]!)] : []), ...(!one && two ? [rim(two, places[corner]!)] : [])]
    })

    // Off the top or the bottom altogether: past a pole there is nothing to show.
    if (face.length > 2 && !face.every(corner => corner.z > high) && !face.every(corner => corner.z < low)) {
      faces.push(face)
    }
  }

  return { cells, faces, high, low, points }
}

/** The highest and lowest places, looked for more closely than the mesh does. `endless` where it climbs past any figure. */
export function peaks(plan: SurfacePlan, values: Readonly<Record<string, number>>, { cells, high, low, points }: Mesh): { high: Found; low: Found } {
  const middle = [(plan.x[0] + plan.x[1]) / 2, (plan.y[0] + plan.y[1]) / 2] as const

  const climb = (from: Peak, sign: 1 | -1): Peak => {
    let best = from
    let [dx, dy] = [(plan.x[1] - plan.x[0]) / cells, (plan.y[1] - plan.y[0]) / cells]

    for (let round = 0; round < 90; round += 1) {
      const next = [[dx, 0], [-dx, 0], [0, dy], [0, -dy]]
        .map(([stepX, stepY]) => [Math.min(plan.x[1], Math.max(plan.x[0], best.x + stepX!)), Math.min(plan.y[1], Math.max(plan.y[0], best.y + stepY!))] as const)
        .map(([x, y]) => ({ x, y, z: plan.at({ ...values, x, y }) }))
        .filter(({ z }) => Number.isFinite(z) && (z - best.z) * sign > 0)
        .sort((one, two) => (two.z - one.z) * sign)[0]

      if (next) {
        best = next
      } else {
        ;[dx, dy] = [dx / 2, dy / 2]
      }
    }

    return best
  }

  const find = (sign: 1 | -1): Found => {
    const there = points.filter(point => point !== null).sort((one, two) => (two.z - one.z) * sign)
    const first = climb(there[0]!, sign)
    // Of several equal summits, the one nearest the middle is the one people mean.
    const central = there
      .filter(point => (there[0]!.z - point.z) * sign < (high - low) * 0.03)
      .sort((one, two) => Math.hypot(one.x - middle[0], one.y - middle[1]) - Math.hypot(two.x - middle[0], two.y - middle[1]))[0]!
    const other = climb(central, sign)
    const best = (first.z - other.z) * sign > 1e-7 * (high - low) ? first : other
    const tidy = (value: number) => Number(value.toFixed(4)) + 0
    const height = Math.abs(best.z) < 1e-6 * (high - low) ? 0 : Number(best.z.toPrecision(8))

    return { endless: Math.abs(best.z) > 1e3 * Math.max(Math.abs(high), Math.abs(low), 1e-9), x: tidy(best.x), y: tidy(best.y), z: height }
  }

  return { high: find(1), low: find(-1) }
}

export interface Found extends Peak {
  endless: boolean
}

/** The box the surface is drawn in: x and y keep their proportions, and so does z while that stays readable. */
export function boxFor(plan: SurfacePlan, { high, low }: Mesh) {
  const [wide, deep, tall] = [plan.x[1] - plan.x[0], plan.y[1] - plan.y[0], high - low]
  const across = Math.max(wide, deep)
  const half: Vec = [Math.max(0.35, wide / across), Math.max(0.35, deep / across), Math.min(1, Math.max(0.42, tall / across))]

  return {
    half,
    place: (x: number, y: number, z: number): Vec => [
      ((x - plan.x[0]) / wide) * 2 * half[0] - half[0],
      ((y - plan.y[0]) / deep) * 2 * half[1] - half[1],
      ((Math.min(high, Math.max(low, z)) - low) / tall) * 2 * half[2] - half[2]
    ]
  }
}
