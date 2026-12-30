import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { $chatToolsOffRoute } from '@/app/redesign/chat-tool-panel'
import { useResizeObserver } from '@/hooks/use-resize-observer'
import { openOverviewPane } from '@/store/overview-pane'
import { $proLayout, $proMode, PRO_HEIGHT, type ProDock } from '@/store/pro-meter'

const ProPanel = lazy(() => import('./pro-panel').then(module => ({ default: module.ProPanel })))

// The tool panel can be closed; the readings then stand beside the chat wherever they were put.
const $belowShown = atom(false)
// What a chat needs to stay comfortable to read.
const CHAT_LEAST = 460

/** One of the two places for the PRO panel: at the chat's far edge, or under the tool panel. */
export function ProSlot({ place, shown }: { place: ProDock; shown: boolean }) {
  const on = useStore($proMode)
  const off = useStore($chatToolsOffRoute)
  const { dock, width } = useStore($proLayout)
  const belowShown = useStore($belowShown)
  const stage = useRef<HTMLElement>(null)
  const [room, setRoom] = useState({ height: Infinity, width: Infinity })
  const below = place === 'below'
  // Under the tools it takes three fifths of the column at the most.
  const share = room.height * 0.6
  const here = on && !off && shown && (below ? dock === 'below' : dock === 'side' || !belowShown)

  useEffect(() => {
    if (!below) {
      return
    }

    $belowShown.set(here)

    return () => $belowShown.set(false)
  }, [below, here])

  const measure = useCallback(() => setRoom({ height: stage.current?.clientHeight || Infinity, width: stage.current?.clientWidth || Infinity }), [])
  useResizeObserver(measure, stage)
  useEffect(measure, [here, measure])

  return (
    <>
      <span
        aria-hidden
        hidden
        ref={mark => {
          stage.current = mark?.parentElement ?? null
        }}
      />
      {here && (
        <Suspense fallback={null}>
          <ProPanel narrow={below ? share < PRO_HEIGHT.least : room.width - width < CHAT_LEAST} onBelow={openOverviewPane} place={place} room={below ? share : undefined} />
        </Suspense>
      )}
    </>
  )
}
