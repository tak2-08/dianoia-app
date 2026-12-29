import { useEffect, useMemo, useRef, useState } from 'react'

import { niceTicks } from '../../chart/spec'
import { useIsDark } from '../../use-is-dark'
import { DrawFrame, say, Sliders, useKo, useSliders } from '../frame'
import type { DrawProps } from '../index'

import { about, type Pt, show } from './geo-maths'
import { Fact, Nothing, type Turn, TurnTable, useTurn } from './geo-parts'
import { camera, cross3, sub3, type Vec } from './geo-space'
import { boxFor, type Found, type Mesh, meshFor, type Peak, peaks, readSurface, type SurfacePlan } from './geo-surface'

const START = { pitch: 32, yaw: 38 }
const REACH = 16

const said = ({ endless, x, y, z }: Found, ko: boolean) => (endless ? say(ko, '끝이 없음', 'none, it goes on for ever') : `${about(z)} (${show(x)}, ${show(y)})`)

/** z = f(x, y) as a surface one can turn: the higher, the stronger the colour. */
export default function Surface({ raw }: DrawProps) {
  const ko = useKo()
  const plan = useMemo(() => readSurface(raw), [raw])
  const sliders = useSliders(plan.params)
  const turning = useTurn(START)
  const [spot, setSpot] = useState<null | { at: Pt; peak: Peak }>(null)

  const mesh = useMemo(() => {
    try {
      return meshFor(plan, sliders.values, 36)
    } catch (error) {
      // Refused as written; but a slider may pass through values that give nothing.
      if (!sliders.onReset) {
        throw error
      }

      return null
    }
  }, [plan, sliders.onReset, sliders.values])

  const found = useMemo(() => mesh && peaks(plan, sliders.values, mesh), [mesh, plan, sliders.values])
  const title = plan.title || plan.label

  const hover = (at: null | Pt, width: number) => {
    const stage = at && mesh && stageFor(plan, mesh, turning.turn, width)
    const shown = stage ? mesh.points.flatMap(point => (point && point.z >= mesh.low && point.z <= mesh.high ? [stage.cornerOf(point)] : [])) : []
    const close = at && shown.filter(dot => Math.hypot(dot.at[0] - at[0], dot.at[1] - at[1]) < REACH).sort((one, two) => two.near - one.near)[0]
    setSpot(close ? { at: close.at, peak: close.peak } : null)
  }

  const table = () => {
    const step = 6
    const count = mesh ? mesh.cells / step : 0
    const place = ([low, high]: [number, number], index: number) => low + ((high - low) * index) / count

    return {
      head: [`${plan.yLabel} \\ ${plan.xLabel}`, ...Array.from({ length: count + 1 }, (_value, index) => show(place(plan.x, index)))],
      rows: Array.from({ length: count + 1 }, (_value, row) => [
        show(place(plan.y, row)),
        ...Array.from({ length: count + 1 }, (_cell, column) => {
          const height = mesh?.points[row * step * (mesh.cells + 1) + column * step]?.z

          return height === undefined ? '–' : show(height)
        })
      ])
    }
  }

  return (
    <DrawFrame
      controls={plan.params.length > 0 && <Sliders onChange={sliders.set} params={plan.params} values={sliders.values} />}
      note={plan.note}
      onReset={
        (turning.onReset || sliders.onReset) &&
        (() => {
          for (const reset of [turning.onReset, sliders.onReset]) {
            if (reset) {
              reset()
            }
          }
        })
      }
      summary={
        found && (
          <>
            {plan.title && plan.label && <Fact name={say(ko, '식', 'Formula')}>{plan.label}</Fact>}
            <Fact name={say(ko, '이 범위에서 가장 높은 곳', 'Highest in view')}>{said(found.high, ko)}</Fact>
            <Fact name={say(ko, '가장 낮은 곳', 'Lowest')}>{said(found.low, ko)}</Fact>
          </>
        )
      }
      table={table}
      title={title}
    >
      {width =>
        mesh ? (
          <TurnTable label={title || say(ko, '곡면', 'Surface')} onHover={at => hover(at, width)} turning={turning}>
            <Picture label={title || say(ko, '곡면', 'Surface')} mesh={mesh} plan={plan} turn={turning.turn} width={width} />
            {spot && (
              <>
                <span className="draw-geo-spot" style={{ left: spot.at[0], top: spot.at[1] }} />
                <div className="chart-tip" style={{ left: Math.min(Math.max(spot.at[0], 70), width - 70), top: spot.at[1], transform: `translate(-50%, ${spot.at[1] < 90 ? '14px' : 'calc(-100% - 12px)'})` }}>
                  {(['x', 'y', 'z'] as const).map(axis => (
                    <div className="chart-tip-row" key={axis}>
                      <span className="chart-tip-name">{plan[`${axis}Label`]}</span>
                      <span className="chart-tip-value">{show(spot.peak[axis])}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </TurnTable>
        ) : (
          <Nothing height={320}>{say(ko, '이 값에서는 곡면이 없어요', 'There is no surface for these values')}</Nothing>
        )
      }
    </DrawFrame>
  )
}

interface PictureProps {
  label: string
  mesh: Mesh
  plan: SurfacePlan
  turn: Turn
  width: number
}

function Picture({ label, mesh, plan, turn, width }: PictureProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const dark = useIsDark()
  const height = heightFor(width)

  useEffect(() => {
    const element = canvas.current
    const paint = element?.getContext('2d')

    if (!element || !paint) {
      return
    }

    const ratio = Math.min(3, window.devicePixelRatio || 1)
    element.width = width * ratio
    element.height = height * ratio
    paint.setTransform(ratio, 0, 0, ratio, 0, 0)
    paintSurface(paint, { mesh, plan, turn, width }, coloursOf(element))
  }, [dark, height, mesh, plan, turn, width])

  return <canvas aria-label={label} data-picture="" ref={canvas} role="img" style={{ height, width }} />
}

type Colour = readonly [number, number, number]

interface Colours {
  accent: Colour
  font: string
  grid: string
  ink: Colour
  muted: string
  surface: Colour
}

/** A canvas cannot use the page's colour names, so they are looked up. */
function coloursOf(element: HTMLElement): Colours {
  const style = getComputedStyle(element)
  const named = (name: string) => style.getPropertyValue(name).trim()

  const parts = (name: string, usual: Colour): Colour => {
    const hex = /^#([0-9a-f]{6})$/i.exec(named(name))?.[1]

    return hex ? [0, 2, 4].map(at => Number.parseInt(hex.slice(at, at + 2), 16)) as unknown as Colour : usual
  }

  return { accent: parts('--chart-1', [255, 102, 0]), font: style.fontFamily || 'sans-serif', grid: named('--chart-grid') || '#e8e8ec', ink: parts('--chart-ink', [29, 29, 31]), muted: named('--chart-muted') || '#6e6e73', surface: parts('--chart-surface', [255, 255, 255]) }
}

const blend = (from: Colour, to: Colour, share: number) => from.map((value, index) => value + (to[index]! - value) * share) as unknown as Colour
const css = (colour: Colour) => `rgb(${colour.map(Math.round).join(' ')})`

const heightFor = (width: number) => (width < 480 ? 290 : 360)

/** Where everything stands on the page, for painting it and for the pointer. */
function stageFor(plan: SurfacePlan, mesh: Mesh, turn: Turn, width: number) {
  const { half, place } = boxFor(plan, mesh)
  const { see } = camera(turn)
  const height = heightFor(width)
  const scale = Math.min((width / 2 - 34) / Math.hypot(half[0], half[1]), (height / 2 - 26) / (Math.hypot(...half) * 0.94))
  const toPage = (at: Pt): Pt => [width / 2 + at[0] * scale, height / 2 - 2 - at[1] * scale]

  const cornerOf = (peak: Peak) => {
    const space = place(peak.x, peak.y, peak.z)
    const { at, near } = see(space)

    return { at: toPage(at), near, peak, space }
  }

  return { cornerOf, half, height, place, see, spot: (at: Vec) => toPage(see(at).at) }
}

function paintSurface(paint: CanvasRenderingContext2D, { mesh, plan, turn, width }: { mesh: Mesh; plan: SurfacePlan; turn: Turn; width: number }, colours: Colours) {
  const { cornerOf, half, height, place, see, spot } = stageFor(plan, mesh, turn, width)
  const { high, low } = mesh

  paint.fillStyle = css(colours.surface)
  paint.fillRect(0, 0, width, height)
  paint.lineJoin = 'round'

  const stroke = (points: readonly Pt[], colour: string, thick = 1) => {
    paint.beginPath()
    points.forEach(([x, y], index) => (index === 0 ? paint.moveTo(x, y) : paint.lineTo(x, y)))
    paint.strokeStyle = colour
    paint.lineWidth = thick
    paint.stroke()
  }

  const inside = (ticks: number[], [from, to]: readonly [number, number]) => ticks.filter(tick => tick >= from - 1e-9 && tick <= to + 1e-9)
  const [xTicks, yTicks, zTicks] = [inside(niceTicks(...plan.x, 4), plan.x), inside(niceTicks(...plan.y, 4), plan.y), inside(niceTicks(low, high, 4), [low, high])]

  const floor = () => {
    xTicks.forEach(tick => stroke([spot(place(tick, plan.y[0], low)), spot(place(tick, plan.y[1], low))], colours.grid))
    yTicks.forEach(tick => stroke([spot(place(plan.x[0], tick, low)), spot(place(plan.x[1], tick, low))], colours.grid))
    stroke([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, y]) => spot([x! * half[0], y! * half[1], -half[2]])), colours.grid)
  }

  const faces = mesh.faces.map(face => {
    const corners = face.map(cornerOf)

    return { corners, near: corners.reduce((sum, corner) => sum + corner.near, 0) / corners.length }
  })

  faces.sort((one, two) => one.near - two.near)

  if (turn.pitch >= 0) {
    floor()
  }

  const line = css(blend(colours.accent, colours.ink, 0.35))

  for (const { corners } of faces) {
    const share = Math.min(1, Math.max(0, (corners.reduce((sum, corner) => sum + corner.peak.z, 0) / corners.length - low) / (high - low)))
    const normal = cross3(sub3(corners[1]!.space, corners[0]!.space), sub3(corners[2]!.space, corners[0]!.space))
    const tilt = 1 - Math.abs(see(normal).near) / (Math.hypot(...normal) || 1)
    paint.beginPath()
    corners.forEach(({ at: [x, y] }, index) => (index === 0 ? paint.moveTo(x, y) : paint.lineTo(x, y)))
    paint.closePath()
    paint.fillStyle = css(blend(blend(colours.surface, colours.accent, 0.16 + 0.84 * share), colours.ink, 0.14 * tilt))
    paint.fill()
    paint.strokeStyle = line
    paint.globalAlpha = 0.45
    paint.lineWidth = 0.6
    paint.stroke()
    paint.globalAlpha = 1
  }

  if (turn.pitch < 0) {
    floor()
  }

  // The figures stand along the two edges nearest the reader, the height at the far left.
  const nearer = (one: Vec, two: Vec) => (see(one).near >= see(two).near ? one : two)
  const front = nearer([0, -half[1], -half[2]], [0, half[1], -half[2]])[1]
  const sideways = nearer([-half[0], 0, -half[2]], [half[0], 0, -half[2]])[0]
  const corner = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]): Vec => [x! * half[0], y! * half[1], 0]).sort((one, two) => see(one).at[0] - see(two).at[0])[0]!
  const center = spot([0, 0, -half[2]])
  paint.font = `10px ${colours.font}`
  paint.textBaseline = 'middle'
  const taken: Pt[] = []

  const write = (words: string, at: Pt, from: Pt, far = 13, colour = colours.muted) => {
    const long = Math.hypot(at[0] - from[0], at[1] - from[1]) || 1
    const [x, y] = [at[0] + ((at[0] - from[0]) / long) * far, at[1] + ((at[1] - from[1]) / long) * far]

    if (taken.every(other => Math.abs(other[0] - x) > 20 || Math.abs(other[1] - y) > 11)) {
      taken.push([x, y])
      paint.fillStyle = colour
      paint.textAlign = 'center'
      paint.fillText(words, Math.min(width - 14, Math.max(14, x)), Math.min(height - 7, Math.max(7, y)))
    }
  }

  const ink = css(colours.ink)
  const flat = Math.abs(turn.pitch) < 4
  // Seen from right above, height has no length on the page.
  const tall = Math.abs(turn.pitch) < 80
  const xEdge = [-half[0], half[0]].map((x): Vec => [x, front, -half[2]])
  const yEdge = [-half[1], half[1]].map((y): Vec => [sideways, y, -half[2]])
  stroke(xEdge.map(spot), colours.muted)
  stroke(yEdge.map(spot), colours.muted)
  write(plan.xLabel, spot([0, front, -half[2]]), center, 32, ink)
  write(plan.yLabel, spot([sideways, 0, -half[2]]), center, 32, ink)

  if (!flat) {
    xTicks.forEach(tick => write(show(tick), spot([place(tick, 0, low)[0], front, -half[2]]), spot([place(tick, 0, low)[0], 0, -half[2]])))
    yTicks.forEach(tick => write(show(tick), spot([sideways, place(0, tick, low)[1], -half[2]]), spot([0, place(0, tick, low)[1], -half[2]])))
  }

  if (tall) {
    const [foot, top] = [spot([corner[0], corner[1], -half[2]]), spot([corner[0], corner[1], half[2]])]
    stroke([foot, top], colours.muted)
    write(plan.zLabel, top, [top[0], top[1] + 1], 12, ink)

    zTicks.forEach(tick => {
      const at = spot([corner[0], corner[1], place(0, 0, tick)[2]])
      stroke([at, [at[0] - 4, at[1]]], colours.muted)
      paint.textAlign = 'right'
      paint.fillStyle = colours.muted
      paint.fillText(show(tick), at[0] - 7, at[1])
    })
  }
}
