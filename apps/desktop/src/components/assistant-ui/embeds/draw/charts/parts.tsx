import './data.css'

import { useState } from 'react'

import { cn } from '@/lib/utils'

import { niceTicks } from '../../chart/spec'
import { show, withUnit } from '../fields'
import { say, useKo } from '../frame'
import { clip, compact, FONT, INK, MUTED, seriesColor, textWidth } from '../plot'

/** A figure with its unit. */
export const measure = (value: number, unit = '') => withUnit(show(value), unit)

/** The mark of an axis: short, but never rounded to something else (1.25억 is not 1.3억). */
export const tickText = (value: number) => (Math.abs(value) >= 10_000 ? compact(value) : show(value))

/** A figure for a table or a CSV file. */
export const plain = (value: null | number | undefined) => (value === null || value === undefined || !Number.isFinite(value) ? '–' : String(Number(value.toPrecision(8))))

/** Which series are switched off. The last one stays, or the frame would be empty. */
export function useHidden(count: number) {
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())

  const toggle = (index: number) =>
    setHidden(current => {
      const next = new Set(current)

      if (!next.delete(index)) {
        next.add(index)
      }

      return next.size >= count ? current : next
    })

  return { hidden, toggle }
}

export function SeriesLegend({ hidden, names, toggle }: { hidden: ReadonlySet<number>; names: string[]; toggle: (index: number) => void }) {
  return (
    <div className="chart-legend">
      {names.map((name, index) => (
        <button aria-pressed={!hidden.has(index)} className={cn('draw-legend-name', hidden.has(index) && 'chart-off')} key={index} onClick={() => toggle(index)} type="button">
          <span className="chart-swatch" style={{ background: seriesColor(index) }} />
          <span>{name}</span>
        </button>
      ))}
    </div>
  )
}

/** What was written but is no number: said, since a part missing in silence makes the rest false. */
export function Unread({ names }: { names: string[] }) {
  const ko = useKo()
  const more = names.length - 6

  return (
    <span>
      {say(ko, '값을 읽지 못한 항목', 'Could not read a value for')}: <b>{names.slice(0, 6).join(', ')}</b>
      {more > 0 && say(ko, ` 외 ${more}개`, ` and ${more} more`)}
    </span>
  )
}

/** Text in at most `most` lines of this width, broken at spaces where there are any. */
export function wrapText(text: string, width: number, most = 2): string[] {
  const lines: string[] = []
  let rest = text.trim()

  while (rest && lines.length < most - 1 && textWidth(rest) > width) {
    let end = 1

    while (end < rest.length && textWidth(rest.slice(0, end + 1)) <= width) {
      end += 1
    }

    const space = rest.lastIndexOf(' ', end)
    // A break far before the edge wastes the line, unless what follows still fits.
    const cut = space > end * 0.4 || (space > 0 && textWidth(rest.slice(space + 1)) <= width * (most - 1 - lines.length)) ? space : end
    lines.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }

  return rest ? [...lines, clip(rest, width)] : lines
}

const LINE = 14

/** Lines of muted text around a middle height. */
export function Lines({ anchor = 'middle', bold, ink, lines, x, y }: { anchor?: 'end' | 'middle' | 'start'; bold?: boolean; ink?: boolean; lines: string[]; x: number; y: number }) {
  return (
    <text fill={ink ? INK : MUTED} fontSize={FONT} fontWeight={bold ? 600 : undefined} textAnchor={anchor} y={y - ((lines.length - 1) * LINE) / 2 + 4}>
      {lines.map((line, index) => (
        <tspan dy={index ? LINE : 0} key={index} x={x}>
          {line}
        </tspan>
      ))}
    </text>
  )
}

/** Middles moved apart just enough that labels of these widths do not touch, kept inside [from, to]. In rising order. */
export function spread(middles: readonly number[], widths: readonly number[], from: number, to: number, gap = 8): number[] {
  const placed = [...middles]

  for (let index = 0; index < placed.length; index += 1) {
    const least = index === 0 ? from + widths[0]! / 2 : placed[index - 1]! + (widths[index - 1]! + widths[index]!) / 2 + gap
    placed[index] = Math.max(placed[index]!, least)
  }

  for (let index = placed.length - 1; index >= 0; index -= 1) {
    const most = index === placed.length - 1 ? to - widths[index]! / 2 : placed[index + 1]! - (widths[index + 1]! + widths[index]!) / 2 - gap
    placed[index] = Math.min(placed[index]!, most)
  }

  return placed
}

/** Ticks for things that are counted: never between two whole numbers. */
export const countTicks = (most: number, wanted = 4) => niceTicks(0, Math.max(1, most), wanted).filter(Number.isInteger)
