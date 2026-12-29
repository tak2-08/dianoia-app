import { type KeyboardEvent, useMemo, useState } from 'react'

import { isRaw, list, pick, type Raw, show, text, withUnit } from '../fields'
import { DrawFrame, useKo } from '../frame'
import type { DrawProps } from '../index'
import { clip, FONT, formatTick, INK, Label, MUTED, PAD, PlotFrame, textWidth } from '../plot'

import { Lines, measure, plain, tickText, wrapText } from './parts'
import { heading, readGroups, signed } from './read'

const MOST = 60
/** Parts of the hue in each step. None falls where neither black nor white is readable on it. */
const STEPS = [9, 24, 40, 56, 72, 100]
const GAP = 2

export interface HeatSpec {
  cells: (null | number)[][]
  columns: string[]
  high: number
  low: number
  note: string
  rows: string[]
  title: string
  unit: string
}

const named = (value: unknown): string[] => (Array.isArray(value) || (typeof value === 'string' && /[,|]/.test(value)) ? list(value) : []).map(entry => text(isRaw(entry) ? pick(entry, 'name', 'label') : entry))

/** Rows of [column, row, value] or {x, y, value}, as a grid. */
function fromTriples(raw: Raw): null | Pick<HeatSpec, 'cells' | 'columns' | 'rows'> {
  const entries = [raw.data, raw.values, raw.items, raw.points, raw.cells].find(entry => Array.isArray(entry) && entry.length > 0) as undefined | unknown[]

  const triples = entries?.map((entry): [string, string, unknown] | null => {
    if (Array.isArray(entry)) {
      return entry.length === 3 && typeof entry[0] === 'string' && typeof entry[1] === 'string' && signed(entry[0]) === null ? [entry[0], entry[1], entry[2]] : null
    }

    return isRaw(entry) && entry.x !== undefined && entry.y !== undefined ? [text(entry.x), text(entry.y), pick(entry, 'value', 'v', 'data', 'count', 'z')] : null
  })

  if (!triples || !triples.every(entry => entry !== null)) {
    return null
  }

  const known = (given: string[], found: string[]) => (found.every(name => given.includes(name)) ? given : [...new Set(found)])
  const columns = known(named(pick(raw, 'x', 'columns')), triples.map(([x]) => x)).slice(0, MOST)
  const rows = known(named(pick(raw, 'y', 'rows')), triples.map(([, y]) => y)).slice(0, MOST)
  const byPlace = new Map(triples.map(([x, y, value]) => [`${x}\n${y}`, signed(value)]))

  return { cells: rows.map(y => columns.map(x => byPlace.get(`${x}\n${y}`) ?? null)), columns, rows }
}

export function readHeat(raw: Raw): HeatSpec {
  const read = fromTriples(raw) ?? fromRows(raw)
  const found = read.cells.flat().filter(value => value !== null)

  if (found.length === 0) {
    throw new Error('A heatmap needs one row of numbers per name in y: {"type":"heatmap","x":["월","화"],"y":["오전","오후"],"data":[[1,5],[3,2]]}')
  }

  return { ...heading(raw), ...read, high: Math.max(...found), low: Math.min(...found) }
}

function fromRows(raw: Raw): Pick<HeatSpec, 'cells' | 'columns' | 'rows'> {
  // y belongs to the rows here, never to a row's numbers.
  const { groups, names } = readGroups({ ...raw, items: raw.items ?? raw.cells, y: undefined })
  const given = [raw.y, raw.ylabels, raw.rows].map(named).find(entries => entries.length > 0) ?? []
  const listed = [raw.x, raw.xlabels, raw.columns, raw.labels].map(named).find(entries => entries.length > 0)
  let cells = groups.map(entry => entry.data)
  let columns = listed ?? names
  const rows = given.length > 0 ? given : groups.map(entry => entry.name)
  const flat = cells.length === 1 && rows.length > 1 && columns.length > 1 && cells[0]!.length === rows.length * columns.length

  if (flat) {
    cells = rows.map((_row, index) => cells[0]!.slice(index * columns.length, (index + 1) * columns.length))
  }

  const wide = Math.max(0, ...cells.map(entry => entry.length))

  // Written column by column: the sizes only fit the other way round.
  if (given.length > 0 && columns.length > 0 && given.length !== columns.length && cells.length === columns.length && wide === given.length) {
    const turned = cells
    cells = given.map((_name, row) => turned.map(entry => entry[row] ?? null))
  }

  const across = Math.min(MOST, Math.max(columns.length, ...cells.map(entry => entry.length)))
  cells = cells.slice(0, MOST).map(entry => Array.from({ length: across }, (_value, index) => entry[index] ?? null))
  columns = Array.from({ length: across }, (_value, index) => columns[index] ?? String(index + 1))

  return { cells, columns, rows: cells.map((_entry, index) => rows[index] || (cells.length > 1 ? String(index + 1) : '')) }
}

/** Which of the steps a value falls in; a single value everywhere is the middle one. */
export const stepOf = (value: number, low: number, high: number): number => (high === low ? 2 : Math.min(STEPS.length - 1, Math.floor(((value - low) / (high - low)) * STEPS.length)))

const shade = (step: number) => `color-mix(in srgb, var(--chart-1) ${STEPS[step]}%, var(--chart-surface))`

export default function Heatmap({ raw, type }: DrawProps) {
  const spec = useMemo(() => readHeat(raw), [raw])

  return (
    <DrawFrame note={spec.note} table={() => ({ head: ['', ...spec.columns], rows: spec.cells.map((row, index) => [spec.rows[index]!, ...row.map(plain)]) })} title={spec.title}>
      {width => <Cells label={spec.title || type} spec={spec} width={width} />}
    </DrawFrame>
  )
}

function Cells({ label, spec, width }: { label: string; spec: HeatSpec; width: number }) {
  const ko = useKo()
  const [at, setAt] = useState<[number, number] | null>(null)
  const { cells, columns, high, low, rows } = spec
  const names = rows.map(name => wrapText(name, Math.min(130, width * 0.26)))
  const left = Math.max(0, ...names.flat().map(textWidth)) + (rows.some(Boolean) ? PAD * 1.25 : 0)
  // A few cells should not become tiles the width of the page.
  const size = Math.min((width - left) / columns.length, 180)
  const tall = Math.max(names.some(lines => lines.length > 1) ? 34 : 24, Math.min(40, size))
  const room = size - GAP
  const heads = columns.map(name => wrapText(name, Math.max(room, 22), size > 40 ? 2 : 1))
  const fits = columns.every((_name, index) => !heads[index]!.at(-1)?.endsWith('…') && Math.max(...heads[index]!.map(textWidth)) <= room + 2)
  const every = fits || size > 40 ? 1 : Math.max(1, Math.ceil((Math.min(60, Math.max(...columns.map(textWidth))) + 8) / size))
  const deep = every === 1 && heads.some(lines => lines.length > 1) ? 34 : 20
  const top = deep + 2
  const bottom = top + tall * rows.length
  const key = Math.min(160, width - left)
  const height = bottom + 34
  const written = cells.map(row => row.map(value => (value === null ? '' : show(value))))
  const legible = written.every(row => row.every(value => textWidth(value) <= room - 4))
  const short = !legible && cells.every(row => row.every(value => value === null || textWidth(formatTick(value)) <= room - 4))
  const value = at ? cells[at[1]]?.[at[0]] : undefined

  const move = (event: KeyboardEvent) => {
    const [across, down] = { ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1] }[event.key] ?? [0, 0]

    if (across || down) {
      event.preventDefault()
      setAt(at ? [Math.min(columns.length - 1, Math.max(0, at[0] + across!)), Math.min(rows.length - 1, Math.max(0, at[1] + down!))] : [0, 0])
    } else if (event.key === 'Escape') {
      setAt(null)
    }
  }

  return (
    <PlotFrame
      height={height}
      label={label}
      onKey={move}
      onLeave={() => setAt(null)}
      onMove={(x, y) => {
        const [column, row] = [Math.floor((x - left) / size), Math.floor((y - top) / tall)]
        setAt(column >= 0 && column < columns.length && row >= 0 && row < rows.length ? [column, row] : null)
      }}
      tip={
        at
          ? {
              gap: size / 2 + 6,
              rows: [{ name: columns[at[0]]!, value: value === null || value === undefined ? (ko ? '값 없음' : 'no value') : measure(value, spec.unit) }],
              title: rows[at[1]]!,
              x: left + size * (at[0] + 0.5),
              y: top + tall * at[1]
            }
          : null
      }
      width={width}
    >
      {heads.map((lines, index) =>
        index % every === 0 ? <Lines ink={at?.[0] === index} key={index} lines={every > 1 ? [clip(columns[index]!, Math.min(60, size * every - 4))] : lines} x={left + size * (index + 0.5)} y={deep / 2} /> : null
      )}
      {cells.map((row, down) => (
        <g key={down}>
          <Lines anchor="end" ink={at?.[1] === down} lines={names[down]!} x={left - PAD * 1.25} y={top + tall * (down + 0.5)} />
          {row.map((entry, across) => {
            const [x, y] = [left + size * across + GAP / 2, top + tall * down + GAP / 2]
            const step = entry === null ? 0 : stepOf(entry, low, high)

            return (
              <g key={across}>
                <rect
                  fill={entry === null ? 'none' : shade(step)}
                  height={tall - GAP}
                  rx={Math.min(4, room / 4)}
                  stroke={at?.[0] === across && at[1] === down ? INK : entry === null ? 'var(--chart-line)' : 'none'}
                  strokeDasharray={entry === null ? '2 2' : undefined}
                  strokeWidth={at?.[0] === across && at[1] === down ? 2 : 1}
                  width={Math.max(1, room)}
                  x={x}
                  y={y}
                />
                {entry !== null && (legible || short) && (
                  <text className={step === STEPS.length - 1 ? 'draw-heat-full' : undefined} fill={INK} fontSize={FONT} textAnchor="middle" x={x + room / 2} y={y + (tall - GAP) / 2 + 4}>
                    {legible ? written[down]![across] : formatTick(entry)}
                  </text>
                )}
              </g>
            )
          })}
        </g>
      ))}
      {high > low && (
        <g>
          {STEPS.map((_part, step) => (
            <rect fill={shade(step)} height={8} key={step} rx={2} width={key / STEPS.length - 2} x={left + 1 + (key / STEPS.length) * step} y={bottom + 10} />
          ))}
          <text fill={MUTED} fontSize={FONT} x={left + 1} y={bottom + 31}>
            {tickText(low)}
          </text>
          <Label anchor="end" x={left + key - 1} y={bottom + 31}>
            {withUnit(tickText(high), spec.unit)}
          </Label>
        </g>
      )}
    </PlotFrame>
  )
}
