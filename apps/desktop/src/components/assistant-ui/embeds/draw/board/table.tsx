import { useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

import { pick } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'

import { ScrollBox, Switch } from './parts'
import { barsOf, readTable, sortedRows, type Sorting } from './read-table'
import { isBlank, measure, tidyText } from './words'

const FILTER_FROM = 9

/** Rows and columns, in the reader's order until a heading is pressed. */
export default function TableBoard({ raw }: DrawProps) {
  const ko = useKo()
  const spec = useMemo(() => readTable(raw, ko), [ko, raw])
  const [sorting, setSorting] = useState<null | Sorting>(null)
  const [filter, setFilter] = useState('')
  const [barred, setBarred] = useState(false)
  const order = useMemo(() => sortedRows(spec, sorting, filter), [filter, sorting, spec])
  const numeric = spec.columns.some((column, at) => at > 0 && column.barred)
  const bars = useMemo(() => (barred ? spec.columns.map((_column, at) => barsOf(spec, at)) : null), [barred, spec])
  const all = spec.rows.length

  // A column of sentences keeps enough width to read them; without this a wide table squeezes them to a word a line.
  const least = useMemo(() => spec.columns.map((column, at) => (column.figures ? undefined : Math.min(at === 0 ? 146 : 112, 24 + Math.max(...spec.rows.slice(0, 60).map(row => measure(row[at]!.slice(0, 40))))))), [spec])

  // Up, down, and back to the order it was written in.
  const press = (column: number) => setSorting(now => (now?.column !== column ? { column, down: false } : now.down ? null : { column, down: true }))
  const sorted = (at: number) => (sorting?.column !== at ? 'none' : sorting.down ? 'descending' : 'ascending')

  const tools = (all >= FILTER_FROM || numeric) && (
    <div className="draw-table-tools">
      {all >= FILTER_FROM && (
        <>
          <input
            aria-label={say(ko, '표에서 찾기', 'Find in the table')}
            className="draw-filter"
            onChange={event => setFilter(event.target.value)}
            placeholder={say(ko, '표에서 찾기', 'Find in the table')}
            type="search"
            value={filter}
          />
          <output aria-live="polite" className="draw-count">
            {filter.trim() ? `${order.length} / ${all}` : say(ko, `${all}행`, `${all} rows`)}
          </output>
        </>
      )}
      {numeric && (
        <Switch on={barred} onChange={setBarred}>
          {say(ko, '막대로 견주기', 'Compare with bars')}
        </Switch>
      )}
    </div>
  )

  return (
    <DrawFrame
      controls={tools || undefined}
      note={tidyText(raw.note)}
      onReset={(sorting !== null || filter !== '') && (() => (setSorting(null), setFilter('')))}
      summary={spec.of > all && say(ko, `모두 ${spec.of}행 가운데 ${all}행만 보입니다`, `Showing ${all} of ${spec.of} rows`)}
      table={() => ({ head: spec.columns.map(column => column.name), rows: order.map(at => spec.rows[at]!) })}
      title={tidyText(pick(raw, 'title', 'name'))}
    >
      <ScrollBox className="draw-table">
        <table>
          <thead>
            <tr>
              {spec.columns.map((column, at) => (
                <th aria-sort={sorted(at)} className={cn(column.figures && 'draw-figures')} key={at} scope="col" style={{ minWidth: least[at] }}>
                  <button onClick={() => press(at)} type="button">
                    <span>{column.name || ' '}</span>
                    <svg aria-hidden="true" height="10" viewBox="0 0 8 10" width="8">
                      <path className="draw-up" d="M1.4 3.8 4 1.2l2.6 2.6" />
                      <path className="draw-down" d="M1.4 6.2 4 8.8l2.6-2.6" />
                    </svg>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.map(row => (
              <tr className={cn(row === spec.last && 'draw-total')} key={row}>
                {spec.columns.map((column, at) => {
                  const cell = spec.rows[row]![at]!
                  const bar = bars?.[at]![row]

                  return at === 0 ? (
                    <th className={cn(column.figures && 'draw-figures')} key={at} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td className={cn(column.figures && 'draw-figures')} key={at}>
                      {bar && <span aria-hidden="true" className="draw-cell-bar" style={{ insetInlineStart: `${bar[0] * 100}%`, width: `${(bar[1] - bar[0]) * 100}%` }} />}
                      {isBlank(cell) ? <span className="draw-faint">–</span> : cell}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {order.length === 0 && <p className="draw-empty">{say(ko, '맞는 행이 없습니다', 'No matching rows')}</p>}
      </ScrollBox>
    </DrawFrame>
  )
}
