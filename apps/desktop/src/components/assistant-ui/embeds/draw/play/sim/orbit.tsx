import { useMemo } from 'react'

import { say } from '../../frame'
import type { DrawProps } from '../../index'
import type { Raw } from '../../loose'
import { INK, MUTED } from '../../plot'

import { planet, planetSpeed } from './physics'
import { type Field, gathered, givenValue, hasField } from './read'
import { Arrow, BLUE, figure, GREEN, Mark, ORANGE, pathOf, round, Scene, SOFT, SURFACE, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Eccentricity', ko: '이심률', least: 0, max: 0.9, min: 0, most: 0.95, name: 'eccentricity', names: 'e ecc 이심률', step: 0.01, unit: '', value: 0.5 },
  { en: 'Half length a', ko: '긴반지름 a', least: 0.001, max: 10, min: 0.1, most: 1e6, name: 'axis', names: 'a semimajor semimajoraxis distance radius r 긴반지름 거리 반지름', optional: true, step: 0.1, unit: 'AU', value: 1 }
]

/** The eccentricity from both half axes, or from the nearest and farthest distance. */
export function solveOrbit(raw: Raw): Raw {
  const all = gathered(raw)

  if (hasField(all, FIELDS[0]!)) {
    return raw
  }

  const [long, short] = [givenValue(all, 'AU', FIELDS[1]!.name, ...FIELDS[1]!.names.split(' ')), givenValue(all, 'AU', 'b', 'semiminor', 'semiminoraxis', '짧은반지름')]
  const [near, far] = [givenValue(all, 'AU', 'perihelion', 'nearest', '근일점'), givenValue(all, 'AU', 'aphelion', 'farthest', '원일점')]

  if (long && short) {
    const [a, b] = [Math.max(long, short), Math.min(long, short)]

    return { ...raw, ...(long < short ? { axis: a } : {}), eccentricity: Math.sqrt(1 - (b / a) ** 2) }
  }

  return near && far && !long ? { ...raw, axis: (near + far) / 2, eccentricity: Math.abs(far - near) / (far + near) } : raw
}

const PARTS = 12
const YEAR = 8

export default function Orbit({ raw: block }: DrawProps) {
  const raw = useMemo(() => solveOrbit(block), [block])
  const { ko, params, sliders, values } = useFields(raw, FIELDS)
  const eccentricity = values.eccentricity!
  const half = values.axis
  const run = useRun(YEAR, true)
  const part = run.time / YEAR
  const [px, py] = planet(part, eccentricity)
  const away = Math.hypot(px, py)
  const flat = Math.sqrt(1 - eccentricity ** 2)
  const near = 1 - eccentricity
  const distant = 1 + eccentricity
  const length = (value: number) => (half === undefined ? `${figure(value)} a` : figure(value * half, 'AU'))
  const heightOf = (width: number) => (width < 480 ? 250 : 320)

  const picture = (width: number) => {
    const height = heightOf(width)
    const scale = Math.min((width - 96) / 2, (height - 40) / 2)
    // The ellipse stays in the middle and the sun moves off it: that is what the slider changes.
    const cx = width / 2
    const cy = height / 2
    const sun = [cx + eccentricity * scale, cy] as const
    const at = (time: number) => {
      const [x, y] = planet(time, eccentricity)

      return [sun[0] + x * scale, sun[1] - y * scale] as const
    }
    const sector = (from: number) => `${pathOf([sun, ...Array.from({ length: 25 }, (_value, step) => at(from + step / 24 / PARTS))])}Z`
    // Centred on the nearest and on the farthest point: as unlike as two equal areas can be.
    const slices = [
      [-0.5 / PARTS, GREEN],
      [0.5 - 0.5 / PARTS, BLUE]
    ] as const
    const place = at(part)
    const [ahead, behind] = [at(part + 1e-4), at(part - 1e-4)]
    const step = Math.hypot(ahead[0] - behind[0], ahead[1] - behind[1]) || 1
    const reach = 24 * Math.min(2.6, planetSpeed(away))

    return (
      <>
        {Array.from({ length: PARTS }, (_value, index) => (
          <path d={sector((index - 0.5) / PARTS)} fill={index % 2 ? SOFT : 'none'} key={index} stroke={SURFACE} strokeWidth={1} />
        ))}
        {slices.map(([from, color]) => (
          <path d={sector(from)} fill={color} fillOpacity={0.28} key={color} />
        ))}
        <ellipse cx={cx} cy={cy} fill="none" rx={scale} ry={scale * flat} stroke={MUTED} strokeWidth={1.5} />
        <line stroke={ORANGE} strokeDasharray="3 4" strokeWidth={1.5} x1={sun[0]} x2={place[0]} y1={sun[1]} y2={place[1]} />
        <circle cx={sun[0]} cy={sun[1]} fill="var(--chart-6)" r={10} stroke={SURFACE} strokeWidth={2} />
        <Mark ink x={sun[0]} y={sun[1] + 25}>
          {say(ko, '태양', 'Sun')}
        </Mark>
        <Mark anchor="start" x={cx + scale + 12} y={cy + 4}>
          {say(ko, '근일점', 'Nearest')}
        </Mark>
        <Mark anchor="end" x={cx - scale - 12} y={cy + 4}>
          {say(ko, '원일점', 'Farthest')}
        </Mark>
        <Arrow color={INK} from={place} to={[place[0] + ((ahead[0] - behind[0]) / step) * reach, place[1] + ((ahead[1] - behind[1]) / step) * reach]} />
        <circle cx={place[0]} cy={place[1]} fill={ORANGE} r={8} stroke={SURFACE} strokeWidth={2} />
      </>
    )
  }

  return (
    <Scene
      clock={time => say(ko, `주기의 ${Math.round((time / YEAR) * 100)}%`, `${Math.round((time / YEAR) * 100)}% of a round`)}
      facts={[
        [say(ko, '가장 가까울 때', 'Nearest'), length(near)],
        [say(ko, '가장 멀 때', 'Farthest'), length(distant)],
        [say(ko, '속력 차이', 'Speed ratio'), say(ko, `${figure(distant / near)}배`, `${figure(distant / near)}×`)],
        half !== undefined && [say(ko, '공전 주기', 'Period'), say(ko, `${figure(half ** 1.5)}년`, figure(half ** 1.5, 'years'))]
      ]}
      height={heightOf}
      label={say(ko, `이심률 ${figure(eccentricity)}인 타원 궤도`, `Elliptic orbit with eccentricity ${figure(eccentricity)}`)}
      legend={
        <div className="draw-try-key">
          <span>
            <span className="chart-swatch" style={{ background: GREEN }} />
            <span className="chart-swatch" style={{ background: BLUE }} />
            {say(ko, '같은 시간 동안 쓸고 간 넓이 — 두 넓이는 같아요', 'Swept in equal times — the two areas are equal')}
          </span>
        </div>
      }
      params={params}
      raw={raw}
      run={run}
      said={say(
        ko,
        `태양에 가까울수록 빨라져요. 부채꼴 ${PARTS}개는 모두 같은 시간, 같은 넓이예요.${half === undefined ? ' a는 타원의 긴반지름입니다.' : ''}`,
        `The nearer to the sun, the faster. All ${PARTS} sectors take the same time and have the same area.${half === undefined ? ' a is half the long axis.' : ''}`
      )}
      sliders={sliders}
      table={() => ({
        head: [say(ko, '주기의 몇 %', '% of period'), half === undefined ? say(ko, '태양까지 (a)', 'To the sun (a)') : say(ko, '태양까지 (AU)', 'To the sun (AU)')],
        rows: Array.from({ length: PARTS + 1 }, (_value, index) => [String(round((index / PARTS) * 100)), String(round(Math.hypot(...planet(index / PARTS, eccentricity)) * (half ?? 1)))])
      })}
      title={say(ko, '행성의 궤도', 'Orbit of a planet')}
    >
      {picture}
    </Scene>
  )
}
