import { useMemo } from 'react'

import { say } from '../../frame'
import type { DrawProps } from '../../index'
import type { Raw } from '../../loose'
import { GRID, MUTED } from '../../plot'

import { oscillation } from './physics'
import { agree, type Field, gathered, givenValue, hasField, readFields, roomFor } from './read'
import { Arrow, BLUE, figure, GREEN, kept, Mark, ORANGE, pathOf, round, Scene, seconds, SOFT, SURFACE, Trace, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Mass', ko: '질량', least: 0.001, max: 5, min: 0.1, most: 1e6, name: 'mass', names: 'm weight 질량 무게', step: 0.1, unit: 'kg', value: 1 },
  { en: 'Spring constant', ko: '용수철 상수', least: 0.001, max: 100, min: 1, most: 1e7, name: 'k', names: 'springconstant stiffness constant 용수철상수 탄성계수 상수', step: 1, unit: 'N/m', value: 20 },
  { en: 'Pull', ko: '당긴 길이', least: 0.001, max: 0.5, min: 0.05, most: 1000, name: 'amplitude', names: 'x0 a displacement stretch pull 진폭 변위 당긴길이', step: 0.01, unit: 'm', value: 0.3 }
]

/** With a period or a frequency given, the spring (or, where that is known, the mass) that swings so: T = 2π√(m/k). */
export function solveSpring(raw: Raw): Raw {
  const all = gathered(raw)
  const frequency = givenValue(all, 'Hz', 'frequency', 'freq', 'hz', '진동수', '주파수')
  const period = givenValue(all, 's', 'period', 't', '주기') ?? (frequency && 1 / frequency)

  if (!period) {
    return raw
  }

  const [mass, stiffness] = readFields(all, FIELDS.slice(0, 2), true).map(param => param.value) as [number, number]
  const [hasMass, hasStiffness] = [hasField(all, FIELDS[0]!), hasField(all, FIELDS[1]!)]

  if (hasMass && hasStiffness) {
    agree(period, oscillation(mass, stiffness).period, 'The mass, spring constant and period (T = 2π√(m/k))')

    return raw
  }

  return hasStiffness ? { ...raw, mass: stiffness * (period / (2 * Math.PI)) ** 2 } : { ...raw, k: mass * ((2 * Math.PI) / period) ** 2 }
}

const FLOOR = 112
const BLOCK = 44
const TRACE = 128

/** A coil from here to there; it keeps its turns, so stretching opens them. */
function coil(from: number, to: number, y: number): string {
  const turns = 11
  const [start, end] = [from + 12, to - 12]
  const points = Array.from({ length: turns * 2 }, (_value, index) => [start + ((end - start) * (index + 0.5)) / (turns * 2), y + (index % 2 ? 10 : -10)] as const)

  return pathOf([[from, y], [start, y], ...points, [end, y], [to, y]])
}

export default function Spring({ raw: block }: DrawProps) {
  const raw = useMemo(() => solveSpring(block), [block])
  const { ko, params, sliders, values } = useFields(raw, FIELDS)
  const [mass, stiffness, pull] = [values.mass!, values.k!, values.amplitude!]
  const { frequency, omega, period } = oscillation(mass, stiffness)
  const run = useRun(period * 2, true)
  const offset = pull * Math.cos(omega * run.time)
  const energy = (stiffness * pull * pull) / 2
  const stored = (stiffness * offset * offset) / 2

  const picture = (width: number) => {
    const rest = width * 0.5
    const far = roomFor(params[2]!.max)
    const x = (metres: number) => rest + (metres / far) * Math.min(width * 0.5 - BLOCK - 14, width * 0.24)
    const block = x(offset)
    const middle = FLOOR - BLOCK / 2
    const force = (-offset / pull) * 58
    const label = say(ko, '평형 위치', 'Rest position')
    const bar = [16, width - 16] as const
    const part = bar[0] + (bar[1] - bar[0]) * (stored / energy)

    return (
      <>
        <path d={`M14 ${FLOOR - 74}V${FLOOR}H${width - 8}`} fill="none" stroke={MUTED} strokeWidth={2} />
        <line stroke={GRID} strokeDasharray="4 4" strokeWidth={1.5} x1={rest} x2={rest} y1={26} y2={FLOOR} />
        <Mark x={kept(rest, label, width)} y={16}>
          {label}
        </Mark>
        <path d={coil(14, block - BLOCK / 2, middle)} fill="none" stroke={MUTED} strokeLinejoin="round" strokeWidth={2} />
        <rect fill={ORANGE} height={BLOCK} rx={6} width={BLOCK} x={block - BLOCK / 2} y={FLOOR - BLOCK - 1} />
        <text fill="#1d1d1f" fontSize={12} fontWeight={600} textAnchor="middle" x={block} y={middle + 4}>
          {figure(mass)}
          {mass < 100 ? ' kg' : ''}
        </text>
        <Arrow color={BLUE} from={[block, FLOOR - BLOCK - 12]} to={[block + force, FLOOR - BLOCK - 12]} />
        <path d={`M${rest} ${FLOOR + 6}v8M${block} ${FLOOR + 6}v8M${rest} ${FLOOR + 10}H${block}`} fill="none" stroke={MUTED} />
        <Mark ink x={(rest + block) / 2} y={FLOOR + 28}>
          {`${say(ko, '변위', 'x')} ${offset < -0.0005 ? '−' : ''}${Math.abs(offset).toFixed(pull < 0.1 ? 3 : 2)} m`}
        </Mark>
        <rect fill={SOFT} height={10} rx={5} width={bar[1] - bar[0]} x={bar[0]} y={FLOOR + 62} />
        <rect fill={GREEN} height={10} rx={5} width={bar[1] - bar[0]} x={bar[0]} y={FLOOR + 62} />
        <rect fill="var(--chart-6)" height={10} rx={stored / energy > 0.02 ? 5 : 0} width={Math.max(0, part - bar[0])} x={bar[0]} y={FLOOR + 62} />
        {part < bar[1] - 3 && part > bar[0] + 3 && <rect fill={SURFACE} height={10} width={2} x={part - 1} y={FLOOR + 62} />}
        <Mark anchor="start" x={bar[0]} y={FLOOR + 54}>
          {`${say(ko, '탄성 에너지', 'Stored')} ${figure(stored, 'J')}`}
        </Mark>
        <Mark anchor="end" x={bar[1]} y={FLOOR + 54}>
          {`${say(ko, '운동 에너지', 'Motion')} ${figure(energy - stored, 'J')}`}
        </Mark>
        <Trace
          height={TRACE}
          high={figure(pull, 'm')}
          lines={[{ color: ORANGE, of: time => Math.cos(omega * time) }]}
          low={`−${figure(pull, 'm')}`}
          span={period * 2}
          time={run.time}
          timeLabel={seconds(ko, period * 2)}
          title={say(ko, '시간에 따른 변위', 'Displacement over time')}
          width={width}
          x={0}
          y={FLOOR + 88}
        />
      </>
    )
  }

  return (
    <Scene
      facts={[
        [say(ko, '주기 2π√(m/k)', 'Period 2π√(m/k)'), seconds(ko, period)],
        [say(ko, '진동수', 'Frequency'), figure(frequency, 'Hz')],
        [say(ko, '가장 빠를 때', 'Top speed'), figure(pull * omega, 'm/s')],
        [say(ko, '전체 에너지', 'Total energy'), figure(energy, 'J')]
      ]}
      height={() => FLOOR + 88 + TRACE}
      label={say(ko, `용수철에 매달린 ${figure(mass, 'kg')} 물체. 주기 ${seconds(ko, period)}`, `A ${figure(mass, 'kg')} block on a spring. Period ${seconds(ko, period)}`)}
      legend={
        <div className="draw-try-key">
          <span>
            <span style={{ color: BLUE }}>➝</span> {say(ko, `용수철이 당기는 힘 ${figure(Math.abs(stiffness * offset), 'N')}`, `Force of the spring ${figure(Math.abs(stiffness * offset), 'N')}`)}
          </span>
        </div>
      }
      params={params}
      raw={raw}
      run={run}
      said={say(ko, '당긴 길이를 바꿔도 주기는 그대로예요. 마찰은 없다고 봅니다.', 'Pulling further does not change the period. Friction is left out.')}
      sliders={sliders}
      table={() => ({
        head: [say(ko, '시간 (s)', 'Time (s)'), say(ko, '변위 (m)', 'Displacement (m)')],
        rows: Array.from({ length: 13 }, (_value, step) => [String(round((period * step) / 12)), String(Number((pull * Math.cos((2 * Math.PI * step) / 12)).toFixed(4)) || 0)])
      })}
      title={say(ko, '용수철 진동', 'Mass on a spring')}
    >
      {picture}
    </Scene>
  )
}
