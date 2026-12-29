import { useMemo, useState } from 'react'

import { pick, type Raw } from '../fields'
import { DrawFrame, say, StepPlayer, useKo, useSteps } from '../frame'
import type { DrawProps } from '../index'

import { Segments } from './parts'
import { type Entry, readEntries, teach, tidyText } from './words'

export function readSteps(raw: Raw): Entry[] {
  const entries = readEntries(pick(raw, 'steps', 'items', 'step', 'stages', 'phases', 'instructions', 'list', 'data', 'text', '단계', '순서', '과정'), 40)

  if (entries.length === 0) {
    throw teach('There are no "steps"', '{"type":"steps","steps":[["물 끓이기","냄비에 물 500ml"],["면 넣기","4분"]]}')
  }

  return entries.map(entry => ({ ...entry, extra: entry.extra || tidyText(entry.raw && pick(entry.raw, 'time', 'duration', 'minutes', 'when', '시간')) }))
}

/** Things to do in order: all of them to read, or one at a time to follow. */
export default function Steps({ raw }: DrawProps) {
  const ko = useKo()
  const entries = useMemo(() => readSteps(raw), [raw])
  const [look, setLook] = useState<'all' | 'one'>('all')
  const steps = useSteps(entries.length, 2600)
  const now = entries[steps.at]!

  const controls = entries.length > 1 && (
    <div className="draw-steps-tools">
      <Segments
        label={say(ko, '보는 방법', 'View')}
        names={[
          ['all', say(ko, '모두', 'All')],
          ['one', say(ko, '하나씩', 'One by one')]
        ]}
        now={look}
        onChange={setLook}
      />
      {look === 'one' && <StepPlayer steps={steps} />}
    </div>
  )

  return (
    <DrawFrame controls={controls} note={tidyText(raw.note)} onReset={look === 'one' && steps.onReset} title={tidyText(raw.title)}>
      {look === 'one' ? (
        // Every step is laid out in the same place, so the card keeps the height of the longest.
        <div className="draw-step-stage">
          {entries.map((entry, at) => (
            <div aria-hidden={entry !== now} className="draw-step-card" data-now={entry === now || undefined} key={at}>
              <span className="draw-step-big">{at + 1}</span>
              <StepText entry={entry} />
            </div>
          ))}
        </div>
      ) : (
        <ol className="draw-steps">
          {entries.map((entry, at) => (
            <li key={at}>
              <span aria-hidden="true" className="draw-step-number">
                {at + 1}
              </span>
              <StepText entry={entry} />
            </li>
          ))}
        </ol>
      )}
    </DrawFrame>
  )
}

function StepText({ entry }: { entry: Entry }) {
  return (
    <div className="draw-step-text">
      <div className="draw-step-name">
        <span>{entry.name}</span>
        {entry.extra && <span className="draw-count">{entry.extra}</span>}
      </div>
      {entry.text && <p>{entry.text}</p>}
    </div>
  )
}
