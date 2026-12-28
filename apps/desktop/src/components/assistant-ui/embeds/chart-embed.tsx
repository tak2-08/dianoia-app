'use client'

import './chart/chart.css'

import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { downloadBlob } from '@/lib/download'
import { downloadTextFile } from '@/lib/download-text'
import { Download, FileText } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ChartPlot, formatValue, seriesColor } from './chart/chart-plot'
import { chartTable, parseChartSpec, toCsv } from './chart/spec'
import { svgToPng } from './chart/svg-to-png'
import type { RichFenceProps } from './types'

const KOREAN = { chart: '그래프', csv: '표로 저장 (CSV)', drawing: '그래프 그리는 중', image: '그림으로 저장 (PNG)', table: '표로 보기' }
const ENGLISH = { chart: 'Chart', csv: 'Save data (CSV)', drawing: 'Drawing the chart', image: 'Save picture (PNG)', table: 'Show as table' }

/** A ```chart block: numbers or a formula the model wrote, drawn by the app. Bad text throws, and the boundary around
 *  every rich block shows the source instead. */
export default function ChartRenderer({ code, streaming }: RichFenceProps) {
  const { locale } = useI18n()
  const copy = locale.startsWith('ko') ? KOREAN : ENGLISH

  return streaming ? (
    <div aria-label={copy.drawing} className="chart-embed chart-waiting" role="status">
      {copy.drawing}
    </div>
  ) : (
    <Chart code={code} copy={copy} key={code} />
  )
}

function Chart({ code, copy }: { code: string; copy: typeof KOREAN }) {
  const spec = useMemo(() => parseChartSpec(code), [code])
  const [values, setValues] = useState(() => Object.fromEntries(spec.params.map(param => [param.name, param.value])))
  const [hidden, setHidden] = useState<ReadonlySet<number>>(new Set())
  const [asTable, setAsTable] = useState(false)
  const [width, setWidth] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const sliders = useId()
  const table = asTable ? chartTable(spec, values) : null
  const name = (spec.title || copy.chart).replace(/[\\/:*?"<>|]+/g, ' ').trim()

  useEffect(() => {
    const element = box.current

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

  const toggle = (index: number) =>
    setHidden(current => {
      const next = new Set(current)

      if (!next.delete(index)) {
        next.add(index)
      }

      // Hiding the last one would leave an empty frame.
      return next.size === spec.series.length ? current : next
    })

  return (
    <figure className="chart-embed" data-slot="chart-embed">
      <figcaption className="chart-head">
        <span className="chart-title">{spec.title}</span>
        <span className="chart-actions">
          <Tip label={copy.table}>
            <button aria-label={copy.table} aria-pressed={asTable} onClick={() => setAsTable(!asTable)} type="button">
              <FileText />
            </button>
          </Tip>
          <Tip label={asTable ? copy.csv : copy.image}>
          <button
            aria-label={asTable ? copy.csv : copy.image}
            onClick={() => {
              if (asTable) {
                downloadTextFile(`${name}.csv`, toCsv(chartTable(spec, values)), 'text/csv')
              } else if (svg.current) {
                void svgToPng(svg.current, spec.title).then(blob => blob && downloadBlob(blob, `${name}.png`))
              }
            }}
            type="button"
          >
            <Download />
          </button>
          </Tip>
        </span>
      </figcaption>
      {spec.series.length > 1 && !asTable && (
        <div className="chart-legend">
          {spec.series.map((entry, index) => (
            <button aria-pressed={!hidden.has(index)} className={cn(hidden.has(index) && 'chart-off')} key={index} onClick={() => toggle(index)} type="button">
              <span className="chart-swatch" style={{ background: seriesColor(index) }} />
              {entry.name}
            </button>
          ))}
        </div>
      )}
      <div ref={box}>
        {table ? (
          <div className="chart-table">
            <table>
              <thead>
                <tr>
                  {table.head.map((cell, index) => (
                    <th key={index}>{cell}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, column) => (
                      <td key={column}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          width > 0 && <ChartPlot hidden={hidden} ref={svg} spec={spec} values={values} width={width} />
        )}
      </div>
      {spec.params.length > 0 && (
        <div className="chart-sliders">
          {spec.params.map(param => (
            <label htmlFor={`${sliders}${param.name}`} key={param.name}>
              <span className="chart-param">{param.name}</span>
              <input
                id={`${sliders}${param.name}`}
                max={param.max}
                min={param.min}
                onChange={event => setValues(current => ({ ...current, [param.name]: Number(event.target.value) }))}
                step={param.step}
                type="range"
                value={values[param.name]}
              />
              <output>{formatValue(values[param.name]!)}</output>
            </label>
          ))}
        </div>
      )}
    </figure>
  )
}
