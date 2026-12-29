import { Fragment, useMemo, useState } from 'react'

import { cn } from '@/lib/utils'

import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'

import { Mark, ScrollBox, Switch } from './parts'
import { compareLook, type CompareRow, readCompare } from './read-compare'
import { isBlank, tidyText, yesNo, yesNoWord } from './words'

/** Things side by side, one feature per row. */
export default function Compare({ raw }: DrawProps) {
  const ko = useKo()
  const spec = useMemo(() => readCompare(raw), [raw])
  const [differing, setDiffering] = useState(false)
  const alike = spec.rows.filter(row => row.same).length
  const rows = differing ? spec.rows.filter(row => !row.same) : spec.rows
  const named = rows.some(row => row.name)
  const badge = say(ko, '추천', 'Best')

  const value = (row: CompareRow, item: number) => <Cell best={row.best === item} key={item} ko={ko} length={row.lengths?.[item] ?? null} marks={row.marks} value={row.cells[item]!} />

  const heading = (item: number) => (
    <span className="draw-compare-name">
      {spec.items[item]}
      {spec.best === item && <span className="draw-badge">{badge}</span>}
    </span>
  )

  return (
    <DrawFrame
      controls={
        spec.rows.length > 5 &&
        alike > 0 &&
        alike < spec.rows.length && (
          <Switch on={differing} onChange={setDiffering}>
            {say(ko, `다른 점만 보기 (같은 항목 ${alike}개 숨김)`, `Only differences (hides ${alike} the same)`)}
          </Switch>
        )
      }
      note={tidyText(raw.note)}
      table={() => ({ head: ['', ...spec.items], rows: spec.rows.map(row => [row.name, ...row.cells.map(cell => cell.replace(/\n/g, ', '))]) })}
      title={tidyText(raw.title)}
    >
      {width => {
        const look = compareLook(width, spec.items.length)

        if (look === 'cards') {
          return (
            <div className="draw-compare-cards">
              {spec.items.map((_name, item) => (
                <section className={cn(spec.best === item && 'draw-best')} key={item}>
                  <h4>{heading(item)}</h4>
                  <dl>
                    {rows.map((row, at) => (
                      <Fragment key={at}>
                        <dt>{row.name}</dt>
                        <dd>{value(row, item)}</dd>
                      </Fragment>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          )
        }

        const beside = look !== 'stacked' && named
        const side = beside ? Math.min(160, width * 0.24) : 0
        // Half a column at the edge says that there is more to the right.
        const column = (width - side) / (Math.max(1, Math.floor((width - side) / 124 - 0.5)) + 0.5)
        const Box = look === 'scroll' ? ScrollBox : 'div'

        return (
          <Box className={cn('draw-compare', `draw-${look}`)}>
            <table style={look === 'scroll' ? { width: side + column * spec.items.length } : undefined}>
              <colgroup>
                {beside && <col style={{ width: side }} />}
                {spec.items.map((_name, item) => (
                  <col key={item} style={look === 'scroll' ? { width: column } : undefined} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  {beside && <td />}
                  {spec.items.map((_name, item) => (
                    <th className={cn(spec.best === item && 'draw-best')} key={item} scope="col">
                      {heading(item)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, at) => (
                  <Fragment key={at}>
                    {!beside && row.name && (
                      <tr className="draw-compare-over">
                        <th colSpan={spec.items.length} scope="rowgroup">
                          {row.name}
                        </th>
                      </tr>
                    )}
                    <tr>
                      {beside && <th scope="row">{row.name}</th>}
                      {spec.items.map((_name, item) => (
                        <td className={cn(spec.best === item && 'draw-best')} key={item}>
                          {value(row, item)}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </Box>
        )
      }}
    </DrawFrame>
  )
}

function Cell({ best, ko, length, marks, value }: { best: boolean; ko: boolean; length: null | number; marks: boolean; value: string }) {
  if (isBlank(value)) {
    return <span className="draw-faint">–</span>
  }

  const said = marks ? yesNo(value) : null

  if (said !== null) {
    return (
      <span className="draw-yesno">
        <Mark kind={said ? 'yes' : 'no'} />
        {yesNoWord(value, ko)}
      </span>
    )
  }

  const points = value.split('\n')

  return (
    <>
      {points.length > 1 ? (
        <ul className="draw-points">
          {points.map((point, at) => (
            <li key={at}>{point}</li>
          ))}
        </ul>
      ) : (
        <span className={cn(best && 'draw-strong')}>{value}</span>
      )}
      {best && <span className="draw-badge">{ko ? '우세' : 'Better'}</span>}
      {length !== null && (
        <span aria-hidden="true" className="draw-length">
          <span style={{ width: `${Math.max(length * 100, length > 0 ? 1.5 : 0)}%` }} />
        </span>
      )}
    </>
  )
}
