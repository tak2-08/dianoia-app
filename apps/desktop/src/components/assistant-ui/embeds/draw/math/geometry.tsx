import { type ReactNode, useId, useMemo, useState } from 'react'

import { roundStep } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { clip, INK, MUTED, seriesColor, textWidth } from '../plot'

import { atMost, Impossible } from './geo-dims'
import { add, anglesOf, areaOf, bisectorFoot, circumcircle, crossesItself, distance, incircle, isClockwise, middle, near, type Pt, show, showAngle, sidesOf, size, sub, times, toRadians, unit as unitOf } from './geo-maths'
import { angleOf, heightOf, markedAngle, type Measured, measureOne, measureScene } from './geo-measure'
import { Arrow, type Chip, Chips, Dot, Fact, Grip, Nothing, Paper, paperMarks, Words } from './geo-parts'
import { acrossPage, aroundPoint, awayFrom, besideLine, contains, insideAngle, labelSize, type Line, makePlacer, makeView, type Placed, rayReach, type View } from './geo-place'
import { type Extra, type Figure, type GeometryPlan, type Item, reach, readGeometry } from './geo-read'

const EXTRA_COLOR: Record<Extra, string> = { bisector: seriesColor(4), circumcircle: seriesColor(5), diagonal: seriesColor(1), height: seriesColor(1), incircle: seriesColor(3), median: seriesColor(2) }
const HALF_ANGLE = 180
const MAX_GRIPS = 24

/** Figures: measured triangles, quadrilaterals, circles and angles, and drawings made of several shapes. */
export default function Geometry({ raw, type }: DrawProps) {
  const ko = useKo()
  const plan = useMemo(() => readGeometry(raw, type, ko), [ko, raw, type])
  const sliders = useSliders(plan.params)
  const [moved, setMoved] = useState<Item[] | null>(null)
  const [extras, setExtras] = useState<ReadonlySet<Extra>>(() => new Set(plan.extras))

  const drawn = useMemo<{ figure?: Figure; refused?: string }>(() => {
    try {
      return { figure: plan.build(sliders.values) }
    } catch (error) {
      return { refused: error instanceof Impossible && ko ? error.ko : error instanceof Error ? error.message : '' }
    }
  }, [ko, plan, sliders.values])

  const figure = drawn.figure && (moved ? { ...drawn.figure, items: moved } : drawn.figure)
  const single = figure && figure.items.length === 1 && figure.items[0]!.kind !== 'point' && !['arrow', 'line', 'ray', 'segment'].includes(figure.items[0]!.kind)
  const facts = figure ? (single ? measureOne(figure.items[0]!, figure.known, extras, plan.unit, ko) : measureScene(figure.items, plan.unit, ko)) : []
  const chips = figure && single ? chipsFor(figure, extras, setExtras, ko) : []
  const main = facts.filter(fact => fact.main).slice(0, 8)

  return (
    <DrawFrame
      controls={
        (chips.length > 0 || plan.params.length > 0) && (
          <>
            {chips.length > 0 && <Chips chips={chips} label={say(ko, '더 그려 보기', 'Also draw')} />}
            {plan.params.length > 0 && <Sliders onChange={sliders.set} params={plan.params} values={sliders.values} />}
          </>
        )
      }
      note={plan.note}
      onReset={
        (moved || sliders.onReset) &&
        (() => {
          setMoved(null)

          if (sliders.onReset) {
            sliders.onReset()
          }
        })
      }
      summary={
        main.length > 0 &&
        main.map(fact => (
          <Fact key={fact.name} name={fact.name}>
            {fact.value}
          </Fact>
        ))
      }
      table={facts.length > 0 ? () => asTable(facts, ko) : undefined}
      title={plan.title}
    >
      {width =>
        figure ? (
          <Drawing
            base={drawn.figure!}
            extras={extras}
            figure={figure}
            label={plan.title || main.map(fact => `${fact.name} ${fact.value}`).join(', ') || say(ko, '도형', 'Figure')}
            onMove={plan.params.length === 0 ? setMoved : undefined}
            plan={plan}
            single={Boolean(single)}
            width={width}
          />
        ) : (
          <Nothing height={200}>{drawn.refused}</Nothing>
        )
      }
    </DrawFrame>
  )
}

const asTable = (facts: readonly Measured[], ko: boolean) => ({ head: [say(ko, '항목', 'Item'), say(ko, '값', 'Value')], rows: facts.map(fact => [fact.name, fact.value]) })

function chipsFor({ items, known }: Figure, extras: ReadonlySet<Extra>, set: (next: ReadonlySet<Extra>) => void, ko: boolean): Chip[] {
  const [{ at, kind }] = items as [Item]
  const all: [Extra, string][] =
    kind !== 'polygon' || known === 'height'
      ? []
      : at.length === 3
        ? [
            ['height', say(ko, '높이', 'Height')],
            ['median', say(ko, '중선', 'Medians')],
            ['bisector', say(ko, '각의 이등분선', 'Bisectors')],
            ['incircle', say(ko, '내접원', 'Incircle')],
            ['circumcircle', say(ko, '외접원', 'Circumcircle')]
          ]
        : at.length === 4
          ? [['diagonal', say(ko, '대각선', 'Diagonals')]]
          : []

  return all.map(([extra, label]) => ({
    label,
    on: extras.has(extra),
    toggle: () => {
      const next = new Set(extras)

      if (!next.delete(extra)) {
        next.add(extra)
      }

      set(next)
    }
  }))
}

interface DrawingProps {
  /** As the block and the sliders say, before anything was dragged; it sets the scale. */
  base: Figure
  extras: ReadonlySet<Extra>
  figure: Figure
  label: string
  onMove?: (items: Item[]) => void
  plan: GeometryPlan
  single: boolean
  width: number
}

/** A window on the figure that does not breathe while a corner or a slider moves. */
function viewFor(base: Figure, plan: GeometryPlan, extras: ReadonlySet<Extra>, single: boolean, width: number): View {
  const [first] = base.items as [Item]
  const narrow = width < 480
  const names = Math.max(0, ...base.items.flatMap(item => [item.label, ...item.names]).map(name => textWidth(name) * 1.2))
  const sides = first.kind === 'polygon' && single ? Math.max(...sidesOf(first.at).map(side => textWidth(show(side, plan.unit)))) : 0
  const padX = Math.min(width * 0.26, Math.max(40, names + 22, sides + 18))
  const room = { maxHeight: narrow ? 300 : 340, minHeight: 190, padX, padY: 38 }

  if (single && first.kind === 'angle') {
    const full = angleOf(first) > HALF_ANGLE || (plan.params.length > 0 && Math.max(...plan.params.map(param => param.max)) > HALF_ANGLE)

    return makeView(width, { ...room, high: [1, 1], low: [-1, full ? -1 : 0], maxHeight: full ? 340 : 250, padX: 28, padY: 26 })
  }

  let { high, low } = reach(base.items)

  if (single && first.kind === 'polygon' && first.at.length === 3 && extras.has('circumcircle')) {
    const { center, r } = circumcircle(first.at)
    const wide = Math.max(high[0] - low[0], high[1] - low[1])

    if (r < wide * 1.6) {
      ;[low, high] = [
        [Math.min(low[0], center[0] - r), Math.min(low[1], center[1] - r)],
        [Math.max(high[0], center[0] + r), Math.max(high[1], center[1] + r)]
      ]
    }
  }

  if (plan.params.length > 0) {
    // Room to grow, so a longer side looks longer; past that the drawing shrinks to fit.
    const start = reach(plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value]))).items)
    const most = tryReach(plan) ?? start
    const [wide, tall] = [0, 1].map(axis => Math.max(high[axis]! - low[axis]!, Math.min(Math.max(most.high[axis]! - most.low[axis]!, start.high[axis]! - start.low[axis]!), (start.high[axis]! - start.low[axis]!) * 1.35))) as [number, number]
    const center = (low[0] + high[0]) / 2

    if (base.coordinates) {
      ;[low, high] = [
        [Math.min(low[0], start.low[0]), Math.min(low[1], start.low[1])],
        [Math.max(high[0], start.high[0]), Math.max(high[1], start.high[1])]
      ]
    } else {
      // Figures stand on their base; round ones grow around the middle.
      const ground = first.r[0] > 0 ? (low[1] + high[1] - tall) / 2 : low[1]
      ;[low, high] = [
        [center - wide / 2, ground],
        [center + wide / 2, ground + tall]
      ]
    }
  }

  return makeView(width, { ...room, high, low })
}

function tryReach(plan: GeometryPlan) {
  try {
    return reach(plan.build(atMost(plan.params)).items)
  } catch {
    return null
  }
}

interface Handle {
  at: Pt
  label: string
  /** The figure with this point moved there, or null where it cannot go. */
  to: (at: Pt) => Item[] | null
}

const said = (at: Pt) => `(${show(at[0])}, ${show(at[1])})`

/** What can be taken hold of. Points that began in the same place stay one point. */
function handlesOf(base: Figure, items: Item[], single: boolean, ko: boolean): Handle[] {
  const [first] = items as [Item]

  if (single && first.kind === 'angle') {
    return [{ at: first.at[2]!, label: `${say(ko, '각의 변', 'Arm of the angle')} ${first.names[2]}, ${showAngle(angleOf(first))}`, to: at => armTo(first, at) }]
  }

  if (single && first.kind === 'circle') {
    const [center] = first.at as [Pt]

    return [{ at: add(center, [first.r[0], 0]), label: `${say(ko, '반지름', 'Radius')} ${show(first.r[0])}`, to: at => (distance(at, center) > 0 ? [{ ...first, r: [distance(at, center), distance(at, center)] }] : null) }]
  }

  if (single && first.kind === 'ellipse') {
    const [center] = first.at as [Pt]

    return [0, 1].map(axis => ({
      at: add(center, axis === 0 ? [first.r[0], 0] : [0, first.r[1]]),
      label: `${axis === 0 ? 'a' : 'b'} ${show(first.r[axis]!)}`,
      to: at => {
        const far = Math.abs(at[axis]! - center[axis]!)

        return far > 0 ? [{ ...first, r: axis === 0 ? [far, first.r[1]] : [first.r[0], far] }] : null
      }
    }))
  }

  if (single && base.known === 'height') {
    return []
  }

  const groups: { at: Pt; refs: [number, number][] }[] = []
  base.items.forEach((item, index) =>
    item.at.forEach((at, part) => {
      const group = groups.find(entry => near(entry.at[0], at[0], 1e-9) && near(entry.at[1], at[1], 1e-9))

      if (group) {
        group.refs.push([index, part])
      } else {
        groups.push({ at, refs: [[index, part]] })
      }
    })
  )

  if (groups.length > MAX_GRIPS) {
    return []
  }

  return groups.map(({ refs }) => {
    const [index, part] = refs[0]!
    const at = items[index]!.at[part]!
    const name = refs.map(([item, corner]) => items[item]!.names[corner] || (items[item]!.at.length === 1 ? items[item]!.label : '')).find(Boolean) ?? ''

    return {
      at,
      label: `${say(ko, single ? '꼭짓점' : '점', single ? 'Corner' : 'Point')} ${name} ${said(at)}`.replace(/\s+/g, ' '),
      to: next => {
        const changed = items.map((item, i) => ({ ...item, at: item.at.map((corner, j) => (refs.some(([a, b]) => a === i && b === j) ? next : corner)) }))

        // A triangle pressed flat is no triangle: the corner stops just before.
        return changed.some(item => item.kind === 'polygon' && areaOf(item.at) < 1e-6 * Math.max(...sidesOf(item.at)) ** 2 && !crossesItself(item.at)) ? null : changed
      }
    }
  })
}

const armTo = (item: Item, at: Pt): Item[] => {
  const free = (Math.atan2(at[1], at[0]) * 180) / Math.PI
  const full = angleOf(item) > HALF_ANGLE
  const degrees = Math.round(full ? (free + 360) % 360 : free < -90 ? 180 : Math.max(0, free))

  return [withArm(item, degrees)]
}

const withArm = (item: Item, degrees: number): Item => ({ ...item, at: [item.at[0]!, item.at[1]!, [degrees === 90 || degrees === 270 ? 0 : Math.cos(toRadians(degrees)), degrees === 180 ? 0 : Math.sin(toRadians(degrees))]] })

function Drawing({ base, extras, figure, label, onMove, plan, single, width }: DrawingProps) {
  const ko = useKo()
  const cut = useId()
  const view = useMemo(() => viewFor(base, plan, extras, single, width), [base, extras, plan, single, width])
  const { height, invert, scale, to } = view
  const handles = onMove ? handlesOf(base, figure.items, single, ko) : []
  // Corners land on round places, so what is measured reads well.
  const snap = roundStep(6 / scale)
  const isAngle = single && figure.items[0]!.kind === 'angle'
  const margin = 12

  const move = (handle: Handle, at: Pt) => {
    const kept: Pt = [Math.min(width - margin, Math.max(margin, at[0])), Math.min(height - margin, Math.max(margin, at[1]))]
    const free = invert(isAngle ? at : kept)
    const next = handle.to(isAngle ? free : [Math.round(free[0] / snap) * snap, Math.round(free[1] / snap) * snap].map(value => Number(value.toPrecision(10))) as unknown as Pt)

    if (next) {
      onMove?.(next)
    }
  }

  const step = (handle: Handle, way: Pt, far: boolean) => {
    if (isAngle) {
      const [item] = figure.items as [Item]
      const most = angleOf(item) > HALF_ANGLE ? 360 : 180
      onMove?.([withArm(item, Math.min(most, Math.max(0, Math.round(angleOf(item)) + (way[1] || -way[0]) * (far ? 10 : 1))))])

      return
    }

    move(handle, to(add(handle.at, times(way, snap * (far ? 10 : 1)))))
  }

  return (
    <div className="draw-geo-plot">
      <svg aria-label={label} height={height} role="img" style={{ overflow: 'hidden' }} viewBox={`0 0 ${width} ${height}`} width={width}>
        <defs>
          <clipPath id={cut}>
            <rect height={height} width={width} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${cut})`}>
          {figure.coordinates && <Paper view={view} />}
          {single ? <One extras={extras} figure={figure} held={handles.length > 0} unit={plan.unit} view={view} /> : <Scene figure={figure} unit={plan.unit} view={view} />}
        </g>
      </svg>
      {handles.map((handle, index) => (
        <Grip at={to(handle.at)} key={index} label={`${handle.label}. ${say(ko, '끌거나 화살표 키로 옮겨요', 'Drag it or use the arrow keys')}`} onDrag={at => move(handle, at)} onKey={(way, far) => step(handle, way, far)} />
      ))}
    </div>
  )
}

const line = ({ from, to }: Line) => ({ x1: from[0], x2: to[0], y1: from[1], y2: to[1] })
const path = (points: readonly Pt[], open = false) => `M${points.map(point => `${point[0].toFixed(2)} ${point[1].toFixed(2)}`).join('L')}${open ? '' : 'Z'}`
const edges = (points: readonly Pt[]): Line[] => points.map((from, index) => ({ from, to: points[(index + 1) % points.length]! }))

const arc = (center: Pt, r: number, from: number, to: number, count = 48): Pt[] =>
  Array.from({ length: count + 1 }, (_value, index): Pt => {
    const at = from + ((to - from) * index) / count

    return [center[0] + r * Math.cos(at), center[1] - r * Math.sin(at)]
  })

const ring = (center: Pt, rx: number, ry: number): Line[] => edges(Array.from({ length: 36 }, (_value, index): Pt => [center[0] + rx * Math.cos((index * Math.PI) / 18), center[1] + ry * Math.sin((index * Math.PI) / 18)]))

interface OneProps {
  extras: ReadonlySet<Extra>
  figure: Figure
  /** Its corners can be moved: they get larger dots. */
  held: boolean
  unit: string
  view: View
}

/** A figure standing alone, with everything written on it. */
function One(props: OneProps) {
  const [{ kind }] = props.figure.items as [Item]

  return kind === 'polygon' ? <Polygon {...props} /> : kind === 'angle' ? <Angle {...props} /> : <Round {...props} />
}

function Polygon({ extras, figure, held, unit, view }: OneProps) {
  const [{ at, names }] = figure.items as [Item]
  const corners = at.map(view.to)
  const count = at.length
  const sides = sidesOf(at)
  const angles = anglesOf(at)
  const crossed = crossesItself(at)
  const center = times(corners.reduce((sum, corner) => add(sum, corner), [0, 0] as Pt), 1 / count)
  const added = extrasOf(figure, extras, view, unit)
  const lines = [...edges(corners), ...added.lines]
  const placer = makePlacer(view.width, view.height, lines)
  const clockwise = isClockwise(corners)
  corners.forEach(corner => placer.block(corner, 4))
  added.dots.forEach(dot => placer.block(dot, 5))

  if (figure.coordinates) {
    paperMarks(view).forEach(placer.keep)
  }

  /** Out of the figure at a corner, on the page. */
  const outward = (index: number): Pt => {
    const [one, two] = [unitOf(sub(corners[(index + 1) % count]!, corners[index]!)), unitOf(sub(corners[(index + count - 1) % count]!, corners[index]!))]
    const sum = add(one, two)
    const straight = size(sum) < 1e-6
    const inward = straight ? ([-one[1], one[0]] as Pt) : unitOf(sum)

    return times(inward, angles[index]! > 180 ? 1 : -1)
  }

  const many = count > 12
  // Where opposite or all sides are equal, one of each is enough, as in a textbook.
  const even = sides.every(side => near(side, sides[0]!)) || (count === 4 && near(sides[0]!, sides[2]!) && near(sides[1]!, sides[3]!))
  const labelled = sides.map((side, index) => figure.known === 'height' ? index === 1 : figure.known === 'all' && (count === 3 || !even || sides.findIndex(other => near(other, side)) === index) && (!many || even))
  const nameSize = 13
  const nameTexts = names.map(name => clip(name, 110))
  const nameSpots = many ? [] : corners.map((corner, index) => placer.place(labelSize(nameTexts[index]!, nameSize), aroundPoint(corner, outward(index), labelSize(nameTexts[index]!, nameSize))))

  const sideLabels = sides.flatMap((side, index) => {
    if (!labelled[index]) {
      return []
    }

    const words = show(side, unit)
    const [from, to] = [corners[index]!, corners[(index + 1) % count]!]
    const box = labelSize(words, 12)
    const along = unitOf(sub(to, from))
    const away: Pt = clockwise ? [-along[1], along[0]] : [along[1], -along[0]]

    return [{ placed: placer.place(box, besideLine(from, to, crossed ? awayFrom(from, to, center) : away, box)), words }]
  })

  const extraLabels = added.labels.flatMap(({ away, from, to, words }) => {
    const box = labelSize(words, 12)

    const spots = [...besideLine(from, to, away, box), ...besideLine(from, to, times(away, -1), box)]
    // Outside the figure it would read as one of the sides.
    const inside = spots.filter(spot => contains(corners, spot))

    const placed = placer.place(box, inside.length > 0 ? inside : spots)

    if (placed.cost > 14 && figure.known !== 'height') {
      placer.undo()

      return []
    }

    return [{ placed, words }]
  })

  const marks = angles.map((angle, index) => {
    const corner = corners[index]!
    const one = unitOf(sub(corners[(index + 1) % count]!, corner))
    const two = unitOf(sub(corners[(index + count - 1) % count]!, corner))
    const short = Math.min(distance(corner, corners[(index + 1) % count]!), distance(corner, corners[(index + count - 1) % count]!))
    const inward = times(outward(index), -1)
    const deep = rayReach(corner, inward, corners)
    const r = Math.min(20, short * 0.3, deep * 0.6)

    if (near(angle, 90)) {
      const leg = Math.min(11, short * 0.3)

      return { d: path([add(corner, times(one, leg)), add(corner, times(add(one, two), leg)), add(corner, times(two, leg))], true), index, placed: null, words: '' }
    }

    const words = showAngle(angle)
    const box = labelSize(words, 11)
    const start = Math.atan2(-one[1], one[0])
    const sweep = toRadians(angle) * (clockwise ? 1 : -1)
    const spoken = !crossed && figure.known !== 'height' && (count < 5 || (!many && angles.some(other => !near(other, angles[0]!))) || index === 0)
    const placed = spoken ? placer.place(box, [...insideAngle(corner, inward, toRadians(angle) / 2, box, r + 3, deep - 6), ...aroundPoint(corner, [0, -1], box, 16)]) : null

    // Nowhere to write it: the table still has it.
    if (placed && placed.cost > 14) {
      placer.undo()
    }

    return { d: path(arc(corner, r, start, start + sweep, 24), true), index, placed: placed && placed.cost <= 14 ? placed : null, words }
  })

  const showMarks = !crossed && figure.known !== 'height'
  const drawnMarks = marks.filter(mark => count < 5 || mark.placed || (!mark.words && !many))

  return (
    <>
      <path d={path(corners)} fill={seriesColor(0)} fillOpacity={0.1} fillRule="evenodd" stroke="none" />
      {added.drawing}
      {showMarks && drawnMarks.map(mark => <path d={mark.d} fill="none" key={mark.index} stroke={MUTED} strokeWidth={1.25} />)}
      <path d={path(corners)} fill="none" stroke={seriesColor(0)} strokeLinejoin="round" strokeWidth={2} />
      {!many && corners.map((corner, index) => <Dot at={corner} key={index} r={held ? 4.5 : 3.5} />)}
      {showMarks &&
        drawnMarks.map(
          mark =>
            mark.placed && (
              <Words key={mark.index} placed={mark.placed}>
                {mark.words}
              </Words>
            )
        )}
      {sideLabels.map(({ placed, words }, index) => (
        <Words fontSize={12} key={index} placed={placed}>
          {words}
        </Words>
      ))}
      {extraLabels.map(({ placed, words }, index) => (
        <Words fontSize={12} key={index} placed={placed}>
          {words}
        </Words>
      ))}
      {nameSpots.map((placed, index) => (
        <Words bold fontSize={nameSize} key={index} placed={placed}>
          {nameTexts[index]!}
        </Words>
      ))}
    </>
  )
}

interface Added {
  /** Centres marked with a dot, which labels keep clear of. */
  dots: Pt[]
  drawing: ReactNode
  labels: { away: Pt; from: Pt; to: Pt; words: string }[]
  lines: Line[]
}

/** Heights, medians, circles and diagonals, where they are switched on. */
function extrasOf({ items, known }: Figure, extras: ReadonlySet<Extra>, view: View, measure: string): Added {
  const [{ at }] = items as [Item]
  const lines: (Line & { color: string; dashed?: boolean })[] = []
  const labels: Added['labels'] = []
  const parts: ReactNode[] = []
  const dots: Pt[] = []
  const rings: Line[] = []

  const draw = (from: Pt, to: Pt, color: string, dashed = false) => {
    const ends = { from: view.to(from), to: view.to(to) }
    lines.push({ ...ends, color, dashed })

    return ends
  }

  const dot = (at: Pt, color: string, key: string) => {
    dots.push(at)
    parts.push(<Dot at={at} color={color} key={key} r={3.5} />)
  }

  const circle = (center: Pt, r: number, extra: Extra) => {
    const middle = view.to(center)
    rings.push(...ring(middle, r * view.scale, r * view.scale))
    parts.push(<circle cx={middle[0]} cy={middle[1]} fill="none" key={extra} r={r * view.scale} stroke={EXTRA_COLOR[extra]} strokeWidth={1.75} />)
    dot(middle, EXTRA_COLOR[extra], `${extra}·`)
  }

  if (at.length === 3 && (extras.has('height') || known === 'height')) {
    const { a, b, foot, from, long } = heightOf(at, known)
    const ends = draw(from, foot, EXTRA_COLOR.height, true)
    const flat = unitOf(sub(view.to(b), view.to(a)))
    const up = unitOf(sub(ends.from, ends.to))
    const leg = Math.min(9, long * view.scale * 0.3)
    labels.push({ ...ends, away: flat, words: `h = ${show(long, measure)}` })
    parts.push(<path d={path([add(ends.to, times(up, leg)), add(ends.to, times(add(up, flat), leg)), add(ends.to, times(flat, leg))], true)} fill="none" key="foot" stroke={EXTRA_COLOR.height} strokeWidth={1.25} />)
  }

  if (at.length === 3 && extras.has('median')) {
    at.forEach((corner, index) => draw(corner, middle(at[(index + 1) % 3]!, at[(index + 2) % 3]!), EXTRA_COLOR.median))
    dot(view.to(times(add(add(at[0]!, at[1]!), at[2]!), 1 / 3)), EXTRA_COLOR.median, 'centroid')
  }

  if (at.length === 3 && extras.has('bisector')) {
    at.forEach((corner, index) => draw(corner, bisectorFoot(at, index), EXTRA_COLOR.bisector))
    dot(view.to(incircle(at).center), EXTRA_COLOR.bisector, 'incentre')
  }

  if (at.length === 3 && extras.has('incircle')) {
    const { center, r } = incircle(at)
    circle(center, r, 'incircle')
  }

  if (at.length === 3 && extras.has('circumcircle')) {
    const { center, r } = circumcircle(at)
    circle(center, r, 'circumcircle')
  }

  if (at.length === 4 && extras.has('diagonal')) {
    for (const index of [0, 1]) {
      // Their lengths stand under the figure by name; beside the lines they were taken for sides.
      draw(at[index]!, at[index + 2]!, EXTRA_COLOR.diagonal, true)
    }
  }

  return {
    dots,
    drawing: (
      <>
        {lines.map(({ color, dashed, ...ends }, index) => (
          <line {...line(ends)} key={index} stroke={color} strokeDasharray={dashed ? '5 4' : undefined} strokeWidth={1.75} />
        ))}
        {parts}
      </>
    ),
    labels,
    lines: [...lines, ...rings]
  }
}

function Round({ figure, held, unit, view }: OneProps) {
  const [{ at, kind, names, r: radii, slice }] = figure.items as [Item]
  const center = view.to(at[0]!)
  const [rx, ry] = [radii[0] * view.scale, radii[1] * view.scale]
  const right: Pt = [center[0] + rx, center[1]]
  const top: Pt = [center[0], center[1] - ry]
  const isCircle = kind === 'circle'
  const focal = Math.sqrt(Math.abs(rx * rx - ry * ry))
  const foci: Pt[] = isCircle || focal < 8 ? [] : [-1, 1].map((way): Pt => (rx > ry ? [center[0] + way * focal, center[1]] : [center[0], center[1] + way * focal]))
  const placer = makePlacer(view.width, view.height, [{ from: center, to: right }, ...(isCircle ? [] : [{ from: center, to: top }]), ...ring(center, rx, ry)])
  ;[center, right, ...foci].forEach(spot => placer.block(spot, 5))
  const end = slice ? toRadians(slice) : 0
  const sweep = slice ? arc(center, rx, 0, end, 96) : []
  const arm = sweep.at(-1)

  const written = (words: string, spots: (box: { height: number; width: number }) => Pt[], fontSize = 12): { fontSize: number; placed: Placed; words: string } => {
    const box = labelSize(words, fontSize)

    return { fontSize, placed: placer.place(box, spots(box)), words }
  }

  const texts = [
    // Under the radius when a slice lies above it.
    written(`${isCircle ? 'r' : 'a'} = ${show(radii[0], unit)}`, box => besideLine(center, right, [0, slice && slice <= 180 ? 1 : slice ? -1 : -1], box)),
    ...(isCircle ? [] : [written(`b = ${show(radii[1], unit)}`, box => [...besideLine(center, top, [-1, 0], box), ...besideLine(center, top, [1, 0], box)])]),
    ...(slice ? [written(showAngle(slice), box => insideAngle(center, [Math.cos(end / 2), -Math.sin(end / 2)], end / 2, box, 26, rx - 6))] : []),
    ...(names[0] ? [written(clip(names[0], 90), box => aroundPoint(center, [-0.6, 0.8], box, 6), 13)] : []),
    ...foci.map((focus, index) => written(foci.length > 1 ? `F${'₁₂'[index]}` : 'F', box => aroundPoint(focus, [0, 1], box, 6), 11))
  ]

  return (
    <>
      <ellipse cx={center[0]} cy={center[1]} fill={seriesColor(0)} fillOpacity={slice ? 0.04 : 0.1} rx={rx} ry={ry} stroke={seriesColor(0)} strokeOpacity={slice ? 0.4 : 1} strokeWidth={2} />
      {slice && <path d={path([center, ...sweep])} fill={seriesColor(0)} fillOpacity={0.16} stroke={seriesColor(0)} strokeLinejoin="round" strokeWidth={2} />}
      {slice && !near(slice, 90) && <path d={path(arc(center, Math.min(22, rx * 0.3), 0, end), true)} fill="none" stroke={MUTED} strokeWidth={1.25} />}
      {slice && near(slice, 90) && <path d={path([add(center, [11, 0]), add(center, [11, -11]), add(center, [0, -11])], true)} fill="none" stroke={MUTED} strokeWidth={1.25} />}
      <line {...line({ from: center, to: right })} stroke={INK} strokeWidth={1.75} />
      {!isCircle && <line {...line({ from: center, to: top })} stroke={INK} strokeWidth={1.75} />}
      {foci.map((focus, index) => (
        <Dot at={focus} color={seriesColor(1)} key={index} r={4} />
      ))}
      <Dot at={center} r={3.5} />
      {arm && <Dot at={arm} r={3.5} />}
      <Dot at={right} r={held ? 4.5 : 3.5} />
      {!isCircle && <Dot at={top} r={held ? 4.5 : 3.5} />}
      {texts.map(({ fontSize, placed, words }, index) => (
        <Words bold={fontSize === 13} color={fontSize === 11 ? MUTED : INK} fontSize={fontSize} key={index} placed={placed}>
          {words}
        </Words>
      ))}
    </>
  )
}

/** An angle on a faint protractor. */
function Angle({ figure, held, view }: OneProps) {
  const [item] = figure.items as [Item]
  const [corner, one, two] = item.at.map(view.to) as [Pt, Pt, Pt]
  const degrees = angleOf(item)
  const long = view.scale
  const end = toRadians(degrees)
  const full = view.invert([0, view.height])[1] < -0.9
  const dial = long * 0.8
  const placer = makePlacer(view.width, view.height, [{ from: corner, to: one }, { from: corner, to: two }])
  ;[corner, one, two].forEach(spot => placer.block(spot, 5))
  const r = long * 0.24
  const way: Pt = [Math.cos(end / 2), -Math.sin(end / 2)]
  const box = labelSize(showAngle(degrees), 15)
  // A narrow angle has no room between its arms.
  const value = placer.place(box, degrees < 24 ? besideLine(corner, two, [-Math.sin(end), -Math.cos(end)], box) : insideAngle(corner, way, end / 2, box, near(degrees, 90) ? 16 : r + 5, long))

  const nameSpots = [corner, one, two].map((spot, index) => {
    const name = clip(item.names[index] ?? '', 90)
    const size = labelSize(name, 13)
    const away: Pt = index === 0 ? (degrees > 180 ? [-0.7, -0.7] : [0, 1]) : index === 1 ? [0, 1] : [-Math.sin(end), -Math.cos(end)]

    return { name, placed: placer.place(size, aroundPoint(spot, away, size)) }
  })

  const ticks = Array.from({ length: full ? 36 : 19 }, (_value, index) => index * 10)

  return (
    <>
      {ticks.map(tick => {
        const way: Pt = [Math.cos(toRadians(tick)), -Math.sin(toRadians(tick))]
        const major = tick % 30 === 0
        const [from, to, words] = [dial, dial + (major ? 8 : 5), dial - 12].map(far => add(corner, times(way, far))) as [Pt, Pt, Pt]
        // Not under the arms, where the number would be struck through.
        const clear = Math.min(Math.abs(tick - degrees), tick, 360 - tick) > 6

        return (
          <g key={tick}>
            <line {...line({ from, to })} stroke={MUTED} strokeOpacity={0.5} />
            {major && clear && (
              <text dy="0.35em" fill={MUTED} fontSize={10} textAnchor="middle" x={words[0]} y={words[1]}>
                {tick}
              </text>
            )}
          </g>
        )
      })}
      {degrees > 0 && <path d={path([corner, ...arc(corner, r, 0, end)])} fill={seriesColor(0)} fillOpacity={0.14} stroke="none" />}
      {near(degrees, 90) ? (
        <path d={path([add(corner, [13, 0]), add(corner, [13, -13]), add(corner, [0, -13])], true)} fill="none" stroke={INK} strokeWidth={1.5} />
      ) : (
        degrees > 0 && <path d={path(arc(corner, r, 0, end), true)} fill="none" stroke={seriesColor(0)} strokeWidth={2} />
      )}
      <path d={path([one, corner, two], true)} fill="none" stroke={INK} strokeLinejoin="round" strokeWidth={2} />
      <Dot at={corner} r={3.5} />
      <Dot at={one} r={3.5} />
      <Dot at={two} color={seriesColor(0)} r={held ? 5 : 3.5} />
      <Words bold fontSize={15} placed={value}>
        {showAngle(degrees)}
      </Words>
      {nameSpots.map(({ name, placed }, index) => (
        <Words bold fontSize={13} key={index} placed={placed}>
          {name}
        </Words>
      ))}
    </>
  )
}

/** Several shapes on one sheet; only the names given are written. */
function Scene({ figure, unit, view }: { figure: Figure; unit: string; view: View }) {
  const closed = figure.items.filter(item => ['circle', 'ellipse', 'polygon'].includes(item.kind))
  const colorOf = (item: Item) => (closed.indexOf(item) < 6 ? seriesColor(closed.indexOf(item)) : MUTED)

  const drawn = figure.items.map(item => {
    const at = item.at.map(view.to)
    const [from, to] = at as [Pt, Pt]
    const ends = item.kind === 'line' || item.kind === 'ray' ? acrossPage(from, to, view.width, view.height, item.kind === 'ray') : { from, to }

    return { at, ends: ends ?? { from, to }, item }
  })

  const lines = drawn.flatMap(({ at, ends, item }) =>
    item.kind === 'polygon' ? edges(at) : item.kind === 'circle' || item.kind === 'ellipse' ? ring(at[0]!, item.r[0] * view.scale, item.r[1] * view.scale) : item.kind === 'point' ? [] : item.kind === 'angle' ? [] : [ends]
  )
  const placer = makePlacer(view.width, view.height, lines)

  if (figure.coordinates) {
    paperMarks(view).forEach(placer.keep)
  }

  drawn.forEach(({ at, item }) => ['point', 'polygon', 'segment'].includes(item.kind) && at.forEach(spot => placer.block(spot, 4)))
  const texts: { bold: boolean; placed: Placed; words: string }[] = []

  const write = (given: string, spots: (box: { height: number; width: number }) => Pt[], bold = true) => {
    if (given) {
      const words = clip(given, Math.min(150, view.width * 0.3))
      const box = labelSize(words, bold ? 13 : 12)
      texts.push({ bold, placed: placer.place(box, spots(box)), words })
    }
  }

  for (const { at, ends, item } of drawn) {
    if (item.kind === 'point') {
      write(item.label, box => aroundPoint(at[0]!, [0.7, -0.7], box, 6))
    } else if (item.kind === 'polygon') {
      const center = times(at.reduce((sum, corner) => add(sum, corner), [0, 0] as Pt), 1 / at.length)
      at.forEach((corner, index) => write(item.names[index] ?? '', box => aroundPoint(corner, unitOf(sub(corner, center)), box, 6)))
      write(item.label, box => [center, ...aroundPoint(center, [0, -1], box, 4)], false)
    } else if (item.kind === 'circle' || item.kind === 'ellipse') {
      write(item.names[0] ?? '', box => aroundPoint(at[0]!, [-0.6, 0.8], box, 6))
      const [rx, ry] = [item.r[0] * view.scale, item.r[1] * view.scale]
      write(item.label, box => [-0.8, -0.4, -1.2, -2.3, 0.8, 2.3].map(turn => {
        const way: Pt = [Math.cos(turn), Math.sin(turn)]

        return add(add(at[0]!, [rx * way[0], ry * way[1]]), times(way, (box.width * Math.abs(way[0]) + box.height * Math.abs(way[1])) / 2 + 6))
      }), false)
    } else if (item.kind !== 'angle') {
      const along = unitOf(sub(ends.to, ends.from))
      const up: Pt = along[0] === 0 ? [1, 0] : along[0] > 0 ? [along[1], -along[0]] : [-along[1], along[0]]
      write(item.label, box => [...besideLine(at[0]!, at[1]!, up, box), ...besideLine(at[0]!, at[1]!, times(up, -1), box)], false)
      item.names.forEach((name, index) => at[index] && write(name, box => aroundPoint(at[index]!, sub(at[index]!, at[1 - index] ?? at[0]!), box, 6)))
    } else {
      const [corner, one, two] = at as [Pt, Pt, Pt]
      const way = unitOf(add(unitOf(sub(one, corner)), unitOf(sub(two, corner))))
      const box = labelSize(item.label || showAngle(markedAngle(item)), 11)
      texts.push({ bold: false, placed: placer.place(box, insideAngle(corner, way, toRadians(markedAngle(item)) / 2, box, 24, 120)), words: item.label || showAngle(markedAngle(item)) })
    }
  }

  return (
    <>
      {drawn.map(({ at, ends, item }, index) => {
        if (item.kind === 'polygon') {
          return <path d={path(at)} fill={colorOf(item)} fillOpacity={0.1} key={index} stroke={colorOf(item)} strokeLinejoin="round" strokeWidth={2} />
        }

        if (item.kind === 'circle' || item.kind === 'ellipse') {
          return <ellipse cx={at[0]![0]} cy={at[0]![1]} fill={colorOf(item)} fillOpacity={0.1} key={index} rx={item.r[0] * view.scale} ry={item.r[1] * view.scale} stroke={colorOf(item)} strokeWidth={2} />
        }

        if (item.kind === 'arrow') {
          return <Arrow color={INK} from={at[0]!} key={index} to={at[1]!} />
        }

        if (item.kind === 'angle') {
          const [corner, one, two] = at as [Pt, Pt, Pt]
          const start = Math.atan2(corner[1] - one[1], one[0] - corner[0])
          const stop = Math.atan2(corner[1] - two[1], two[0] - corner[0])
          const turn = ((stop - start + Math.PI * 3) % (Math.PI * 2)) - Math.PI
          const [u, v] = [unitOf(sub(one, corner)), unitOf(sub(two, corner))]

          return (
            <path
              d={near(markedAngle(item), 90) ? path([add(corner, times(u, 11)), add(corner, times(add(u, v), 11)), add(corner, times(v, 11))], true) : path(arc(corner, 20, start, start + turn, 24), true)}
              fill="none"
              key={index}
              stroke={MUTED}
              strokeWidth={1.25}
            />
          )
        }

        return item.kind === 'point' ? null : <line {...line(ends)} key={index} stroke={INK} strokeLinecap="round" strokeWidth={item.kind === 'segment' ? 2 : 1.5} />
      })}
      {drawn.flatMap(({ at, item }, index) => (item.kind === 'point' || item.kind === 'segment' || item.kind === 'line' ? at : item.kind === 'circle' ? [at[0]!] : item.kind === 'ray' ? [at[0]!] : []).map((spot, part) => <Dot at={spot} key={`${index}-${part}`} r={item.kind === 'point' ? 4.5 : 3.5} />))}
      {texts.map(({ bold, placed, words }, index) => (
        <Words bold={bold} fontSize={bold ? 13 : 12} key={index} placed={placed}>
          {words}
        </Words>
      ))}
      {!figure.coordinates &&
        figure.items.flatMap((item, index) => {
          // Shapes in a row are there to be compared: their size stands under each.
          const [low, high] = [Math.min(...item.at.map(corner => corner[0])) - item.r[0], Math.max(...item.at.map(corner => corner[0])) + item.r[0]]
          const words = item.kind === 'circle' ? `r = ${show(item.r[0], unit)}` : item.kind === 'polygon' ? [...new Set(sidesOf(item.at).map(side => show(side, unit)))].slice(0, 4).join(item.at.length === 4 ? ' × ' : ' · ') : ''
          const [x] = view.to([(low + high) / 2, 0])

          return words
            ? [
                <text fill={MUTED} fontSize={12} key={`size${index}`} textAnchor="middle" x={x} y={view.to([0, 0])[1] + 20}>
                  {clip(words, Math.max(40, (high - low) * view.scale + 20))}
                </text>
              ]
            : []
        })}
    </>
  )
}
