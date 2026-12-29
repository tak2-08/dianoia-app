import { useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import { ChartPlot } from '../../chart/chart-plot'
import { chartTable, readChart } from '../../chart/spec'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'
import { seriesColor } from '../plot'

import { Unread } from './parts'

/** Lines, areas, bars, pies and points: plain numbers over names. */
export default function Bars({ raw, type }: DrawProps) {
  const ko = useKo()
  const spec = useMemo(() => readChart(raw, type), [raw, type])
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())
  const svg = useRef<SVGSVGElement>(null)

  const toggle = (index: number) =>
    setHidden(current => {
      const next = new Set(current)

      if (!next.delete(index)) {
        next.add(index)
      }

      // Hiding the last one would leave an empty frame.
      return next.size === spec.series.length ? current : next
    })

  const legend = spec.series.length > 1 && (
    <div className="chart-legend">
      {spec.series.map((entry, index) => (
        <button aria-pressed={!hidden.has(index)} className={cn(hidden.has(index) && 'chart-off')} key={index} onClick={() => toggle(index)} type="button">
          <span className="chart-swatch" style={{ background: seriesColor(index) }} />
          {entry.name}
        </button>
      ))}
    </div>
  )

  const left = spec.rest.map(entry => entry.name).join(', ')

  const summary = (spec.unread.length > 0 || left) && (
    <>
      {spec.unread.length > 0 && <Unread names={spec.unread} />}
      {left && (
        <span>
          {say(ko, '그림에 없는 계열', 'Not drawn')}: <b>{left}</b> {say(ko, '(표에서 볼 수 있어요)', '(see the table)')}
        </span>
      )}
    </>
  )

  return (
    <DrawFrame legend={legend} note={spec.note} summary={summary} table={() => chartTable(spec)} title={spec.title}>
      {width => <ChartPlot hidden={hidden} ref={svg} spec={spec} width={width} />}
    </DrawFrame>
  )
}
