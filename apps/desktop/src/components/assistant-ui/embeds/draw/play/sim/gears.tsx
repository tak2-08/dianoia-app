import { useMemo, useState } from 'react'

import { number } from '../../fields'
import { say } from '../../frame'
import type { DrawProps } from '../../index'
import { INK } from '../../plot'

import { type Field, gathered } from './read'
import { BLUE, figure, GREEN, Mark, ORANGE, Scene, SURFACE, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Teeth 1', ko: '톱니 수 1', least: 6, max: 60, min: 6, most: 200, name: 'teeth1', names: 'n1 z1 a teetha gear1 톱니1 톱니수1', step: 1, unit: '', value: 16 },
  { en: 'Teeth 2', ko: '톱니 수 2', least: 6, max: 60, min: 6, most: 200, name: 'teeth2', names: 'n2 z2 b teethb gear2 톱니2 톱니수2', step: 1, unit: '', value: 32 },
  { en: 'Speed of 1', ko: '1번의 속도', least: 0.001, max: 60, min: 1, most: 1e5, name: 'rpm', names: 'speed rpm1 speed1 velocity 속도 회전수', step: 1, unit: 'rpm', value: 10 }
]

// Teeth of the wheel in between, unless the block gives them.
const BETWEEN = 12
const HEIGHT = 270
const PRESSURE = (20 * Math.PI) / 180

const common = (a: number, b: number): number => (b === 0 ? a : common(b, a % b))

/** Half the width of a tooth, as an angle, at a distance from the middle: the involute curve real gears are cut to. */
export function halfTooth(teeth: number, size: number, radius: number): number {
  const base = ((size * teeth) / 2) * Math.cos(PRESSURE)
  const roll = (angle: number) => Math.tan(angle) - angle

  // A hair thinner than exact, so that two outlines do not lie on each other.
  return (Math.PI / 2 / teeth) * 0.96 + roll(PRESSURE) - roll(Math.acos(Math.min(1, base / radius)))
}

/** How far teeth stand out: wheels of few teeth are cut shorter, or their tips would dig into each other. */
export const depthOf = (wheels: readonly number[]) => Math.min(1, Math.max(0.55, Math.min(...wheels) / 17))

/** One wheel round (0, 0) with a tooth at 0°. */
export function gearPath(teeth: number, size: number, depth = 1): string {
  const pitch = (size * teeth) / 2
  const base = pitch * Math.cos(PRESSURE)
  const [outer, root] = [pitch + size * depth, pitch - (depth + 0.25) * size]
  const from = Math.max(base, root)
  const flank = Array.from({ length: 6 }, (_value, step) => from + ((outer - from) * step) / 5).map(radius => [radius, halfTooth(teeth, size, radius)] as const)
  // Below the base circle a flank runs straight to the middle.
  const side = root < from ? [[root, flank[0]![1]] as const, ...flank] : flank
  const at = (radius: number, angle: number) => `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`

  return `M${Array.from({ length: teeth }, (_value, index) => {
    const middle = (index * Math.PI * 2) / teeth

    return [...side.map(([radius, half]) => at(radius, middle - half)), ...side.toReversed().map(([radius, half]) => at(radius, middle + half))].join('L')
  }).join('L')}Z`
}

/** Where each wheel stands, in radians, when the first has turned by `angle`: tooth always into gap. */
export function turned(teeth: readonly number[], angle: number): number[] {
  const angles = [angle]

  for (let index = 1; index < teeth.length; index += 1) {
    angles.push(Math.PI - Math.PI / teeth[index]! - (angles[index - 1]! * teeth[index - 1]!) / teeth[index]!)
  }

  return angles
}

export default function Gears({ raw }: DrawProps) {
  const all = useMemo(() => gathered(raw), [raw])
  const given = useMemo(() => (Array.isArray(all.teeth) ? { ...raw, teeth1: all.teeth[0], teeth2: all.teeth.at(-1) } : raw), [all, raw])
  const wants = Array.isArray(all.teeth) && all.teeth.length > 2
  const third = wants ? number((all.teeth as unknown[])[1]) : null
  const between = third !== null && third >= 6 && third <= 200 ? Math.round(third) : BETWEEN
  const [middle, setMiddle] = useState(wants)
  const { ko, params, sliders, values } = useFields(given, FIELDS)
  const [one, two, rpm] = [Math.round(values.teeth1!), Math.round(values.teeth2!), values.rpm!]
  const wheels = middle ? [one, between, two] : [one, two]
  // Until every wheel stands as it began.
  const rounds = wheels.reduce((lcm, teeth) => (lcm * teeth) / common(lcm, teeth), one) / one
  const run = useRun((rounds * 60) / rpm, true, [2, Infinity])
  const angles = turned(wheels, (run.time * rpm * Math.PI) / 30)
  const colors = middle ? [ORANGE, GREEN, BLUE] : [ORANGE, BLUE]
  const other = (rpm * one) / two

  const picture = (width: number) => {
    const sum = wheels.reduce((total, teeth) => total + teeth, 0)
    const size = Math.min((width - 16) / (sum + 2), (HEIGHT - 56) / (Math.max(...wheels) + 2))
    const y = HEIGHT / 2 + 12
    let edge = (width - sum * size) / 2

    return wheels.map((teeth, index) => {
      const radius = (teeth * size) / 2
      const x = edge + radius
      edge += radius * 2
      const clockwise = index % 2 === 0
      const color = colors[index]!
      const hub = Math.max(3, Math.min(9, radius * 0.16))
      const top = y - radius - size - 9
      const reach = Math.min(16, Math.max(9, radius * 0.5))
      const end = clockwise ? reach : -reach

      return (
        <g key={index}>
          <g transform={`translate(${x.toFixed(2)} ${y}) rotate(${((angles[index]! * 180) / Math.PI).toFixed(3)})`}>
            <path d={gearPath(teeth, size, depthOf(wheels))} fill={color} fillOpacity={0.22} stroke={color} strokeLinejoin="round" strokeWidth={1.5} />
            {/* One spoke, to count the turns by. */}
            <line stroke={color} strokeLinecap="round" strokeWidth={3} x1={hub} x2={radius - size * 2} y1={0} y2={0} />
          </g>
          <circle cx={x} cy={y} fill={SURFACE} r={hub} stroke={color} strokeWidth={2} />
          <path d={`M${x - end} ${top}Q${x} ${top - 9} ${x + end} ${top}`} fill="none" stroke={INK} strokeWidth={1.5} />
          <path d={`M${x + end} ${top}l${clockwise ? -7 : 7} -1.5l${clockwise ? 3 : -3} -6Z`} fill={INK} />
          {radius > 26 && (
            <Mark ink weight={600} x={x} y={y + radius * 0.55}>
              {teeth}
            </Mark>
          )}
        </g>
      )
    })
  }

  return (
    <Scene
      choices={
        <div className="draw-try-choices">
          <button aria-pressed={middle} className="draw-try-choice" onClick={() => setMiddle(!middle)} type="button">
            {say(ko, '사이에 톱니바퀴 하나 더', 'A wheel in between')}
          </button>
        </div>
      }
      facts={[
        [say(ko, '2번의 속도', 'Speed of 2'), figure(other, 'rpm')],
        [say(ko, '속도 비 1번 : 2번', 'Speeds 1 : 2'), `${two / common(one, two)} : ${one / common(one, two)}`],
        [say(ko, '회전 방향', 'Direction'), middle ? say(ko, '같음', 'the same') : say(ko, '반대', 'opposite')],
        [say(ko, '돌리는 힘(토크)', 'Torque'), say(ko, `${figure(two / one)}배`, `× ${figure(two / one)}`)]
      ]}
      height={() => HEIGHT}
      label={say(ko, `맞물린 톱니바퀴. 톱니 수 ${wheels.join(', ')}. 1번 ${figure(rpm, 'rpm')}, 2번 ${figure(other, 'rpm')}`, `Meshing gears with ${wheels.join(', ')} teeth. First ${figure(rpm, 'rpm')}, second ${figure(other, 'rpm')}`)}
      onReset={middle !== wants && (() => setMiddle(wants))}
      params={params}
      raw={raw}
      run={run}
      said={
        middle
          ? say(ko, '사이에 낀 톱니바퀴는 방향만 바꾸고, 속도 비는 바꾸지 않아요. 마찰은 없다고 봅니다.', 'The wheel in between changes the direction, not the ratio. No friction.')
          : say(ko, '톱니가 많은 쪽이 느리게 돌고, 그만큼 돌리는 힘은 커져요. 마찰은 없다고 봅니다.', 'The wheel with more teeth turns slower and with more torque. No friction.')
      }
      sliders={sliders}
      table={() => ({
        head: [say(ko, '톱니바퀴', 'Gear'), say(ko, '톱니 수', 'Teeth'), say(ko, '속도 (rpm)', 'Speed (rpm)')],
        rows: wheels.map((teeth, index) => [String(index + 1), String(teeth), figure((rpm * one) / teeth)])
      })}
      title={say(ko, '맞물린 톱니바퀴', 'Meshing gears')}
    >
      {picture}
    </Scene>
  )
}
