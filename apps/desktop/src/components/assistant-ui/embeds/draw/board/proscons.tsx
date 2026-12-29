import { useMemo } from 'react'

import { cn } from '@/lib/utils'

import { pick } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'

import { Mark } from './parts'
import { readProsCons } from './read-proscons'
import { type Entry, tidyText } from './words'

/** What speaks for a thing and what speaks against it. */
export default function ProsCons({ raw }: DrawProps) {
  const ko = useKo()
  const weighings = useMemo(() => readProsCons(raw), [raw])
  const verdict = tidyText(pick(raw, 'conclusion', 'verdict', 'summary', 'result', '결론', '요약'))

  const side = (kind: 'minus' | 'plus', entries: Entry[]) =>
    entries.length > 0 && (
      <section>
        <h5>
          <Mark kind={kind} />
          {kind === 'plus' ? say(ko, '장점', 'Pros') : say(ko, '단점', 'Cons')}
          <span className="draw-count">{entries.length}</span>
        </h5>
        <ul>
          {entries.map((entry, at) => (
            <li key={at}>
              {entry.name}
              {entry.text && <p>{entry.text}</p>}
            </li>
          ))}
        </ul>
      </section>
    )

  return (
    <DrawFrame note={tidyText(raw.note)} summary={verdict} title={tidyText(raw.title)}>
      {width =>
        weighings.map((weighing, at) => (
          <div className="draw-weighing" key={at}>
            {weighing.name && <h4>{weighing.name}</h4>}
            <div className={cn('draw-sides', width >= 440 && weighing.pros.length > 0 && weighing.cons.length > 0 && 'draw-two')}>
              {side('plus', weighing.pros)}
              {side('minus', weighing.cons)}
            </div>
          </div>
        ))
      }
    </DrawFrame>
  )
}
