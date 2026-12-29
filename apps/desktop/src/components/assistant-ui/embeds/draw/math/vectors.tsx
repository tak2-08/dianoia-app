import { useMemo, useState } from 'react'

import { roundStep } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { clip, GRID, INK, MUTED, seriesColor } from '../plot'

import { atMost } from './geo-dims'
import { add, near, type Pt, showAngle, size, sub, times, unit as unitOf } from './geo-maths'
import { Arrow, type Chip, Chips, Dot, Fact, Grip, Paper, paperMarks, TurnTable, useTurn, Words } from './geo-parts'
import { aroundPoint, gridStep, insideAngle, labelSize, makePlacer, makeView } from './geo-place'
import { camera, type Vec } from './geo-space'
import { angleBetween, asTuple, chainOf, crossOf, differenceOf, lengthOf, plus, projectionOf, readVectors, sumOf, type Vector, vectorFacts, type VectorPlan, type With } from './geo-vectors'

const START = { pitch: 22, yaw: 20 }
const DERIVED: Record<With, string> = { cross: seriesColor(3), difference: seriesColor(4), projection: seriesColor(2), sum: INK }
/** The third given vector must not look like the shadow drawn beside two. */
const colorOf = (index: number) => seriesColor([0, 1, 5, 2, 3, 4][index] ?? 5)

/** Arrows from the origin: lengths, the angle between, and what adding them gives. */
export default function Vectors({ raw }: DrawProps) {
  const ko = useKo()
  const plan = useMemo(() => readVectors(raw), [raw])
  const sliders = useSliders(plan.params)
  const turning = useTurn(START)
  const [moved, setMoved] = useState<null | Vector[]>(null)
  const [on, setOn] = useState<ReadonlySet<With>>(() => new Set(plan.with))
  const base = useMemo(() => plan.build(sliders.values), [plan, sliders.values])
  const vectors = moved ?? base
  const facts = vectorFacts(vectors, on, ko)
  const label = plan.title || facts.map(fact => `${fact.name} ${fact.value}`).join(', ')

  const chips = ([
    ['sum', say(ko, '합', 'Sum')],
    ['difference', say(ko, '차', 'Difference')],
    ['projection', say(ko, '정사영', 'Projection')],
    ['cross', say(ko, '외적', 'Cross product')]
  ] as [With, string][])
    .filter(([kind]) => vectors.length > 1 && (kind !== 'cross' || plan.deep))
    .map(
      ([kind, label]): Chip => ({
        label,
        on: on.has(kind),
        toggle: () => {
          const next = new Set(on)

          if (!next.delete(kind)) {
            next.add(kind)
          }

          setOn(next)
        }
      })
    )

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
        (moved || sliders.onReset || turning.onReset) &&
        (() => {
          setMoved(null)

          for (const reset of [sliders.onReset, turning.onReset]) {
            if (reset) {
              reset()
            }
          }
        })
      }
      summary={facts
        .filter(fact => fact.main)
        .map(fact => (
          <Fact key={fact.name} name={fact.name}>
            {fact.value}
          </Fact>
        ))}
      table={() => ({ head: [say(ko, '항목', 'Item'), say(ko, '값', 'Value')], rows: facts.map(fact => [fact.name, fact.value]) })}
      title={plan.title}
    >
      {width =>
        plan.deep ? (
          <TurnTable label={label} turning={turning}>
            <Space label={label} on={on} turn={turning.turn} vectors={vectors} width={width} />
          </TurnTable>
        ) : (
          <Plane base={base} label={label} on={on} onMove={plan.params.length === 0 ? setMoved : undefined} plan={plan} vectors={vectors} width={width} />
        )
      }
    </DrawFrame>
  )
}

/** What is drawn besides the vectors themselves, each from the origin. */
function derivedOf(vectors: readonly Vector[], on: ReadonlySet<With>) {
  const [one, two] = vectors

  if (!one || !two) {
    return []
  }

  return [
    ...(on.has('sum') ? [{ kind: 'sum' as const, name: vectors.map(vector => vector.name).join(' + '), way: sumOf(vectors) }] : []),
    ...(on.has('difference') ? [{ kind: 'difference' as const, name: `${one.name} − ${two.name}`, way: differenceOf(vectors) }] : []),
    ...(on.has('projection') ? [{ kind: 'projection' as const, name: '', way: projectionOf(vectors) }] : []),
    ...(on.has('cross') && one.way.length === 3 ? [{ kind: 'cross' as const, name: `${one.name} × ${two.name}`, way: crossOf(one.way, two.way) }] : [])
  ]
}

/** The name may be cut; the components are not. */
const called = (name: string, way: readonly number[], width: number) => `${clip(name, Math.min(110, width * 0.24))} ${asTuple(way)}`.trim()

const reachOf = (vectors: readonly Vector[], on: ReadonlySet<With>): { high: Pt; low: Pt } => {
  const dots = [[0, 0], ...vectors.flatMap(({ from, way }) => [from, plus(from, way)]), ...derivedOf(vectors, on).map(({ way }) => way), ...(on.has('sum') ? chainOf(vectors) : [])]
  const [xs, ys] = [dots.map(dot => dot[0]!), dots.map(dot => dot[1]!)]

  return { high: [Math.max(...xs), Math.max(...ys)], low: [Math.min(...xs), Math.min(...ys)] }
}

function Plane({ base, label, on, onMove, plan, vectors, width }: { base: Vector[]; label: string; on: ReadonlySet<With>; onMove?: (next: Vector[]) => void; plan: VectorPlan; vectors: Vector[]; width: number }) {
  const ko = useKo()

  const view = useMemo(() => {
    const boxes = [reachOf(base, on), ...(plan.params.length > 0 ? [reachOf(plan.build(atMost(plan.params)), on)] : [])]
    const low: Pt = [Math.min(...boxes.map(box => box.low[0])), Math.min(...boxes.map(box => box.low[1]))]
    const high: Pt = [Math.max(...boxes.map(box => box.high[0])), Math.max(...boxes.map(box => box.high[1]))]
    // A single arrow along an axis still needs a page around it.
    const wide = Math.max(high[0] - low[0], high[1] - low[1]) || 1
    const grown = (axis: 0 | 1) => Math.max(0, wide * 0.4 - (high[axis] - low[axis])) / 2

    return makeView(width, { high: [high[0] + grown(0), high[1] + grown(1)], low: [low[0] - grown(0), low[1] - grown(1)], maxHeight: width < 480 ? 300 : 350, minHeight: 240, padX: 46, padY: 36 })
  }, [base, on, plan, width])

  const { height, invert, scale, to } = view
  const tuple = (parts: readonly number[]): Pt => [parts[0]!, parts[1]!]
  const drawn = vectors.map(({ from, name, way }, index) => ({ color: colorOf(index), end: to(tuple(plus(from, way))), name, start: to(tuple(from)), way }))
  const derived = derivedOf(vectors, on).map(entry => ({ ...entry, end: to(tuple(entry.way)) }))
  const zero = to([0, 0])
  const [one, two] = vectors
  const fromZero = one && two && lengthOf(one.from) + lengthOf(two.from) === 0
  const angle = fromZero ? angleBetween(one.way, two.way) : null
  const guides: { from: Pt; to: Pt }[] = []

  if (on.has('sum') && vectors.length === 2) {
    const sum = to(tuple(sumOf(vectors)))
    guides.push({ from: drawn[0]!.end, to: sum }, { from: drawn[1]!.end, to: sum })
  } else if (on.has('sum')) {
    const tips = chainOf(vectors).map(tip => to(tuple(tip)))
    tips.slice(1).forEach((tip, index) => guides.push({ from: tips[index]!, to: tip }))
  }

  if (on.has('difference') && fromZero) {
    guides.push({ from: drawn[1]!.end, to: drawn[0]!.end })
  }

  if (on.has('projection') && fromZero) {
    guides.push({ from: drawn[0]!.end, to: to(tuple(projectionOf(vectors))) })
  }

  const lines = [...drawn.map(({ end, start }) => ({ from: start, to: end })), ...derived.map(({ end }) => ({ from: zero, to: end })), ...guides]
  const placer = makePlacer(width, height, lines)
  paperMarks(view).forEach(placer.keep)
  placer.block(zero, 4)

  const names = [...drawn.map(({ end, name, start, way }) => ({ bold: true, end, start, words: called(name, way, width) })), ...derived.filter(entry => entry.name).map(({ end, name, way }) => ({ bold: true, end, start: zero, words: called(name, way, width) }))].map(({ end, start, words: text }) => {
    const box = labelSize(text, 12)

    return { placed: placer.place(box, aroundPoint(end, size(sub(end, start)) > 1 ? sub(end, start) : [0, -1], box, 7)), text }
  })

  const arcs = (() => {
    if (angle === null || angle < 1 || !drawn[1]) {
      return null
    }

    const [first, second] = [drawn[0]!, drawn[1]].map(({ end }) => unitOf(sub(end, zero))) as [Pt, Pt]
    const r = Math.min(28, size(sub(drawn[0]!.end, zero)) * 0.45, size(sub(drawn[1].end, zero)) * 0.45)
    const begin = Math.atan2(first[1], first[0])
    const turn = ((Math.atan2(second[1], second[0]) - begin + Math.PI * 3) % (Math.PI * 2)) - Math.PI
    const point = (at: number): Pt => add(zero, [r * Math.cos(at), r * Math.sin(at)])
    const middle: Pt = [Math.cos(begin + turn / 2), Math.sin(begin + turn / 2)]
    const right = near(angle, 90)
    const box = labelSize(showAngle(angle), 11)
    const placed = placer.place(box, [...insideAngle(zero, middle, Math.abs(turn) / 2, box, r + 3, 130), ...aroundPoint(zero, times(middle, -1), box, 10)])
    const d = right
      ? `M${add(zero, times(first, 11)).join(' ')}L${add(zero, times(add(first, second), 11)).join(' ')}L${add(zero, times(second, 11)).join(' ')}`
      : `M${Array.from({ length: 25 }, (_value, index) => point(begin + (turn * index) / 24).map(value => value.toFixed(2)).join(' ')).join('L')}`

    return { d, placed }
  })()

  const snap = roundStep(8 / scale)

  const move = (index: number, end: Pt) =>
    onMove?.(vectors.map((vector, at) => (at === index ? { ...vector, way: [0, 1].map(axis => Number((Math.round((end[axis]! - vector.from[axis]!) / snap) * snap).toPrecision(10)) + 0) } : vector)))

  return (
    <div className="draw-geo-plot">
      <svg aria-label={label} height={height} role="img" style={{ overflow: 'hidden' }} viewBox={`0 0 ${width} ${height}`} width={width}>
        <Paper view={view} />
        {guides.map((guide, index) => (
          <line key={index} stroke={MUTED} strokeDasharray="4 4" strokeWidth={1.25} x1={guide.from[0]} x2={guide.to[0]} y1={guide.from[1]} y2={guide.to[1]} />
        ))}
        {arcs && <path d={arcs.d} fill="none" stroke={MUTED} strokeWidth={1.25} />}
        {derived.map(({ end, kind }) => (
          <Arrow color={DERIVED[kind]} from={zero} key={kind} to={end} width={kind === 'projection' ? 4 : 2.25} />
        ))}
        {drawn.map(({ color, end, start }, index) => (
          <Arrow color={color} from={start} key={index} to={end} width={2.5} />
        ))}
        <Dot at={zero} r={3.5} />
        {arcs && (
          <Words color={MUTED} placed={arcs.placed}>
            {showAngle(angle!)}
          </Words>
        )}
        {names.map(({ placed, text }, index) => (
          <Words bold fontSize={12} key={index} placed={placed}>
            {text}
          </Words>
        ))}
      </svg>
      {onMove &&
        drawn.map(({ end, name, way }, index) => (
          <Grip
            at={end}
            key={index}
            label={`${say(ko, '벡터', 'Vector')} ${name} ${asTuple(way)}. ${say(ko, '끌거나 화살표 키로 옮겨요', 'Drag it or use the arrow keys')}`}
            onDrag={at => move(index, invert([Math.min(width - 12, Math.max(12, at[0])), Math.min(height - 12, Math.max(12, at[1]))]))}
            onKey={(turn, far) => {
              const tip = plus(vectors[index]!.from, way)
              move(index, [tip[0]! + turn[0] * snap * (far ? 10 : 1), tip[1]! + turn[1] * snap * (far ? 10 : 1)])
            }}
          />
        ))}
    </div>
  )
}

/** The same in space, on a floor one can turn. */
function Space({ label, on, turn, vectors, width }: { label: string; on: ReadonlySet<With>; turn: { pitch: number; yaw: number }; vectors: Vector[]; width: number }) {
  const height = width < 480 ? 290 : 340
  const { see } = camera(turn)
  const derived = derivedOf(vectors, on)
  const tips = [...vectors.flatMap(({ from, way }) => [from, plus(from, way)]), ...derived.map(({ way }) => way)]
  const most = Math.max(...tips.flat().map(Math.abs)) || 1
  const low = [0, 1, 2].map(axis => Math.min(0, ...tips.map(tip => tip[axis]!)))
  // A flat side still gets some depth, or the floor would vanish.
  const high = [0, 1, 2].map(axis => Math.max(most * 0.35, ...tips.map(tip => tip[axis]!)))
  const middle: Vec = [0, 1, 2].map(axis => (low[axis]! + high[axis]!) / 2) as unknown as Vec
  const round = Math.hypot(...middle.map((value, axis) => value - low[axis]!))
  const scale = Math.min(width / 2 - 40, height / 2 - 14) / round
  const spot = (at: readonly number[]): Pt => {
    const flat = see([at[0]! - middle[0], at[1]! - middle[1], at[2]! - middle[2]]).at

    return [width / 2 + flat[0] * scale, height / 2 - flat[1] * scale]
  }
  const step = gridStep(1 / (most / 4), 1)
  const ticks = (axis: number) => Array.from({ length: 41 }, (_value, index) => (index - 20) * step).filter(value => value >= low[axis]! - 1e-9 && value <= high[axis]! + 1e-9)
  const zero = spot([0, 0, 0])
  const all = [...vectors.map(({ from, name, way }, index) => ({ color: colorOf(index), from, name, way })), ...derived.map(({ kind, name, way }) => ({ color: DERIVED[kind], from: [0, 0, 0], name, way }))]
  const lines = all.map(({ from, way }) => ({ from: spot(from), to: spot(plus(from, way)) }))
  const axes = [0, 1, 2].map(axis => ({ end: spot([0, 1, 2].map(at => (at === axis ? high[axis]! + most * 0.08 : 0))), start: spot([0, 1, 2].map(at => (at === axis ? low[axis]! : 0))) }))
  const placer = makePlacer(width, height, [...lines, ...axes.map(({ end, start }) => ({ from: start, to: end }))])

  const axisWords = axes.map(({ end }, axis) => ({ placed: placer.place(labelSize('x', 12), aroundPoint(end, size(sub(end, zero)) > 1 ? sub(end, zero) : [0, -1], labelSize('x', 12), 4)), text: 'xyz'[axis]! }))

  const words = all.map(({ from, name, way }, index) => {
    const text = called(name, way, width)
    const box = labelSize(text, 12)
    const { to } = lines[index]!

    return { placed: placer.place(box, aroundPoint(to, size(sub(to, spot(from))) > 1 ? sub(to, spot(from)) : [0, -1], box, 7)), text }
  })

  return (
    <svg aria-label={label} height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
      {[0, 1].flatMap(axis =>
        ticks(axis).map(value => {
          const [from, to] = axis === 0 ? [spot([value, low[1]!, 0]), spot([value, high[1]!, 0])] : [spot([low[0]!, value, 0]), spot([high[0]!, value, 0])]

          return <line key={`${axis}${value}`} stroke={GRID} x1={from[0]} x2={to[0]} y1={from[1]} y2={to[1]} />
        })
      )}
      {axes.map(({ end, start }, index) => (
        <Arrow color={MUTED} from={start} key={index} to={end} width={1} />
      ))}
      {all.map(({ from, way }, index) => {
        const tip = plus(from, way)
        const [top, foot, start] = [spot(tip), spot([tip[0]!, tip[1]!, 0]), spot([from[0]!, from[1]!, 0])]

        // Down to the floor and along it: that is what tells how deep the tip lies.
        return <path d={`M${start.join(' ')}L${foot.join(' ')}L${top.join(' ')}`} fill="none" key={index} stroke={MUTED} strokeDasharray="3 4" strokeOpacity={0.7} />
      })}
      {all.map(({ color }, index) => (
        <Arrow color={color} from={lines[index]!.from} key={index} to={lines[index]!.to} width={2.5} />
      ))}
      <Dot at={zero} r={3.5} />
      {axisWords.map(({ placed, text }) => (
        <Words color={MUTED} fontSize={12} key={text} placed={placed}>
          {text}
        </Words>
      ))}
      {words.map(({ placed, text }, index) => (
        <Words bold fontSize={12} key={index} placed={placed}>
          {text}
        </Words>
      ))}
    </svg>
  )
}
