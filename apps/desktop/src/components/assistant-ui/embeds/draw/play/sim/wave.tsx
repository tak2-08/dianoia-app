import { useMemo, useState } from 'react'

import { say, useKo } from '../../frame'
import type { DrawProps } from '../../index'
import type { Raw } from '../../loose'
import { GRID, MUTED } from '../../plot'

import { waveAt } from './physics'
import { agree, type Field, gathered, givenValue, hasField, readFields } from './read'
import { Arrow, BLUE, figure, GREEN, Mark, Measure, ORANGE, pathOf, round, Scene, seconds, SURFACE, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Amplitude', ko: '진폭', least: 0, max: 3, min: 0, most: 1e6, name: 'amplitude', names: 'a a1 amplitude1 height 진폭', step: 0.1, unit: 'm', value: 1 },
  { en: 'Wavelength', ko: '파장', least: 0.001, max: 8, min: 0.5, most: 1e6, name: 'wavelength', names: 'lambda λ length wavelength1 lambda1 파장', step: 0.1, unit: 'm', value: 4 },
  { en: 'Speed', ko: '속력', least: 0.001, max: 10, min: 0.5, most: 1e9, name: 'speed', names: 'v velocity c 속력 속도', step: 0.1, unit: 'm/s', value: 2 }
]

const SECOND: Field[] = [
  { en: 'Amplitude 2', ko: '진폭 2', least: 0, max: 3, min: 0, most: 1e6, name: 'amplitude2', names: 'a2', step: 0.1, unit: 'm', value: 1 },
  { en: 'Wavelength 2', ko: '파장 2', least: 0.001, max: 8, min: 0.5, most: 1e6, name: 'wavelength2', names: 'lambda2 λ2', step: 0.1, unit: 'm', value: 4 },
  { en: 'Shift', ko: '어긋남', least: -360, max: 360, min: 0, most: 360, name: 'phase', names: 'phase2 shift phi φ 위상 위상차', step: 5, unit: '°', value: 0 }
]

/** With a frequency or a period given, the one of wavelength and speed that is missing: v = λf. */
export function solveWave(raw: Raw): Raw {
  const all = gathered(raw)
  const period = givenValue(all, 's', 'period', 't', '주기')
  const frequency = givenValue(all, 'Hz', 'frequency', 'freq', 'f', 'hz', '진동수', '주파수') ?? (period && 1 / period)

  if (!frequency) {
    return raw
  }

  const [length, speed] = readFields(all, FIELDS.slice(1), true).map(param => param.value) as [number, number]
  const [hasLength, hasSpeed] = [hasField(all, FIELDS[1]!), hasField(all, FIELDS[2]!)]

  if (hasLength && hasSpeed) {
    agree(frequency, speed / length, 'The wavelength, speed and frequency of the wave (speed = wavelength × frequency)')

    return raw
  }

  return hasLength ? { ...raw, speed: length * frequency } : { ...raw, wavelength: speed / frequency }
}

const HEIGHT = 262
const MIDDLE = 112
const REACH = 78

export default function Wave({ raw: block }: DrawProps) {
  const raw = useMemo(() => solveWave(block), [block])
  const ko = useKo()
  const all = useMemo(() => gathered(raw), [raw])
  const wants = ['amplitude2', 'a2', 'wavelength2', 'lambda2', 'phase', 'phase2', 'superposition', 'standing', 'interference'].some(name => all[name] !== undefined && all[name] !== false) || Number(all.waves) > 1
  const [two, setTwo] = useState(wants)
  const [against, setAgainst] = useState(Boolean(all.standing))
  const { params, sliders, values } = useFields(
    useMemo(() => {
      const said = ['amplitude2', 'a2', 'wavelength2', 'lambda2', 'standing', 'phase', 'phase2', 'shift', 'phi', '위상', '위상차'].some(name => all[name] !== undefined)

      // The second wave starts as a copy of the first, a quarter behind so that both can be seen.
      const [first] = readFields(raw, FIELDS.slice(0, 1), ko)
      const [, length] = readFields(raw, FIELDS.slice(0, 2), ko)

      return { ...raw, ...(said ? {} : { phase: 90 }), amplitude2: all.amplitude2 ?? all.a2 ?? first!.value, wavelength2: all.wavelength2 ?? all.lambda2 ?? length!.value }
    }, [all, ko, raw]),
    useMemo(() => [...FIELDS, ...SECOND], [])
  )
  const [amplitude, length, speed] = [values.amplitude!, values.wavelength!, values.speed!]
  const period = length / speed
  // Different lengths come back together only much later; the clock then simply starts again after ten rounds.
  const run = useRun(two && Math.abs(values.wavelength2! / length - 1) > 1e-9 ? period * 10 : period * 4, true, [4, two ? 24 : 12])
  const window = params[1]!.value * 3.5

  const first = (x: number, t = run.time) => waveAt(x, t, amplitude, length, speed)
  const second = (x: number, t = run.time) => (two ? waveAt(x, t, values.amplitude2!, values.wavelength2!, speed, values.phase, against ? -1 : 1) : 0)
  const tallest = Math.max(params[0]!.value, amplitude, two ? amplitude + values.amplitude2! : 0, 1e-9)
  // With two waves, whose length and period are meant.
  const one = two ? say(ko, '파동 1 ', 'Wave 1: ') : ''

  const facts: [string, string][] = [
    [`${one}${say(ko, '주기 λ/v', 'Period λ/v')}`, seconds(ko, period)],
    [`${one}${say(ko, '진동수 v/λ', 'Frequency v/λ')}`, figure(1 / period, 'Hz')]
  ]

  const picture = (width: number) => {
    const x = (metres: number) => 4 + (metres / window) * (width - 8)
    const y = (metres: number) => MIDDLE - (metres / tallest) * REACH
    // 24 points for each wave at least, however short it is.
    const count = Math.min(2000, Math.max(240, Math.ceil((window / Math.min(length, two ? values.wavelength2! : length)) * 24)))
    const line = (of: (at: number) => number) => pathOf(Array.from({ length: count + 1 }, (_value, step) => [x((window * step) / count), y(of((window * step) / count))] as const))
    const floater = window * 0.5
    const crest = length * (0.25 + (((run.time * speed) / length) % 1))
    const from = crest + length > window ? crest - length : crest
    const measured = from >= 0 && from + length <= window
    const upper = y(Math.max(amplitude, two ? 0 : amplitude))

    return (
      <>
        <line stroke={MUTED} x1={0} x2={width} y1={MIDDLE} y2={MIDDLE} />
        {two && (
          <>
            <path d={line(first)} fill="none" stroke={BLUE} strokeWidth={1.5} />
            <path d={line(second)} fill="none" stroke={GREEN} strokeDasharray="6 4" strokeWidth={1.5} />
          </>
        )}
        <path d={line(at => first(at) + second(at))} fill="none" stroke={ORANGE} strokeLinejoin="round" strokeWidth={two ? 2.5 : 2} />
        {!two && amplitude > 0 && (
          <g>
            <line stroke={GRID} strokeDasharray="4 4" x1={0} x2={width} y1={upper} y2={upper} />
            <Mark anchor="end" ink x={width - 2} y={upper - 6}>
              {`${say(ko, '진폭', 'Amplitude')} ${figure(amplitude, 'm')}`}
            </Mark>
          </g>
        )}
        <line stroke={MUTED} strokeDasharray="2 4" x1={x(floater)} x2={x(floater)} y1={y(tallest)} y2={y(-tallest)} />
        <circle cx={x(floater)} cy={y(first(floater) + second(floater))} fill={ORANGE} r={6} stroke={SURFACE} strokeWidth={2} />
        {measured && (
          <Measure from={x(from)} to={x(from + length)} width={width} y={MIDDLE + REACH + 24}>
            {`${one}${say(ko, '파장', 'Wavelength')} ${figure(length, 'm')}`}
          </Measure>
        )}
        <Arrow color={two ? BLUE : ORANGE} from={[6, HEIGHT - 8]} to={[40, HEIGHT - 8]} />
        <Mark anchor="start" x={47} y={HEIGHT - 4}>
          {figure(speed, 'm/s')}
        </Mark>
        {two && against && (
          <>
            <Arrow color={GREEN} from={[width - 6, HEIGHT - 8]} to={[width - 40, HEIGHT - 8]} />
            <Mark anchor="end" x={width - 47} y={HEIGHT - 4}>
              {figure(speed, 'm/s')}
            </Mark>
          </>
        )}
      </>
    )
  }

  return (
    <Scene
      choices={
        <div className="draw-try-choices">
          <button aria-pressed={two} className="draw-try-choice" onClick={() => setTwo(!two)} type="button">
            {say(ko, '파동 하나 더', 'Second wave')}
          </button>
          {two && (
            <button aria-pressed={against} className="draw-try-choice" onClick={() => setAgainst(!against)} type="button">
              {say(ko, '서로 마주 보고 진행', 'Running towards each other')}
            </button>
          )}
        </div>
      }
      facts={facts}
      height={() => HEIGHT}
      label={say(ko, `파동. 진폭 ${figure(amplitude, 'm')}, 파장 ${figure(length, 'm')}, 주기 ${seconds(ko, period)}`, `Wave. Amplitude ${figure(amplitude, 'm')}, wavelength ${figure(length, 'm')}, period ${seconds(ko, period)}`)}
      legend={
        two && (
          <div className="draw-try-key">
            {[
              [BLUE, say(ko, '파동 1', 'Wave 1')],
              [GREEN, say(ko, '파동 2', 'Wave 2')],
              [ORANGE, say(ko, '더한 파동', 'Sum')]
            ].map(([color, name]) => (
              <span key={name}>
                <span className="chart-swatch" style={{ background: color }} /> {name}
              </span>
            ))}
          </div>
        )
      }
      onReset={(two !== wants || against !== Boolean(all.standing)) && (() => (setTwo(wants), setAgainst(Boolean(all.standing))))}
      params={two ? params : params.slice(0, 3)}
      raw={raw}
      run={run}
      said={
        two
          ? against && Math.abs(values.wavelength2! / length - 1) < 1e-9 && values.amplitude2 === amplitude
            ? say(ko, '같은 파동이 마주 보고 지나가면, 제자리에서 오르내리는 정상파가 돼요.', 'Two equal waves running into each other make a standing wave.')
            : say(ko, '두 파동이 만나면 매 순간 높이가 그대로 더해져요.', 'Where two waves meet, their heights simply add.')
          : say(ko, '점은 위아래로만 움직여요. 앞으로 나아가는 것은 모양이에요.', 'The dot only moves up and down; it is the shape that travels.')
      }
      sliders={sliders}
      table={() => ({
        head: [say(ko, '위치 (m)', 'Position (m)'), say(ko, '높이 (m)', 'Height (m)')],
        rows: Array.from({ length: 17 }, (_value, step) => [(length * step) / 8, first((length * step) / 8) + second((length * step) / 8)].map(entry => String(round(Math.abs(entry) < 1e-9 ? 0 : entry))))
      })}
      title={say(ko, two ? '파동의 중첩' : '파동', two ? 'Adding waves' : 'Wave')}
    >
      {picture}
    </Scene>
  )
}
