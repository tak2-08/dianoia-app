import '../chart/chart.css'
import './draw.css'

import { type ComponentProps, createContext, type ReactNode, type RefObject, use, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { downloadBlob } from '@/lib/download'
import { downloadTextFile } from '@/lib/download-text'
import { Download, FileText, Maximize, RefreshCw, X } from '@/lib/icons'

import { toCsv } from '../chart/spec'
import { svgToPng } from '../chart/svg-to-png'

import { type Param, show } from './fields'
import { savePicture } from './save-picture'

const KOREAN = {
  close: '닫기',
  csv: '표로 저장 (CSV)',
  drawing: '그림',
  expand: '크게 보기',
  image: '그림으로 저장 (PNG)',
  next: '다음',
  pause: '멈추기',
  play: '움직이기',
  previous: '이전',
  reset: '처음으로',
  table: '표로 보기'
}

const ENGLISH: typeof KOREAN = {
  close: 'Close',
  csv: 'Save data (CSV)',
  drawing: 'Drawing',
  expand: 'Open large',
  image: 'Save picture (PNG)',
  next: 'Next',
  pause: 'Pause',
  play: 'Play',
  previous: 'Previous',
  reset: 'Start over',
  table: 'Show as table'
}

/** Whether the reader's language is Korean; set once by the block. */
export const DrawKorean = createContext(true)
export const useKo = () => use(DrawKorean)
export const useFrameCopy = () => (useKo() ? KOREAN : ENGLISH)

export interface TableData {
  head: string[]
  rows: string[][]
}

interface DrawFrameProps {
  /** Drawn at the width it is given, and again when that changes. */
  children: ReactNode | ((width: number) => ReactNode)
  /** Sliders, players and other things to press, under the drawing. */
  controls?: ReactNode
  /** Between the title and the drawing. */
  legend?: ReactNode
  note?: string
  /** Shown while something differs from how it began. */
  onReset?: (() => void) | false
  /** What was worked out, in words: "넓이 6 · 둘레 12". */
  summary?: ReactNode
  /** The figures behind the drawing; adds the table view and CSV. */
  table?: () => TableData
  title?: string
}

/**
 * The card every drawing sits in: its title, its few actions, the drawing, what can be moved, and what came out of it.
 * "Open large" lifts this same element to the top layer, so nothing the reader set is lost.
 */
export function DrawFrame({ children, controls, legend, note, onReset, summary, table, title }: DrawFrameProps) {
  const copy = useFrameCopy()
  const [asTable, setAsTable] = useState(false)
  const [large, setLarge] = useState(false)
  const [width, setWidth] = useState(0)
  const [pictured, setPictured] = useState(false)
  const frame = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const zoom = useZoom(large, width, frame, body, inner)
  const figures = asTable && table ? table() : null
  const name = (title || copy.drawing).replace(/[\\/:*?"<>|]+/g, ' ').trim()

  useEffect(() => {
    const element = body.current

    if (!element) {
      return
    }

    const measure = () => setWidth(Math.max(240, Math.floor(element.clientWidth)))
    measure()

    if (typeof ResizeObserver !== 'function') {
      return
    }

    const observer = new ResizeObserver(measure)
    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  // eslint-disable-next-line react-hooks/exhaustive-deps -- looks at what the last render drew
  useEffect(() => setPictured(Boolean(picture(body.current))))

  const lift = () => {
    const element = frame.current

    if (element?.showPopover) {
      element.popover = 'auto'
      element.showPopover()
      setLarge(true)
    }
  }

  const lower = useCallback(() => {
    const element = frame.current

    if (element?.popover) {
      element.hidePopover()
    }
  }, [])

  useEffect(() => {
    const element = frame.current

    // Escape and a click outside close it too.
    const onToggle = (event: Event) => {
      if ((event as ToggleEvent).newState === 'closed') {
        setLarge(false)
        element?.removeAttribute('popover')
      }
    }

    element?.addEventListener('toggle', onToggle)

    return () => element?.removeEventListener('toggle', onToggle)
  }, [])

  const saveTable = () => table && downloadTextFile(`${name}.csv`, toCsv(plainMinus(table())), 'text/csv')

  const save = async () => {
    const card = frame.current
    const drawn = picture(body.current)
    // The card as it stands; should the browser refuse, the bare drawing.
    const whole = card && (await savePicture(card).catch(() => null))
    const blob = whole ?? (drawn instanceof SVGSVGElement ? await svgToPng(drawn, title ?? '') : drawn ? await new Promise<Blob | null>(done => drawn.toBlob(done, 'image/png')) : null)

    if (blob) {
      downloadBlob(blob, `${name}.png`)
    } else {
      saveTable()
    }
  }

  const button = (label: string, icon: ReactNode, act: () => void, pressed?: boolean) => (
    <Tip label={label}>
      <button aria-label={label} aria-pressed={pressed} onClick={act} type="button">
        {icon}
      </button>
    </Tip>
  )

  return (
    <figure className="chart-embed draw" data-large={large || undefined} data-slot="chart-embed" ref={frame}>
      <figcaption className="chart-head">
        <span className="chart-title">{title}</span>
        <span className="chart-actions">
          {onReset && button(copy.reset, <RefreshCw />, onReset)}
          {table && pictured && button(copy.table, <FileText />, () => setAsTable(!asTable), asTable)}
          {table && (figures || !pictured) && button(copy.csv, <TableIcon />, saveTable)}
          {!figures && button(copy.image, <Download />, () => void save())}
          {large ? button(copy.close, <X />, lower) : button(copy.expand, <Maximize />, lift)}
        </span>
      </figcaption>
      {!figures && legend}
      <div className="draw-body" ref={body}>
        <div ref={inner} style={zoom > 1 ? { zoom } : undefined}>
          {figures ? <PlainTable {...figures} /> : typeof children === 'function' ? width > 0 && children(Math.floor(width / zoom)) : children}
        </div>
      </div>
      {!figures && controls && <div className="draw-controls">{controls}</div>}
      {summary && <div className="draw-summary">{summary}</div>}
      {note && <p className="draw-note">{note}</p>}
    </figure>
  )
}

const MOST_ZOOM = 1.8
const LEAST_WIDTH = 320

/** In the larger view the drawing is laid out narrower and enlarged, as far as the window has room, so its text grows with it. */
function useZoom(large: boolean, width: number, frame: RefObject<HTMLElement | null>, body: RefObject<HTMLElement | null>, inner: RefObject<HTMLElement | null>): number {
  const [zoom, setZoom] = useState(1)
  const tried = useRef({ times: 0, width: 0 })

  useLayoutEffect(() => {
    const [card, room, drawn] = [frame.current, body.current, inner.current]

    if (!large || !card || !room || !drawn?.offsetHeight) {
      tried.current = { times: 0, width: 0 }
      setZoom(1)

      return
    }

    // A narrower layout has another height, so the fit is looked at again, a few times at most.
    if (tried.current.width !== width) {
      tried.current = { times: 0, width }
    }

    if (tried.current.times < 4) {
      tried.current.times += 1
      const free = innerHeight * 0.92 - (card.scrollHeight - room.offsetHeight) - 4
      setZoom(Math.round(Math.max(1, Math.min(MOST_ZOOM, width / LEAST_WIDTH, free / drawn.offsetHeight)) * 100) / 100)
    }
  }, [body, frame, inner, large, width, zoom])

  return zoom
}

/** Spreadsheets read a hyphen as minus, not the sign shown on screen. */
const plainMinus = ({ head, rows }: TableData): TableData => ({ head, rows: rows.map(row => row.map(cell => cell.replace(/−(?=[\d.])/g, '-'))) })

const TableIcon = () => (
  <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
    <path d="M12.5 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7.5M3 10h18M10 3v18M19 16v6m3-3-3 3-3-3" />
  </svg>
)

/** The drawing to save: the one marked as such, else the first that is not an icon. */
function picture(body: HTMLElement | null): HTMLCanvasElement | null | SVGSVGElement {
  return body?.querySelector<HTMLCanvasElement | SVGSVGElement>('[data-picture]') ?? body?.querySelector<SVGSVGElement>('svg[role="img"]') ?? null
}

/** 0.6666666666666666 is for the file, 0.667 for the eye. */
const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/

export function PlainTable({ head, rows }: TableData) {
  return (
    <div className="chart-table">
      <table>
        <thead>
          <tr>
            {head.map((cell, index) => (
              <th key={index}>{cell}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column}>{column > 0 && PLAIN_NUMBER.test(cell) ? show(Number(cell)) : cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export type Values = Readonly<Record<string, number>>

/** The state of a drawing's sliders. */
export function useSliders(params: readonly Param[]) {
  const first = useMemo<Values>(() => Object.fromEntries(params.map(param => [param.name, param.value])), [params])
  const [values, setValues] = useState(first)
  const changed = params.some(param => values[param.name] !== first[param.name])

  return {
    onReset: changed && (() => setValues(first)),
    set: useCallback((name: string, value: number) => setValues(current => ({ ...current, [name]: value })), []),
    values
  }
}

/** A slider whose track is filled up to where it stands. */
export function Range({ max, min, style, value, ...rest }: Omit<ComponentProps<'input'>, 'max' | 'min' | 'type' | 'value'> & { max: number; min: number; value: number }) {
  return <input {...rest} max={max} min={min} style={{ ...style, ['--at' as string]: `${max > min ? ((value - min) / (max - min)) * 100 : 0}%` }} type="range" value={value} />
}

const SWEEP_MS = 4000

/**
 * Calls `step(seconds since the last call)` every frame until stopped, but not while the drawing that holds `inside` is
 * scrolled out of sight: nobody sees it move, and a long chat may hold many.
 */
function everyFrame(inside: Element | null, step: (seconds: number) => void): () => void {
  const drawing = inside?.closest('figure')
  let frame = 0

  const start = () => {
    let before = performance.now()
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(function next(now) {
      step(Math.max(0, now - before) / 1000)
      before = now
      frame = requestAnimationFrame(next)
    })
  }

  start()

  if (!drawing || typeof IntersectionObserver !== 'function') {
    return () => cancelAnimationFrame(frame)
  }

  let seen = true

  const observer = new IntersectionObserver(entries => {
    const now = entries.at(-1)!.isIntersecting

    if (now !== seen) {
      seen = now
      seen ? start() : cancelAnimationFrame(frame)
    }
  })

  observer.observe(drawing)

  return () => {
    observer.disconnect()
    cancelAnimationFrame(frame)
  }
}

/** One row per value: its name, a play button that sweeps it back and forth, the slider and what it stands at. */
export function Sliders({ onChange, params, values }: { onChange: (name: string, value: number) => void; params: readonly Param[]; values: Values }) {
  const copy = useFrameCopy()
  const id = useId()
  const [playing, setPlaying] = useState('')
  const latest = useRef(values)
  latest.current = values
  const rows = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const param = params.find(entry => entry.name === playing)

    if (!param) {
      return
    }

    const reach = param.max - param.min
    // 0 to 1 is the way up, 1 to 2 the way down.
    let phase = ((latest.current[param.name] ?? param.min) - param.min) / reach

    return everyFrame(rows.current, seconds => {
      phase = (phase + (seconds * 1000) / SWEEP_MS) % 2
      const raw = param.min + (phase < 1 ? phase : 2 - phase) * reach
      const value = Number((param.min + Math.round((raw - param.min) / param.step) * param.step).toPrecision(8))

      if (value !== latest.current[param.name]) {
        onChange(param.name, Math.min(param.max, value))
      }
    })
  }, [onChange, params, playing])

  return (
    <div className="chart-sliders" ref={rows}>
      {params.map(param => (
        <div className="draw-slider" key={param.name}>
          <label className="chart-param" htmlFor={`${id}${param.name}`}>
            {param.label}
          </label>
          <PlayButton label={`${playing === param.name ? copy.pause : copy.play}: ${param.label}`} onClick={() => setPlaying(playing === param.name ? '' : param.name)} playing={playing === param.name} />
          <Range
            id={`${id}${param.name}`}
            max={param.max}
            min={param.min}
            onChange={event => {
              setPlaying('')
              onChange(param.name, Number(event.target.value))
            }}
            step={param.step}
            value={values[param.name] ?? param.value}
          />
          <output htmlFor={`${id}${param.name}`}>{show(values[param.name] ?? param.value, param.unit)}</output>
        </div>
      ))}
    </div>
  )
}

export function PlayButton({ label, onClick, playing }: { label: string; onClick: () => void; playing: boolean }) {
  return (
    <button aria-label={label} aria-pressed={playing} className="draw-play" onClick={onClick} type="button">
      <svg aria-hidden="true" height="10" viewBox="0 0 10 10" width="10">
        {playing ? <path d="M1.5 1h2.4v8H1.5zM6.1 1h2.4v8H6.1z" fill="currentColor" /> : <path d="M2 .8 9 5 2 9.2z" fill="currentColor" />}
      </svg>
    </button>
  )
}

/** Where a run of steps stands, and its playing. */
export function useSteps(count: number, everyMs = 1100) {
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = Math.max(0, count - 1)
  const now = Math.min(at, last)

  useEffect(() => {
    if (!playing) {
      return
    }

    if (now >= last) {
      setPlaying(false)

      return
    }

    const timer = setTimeout(() => setAt(now + 1), everyMs)

    return () => clearTimeout(timer)
  }, [everyMs, last, now, playing])

  const go = useCallback(
    (to: number) => {
      setPlaying(false)
      setAt(Math.min(last, Math.max(0, to)))
    },
    [last]
  )

  const toggle = useCallback(() => {
    if (!playing && now >= last) {
      setAt(0)
    }

    setPlaying(!playing)
  }, [last, now, playing])

  return { at: now, go, last, onReset: now > 0 && (() => go(0)), playing, toggle }
}

/** Previous, play, next and a bar to jump along. */
export function StepPlayer({ steps }: { steps: ReturnType<typeof useSteps> }) {
  const copy = useFrameCopy()

  return (
    <div className="draw-player">
      <button aria-label={copy.previous} disabled={steps.at === 0} onClick={() => steps.go(steps.at - 1)} type="button">
        ‹
      </button>
      <PlayButton label={steps.playing ? copy.pause : copy.play} onClick={steps.toggle} playing={steps.playing} />
      <button aria-label={copy.next} disabled={steps.at === steps.last} onClick={() => steps.go(steps.at + 1)} type="button">
        ›
      </button>
      <Range aria-label={`${steps.at + 1} / ${steps.last + 1}`} max={steps.last} min={0} onChange={event => steps.go(Number(event.target.value))} value={steps.at} />
      <output>
        {steps.at + 1} / {steps.last + 1}
      </output>
    </div>
  )
}

/**
 * Runs `tick(seconds since start)` every frame while `on`. For things that move by themselves. The ref it gives goes on
 * something inside the drawing: time stands still while that drawing is scrolled out of sight.
 */
export function useClock(on: boolean, tick: (seconds: number) => void) {
  const latest = useRef(tick)
  latest.current = tick
  const element = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!on) {
      return
    }

    let passed = 0

    return everyFrame(element.current, seconds => {
      passed += seconds
      latest.current(passed)
    })
  }, [on])

  return element
}

/** The named part of a drawing in the reader's language. */
export const say = (ko: boolean, korean: string, english: string) => (ko ? korean : english)
