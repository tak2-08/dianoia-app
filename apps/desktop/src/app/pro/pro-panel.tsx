import './pro.css'

import { useStore } from '@nanostores/react'
import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { saveDisplaySwitch } from '@/app/pro/save'
import { useI18n } from '@/i18n'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, X } from '@/lib/icons'
import { $proLayout, PRO_HEIGHT, PRO_WIDTH, type ProDock, setProLayout, setProModeFromConfig } from '@/store/pro-meter'

import { type ProCopy, useProCopy } from './copy'
import { Figures, rate, Speed } from './figures'
import { useMachine, useReadings } from './readings'

/** Where the panel would go if it were let go here: over the lower half of the tool panel's column, or beside it. */
export function dockAt(x: number, y: number, tool: DOMRect | null, stage: DOMRect | null): { box: DOMRect; dock: ProDock } | null {
  const column = tool ?? (stage && new DOMRect(stage.right - Math.min(380, stage.width * 0.4), stage.top, Math.min(380, stage.width * 0.4), stage.height))

  if (!column || !stage) {
    return null
  }

  if (x >= column.left && y > column.top + column.height * 0.45) {
    return { box: new DOMRect(column.left, column.top + column.height * 0.55, column.width, column.height * 0.45), dock: 'below' }
  }

  const { width } = $proLayout.get()

  return x > stage.left + stage.width * 0.35 ? { box: new DOMRect((tool ? tool.left : stage.right) - width, stage.top, width, stage.height), dock: 'side' } : null
}

/** A closed tool panel is still in the page, without a size. */
const boxOf = (selector: string) => [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).find(box => box.width > 0) ?? null

/** Dragging the head shows both places and drops the panel into the one under the pointer. */
function useDockDrag(openBelow: () => void) {
  const [over, setOver] = useState<ReturnType<typeof dockAt>>(null)
  const from = useRef<null | { x: number; y: number }>(null)

  const target = (event: ReactPointerEvent) => dockAt(event.clientX, event.clientY, boxOf('[data-pro-column]'), boxOf('[data-pro-stage]'))

  const put = (dock: ProDock) => {
    setProLayout({ dock })

    if (dock === 'below') {
      openBelow()
    }
  }

  return {
    handle: {
      onLostPointerCapture: () => ((from.current = null), setOver(null)),
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.button === 0) {
          from.current = { x: event.clientX, y: event.clientY }
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }
      },
      onPointerMove: (event: ReactPointerEvent) => {
        if (from.current && (over || Math.hypot(event.clientX - from.current.x, event.clientY - from.current.y) > 6)) {
          setOver(target(event) ?? over)
        }
      },
      onPointerUp: (event: ReactPointerEvent) => {
        if (from.current && over) {
          put((target(event) ?? over).dock)
        }

        from.current = null
        setOver(null)
      }
    },
    over,
    put
  }
}

function Resizer({ copy, dock, room }: { copy: ProCopy; dock: ProDock; room: number }) {
  const side = dock === 'side'
  const range = side ? PRO_WIDTH : { ...PRO_HEIGHT, most: Math.max(PRO_HEIGHT.least, Math.min(PRO_HEIGHT.most, Math.round(room))) }
  const size = Math.min(range.most, useStore($proLayout)[side ? 'width' : 'height'])
  const from = useRef<null | { at: number; size: number }>(null)
  const set = (value: number) => setProLayout(side ? { width: value } : { height: value })

  return (
    <div
      aria-label={copy.resize}
      aria-orientation={side ? 'vertical' : 'horizontal'}
      aria-valuemax={range.most}
      aria-valuemin={range.least}
      aria-valuenow={size}
      className="pro-resizer"
      onDoubleClick={() => set(range.usual)}
      onKeyDown={event => {
        const step = { ArrowDown: -16, ArrowLeft: 16, ArrowRight: -16, ArrowUp: 16 }[event.key]

        if (step) {
          event.preventDefault()
          set(size + step)
        }
      }}
      onLostPointerCapture={() => (from.current = null)}
      onPointerDown={event => {
        from.current = { at: side ? event.clientX : event.clientY, size }
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }}
      onPointerMove={event => from.current && set(from.current.size + from.current.at - (side ? event.clientX : event.clientY))}
      role="separator"
      tabIndex={0}
    />
  )
}

// Moving mounts the panel anew in its other place; who moved it with the keyboard goes along.
let focusAfterMove = false

function grip(button: HTMLButtonElement | null) {
  if (button && focusAfterMove) {
    focusAfterMove = false
    button.focus()
  }
}

interface ProPanelProps {
  /** No room for the figures: only the short form. */
  narrow: boolean
  onBelow: () => void
  place: ProDock
  /** The most height it may take under the tool panel. */
  room?: number
}

export function ProPanel({ narrow, onBelow, place, room = Infinity }: ProPanelProps) {
  const copy = useProCopy()
  const ko = useI18n().locale === 'ko'
  const layout = useStore($proLayout)
  const readings = useReadings()
  const machine = useMachine()
  const drag = useDockDrag(onBelow)
  const folded = layout.folded || narrow
  const { live, usage } = readings
  const phase = live ? copy.phases[live.phase] : copy.working
  const speed = live?.tps ?? usage.speed?.last_tps

  const Fold = place === 'side' ? (folded ? ChevronLeft : ChevronRight) : folded ? ChevronUp : ChevronDown

  return (
    <aside
      aria-label={copy.title}
      className="pro-panel"
      data-folded={folded || undefined}
      data-place={place}
      style={folded ? undefined : place === 'side' ? { inlineSize: layout.width } : { blockSize: Math.min(layout.height, room) }}
    >
      {!folded && <Resizer copy={copy} dock={place} room={room} />}
      <header className="pro-head">
        <button
          aria-label={copy.move}
          className="pro-grip"
          onClick={event => {
            // Not from a pointer: the keyboard, a screen reader or a voice command.
            if (event.detail === 0) {
              focusAfterMove = true
              drag.put(place === 'side' ? 'below' : 'side')
            }
          }}
          ref={grip}
          title={copy.move}
          type="button"
          {...drag.handle}
        >
          <span aria-live="polite">{readings.busy ? phase : copy.title}</span>
        </button>
        {!narrow && (
          <button aria-label={folded ? copy.unfold : copy.fold} className="pro-tool" onClick={() => setProLayout({ folded: !layout.folded })} title={folded ? copy.unfold : copy.fold} type="button">
            <Fold />
          </button>
        )}
        {!folded && (
          <button
            aria-label={copy.close}
            className="pro-tool"
            onClick={() => {
              setProModeFromConfig({ pro_mode: false })
              void saveDisplaySwitch('pro_mode', false)
            }}
            title={copy.close}
            type="button"
          >
            <X />
          </button>
        )}
      </header>
      {folded ? (
        <div className="pro-brief">
          <span title={copy.speed}>
            <b>{speed === undefined ? '–' : rate(speed)}</b>
            {copy.tps}
          </span>
          {typeof machine?.gpu_percent === 'number' && (
            <span>
              <b>{Math.round(machine.gpu_percent)}%</b>
              {copy.gpu}
            </span>
          )}
          {machine && (
            <span>
              <b>{Math.round(machine.cpu_percent)}%</b>
              {copy.cpu}
            </span>
          )}
        </div>
      ) : (
        <div className="pro-body">
          <Speed copy={copy} ko={ko} readings={readings} />
          <Figures copy={copy} ko={ko} machine={machine} readings={readings} />
        </div>
      )}
      {drag.over &&
        createPortal(
          <div className="pro-drop" style={{ blockSize: drag.over.box.height, inlineSize: drag.over.box.width, insetBlockStart: drag.over.box.top, insetInlineStart: drag.over.box.left }} />,
          document.body
        )}
    </aside>
  )
}
