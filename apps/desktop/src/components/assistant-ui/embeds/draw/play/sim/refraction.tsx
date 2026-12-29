import { useMemo } from 'react'

import { say } from '../../frame'
import type { DrawProps } from '../../index'
import { GRID, MUTED } from '../../plot'

import { bend } from './physics'
import { type Field, gathered } from './read'
import { arc, Arrow, BLUE, figure, kept, Mark, ORANGE, Scene, SOFT, useFields, useRun } from './scene'

const FIELDS: Field[] = [
  { en: 'Angle of incidence', ko: '입사각', least: 0, max: 89, min: 0, most: 89.9, name: 'angle', names: 'theta θ theta1 angle1 incidence incident incidentangle 입사각 각도', step: 1, unit: '°', value: 40 },
  { en: 'Index above n₁', ko: '위쪽 굴절률 n₁', least: 1, max: 2.5, min: 1, most: 5, name: 'n1', names: 'from medium1 index1 굴절률1', step: 0.01, unit: '', value: 1 },
  { en: 'Index below n₂', ko: '아래쪽 굴절률 n₂', least: 1, max: 2.5, min: 1, most: 5, name: 'n2', names: 'to medium2 index2 n 굴절률2 굴절률', step: 0.01, unit: '', value: 1.5 }
]

const MEDIA: [number, string, string, RegExp][] = [
  [1, '공기', 'Air', /^(?:air|공기|vacuum|진공)$/i],
  [1.31, '얼음', 'Ice', /^(?:ice|얼음)$/i],
  [1.33, '물', 'Water', /^(?:water|물)$/i],
  [1.36, '에탄올', 'Ethanol', /^(?:ethanol|alcohol|에탄올|알코올)$/i],
  [1.47, '식용유', 'Oil', /^(?:oil|기름|식용유)$/i],
  [1.5, '유리', 'Glass', /^(?:glass|유리)$/i],
  [2.42, '다이아몬드', 'Diamond', /^(?:diamond|다이아몬드)$/i]
]

const named = (index: number, ko: boolean) => {
  const found = MEDIA.find(([n]) => Math.abs(n - index) < 0.006)

  return found ? `${ko ? found[1] : found[2]} · ` : ''
}

const HEIGHT = 300
const MIDDLE = HEIGHT / 2
const RAY = 128
/** How far apart the wave fronts are drawn where n is 1. */
const APART = 26
const SECONDS = 2

export default function Refraction({ raw }: DrawProps) {
  // "water" stands for its index.
  const known = useMemo(() => {
    const all = gathered(raw)
    const found = Object.fromEntries(
      FIELDS.slice(1).flatMap(({ name, names }) => {
        const word = [name, ...names.split(' ')].map(key => all[key]).find(entry => typeof entry === 'string' && MEDIA.some(medium => medium[3].test(entry.trim())))
        const medium = typeof word === 'string' && MEDIA.find(entry => entry[3].test(word.trim()))

        return medium ? [[name, medium[0]]] : []
      })
    )

    return { ...all, params: undefined, values: undefined, data: undefined, ...found }
  }, [raw])
  const { ko, params, sliders, values } = useFields(known, FIELDS)
  const [angle, n1, n2] = [values.angle!, values.n1!, values.n2!]
  const { critical, out, reflected } = bend(angle, n1, n2)
  const run = useRun(SECONDS, true)

  const picture = (width: number) => {
    const cx = width / 2
    // Each ray by its angle from the upright, clockwise from straight up.
    const end = (degrees: number, reach = RAY) => [cx + reach * Math.sin((degrees * Math.PI) / 180), MIDDLE - reach * Math.cos((degrees * Math.PI) / 180)] as const
    const inner = [cx, MIDDLE] as const
    const come = end(-angle)
    const back = end(angle)
    const gone = out === null ? null : end(180 - out)

    /** Short strokes across a ray, one wavelength apart: closer together where light is slower. */
    const fronts = (degrees: number, index: number, inward: boolean, color: string, share: number) => {
      const apart = APART / index
      const moved = ((run.time / SECONDS) * 4 * apart) % apart
      const [ux, uy] = [Math.sin((degrees * Math.PI) / 180), -Math.cos((degrees * Math.PI) / 180)]
      const wide = 9

      return Array.from({ length: Math.floor((RAY - 14) / apart) }, (_value, step) => {
        const reach = inward ? (step + 1) * apart - moved : step * apart + moved

        return reach < 12 ? null : (
          <line
            key={step}
            stroke={color}
            strokeOpacity={share}
            strokeWidth={1.5}
            x1={cx + ux * reach - uy * wide}
            x2={cx + ux * reach + uy * wide}
            y1={MIDDLE + uy * reach + ux * wide}
            y2={MIDDLE + uy * reach - ux * wide}
          />
        )
      })
    }

    const label = (degrees: number, words: string, reach = 52) => {
      const [x, y] = end(degrees, reach)

      return (
        <Mark ink x={kept(x, words, width)} y={y + 4}>
          {words}
        </Mark>
      )
    }
    // A narrow angle leaves no room inside itself: its label sits beside the ray instead.
    const beside = (degrees: number, small: number) => (small < 32 ? (degrees < 0 || degrees > 180 ? -1 : 1) * 17 : 0)
    const strong = 0.25 + 0.75 * reflected

    return (
      <>
        <rect fill={n1 > n2 ? SOFT : 'none'} height={MIDDLE} width={width} x={0} y={0} />
        <rect fill={n2 > n1 ? SOFT : 'none'} height={MIDDLE} width={width} x={0} y={MIDDLE} />
        <line stroke={MUTED} strokeWidth={1.5} x1={0} x2={width} y1={MIDDLE} y2={MIDDLE} />
        <line stroke={MUTED} strokeDasharray="4 4" x1={cx} x2={cx} y1={12} y2={HEIGHT - 12} />
        <text fill={MUTED} fontSize={11} x={10} y={20}>
          {`${named(n1, ko)}n₁ = ${figure(n1)}`}
        </text>
        <text fill={MUTED} fontSize={11} x={10} y={HEIGHT - 12}>
          {`${named(n2, ko)}n₂ = ${figure(n2)}`}
        </text>
        {angle > 0 && <path d={arc(cx, MIDDLE, 34, 90, 90 + angle)} fill="none" stroke={MUTED} />}
        {angle > 0 && <path d={arc(cx, MIDDLE, 34, 90, 90 - angle)} fill="none" stroke={GRID} strokeWidth={1.5} />}
        {out !== null && out > 0 && <path d={arc(cx, MIDDLE, 34, 270, 270 + out)} fill="none" stroke={MUTED} />}
        {fronts(-angle, n1, true, ORANGE, 0.55)}
        {gone && fronts(180 - (out ?? 0), n2, false, ORANGE, 0.55)}
        <g opacity={strong}>
          <Arrow color={BLUE} from={inner} to={back} />
        </g>
        <Arrow color={ORANGE} from={come} to={inner} wide={2.5} />
        {gone && <Arrow color={ORANGE} from={inner} to={gone} wide={2.5} />}
        {angle > 0 && label(-angle / 2 + beside(-1, angle) - (angle < 32 ? angle / 2 : 0), figure(angle, '°'), angle < 32 ? 62 : 52)}
        {out !== null && out > 0 && label(180 - out / 2 - (out < 32 ? out / 2 + 17 : 0), figure(Number(out.toFixed(1)), '°'), out < 32 ? 62 : 54)}
      </>
    )
  }

  return (
    <Scene
      clock={() => (ko ? '빛의 물결' : 'Light waves')}
      facts={[
        [say(ko, '굴절각', 'Angle of refraction'), out === null ? say(ko, '없음 (전반사)', 'none (total reflection)') : figure(Number(out.toFixed(1)), '°')],
        critical !== null && [say(ko, '임계각', 'Critical angle'), figure(Number(critical.toFixed(1)), '°')],
        [say(ko, '반사되는 빛', 'Light reflected'), figure(Number((reflected * 100).toFixed(1)), '%')]
      ]}
      height={() => HEIGHT}
      label={
        out === null
          ? say(ko, `입사각 ${figure(angle, '°')}: 모두 반사돼요`, `Incidence ${figure(angle, '°')}: total reflection`)
          : say(ko, `입사각 ${figure(angle, '°')}, 굴절각 ${figure(Number(out.toFixed(1)), '°')}`, `Incidence ${figure(angle, '°')}, refraction ${figure(Number(out.toFixed(1)), '°')}`)
      }
      legend={
        <div className="draw-try-key">
          <span>
            <span className="chart-swatch" style={{ background: ORANGE }} /> {say(ko, '들어온 빛과 굴절된 빛', 'Incoming and refracted light')}
          </span>
          <span>
            <span className="chart-swatch" style={{ background: BLUE }} /> {say(ko, '반사된 빛', 'Reflected light')}
          </span>
        </div>
      }
      params={params}
      raw={raw}
      run={run}
      said={
        out === null
          ? say(ko, '임계각보다 크게 들어와서 빛이 하나도 빠져나가지 못해요.', 'The angle is past the critical one, so no light gets out.')
          : n1 === n2
            ? say(ko, '두 물질의 굴절률이 같으면 빛은 꺾이지 않아요.', 'With equal indices the light goes straight on.')
            : say(ko, `n₁ sin θ₁ = n₂ sin θ₂. 굴절률이 큰 ${n2 > n1 ? '아래쪽' : '위쪽'}에서 빛이 더 느려 물결 간격이 좁아요.`, `n₁ sin θ₁ = n₂ sin θ₂. Light is slower ${n2 > n1 ? 'below' : 'above'}, where the index is larger, so its waves are closer together.`)
      }
      sliders={sliders}
      table={() => ({
        head: [say(ko, '입사각 (°)', 'Incidence (°)'), say(ko, '굴절각 (°)', 'Refraction (°)'), say(ko, '반사 (%)', 'Reflected (%)')],
        rows: [0, 10, 20, 30, 40, 50, 60, 70, 80].map(entry => {
          const row = bend(entry, n1, n2)

          return [String(entry), row.out === null ? '–' : row.out.toFixed(1), (row.reflected * 100).toFixed(1)]
        })
      })}
      title={say(ko, '빛의 굴절', 'Refraction of light')}
    >
      {picture}
    </Scene>
  )
}
