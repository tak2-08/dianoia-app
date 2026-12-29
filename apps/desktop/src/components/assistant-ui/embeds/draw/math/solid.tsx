import { useMemo } from 'react'

import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { INK, MUTED, seriesColor } from '../plot'

import { atMost, Impossible } from './geo-dims'
import { about, add, areaOf, near, type Pt, show, sub, times, unit as unitOf } from './geo-maths'
import { Dot, Fact, Nothing, TurnTable, useTurn, Words } from './geo-parts'
import { awayFrom, besideLine, labelSize, makePlacer } from './geo-place'
import { baseFacts, drawSolid, onTriangle, type Picture, readSolid, roomFor, type Shape, type Sizes, solidFacts, type SolidPlan, type Worked } from './geo-solid'

const START = { pitch: 22, yaw: 28 }
const MARGIN = 18
const BESIDE = 62

const SHAPES: Record<Shape, [string, string]> = {
  cone: ['원뿔', 'Cone'],
  cube: ['정육면체', 'Cube'],
  cuboid: ['직육면체', 'Cuboid'],
  cylinder: ['원기둥', 'Cylinder'],
  frustum: ['원뿔대', 'Cut cone'],
  prism: ['각기둥', 'Prism'],
  pyramid: ['각뿔', 'Pyramid'],
  sphere: ['구', 'Sphere']
}

const COUNTS = ['삼', '사', '오', '육', '칠', '팔', '구', '십', '십일', '십이']

const nameOf = (shape: Shape, n: number, ko: boolean) =>
  shape === 'prism' || shape === 'pyramid' ? say(ko, `정${COUNTS[n - 3]}${SHAPES[shape][0]}`, `${SHAPES[shape][1]}, ${n}-sided base`) : say(ko, ...SHAPES[shape])

const nameOfSize = (shape: Shape, size: string): [string, string] => {
  if (size === 'h' || size === 'c') {
    return ['높이', 'Height']
  }

  if (size === 'r') {
    return ['반지름', 'Radius']
  }

  return shape !== 'cuboid' ? ['한 변', 'Side'] : size === 'a' ? ['가로', 'Width'] : ['세로', 'Depth']
}

/** The rule and its figures, then the answer, which is what one looks for. */
const Rule = ({ filled, letter, result, rule }: Worked & { letter: string }) => (
  <>
    <i>
      {letter} = {rule} = {filled}
    </i>{' '}
    <span className="draw-geo-answer">{result}</span>
  </>
)

/** Solids one can turn: edges behind are dashed, and volume and surface are worked out line by line. */
export default function Solid({ raw, type }: DrawProps) {
  const ko = useKo()
  const plan = useMemo(() => readSolid(raw, type, ko), [ko, raw, type])
  const sliders = useSliders(plan.params)
  const turning = useTurn(START)

  const { refused, sizes } = useMemo<{ refused?: string; sizes: Sizes }>(() => {
    try {
      return { sizes: plan.build(sliders.values) }
    } catch (error) {
      // A slanted side moved below the radius: say so, and keep the sliders to move it back.
      const first = plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value])))

      return { refused: error instanceof Impossible && ko ? error.ko : error instanceof Error ? error.message : '', sizes: first }
    }
  }, [ko, plan, sliders.values])

  const { slant, surface, volume } = solidFacts(plan.shape, sizes, plan.unit)
  const name = plan.shape === 'pyramid' && sizes.n === 3 && near(sizes.h, sizes.a * Math.sqrt(2 / 3)) ? say(ko, '정사면체', 'Regular tetrahedron') : onTriangle(plan.shape, sizes) ? say(ko, '삼각기둥', 'Triangular prism') : nameOf(plan.shape, sizes.n, ko)
  const regular = (plan.shape === 'prism' || (plan.shape === 'pyramid' && sizes.n !== 4)) && baseFacts(sizes)
  const slantName = plan.shape === 'pyramid' ? say(ko, '옆면의 높이', 'Slant height') : say(ko, '모선', 'Slant height')
  const { solved } = plan
  const solvedName = solved ? say(ko, ...nameOfSize(plan.shape, solved.name)) : ''

  // m, from the middle of the base to a side, as its figure.
  const written = (rule: string) => rule.replace('m²', `${show(baseFacts(sizes).inner)}²`)
  // Given as a size of its own, it need not be worked out again.
  const hasSlant = plan.params.some(param => param.name === 'l')

  const table = () => ({
    head: [say(ko, '항목', 'Item'), say(ko, '식', 'Rule'), say(ko, '값', 'Value')],
    rows: [
      ...plan.params.map(param => [param.label, '', show(sliders.values[param.name] ?? param.value, param.name === 'n' ? '' : param.unit || plan.unit)]),
      ...(solved ? [[`${solvedName} ${solved.name}`, solved.rule, about(sizes[solved.name], plan.unit)]] : []),
      ...(regular ? [[say(ko, '밑넓이 B', 'Base B'), '', about(regular.area, plan.unit && `${plan.unit}²`)]] : []),
      ...(slant && !hasSlant ? [[`${slantName} l`, slant.rule, about(slant.value, plan.unit)]] : []),
      [say(ko, '부피 V', 'Volume V'), volume.rule, about(volume.value, plan.unit && `${plan.unit}³`)],
      [say(ko, '겉넓이 S', 'Surface S'), surface.rule, about(surface.value, plan.unit && `${plan.unit}²`)]
    ]
  })

  return (
    <DrawFrame
      controls={plan.params.length > 0 && <Sliders onChange={sliders.set} params={plan.params} values={sliders.values} />}
      note={plan.note}
      onReset={
        (turning.onReset || sliders.onReset) &&
        (() => {
          for (const reset of [turning.onReset, sliders.onReset]) {
            if (reset) {
              reset()
            }
          }
        })
      }
      summary={
        !refused && (
          <>
            {solved && (
              <Fact name={solvedName}>
                {solved.name} {solved.rule && `= ${written(solved.rule)} `}
                {about(sizes[solved.name], plan.unit).replace(/^(?!≈)/, '= ')}
              </Fact>
            )}
            <Fact name={say(ko, '부피', 'Volume')} wide>
              <Rule letter="V" {...volume} />
            </Fact>
            <Fact name={say(ko, '겉넓이', 'Surface')} wide>
              <Rule letter="S" {...surface} />
            </Fact>
            {regular && (
              <Fact name={say(ko, '밑넓이', 'Base area')}>
                B {regular.area ? about(regular.area, plan.unit && `${plan.unit}²`).replace(/^(?!≈)/, '= ') : ''}
              </Fact>
            )}
            {slant && !hasSlant && (
              <Fact name={slantName}>
                l = {written(slant.rule)} {about(slant.value, plan.unit).replace(/^(?!≈)/, '= ')}
              </Fact>
            )}
          </>
        )
      }
      table={refused ? undefined : table}
      title={plan.title || name}
    >
      {width =>
        refused ? (
          <Nothing height={270}>{refused}</Nothing>
        ) : (
          <TurnTable label={plan.title || name} turning={turning}>
            <Stage label={`${name}. V ${volume.result}`} picture={drawSolid(plan.shape, sizes, turning.turn)} plan={plan} sizes={sizes} width={width} />
          </TurnTable>
        )
      }
    </DrawFrame>
  )
}

function Stage({ label, picture, plan, sizes, width }: { label: string; picture: Picture; plan: SolidPlan; sizes: Sizes; width: number }) {
  const height = width < 480 ? 270 : 310
  const now = roomFor(plan.shape, sizes)

  // Room to grow: a longer side looks longer until the solid fills the stage.
  const room = useMemo(() => {
    const start = roomFor(plan.shape, plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value]))))

    try {
      return Math.min(roomFor(plan.shape, plan.build(atMost(plan.params))), start * 1.12)
    } catch {
      // No such solid with every slider at its end.
      return start * 1.12
    }
  }, [plan])

  const scale = Math.min(width / 2 - BESIDE, height / 2 - MARGIN) / Math.max(now, room)
  const to = (at: Pt): Pt => [width / 2 + at[0] * scale, height / 2 - at[1] * scale]
  const path = (points: readonly Pt[]) => `M${points.map(to).map(point => `${point[0].toFixed(2)} ${point[1].toFixed(2)}`).join('L')}`
  const lines = picture.lines.map(line => ({ ...line, points: line.points.map(to) }))
  const outer = Math.max(...lines.flatMap(line => line.points.map(point => point[0])))
  const inner = picture.labels.filter(label => label.inside).map(label => ({ from: to(label.from), to: to(label.to) }))
  const placer = makePlacer(width, height, [...inner, ...lines.flatMap(({ points }) => points.slice(1).map((point, index) => ({ from: points[index]!, to: point })))])
  picture.dots.forEach(dot => placer.block(to(dot), 3))

  const labels = picture.labels.flatMap(({ beside, from, inside, name, to: end, value }) => {
    // The height stands beside the solid, clear of it.
    const ends = beside ? { from: [outer + 18, to(from)[1]] as Pt, to: [outer + 18, to(end)[1]] as Pt } : { from: to(from), to: to(end) }
    const long = Math.hypot(...sub(ends.from, ends.to))

    if (long < 6) {
      return []
    }

    const words = `${name} = ${show(value, plan.unit)}`
    const box = labelSize(words, 12)
    const away = beside ? ([1, 0] as Pt) : awayFrom(ends.from, ends.to, [width / 2, height / 2])
    const spots = inside ? [...besideLine(ends.from, ends.to, times(away, -1), box, 5), ...besideLine(ends.from, ends.to, away, box, 5)] : besideLine(ends.from, ends.to, away, box)

    return [{ beside, ends, inside, placed: placer.place(box, spots), words }]
  })

  return (
    <svg aria-label={label} height={height} role="img" viewBox={`0 0 ${width} ${height}`} width={width}>
      {picture.faces.map((face, index) => (
        <path d={`${path(face.points)}Z`} fill={seriesColor(0)} fillOpacity={areaOf(face.points) > 0 ? 0.07 + 0.2 * face.shade : 0} key={index} stroke="none" />
      ))}
      {lines.map(
        ({ hidden, points }, index) => hidden && <polyline fill="none" key={index} points={points.map(point => point.join(',')).join(' ')} stroke={seriesColor(0)} strokeDasharray="4 4" strokeOpacity={0.65} strokeWidth={1.5} />
      )}
      {labels.map(({ beside, ends, inside }, index) => {
        const across = times(unitOf([ends.to[1] - ends.from[1], ends.from[0] - ends.to[0]]), 4)

        return inside || beside ? (
          <g key={index} stroke={INK}>
            <line strokeDasharray={inside ? '3 3' : undefined} strokeOpacity={beside ? 0.55 : 1} strokeWidth={beside ? 1 : 1.5} x1={ends.from[0]} x2={ends.to[0]} y1={ends.from[1]} y2={ends.to[1]} />
            {beside &&
              [ends.from, ends.to].map((end, side) => {
                const [one, two] = [add(end, across), sub(end, across)]

                return <line key={side} strokeOpacity={0.55} x1={one[0]} x2={two[0]} y1={one[1]} y2={two[1]} />
              })}
          </g>
        ) : null
      })}
      {lines.map(({ hidden, points }, index) => !hidden && <polyline fill="none" key={index} points={points.map(point => point.join(',')).join(' ')} stroke={seriesColor(0)} strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />)}
      {picture.dots.map((dot, index) => (
        <Dot at={to(dot)} color={index === 0 ? INK : MUTED} key={index} r={3.5} />
      ))}
      {labels.map(({ placed, words }, index) => (
        <Words fontSize={12} key={index} placed={placed}>
          {words}
        </Words>
      ))}
    </svg>
  )
}
