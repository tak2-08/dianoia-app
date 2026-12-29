import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { DrawFrame, PlayButton, say, Sliders, useClock, useFrameCopy, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'
import { INK, MUTED, seriesColor } from '../plot'

import { about, equals, type Pt, show, size, sub } from './geo-maths'
import { Arrow, Dot, Fact, Paper, paperMarks, Words } from './geo-parts'
import { acrossPage, aroundPoint, labelSize, makePlacer, makeView } from './geo-place'
import { apply, between, determinant, eigen, type Eigen, type Matrix, readTransform, type TransformPlan, turnOf } from './geo-transform'

const SECONDS = 1.8
const MOST_LINES = 60
const SQUARE: Pt[] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
]

/** Slow at both ends. */
const eased = (part: number) => part * part * (3 - 2 * part)

/** What a 2 by 2 matrix does to the plane: the grid, the unit square and the directions it keeps. */
export default function Transform({ raw }: DrawProps) {
  const ko = useKo()
  const copy = useFrameCopy()
  const id = useId()
  const plan = useMemo(() => readTransform(raw, ko), [ko, raw])
  const sliders = useSliders(plan.params)
  const [part, setPart] = useState(1)
  const [playing, setPlaying] = useState(false)
  const from = useRef(0)
  const whole = plan.build(sliders.values)
  const now = between(whole, eased(part))
  const own = eigen(whole)

  const player = useClock(playing, seconds => setPart(Math.min(1, from.current + seconds / SECONDS)))

  useEffect(() => {
    if (part >= 1) {
      setPlaying(false)
    }
  }, [part])

  const toggle = () => {
    // For readers who want no motion: from one end to the other at once.
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setPart(part >= 1 ? 0 : 1)

      return
    }

    if (!playing) {
      from.current = part >= 1 ? 0 : part
      setPart(from.current)
    }

    setPlaying(!playing)
  }

  const facts = factsOf(whole, own, plan, ko)
  const label = plan.title || `${say(ko, '행렬', 'Matrix')} (${whole.map(entry => show(entry)).join(', ')})`

  return (
    <DrawFrame
      controls={
        <>
          <div className="draw-player" ref={player}>
            <PlayButton label={`${playing ? copy.pause : copy.play}: ${say(ko, '변환', 'transform')}`} onClick={toggle} playing={playing} />
            <label className="draw-geo-hint" htmlFor={id}>
              {say(ko, '변환 전', 'Before')}
            </label>
            <input
              id={id}
              max={1}
              min={0}
              onChange={event => {
                setPlaying(false)
                setPart(Number(event.target.value))
              }}
              step={0.01}
              type="range"
              value={part}
            />
            <span className="draw-geo-hint">{say(ko, '변환 후', 'After')}</span>
          </div>
          <div className={plan.params.length === 4 ? 'draw-geo-pairs' : undefined}>
            <Sliders onChange={sliders.set} params={plan.params} values={sliders.values} />
          </div>
        </>
      }
      legend={
        <div className="draw-geo-key">
          <span>
            <i className="draw-geo-dashed" />
            {say(ko, plan.shape ? '처음 도형' : '단위 정사각형', plan.shape ? 'First figure' : 'Unit square')}
          </span>
          <span>
            <i style={{ background: seriesColor(0) }} />
            {say(ko, '변환된 모양', 'Transformed')}
          </span>
          {own.directions.length > 0 && (
            <span>
              <i style={{ background: seriesColor(3) }} />
              {say(ko, '방향이 그대로인 직선 (고유벡터)', 'Kept directions (eigenvectors)')}
            </span>
          )}
        </div>
      }
      note={plan.note}
      onReset={
        (sliders.onReset || part < 1) &&
        (() => {
          setPlaying(false)
          setPart(1)

          if (sliders.onReset) {
            sliders.onReset()
          }
        })
      }
      summary={
        <>
          <span aria-label={label} className="draw-geo-matrix" role="img">
            {whole.map((entry, index) => (
              <span key={index}>{show(Number(entry.toFixed(3)))}</span>
            ))}
          </span>
          {facts.map(([name, value]) => (
            <Fact key={name} name={name}>
              {value}
            </Fact>
          ))}
        </>
      }
      table={() => ({
        head: [say(ko, '항목', 'Item'), say(ko, '값', 'Value')],
        rows: [...(['a', 'b', 'c', 'd'] as const).map((name, index) => [name, about(whole[index]!)]), ...facts]
      })}
      title={plan.title}
    >
      {width => <Plane label={label} now={now} own={own} plan={plan} whole={whole} width={width} />}
    </DrawFrame>
  )
}

const pair = ([x, y]: Pt) => `(${show(x)}, ${show(y)})`

/** The direction in small whole numbers where there are some: (1, 2) rather than (0.447, 0.894). */
function direction([x, y]: Pt): string {
  const least = Math.min(...[x, y].map(Math.abs).filter(value => value > 1e-9))

  for (let times = 1; times <= 6; times += 1) {
    const [a, b] = [(x / least) * times, (y / least) * times]

    if (Math.abs(a - Math.round(a)) + Math.abs(b - Math.round(b)) < 1e-6) {
      return `(${Math.round(a)}, ${Math.round(b)})`.replace(/-/g, '−')
    }
  }

  return pair([x, y])
}

function factsOf(whole: Matrix, own: Eigen, { vector }: TransformPlan, ko: boolean): [string, string][] {
  const det = determinant(whole)
  const area = Math.abs(det) < 1e-12 ? say(ko, '넓이가 사라짐', 'area vanishes') : `${say(ko, '넓이 ', 'area × ')}${about(Math.abs(det))}${say(ko, '배', '')}${det < 0 ? say(ko, ', 뒤집힘', ', flipped over') : ''}`
  const [one, two] = own.values
  const turn = turnOf(whole)
  const values = own.imaginary > 0 ? `${one === 0 ? '' : `${show(one)} `}± ${own.imaginary === 1 ? '' : show(own.imaginary)}i` : Math.abs(one - two) < 1e-9 ? `${about(one)} (${say(ko, '중근', 'double')})` : `${about(one)}, ${about(two)}`

  return [
    ...(turn === null ? [] : [[say(ko, '회전', 'Turn'), about(turn, '°')] as [string, string]]),
    [say(ko, '행렬식', 'Determinant'), `${equals(det).replace(/^= /, '')} (${area})`],
    [say(ko, '고윳값', 'Eigenvalues'), values],
    ...(own.directions.length > 0 ? [[say(ko, '고유벡터', 'Eigenvectors'), own.directions.map(direction).join(', ')] as [string, string]] : []),
    ...(vector ? [[say(ko, '점의 이동', 'The point goes'), `${pair(vector)} → ${pair(apply(whole, vector))}`] as [string, string]] : [])
  ]
}

function Plane({ label, now, own, plan, whole, width }: { label: string; now: Matrix; own: Eigen; plan: TransformPlan; whole: Matrix; width: number }) {
  const ko = useKo()
  const cut = useId()
  const figure = plan.shape ?? SQUARE

  const view = useMemo(() => {
    const first = plan.build(Object.fromEntries(plan.params.map(param => [param.name, param.value])))
    const dots = [...figure, ...(plan.vector ? [plan.vector] : []), [1, 0] as Pt, [0, 1] as Pt]
    const all = [...dots, ...dots.map(dot => apply(first, dot)), ...dots.map(dot => apply(whole, dot))]
    // The origin stays in the middle: that is the one point no matrix moves. Whole steps, so it does not breathe.
    const half = Math.max(2.2, Math.ceil(Math.max(...all.map(dot => Math.abs(dot[1]))) * 2.4) / 2)
    const wide = Math.max(...all.map(dot => Math.abs(dot[0])), 1) * 1.15
    const height = width < 480 ? 280 : 340

    return makeView(width, { high: [wide, half], low: [-wide, -half], maxHeight: height, minHeight: height, padX: 24, padY: 0 })
  }, [figure, plan, whole, width])

  const { height, invert, scale, to } = view
  const corner = invert([0, 0])
  // Enough lines to fill the page even when the matrix squeezes them together.
  const need = Math.ceil(Math.hypot(...corner) * 1.05)
  const every = Math.max(1, Math.ceil(26 / scale))
  const reach = Math.min(MOST_LINES * every, Math.ceil((need * 3) / every) * every)
  const steps = Array.from({ length: Math.floor(reach / every) * 2 + 1 }, (_value, index) => index * every - Math.floor(reach / every) * every)
  const [i, j] = [apply(now, [1, 0]), apply(now, [0, 1])]
  const flat = Math.abs(determinant(now)) < 1e-9
  const lineOf = (from: Pt, way: Pt) => acrossPage(to(from), to([from[0] + way[0], from[1] + way[1]]), width, height)
  const grid = [...steps.map(step => lineOf(apply(now, [step, 0]), j)), ...steps.map(step => lineOf(apply(now, [0, step]), i))].filter(line => line !== null)
  const kept = own.directions.map(way => lineOf([0, 0], way)).filter(line => line !== null)
  const zero = to([0, 0])
  const path = (points: readonly Pt[]) => `M${points.map(point => to(point).map(value => value.toFixed(2)).join(' ')).join('L')}Z`
  const after = figure.map(point => apply(now, point))
  const target = plan.vector && apply(now, plan.vector)
  const placer = makePlacer(width, height, [...kept, { from: zero, to: to(i) }, { from: zero, to: to(j) }, ...after.map((point, index) => ({ from: to(point), to: to(after[(index + 1) % after.length]!) }))])
  paperMarks(view, 1).forEach(placer.keep)
  placer.block(zero, 4)

  const names = ([
    [i, 'i', seriesColor(1)],
    [j, 'j', seriesColor(2)],
    ...(target ? [[target, plan.vector ? 'P' : '', INK]] : [])
  ] as [Pt, string, string][]).map(([at, name]) => {
    const words = `${name} ${pair(at)}`
    const box = labelSize(words, 12)
    const end = to(at)

    return { placed: placer.place(box, aroundPoint(end, size(sub(end, zero)) > 1 ? sub(end, zero) : [0.7, -0.7], box, 8)), words }
  })

  return (
    <div className="draw-geo-plot">
      <svg aria-label={`${label}. ${say(ko, '격자가 어떻게 바뀌는지', 'How the grid changes')}`} height={height} role="img" style={{ overflow: 'hidden' }} viewBox={`0 0 ${width} ${height}`} width={width}>
        <defs>
          <clipPath id={cut}>
            <rect height={height} width={width} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${cut})`}>
          <Paper least={1} view={view} />
          {grid.map((line, index) => (
            <line key={index} stroke={seriesColor(0)} strokeOpacity={0.32} x1={line.from[0]} x2={line.to[0]} y1={line.from[1]} y2={line.to[1]} />
          ))}
          {kept.map((line, index) => (
            <line key={index} stroke={seriesColor(3)} strokeOpacity={0.9} strokeWidth={1.5} x1={line.from[0]} x2={line.to[0]} y1={line.from[1]} y2={line.to[1]} />
          ))}
          <path d={path(figure)} fill="none" stroke={MUTED} strokeDasharray="4 4" strokeWidth={1.75} />
          <path d={path(after)} fill={seriesColor(0)} fillOpacity={0.2} stroke={seriesColor(0)} strokeLinejoin="round" strokeWidth={flat ? 3 : 2} />
          <Arrow color={seriesColor(1)} from={zero} to={to(i)} width={2.5} />
          <Arrow color={seriesColor(2)} from={zero} to={to(j)} width={2.5} />
          {plan.vector && target && (
            <>
              <Dot at={to(plan.vector)} color={MUTED} r={4} />
              <Arrow color={MUTED} dashed from={to(plan.vector)} to={to(target)} width={1.25} />
              <Dot at={to(target)} r={5} />
            </>
          )}
          <Dot at={zero} r={3.5} />
          {names.map(({ placed, words }, index) => (
            <Words bold fontSize={12} key={index} placed={{ ...placed, cost: 1 }}>
              {words}
            </Words>
          ))}
        </g>
      </svg>
    </div>
  )
}
