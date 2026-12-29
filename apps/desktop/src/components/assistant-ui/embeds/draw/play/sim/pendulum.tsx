import { useMemo } from 'react'

import { say } from '../../frame'
import type { DrawProps } from '../../index'
import type { Raw } from '../../loose'
import { GRID, MUTED } from '../../plot'

import { exactPeriod, smallPeriod, swing } from './physics'
import { agree, type Field, gathered, givenValue, hasField, readFields } from './read'
import { arc, Arrow, BLUE, figure, GREEN, Mark, ORANGE, round, Scene, seconds, SURFACE, Trace, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Length', ko: '줄 길이', least: 0.01, max: 3, min: 0.1, most: 10_000, name: 'length', names: 'l string stringlength 길이 줄 줄길이', step: 0.05, unit: 'm', value: 1 },
  { en: 'Release angle', ko: '놓는 각도', least: 1, max: 90, min: 1, most: 175, name: 'angle', names: 'theta θ theta0 amplitude degrees 각도 각 진폭', step: 1, unit: '°', value: 30 },
  { en: 'Gravity', ko: '중력', least: 0.1, max: 25, min: 1, most: 300, name: 'gravity', names: 'g 중력 중력가속도', step: 0.1, unit: 'm/s²', value: 9.8 }
]

/** With a period given, the string (or, where that is known, the gravity) that swings so. */
export function solvePendulum(raw: Raw): Raw {
  const all = gathered(raw)
  const period = givenValue(all, 's', 'period', 't', '주기')

  if (!period) {
    return raw
  }

  // Swinging a little, as the school formula takes it, unless the block says how far.
  const known = hasField(all, FIELDS[1]!) ? raw : { ...raw, angle: 5 }
  const [length, angle, gravity] = readFields(gathered(known), FIELDS, true).map(param => param.value) as [number, number, number]
  const [hasLength, hasGravity] = [hasField(all, FIELDS[0]!), hasField(all, FIELDS[2]!)]
  // The real pendulum's period: that is the one shown.
  const ratio = (period / exactPeriod(1, 1, angle)) ** 2

  if (hasLength && hasGravity) {
    agree(period, smallPeriod(length, gravity), 'The length, gravity and period of the pendulum (T = 2π√(L/g))', 0.05)

    return raw
  }

  return hasLength ? { ...known, gravity: length / ratio } : { ...known, length: gravity * ratio }
}

const WIDE = 520
const sceneOf = (width: number) => (width >= WIDE ? 250 : 218)
const sine = (degrees: number) => Math.sin((degrees * Math.PI) / 180)
const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180)

export default function Pendulum({ raw: block }: DrawProps) {
  const raw = useMemo(() => solvePendulum(block), [block])
  const { ko, params, sliders, values } = useFields(raw, FIELDS)
  const [length, amplitude, gravity] = [values.length!, values.angle!, values.gravity!]
  const period = exactPeriod(length, gravity, amplitude)
  const simple = smallPeriod(length, gravity)
  const at = useMemo(() => swing(length, gravity, amplitude), [amplitude, gravity, length])
  // Two swings, so the graph shows that they repeat.
  const run = useRun(period * 2, true)
  const now = at(run.time)
  const longest = params[0]!.max
  const off = (period / simple - 1) * 100

  const picture = (width: number) => {
    const wide = width >= WIDE
    const scene = sceneOf(width)
    const room = wide ? width * 0.44 : width
    const high = Math.max(amplitude, params[1]!.value) > 95
    const pivot = [room / 2, high ? scene / 2 : 22] as const
    const rope = (high ? scene / 2 - 24 : Math.min(scene - 84, room / 2 - 30)) * (0.62 + 0.38 * Math.min(1, length / longest))
    const place = (degrees: number, reach = rope) => [pivot[0] + reach * sine(degrees), pivot[1] + reach * cosine(degrees)] as const
    const [x, y] = place(now)
    const weight = 44
    const pull = -weight * sine(now)
    const side = now > 0 ? -1 : 1
    const middle = place(now, rope * 0.55)
    // On the far side of the string, away from the arrows.
    const outward = [-side * cosine(now), side * sine(now)] as const

    return (
      <>
        <line stroke={MUTED} strokeWidth={2} x1={pivot[0] - 26} x2={pivot[0] + 26} y1={pivot[1]} y2={pivot[1]} />
        <line stroke={GRID} strokeDasharray="4 4" strokeWidth={1.5} x1={pivot[0]} x2={pivot[0]} y1={pivot[1]} y2={pivot[1] + rope + 26} />
        <path d={arc(pivot[0], pivot[1], rope, -90 - amplitude, -90 + amplitude)} fill="none" stroke={GRID} strokeWidth={1.5} />
        {Math.abs(now) > 2 && <path d={arc(pivot[0], pivot[1], 34, -90, -90 + now)} fill="none" stroke={MUTED} />}
        <line stroke={MUTED} strokeWidth={1.5} x1={pivot[0]} x2={x} y1={pivot[1]} y2={y} />
        {Math.abs(now) > 9 && (
          <Mark anchor={side < 0 ? 'end' : 'start'} ink x={pivot[0] + side * 8} y={pivot[1] + 38}>
            {`${Math.round(Math.abs(now))}°`}
          </Mark>
        )}
        <Mark anchor={outward[0] > 0.4 ? 'start' : outward[0] < -0.4 ? 'end' : 'middle'} x={middle[0] + outward[0] * 12} y={middle[1] + outward[1] * 12 + 4}>
          {figure(length, 'm')}
        </Mark>
        <Arrow color={BLUE} from={[x, y]} to={[x, y + weight]} />
        <Arrow color={GREEN} from={[x, y]} to={[x + pull * cosine(now), y - pull * sine(now)]} />
        <circle cx={x} cy={y} fill={ORANGE} r={11} stroke={SURFACE} strokeWidth={2} />
        <Trace
          height={wide ? scene - 36 : 130}
          high={figure(amplitude, '°')}
          lines={[
            { color: ORANGE, of: time => at(time) / amplitude },
            ...(off > 1 ? [{ color: MUTED, dashed: true, of: (time: number) => Math.cos((2 * Math.PI * time) / simple) }] : [])
          ]}
          low={`−${figure(amplitude, '°')}`}
          span={period * 2}
          time={run.time}
          timeLabel={seconds(ko, period * 2)}
          title={say(ko, '시간에 따른 각도', 'Angle over time')}
          width={wide ? width - room - 8 : width}
          x={wide ? room + 8 : 0}
          y={wide ? 16 : scene + 8}
        />
      </>
    )
  }

  return (
    <Scene
      facts={[
        [say(ko, '주기', 'Period'), seconds(ko, period)],
        [say(ko, '간단한 공식 2π√(L/g)', 'Simple formula 2π√(L/g)'), seconds(ko, simple)]
      ]}
      height={width => sceneOf(width) + (width >= WIDE ? 0 : 142)}
      label={say(ko, `길이 ${figure(length, 'm')}인 진자. 주기 ${seconds(ko, period)}`, `Pendulum, ${figure(length, 'm')} long. Period ${seconds(ko, period)}`)}
      legend={
        <div className="draw-try-key">
          <span>
            <span style={{ color: BLUE }}>➝</span> {say(ko, '중력', 'Gravity')}
          </span>
          <span>
            <span style={{ color: GREEN }}>➝</span> {say(ko, '되돌리는 힘', 'Restoring force')}
          </span>
          {off > 1 && <span>┄ {say(ko, '간단한 공식대로라면', 'By the simple formula')}</span>}
        </div>
      }
      params={params}
      raw={raw}
      run={run}
      said={
        off < 0.05
          ? say(ko, '작게 흔들릴 때는 간단한 공식과 거의 같아요.', 'For small swings the simple formula is almost exact.')
          : say(ko, `크게 흔들수록 느려져요. 간단한 공식보다 ${figure(Number(off.toPrecision(2)), '%')} 길어요. 마찰은 없다고 봅니다.`, `Wide swings take longer: ${figure(Number(off.toPrecision(2)), '%')} more than the simple formula says. Friction is left out.`)
      }
      sliders={sliders}
      table={() => ({
        head: [say(ko, '시간 (s)', 'Time (s)'), say(ko, '각도 (°)', 'Angle (°)')],
        rows: Array.from({ length: 13 }, (_value, step) => [String(round((period * step) / 12)), String(Number(at((period * step) / 12 - (step === 12 ? 1e-9 : 0)).toFixed(2)) || 0)])
      })}
      title={say(ko, '진자', 'Pendulum')}
    >
      {picture}
    </Scene>
  )
}
