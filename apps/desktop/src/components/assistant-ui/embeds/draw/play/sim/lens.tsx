import { useMemo } from 'react'

import { text } from '../../fields'
import { say } from '../../frame'
import type { DrawProps } from '../../index'
import { INK, MUTED } from '../../plot'

import { image } from './physics'
import { type Field, gathered, readFields, roomFor } from './read'
import { Arrow, BLUE, figure, GREEN, kept, Mark, ORANGE, round, Scene, SURFACE, useFields } from './scene'

const FIELDS: Field[] = [
  { en: 'Focal length f', ko: '초점 거리 f', least: -1e5, max: 30, min: 1, most: 1e5, name: 'f', names: 'focal focallength focus 초점거리 초점', step: 0.5, unit: 'cm', value: 10 },
  { en: 'Object distance', ko: '물체까지 거리', least: 0.01, max: 60, min: 1, most: 1e6, name: 'distance', names: 'd do d0 u a object objectdistance 거리 물체거리', step: 0.5, unit: 'cm', value: 30 },
  { en: 'Object height', ko: '물체 크기', least: 0.01, max: 20, min: 0.5, most: 1e5, name: 'height', names: 'h ho objectheight size 크기 높이 물체크기', optional: true, step: 0.5, unit: 'cm', value: 5 }
]

const HOLLOW = /concave|diverging|오목|발산/i
const HEIGHT = 270
const AXIS = HEIGHT / 2 + 4

export default function Lens({ raw }: DrawProps) {
  const all = useMemo(() => gathered(raw), [raw])
  const said = [all.lens, all.kind, all.shape, all.form, all.lenstype, all.type].map(text).join(' ')
  // The title counts only where nothing else tells which lens it is.
  const hollow = HOLLOW.test(said) || (!/convex|converging|볼록|수렴/i.test(said) && HOLLOW.test(text(all.title)))
  const given = useMemo(() => {
    const [f] = readFields(raw, FIELDS.slice(0, 1), true)

    // "concave" with a plain focal length means a negative one; and a slider that crosses 0 would pass through no lens at all.
    const low = Math.abs(f!.value)
    const bounds = { max: -Math.min(1, low), min: -Math.max(30, low * 1.5), step: f!.step, value: -low }

    return hollow || (f!.value < 0 && f!.max > 0) ? { ...all, f: hollow && f!.value > 0 && f!.max !== 30 ? { ...bounds, max: -Math.max(f!.min, 0.1), min: -f!.max } : bounds, focal: undefined, params: undefined } : raw
  }, [all, hollow, raw])
  const { ko, params, sliders, values } = useFields(given, FIELDS)
  // A lens with f = 0 is none.
  const focal = Math.abs(values.f!) < 0.01 ? 0.01 : values.f!
  const { distance: d, height } = { distance: values.distance!, height: values.height }
  const { distance: behind, size } = image(focal, d)
  const real = behind !== null && behind > 0
  const kind =
    behind === null
      ? say(ko, '빛이 나란히 나가서 상이 맺히지 않아요', 'The rays leave side by side: no image')
      : `${real ? say(ko, '거꾸로 선 실상', 'Real, upside down') : say(ko, '똑바로 선 허상', 'Virtual, upright')} · ${Math.abs(Math.abs(size) - 1) < 1e-6 ? say(ko, '같은 크기', 'same size') : Math.abs(size) > 1 ? say(ko, '확대', 'enlarged') : say(ko, '축소', 'reduced')}`

  const picture = (width: number) => {
    const cx = width / 2
    const wanted = Math.max(d, Math.abs(focal) * 2)
    const far = roomFor(Math.max(wanted, Math.min(Math.abs(behind ?? 0), wanted * 2)) * 1.08)
    const x = (cm: number) => cx + (cm / far) * (cx - 6)
    // Heights have their own scale; straight rays stay straight.
    const seen = behind !== null && Math.abs(behind) <= far
    const tall = seen ? Math.min(56, 100 / Math.abs(size)) : 56
    const tip = [x(-d), AXIS - tall] as const
    const picked = behind === null ? null : ([x(behind), AXIS - tall * size] as const)
    const edge = width + 4

    /** Where the straight line through these two points is at the right edge. */
    const onward = (from: readonly [number, number], to: readonly [number, number], at: number) => to[1] + ((to[1] - from[1]) / (to[0] - from[0] || 1e-9)) * (at - to[0])

    // Through the lens: parallel to the axis then through F, straight through the middle, and towards F then parallel.
    const slope = tall / (x(focal) - cx)
    const hits = [AXIS - tall, AXIS, ...(Math.abs(d - focal) > Math.abs(focal) * 0.04 && Math.abs((tall * focal) / (d - focal)) < HEIGHT ? [AXIS + (tall * focal) / (d - focal)] : [])]
    const colors = [ORANGE, BLUE, GREEN]
    const rays = hits.map((hit, index) => {
      const lens = [cx, hit] as const
      const rise = index === 0 ? slope : index === 1 ? tall / (cx - tip[0]) : 0

      return { color: colors[index]!, end: [edge, hit + rise * (edge - cx)] as const, lens }
    })
    const half = 84
    const bulge = focal > 0 ? 13 : -7
    const waist = focal > 0 ? 0 : 11
    const marks = [
      [-2 * Math.abs(focal), '2F'],
      [-Math.abs(focal), 'F'],
      [Math.abs(focal), 'F'],
      [2 * Math.abs(focal), '2F']
    ] as const
    const words = [say(ko, '물체', 'Object'), real ? say(ko, '실상', 'Real image') : say(ko, '허상', 'Virtual image')]
    const apart = Math.abs((picked?.[0] ?? -999) - tip[0]) > 56

    return (
      <>
        <line stroke={MUTED} x1={0} x2={width} y1={AXIS} y2={AXIS} />
        <path
          d={`M${cx - waist} ${AXIS - half}Q${cx - waist - bulge * 2} ${AXIS} ${cx - waist} ${AXIS + half}H${cx + waist}Q${cx + waist + bulge * 2} ${AXIS} ${cx + waist} ${AXIS - half}Z`}
          fill="var(--chart-2)"
          fillOpacity={0.12}
          stroke={MUTED}
        />
        {rays.map((ray, index) => (
          <g fill="none" key={index} stroke={ray.color} strokeWidth={1.75}>
            <path d={`M${tip[0]} ${tip[1]}L${ray.lens[0]} ${ray.lens[1]}L${ray.end[0]} ${ray.end[1]}`} />
            {picked && !real && <path d={`M${ray.lens[0]} ${ray.lens[1]}L${x(-far)} ${onward(ray.end, ray.lens, x(-far))}`} strokeDasharray="3 5" strokeOpacity={0.8} />}
          </g>
        ))}
        {marks.map(([cm, name]) => (
          <g key={cm}>
            <circle cx={x(cm)} cy={AXIS} fill={INK} r={3} stroke={SURFACE} strokeWidth={1.5} />
            <Mark x={kept(x(cm), name, width)} y={AXIS + 17}>
              {name}
            </Mark>
          </g>
        ))}
        <Arrow color={INK} from={[tip[0], AXIS]} to={tip} wide={3} />
        <Mark ink x={kept(tip[0], words[0]!, width)} y={!real && seen && !apart ? AXIS + 32 : tip[1] - 8}>
          {words[0]}
        </Mark>
        {picked && seen && (
          <>
            <Arrow color={INK} dashed={!real} from={[picked[0], AXIS]} to={picked} wide={3} />
            <Mark ink x={kept(picked[0], words[1]!, width)} y={picked[1] + (size < 0 ? 16 : -8)}>
              {words[1]}
            </Mark>
          </>
        )}
        {behind !== null && !seen && (
          <Mark anchor={real ? 'end' : 'start'} ink x={real ? width - 4 : 4} y={HEIGHT - 8}>
            {real ? `${figure(behind, 'cm')} →` : `← ${figure(-behind, 'cm')}`}
          </Mark>
        )}
      </>
    )
  }

  return (
    <Scene
      facts={[
        [say(ko, '상까지 거리', 'Image distance'), behind === null ? '∞' : `${figure(Math.abs(behind), 'cm')}${real ? say(ko, ' (렌즈 뒤)', ' (behind the lens)') : say(ko, ' (물체 쪽)', ' (on the object’s side)')}`],
        behind !== null && [say(ko, '배율', 'Magnification'), say(ko, `${figure(Math.abs(size))}배`, `${figure(Math.abs(size))}×`)],
        behind !== null && height !== undefined && [say(ko, '상의 크기', 'Image height'), figure(Math.abs(size) * height, 'cm')]
      ]}
      height={() => HEIGHT}
      label={`${focal > 0 ? say(ko, '볼록 렌즈', 'Convex lens') : say(ko, '오목 렌즈', 'Concave lens')}. ${kind}`}
      params={params}
      raw={raw}
      said={`${kind}. 1/f = 1/d + 1/d′`}
      sliders={sliders}
      table={() => ({
        head: [say(ko, '물체까지 (cm)', 'Object (cm)'), say(ko, '상까지 (cm)', 'Image (cm)'), say(ko, '배율', 'Size')],
        rows: [0.5, 1, 1.5, 2, 2.5, 3, 4, 5].map(times => {
          const row = image(focal, Math.abs(focal) * times)

          return [String(round(Math.abs(focal) * times)), row.distance === null ? '∞' : String(round(row.distance)), row.distance === null ? '∞' : String(round(row.size))]
        })
      })}
      title={focal > 0 ? say(ko, '볼록 렌즈', 'Convex lens') : say(ko, '오목 렌즈', 'Concave lens')}
    >
      {picture}
    </Scene>
  )
}
