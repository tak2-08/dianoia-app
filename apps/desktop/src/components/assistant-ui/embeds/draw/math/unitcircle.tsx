import '../play/play.css'

import { type PointerEvent, useMemo, useRef, useState } from 'react'

import { pick, show, text } from '../fields'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { arc, Arrow, kept, Mark, pathOf, SURFACE } from '../play/sim/scene'
import { GRID, INK, MUTED } from '../plot'

import { exactCos, exactSin, exactTan, inPi, readAngle } from './unitcircle-read'

const WIDE = 560
const RADIUS = 92
const HEIGHT = 270
const SIN = 'var(--chart-1)'
const COS = 'var(--chart-2)'
const TAN = 'var(--chart-3)'
/** How far from the middle the tangent may reach before it leaves the picture. */
const REACH = 1.32

const sine = (degrees: number) => Math.sin((degrees * Math.PI) / 180)
const cosine = (degrees: number) => Math.cos((degrees * Math.PI) / 180)
const rounded = (value: number) => show(Number(value.toFixed(3)) || 0).replace('-', '−')
const equals = (exact: string, value: number) => (!exact ? `≈ ${rounded(value)}` : exact === rounded(value) || /^−?\d$/.test(exact) ? `= ${exact}` : exact.includes('√') ? `= ${exact} ≈ ${rounded(value)}` : `= ${exact} = ${rounded(value)}`)

/** A point on the unit circle, its sine, cosine and tangent as lengths, and the wave its height draws. */
export default function UnitCircle({ raw }: DrawProps) {
  const ko = useKo()
  const params = useMemo(() => [{ ...readAngle(raw), label: say(ko, '각도', 'Angle') }], [ko, raw])
  const { onReset, set, values } = useSliders(params)
  const [shown, setShown] = useState<Readonly<Record<string, boolean>>>({ cos: true, sin: true, tan: true })
  const dragging = useRef(false)
  const param = params[0]!
  const angle = values.angle ?? param.value
  const [cos, sin] = [cosine(angle), sine(angle)]
  const within = ((angle % 360) + 360) % 360
  const upright = exactTan(angle) === '∅' || Math.abs(cos) < 1e-9
  const tan = sin / cos
  const pi = inPi(angle)
  const quarter = within % 90 === 0 ? null : Math.floor(within / 90) + 1

  const turnTo = (event: PointerEvent<SVGElement>, cx: number, cy: number) => {
    const svg = event.currentTarget.ownerSVGElement ?? (event.currentTarget as unknown as SVGSVGElement)
    const box = svg.getBoundingClientRect()
    const scale = box.width / (svg.viewBox?.baseVal?.width || box.width) || 1
    const [dx, dy] = [(event.clientX - box.left) / scale - cx, cy - (event.clientY - box.top) / scale]
    const free = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360
    // The angles everybody knows hold on to the pointer.
    const near = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330, 360].find(entry => Math.abs(entry - free) < 2.5)
    const settled = near ?? Math.round(free)
    // The same place in the turn the point is in now.
    const turns = Math.round((angle - settled) / 360) * 360
    set('angle', Math.min(param.max, Math.max(param.min, settled + turns)))
  }

  const picture = (width: number) => {
    const wide = width >= WIDE
    const cx = wide ? RADIUS + 40 : width / 2 - 8
    const cy = HEIGHT / 2
    const [px, py] = [cx + RADIUS * cos, cy - RADIUS * sin]
    const edge = cx + RADIUS
    const clipped = !upright && Math.abs(tan) > REACH
    const tanTop = cy - RADIUS * Math.max(-REACH, Math.min(REACH, tan))
    // The line through the middle and the point, on to the tangent line; behind the middle when the point is on the left.
    const onward = clipped ? [cx + (RADIUS * REACH) / tan, tanTop] : [edge, tanTop]
    const wave = wide ? { left: edge + 78, mid: cy, right: width - 10, up: RADIUS } : { left: 30, mid: HEIGHT + 74, right: width - 10, up: 52 }
    const from = Math.min(Math.floor(angle / 360) * 360, param.max - 360)
    const across = (degrees: number) => wave.left + ((degrees - from) / 360) * (wave.right - wave.left)
    const curve = (of: (degrees: number) => number) => pathOf(Array.from({ length: 121 }, (_value, step) => [across(from + step * 3), wave.mid - wave.up * of(from + step * 3)] as const))
    const half = within / 2
    const words = show(angle, '°')
    const label = [cx + 46 * cosine(half), cy - 46 * sine(half) + 4] as const

    return (
      <div className="chart-plot">
        <svg
          aria-label={say(ko, `단위원 위 ${words}. sin ${rounded(sin)}, cos ${rounded(cos)}`, `${words} on the unit circle. sin ${rounded(sin)}, cos ${rounded(cos)}`)}
          height={wide ? HEIGHT : HEIGHT + 150}
          role="img"
          viewBox={`0 0 ${width} ${wide ? HEIGHT : HEIGHT + 150}`}
          width={width}
        >
          <path d={`M${cx - RADIUS - 22} ${cy}H${cx + RADIUS + 26}M${cx} ${cy - RADIUS - 22}V${cy + RADIUS + 22}`} stroke={GRID} strokeWidth={1.5} />
          <circle cx={cx} cy={cy} fill="none" r={RADIUS} stroke={MUTED} strokeWidth={1.5} />
          {[
            [1, 0, '1', 6, -6],
            [-1, 0, '−1', -9, -6],
            [0, 1, '1', 8, -5],
            [0, -1, '−1', 11, 14]
          ].map(([x, y, name, dx, dy]) => (
            <Mark key={`${x}${y}`} x={cx + RADIUS * Number(x) + Number(dx)} y={cy - RADIUS * Number(y) + Number(dy)}>
              {name}
            </Mark>
          ))}
          {within > 0 && <path d={arc(cx, cy, 26, 0, within)} fill="none" stroke={MUTED} strokeWidth={1.5} />}
          {shown.tan && (
            <>
              <line stroke={MUTED} strokeDasharray="3 4" x1={edge} x2={edge} y1={cy - RADIUS * REACH} y2={cy + RADIUS * REACH} />
              {!upright && Math.abs(tan) > 1e-9 && (
                <>
                  <line stroke={MUTED} strokeDasharray="3 4" x1={cx} x2={onward[0]} y1={cy} y2={onward[1]} />
                  {clipped ? <Arrow color={TAN} from={[edge, cy]} to={[edge, tanTop]} wide={4} /> : <line stroke={TAN} strokeLinecap="round" strokeWidth={4} x1={edge} x2={edge} y1={cy} y2={tanTop} />}
                </>
              )}
            </>
          )}
          <line stroke={INK} strokeWidth={2} x1={cx} x2={px} y1={cy} y2={py} />
          {shown.cos && Math.abs(cos) > 1e-9 && <line stroke={COS} strokeLinecap="round" strokeWidth={4} x1={cx} x2={px} y1={cy} y2={cy} />}
          {shown.sin && Math.abs(sin) > 1e-9 && <line stroke={SIN} strokeLinecap="round" strokeWidth={4} x1={px} x2={px} y1={cy} y2={py} />}
          {within > 0 && (
            <Mark ink weight={600} x={label[0]} y={label[1]}>
              {words}
            </Mark>
          )}
          {/* The unrolled wave: as high as the point, as far along as the angle. */}
          <path d={`M${wave.left} ${wave.mid - wave.up}H${wave.right}M${wave.left} ${wave.mid + wave.up}H${wave.right}`} stroke={GRID} />
          <path d={`M${wave.left} ${wave.mid}H${wave.right}`} stroke={MUTED} />
          <Mark anchor="end" x={wave.left - 6} y={wave.mid - wave.up + 4}>
            1
          </Mark>
          <Mark anchor="end" x={wave.left - 6} y={wave.mid + wave.up + 4}>
            −1
          </Mark>
          {[0, 90, 180, 270, 360].map(step => {
            const name = show(from + step, '°')

            return (
              <Mark key={step} x={kept(across(from + step), name, width)} y={wave.mid + wave.up + 18}>
                {name}
              </Mark>
            )
          })}
          {shown.cos && <path d={curve(cosine)} fill="none" stroke={COS} strokeWidth={1.75} />}
          {shown.sin && <path d={curve(sine)} fill="none" stroke={SIN} strokeWidth={2} />}
          {shown.cos && <circle cx={across(angle)} cy={wave.mid - wave.up * cos} fill={COS} r={4} stroke={SURFACE} strokeWidth={2} />}
          {shown.sin && (
            <>
              {wide && <line stroke={SIN} strokeDasharray="2 5" strokeLinecap="round" strokeWidth={1.5} x1={px} x2={across(angle)} y1={py} y2={py} />}
              <line stroke={SIN} strokeWidth={3} x1={across(angle)} x2={across(angle)} y1={wave.mid} y2={wave.mid - wave.up * sin} />
              <circle cx={across(angle)} cy={wave.mid - wave.up * sin} fill={SIN} r={5} stroke={SURFACE} strokeWidth={2} />
            </>
          )}
          <circle cx={px} cy={py} fill={INK} r={7} stroke={SURFACE} strokeWidth={2} />
          <circle
            className="draw-try-grab"
            cx={cx}
            cy={cy}
            fill="transparent"
            onPointerCancel={() => (dragging.current = false)}
            onPointerDown={event => {
              dragging.current = true
              event.currentTarget.setPointerCapture?.(event.pointerId)
              turnTo(event, cx, cy)
            }}
            onPointerMove={event => dragging.current && turnTo(event, cx, cy)}
            onPointerUp={() => (dragging.current = false)}
            r={RADIUS + 18}
          />
        </svg>
      </div>
    )
  }

  return (
    <DrawFrame
      controls={<Sliders onChange={set} params={params} values={values} />}
      legend={
        <div className="chart-legend">
          {(
            [
              ['sin', SIN, say(ko, 'sin (높이)', 'sin (height)')],
              ['cos', COS, say(ko, 'cos (가로)', 'cos (across)')],
              ['tan', TAN, say(ko, 'tan (접선)', 'tan (tangent)')]
            ] as const
          ).map(([name, color, label]) => (
            <button aria-pressed={shown[name]} className={shown[name] ? undefined : 'chart-off'} key={name} onClick={() => setShown({ ...shown, [name]: !shown[name] })} type="button">
              <span className="chart-swatch" style={{ background: color }} />
              {label}
            </button>
          ))}
        </div>
      }
      note={text(pick(raw, 'note', 'text'))}
      onReset={onReset}
      summary={
        <>
          <span>
            <b>{show(angle, '°')}</b> {pi ? `= ${pi}` : `≈ ${rounded((angle * Math.PI) / 180)}`} {say(ko, '라디안', 'rad')}
            {(angle > 360 || angle < 0) && say(ko, ` · ${show(within, '°')}와 같은 자리`, ` · same place as ${show(within, '°')}`)}
            {quarter && say(ko, ` · 제${quarter}사분면`, ` · quadrant ${quarter}`)}
          </span>
          <span>
            sin <b>{equals(exactSin(angle), sin)}</b>
          </span>
          <span>
            cos <b>{equals(exactCos(angle), cos)}</b>
          </span>
          <span>
            tan <b>{upright ? say(ko, '없음 (정의되지 않아요)', 'undefined') : equals(exactTan(angle), tan)}</b>
          </span>
        </>
      }
      table={() => ({
        head: [say(ko, '각도', 'Angle'), say(ko, '라디안', 'Radians'), 'sin', 'cos', 'tan'],
        rows: [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330, 360].map(entry => [`${entry}°`, inPi(entry), exactSin(entry), exactCos(entry), exactTan(entry) === '∅' ? '–' : exactTan(entry)])
      })}
      title={text(raw.title) || say(ko, '단위원과 삼각비', 'The unit circle')}
    >
      {picture}
    </DrawFrame>
  )
}
