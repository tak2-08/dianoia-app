import { useState } from 'react'

import { niceTicks } from '../../../chart/spec'
import { say } from '../../frame'
import type { DrawProps } from '../../index'
import { GRID, MUTED, textWidth } from '../../plot'

import { flight } from './physics'
import { type Field, roomFor } from './read'
import { arc, Arrow, BLUE, figure, kept, Mark, Measure, ORANGE, pathOf, round, Scene, seconds, SURFACE, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Speed', ko: '처음 속력', least: 0, max: 50, min: 1, most: 100_000, name: 'speed', names: 'v v0 velocity initialspeed initialvelocity power 속도 속력 초속도 초기속도', step: 0.5, unit: 'm/s', value: 20 },
  { en: 'Angle', ko: '각도', least: 0, max: 90, min: 0, most: 90, name: 'angle', names: 'theta θ a degrees launchangle 각도 각', step: 1, unit: '°', value: 45 },
  { en: 'Gravity', ko: '중력', least: 0.1, max: 25, min: 1, most: 300, name: 'gravity', names: 'g 중력 중력가속도', step: 0.1, unit: 'm/s²', value: 9.8 },
  { en: 'Starting height', ko: '처음 높이', least: 0, max: 50, min: 0, most: 100_000, name: 'height', names: 'h h0 y0 initialheight startheight 높이 처음높이', optional: true, step: 0.5, unit: 'm', value: 0 }
]

const EDGE = 14
const TOP = 30
const UNDER = 58

export default function Projectile({ raw }: DrawProps) {
  const { ko, params, sliders, values } = useFields(raw, FIELDS)
  const from = values.height ?? 0
  const speed = values.speed!
  const throwing = flight(speed, values.angle!, values.gravity!, from)
  const run = useRun(throwing.time, false)

  // As tall as the first throw needs, then steady: a picture that grows would push the slider from under the pointer.
  const [first] = useState(() => throwing)

  const heightOf = (width: number) => {
    const needed = (first.height / roomFor(Math.max(first.range, first.height * 0.2, 0.001))) * (width - 2 * EDGE)

    return Math.round(Math.min(width < 480 ? 190 : 230, Math.max(100, needed * 1.15 + 10))) + TOP + UNDER
  }

  const picture = (width: number) => {
    const ground = heightOf(width) - UNDER
    const [reach, rise] = [roomFor(Math.max(throwing.range, throwing.height * 0.2, 0.001)), roomFor(Math.max(throwing.height, 0.001) * 1.02)]
    // One scale both ways, or the angle would be a lie.
    const scale = Math.min((width - 2 * EDGE) / reach, (ground - TOP) / rise)
    const left = (width - reach * scale) / 2
    const x = (metres: number) => left + metres * scale
    const y = (metres: number) => ground - metres * scale
    const trace = (until: number) => pathOf(Array.from({ length: 81 }, (_value, step) => throwing.where((until * step) / 80)).map(([a, b]) => [x(a), y(b)] as const))
    const [ballX, ballY] = throwing.where(run.time)
    const [vx, vy] = throwing.velocity(run.time)
    const arrow = 46 / Math.max(speed, Math.hypot(vx, vy), 1e-9)
    const [topX] = throwing.where(throwing.top)
    const angle = values.angle!
    const highest = `${say(ko, '최고', 'Top')} ${figure(throwing.height, 'm')}`
    const steep = x(topX) - x(0) < 60
    const ticks = throwing.range > 0 ? niceTicks(0, reach, Math.min(6, Math.max(1, Math.floor((reach * scale) / (textWidth(figure(reach)) + 24))))).filter(tick => tick <= reach * 1.001) : [0]
    const start = [x(0), y(from)] as const

    return (
      <>
        <line stroke={MUTED} x1={0} x2={width} y1={ground} y2={ground} />
        {ticks.map(tick => (
          <g key={tick}>
            <line stroke={MUTED} x1={x(tick)} x2={x(tick)} y1={ground} y2={ground + 4} />
            <Mark x={kept(x(tick), figure(tick), width)} y={ground + 17}>
              {figure(tick)}
            </Mark>
          </g>
        ))}
        {from > 0 && (
          <>
            <line stroke={MUTED} strokeWidth={3} x1={x(0)} x2={x(0)} y1={ground} y2={y(from)} />
            <Mark anchor="start" x={x(0) + 9} y={(ground + y(from)) / 2 + 4}>
              {`${say(ko, '높이', 'Height')} ${figure(from, 'm')}`}
            </Mark>
          </>
        )}
        {throwing.top > 0 && throwing.height > 0 && (
          <>
            <line stroke={GRID} strokeWidth={1.5} x1={x(topX)} x2={x(topX)} y1={ground} y2={y(throwing.height)} />
            <circle cx={x(topX)} cy={y(throwing.height)} fill={SURFACE} r={3} stroke={MUTED} strokeWidth={1.5} />
            <Mark anchor={steep ? 'start' : 'middle'} ink x={steep ? x(topX) + 10 : x(topX)} y={y(throwing.height) - (steep ? -4 : 10)}>
              {highest}
            </Mark>
          </>
        )}
        {angle > 8 && angle < 90 && (
          <>
            {from > 0 && <line stroke={MUTED} strokeDasharray="3 3" x1={start[0]} x2={start[0] + 42} y1={start[1]} y2={start[1]} />}
            <path d={arc(start[0], start[1], 28, 0, angle)} fill="none" stroke={MUTED} />
          </>
        )}
        <path d={trace(throwing.time)} fill="none" stroke={ORANGE} strokeDasharray="2 6" strokeLinecap="round" strokeWidth={2} />
        {run.time > 0 && <path d={trace(run.time)} fill="none" stroke={ORANGE} strokeLinecap="round" strokeWidth={2.5} />}
        <Arrow color={BLUE} from={[x(ballX), y(ballY)]} to={[x(ballX) + vx * arrow, y(ballY) - vy * arrow]} />
        <circle cx={x(ballX)} cy={y(ballY)} fill={ORANGE} r={7} stroke={SURFACE} strokeWidth={2} />
        {angle > 8 && angle < 90 && run.time === 0 && (
          <Mark anchor="start" ink x={start[0] + 34 + 4 * Math.cos((angle * Math.PI) / 360)} y={start[1] - Math.max(5, 34 * Math.sin((angle * Math.PI) / 360) - 5)}>
            {figure(angle, '°')}
          </Mark>
        )}
        {throwing.range > 0 && (
          <Measure from={x(0)} to={x(throwing.range)} width={width} y={ground + 36}>
            {`${say(ko, '거리', 'Range')} ${figure(throwing.range, 'm')}`}
          </Measure>
        )}
      </>
    )
  }

  return (
    <Scene
      facts={[
        [say(ko, '날아간 거리', 'Range'), figure(throwing.range, 'm')],
        [say(ko, '최고 높이', 'Highest'), figure(throwing.height, 'm')],
        [say(ko, '날아간 시간', 'Time in the air'), seconds(ko, throwing.time)]
      ]}
      height={heightOf}
      label={say(
        ko,
        `포물선 운동. 거리 ${figure(throwing.range, 'm')}, 최고 높이 ${figure(throwing.height, 'm')}, 시간 ${seconds(ko, throwing.time)}`,
        `Projectile. Range ${figure(throwing.range, 'm')}, highest point ${figure(throwing.height, 'm')}, time ${seconds(ko, throwing.time)}`
      )}
      legend={
        <div className="draw-try-key">
          <span>
            <span style={{ color: BLUE }}>➝</span> {say(ko, '속도 (방향과 빠르기)', 'Velocity (direction and speed)')}
          </span>
        </div>
      }
      params={params}
      raw={raw}
      run={run}
      said={throwing.range > 100_000 || throwing.height > 100_000 ? say(ko, '공기 저항과 지구가 둥글다는 점은 빼고 계산해요. 이렇게 멀면 실제와 많이 달라요.', 'Air resistance and the roundness of the earth are left out; at such distances the real path is quite different.') : say(ko, '공기 저항은 없다고 봅니다.', 'Air resistance is left out.')}
      sliders={sliders}
      table={() => ({
        head: [say(ko, '시간 (s)', 'Time (s)'), say(ko, '거리 (m)', 'Distance (m)'), say(ko, '높이 (m)', 'Height (m)')],
        rows: Array.from({ length: 11 }, (_value, step) => {
          const time = (throwing.time * step) / 10
          const [a, b] = throwing.where(time)

          return [time, a, b].map(entry => String(round(entry)))
        })
      })}
      title={say(ko, '포물선 운동', 'Projectile motion')}
    >
      {picture}
    </Scene>
  )
}

