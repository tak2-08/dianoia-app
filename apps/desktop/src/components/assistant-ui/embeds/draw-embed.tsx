'use client'

import './draw/draw.css'

import { Component, lazy, type ReactNode, Suspense, useMemo, useRef, useState } from 'react'

import { requestComposerSubmit } from '@/app/chat/composer/focus'
import { useComposerScope } from '@/app/chat/composer/scope'
import { useI18n } from '@/i18n'

import { type Drawing, DRAWINGS, readDrawings } from './draw'
import { DrawKorean } from './draw/frame'
import { isWhole } from './draw/loose'
import type { RichFenceProps } from './types'

const Mermaid = lazy(() => import('./mermaid-embed'))
const MERMAID = /^\s*(?:%%.*\n\s*)*(?:graph\s+(?:TB|TD|BT|RL|LR)\b|flowchart\s|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt\s*\n|journey\s*\n|mindmap\s*\n|timeline\s*\n|pie\s+(?:title|showData)|gitGraph)/

const KOREAN = {
  drawing: '그리는 중',
  failed: '그림을 그리지 못했어요.',
  fix: '고쳐 달라고 하기',
  hide: '원본 숨기기',
  prompt: (type: string, error: string) => `방금 만든 그림${type ? `(type: ${type})` : ''}을 앱이 그리지 못했어: ${error}\n형식을 고쳐서 다시 그려 줘.`,
  source: '원본 보기'
}

const ENGLISH: typeof KOREAN = {
  drawing: 'Drawing',
  failed: 'This could not be drawn.',
  fix: 'Ask for a fix',
  hide: 'Hide source',
  prompt: (type, error) => `The app could not draw the block you just made${type ? ` (type: ${type})` : ''}: ${error}\nPlease correct its format and draw it again.`,
  source: 'Show source'
}

interface DrawRendererProps extends RichFenceProps {
  /** The word after the fence: it may name the kind by itself. */
  language?: string
}

/**
 * A drawing the model described in a few fields and the app draws: charts, maths, figures, boards, small simulations.
 * Text that cannot be read says so and offers to ask for a correction; it never takes the message down.
 */
export default function DrawRenderer({ code, language = '', streaming }: DrawRendererProps) {
  const { locale } = useI18n()
  const korean = locale.startsWith('ko')
  const copy = korean ? KOREAN : ENGLISH

  // What is drawn stays while more is written after it, and keeps what the reader set: the key changes only for other text.
  const drawn = useRef({ code: '', key: '' })

  if (!streaming || isWhole(code)) {
    drawn.current = { code, key: drawn.current.code && code.startsWith(drawn.current.code.trimEnd()) ? drawn.current.key : code }
  }

  const { code: shown, key } = drawn.current

  if (!shown && streaming) {
    return (
      <div aria-label={copy.drawing} className="chart-embed chart-waiting" role="status">
        {copy.drawing}
      </div>
    )
  }

  const waiting = <div className="chart-embed chart-waiting" />

  return (
    <DrawKorean value={korean}>
      <Suspense fallback={waiting}>{MERMAID.test(shown) ? <Mermaid code={shown} streaming={streaming} /> : <Drawings code={shown} copy={copy} key={key} language={language} />}</Suspense>
    </DrawKorean>
  )
}

/** Drawings written one after another as the list they are; anything else as it stands. */
function listed(code: string): string {
  try {
    JSON.parse(code)

    return code
  } catch {
    return /^\s*\{[\s\S]*\}\s*\{/.test(code) && isWhole(code) ? `[${code.replace(/\}\s*(?=\{)/g, '},')}]` : code
  }
}

function Drawings({ code, copy, language }: { code: string; copy: typeof KOREAN; language: string }) {
  const read = useMemo<{ drawings: Drawing[]; error: string }>(() => {
    try {
      return { drawings: readDrawings(listed(code), language), error: '' }
    } catch (error) {
      return { drawings: [], error: error instanceof Error ? error.message : String(error) }
    }
  }, [code, language])

  if (read.error) {
    return <Failed code={code} copy={copy} error={read.error} type="" />
  }

  return read.drawings.map((drawing, index) => {
    const Draw = DRAWINGS[drawing.kind]

    return (
      <DrawBoundary fallback={error => <Failed code={code} copy={copy} error={error} type={drawing.type} />} key={index}>
        <Draw raw={drawing.raw} type={drawing.type} />
      </DrawBoundary>
    )
  })
}

class DrawBoundary extends Component<{ children: ReactNode; fallback: (error: string) => ReactNode }, { error: string }> {
  state = { error: '' }

  static getDerivedStateFromError(error: unknown) {
    return { error: (error instanceof Error && error.message) || 'Unknown error' }
  }

  render() {
    return this.state.error ? this.props.fallback(this.state.error) : this.props.children
  }
}

function Failed({ code, copy, error, type }: { code: string; copy: typeof KOREAN; error: string; type: string }) {
  const { target } = useComposerScope()
  const [open, setOpen] = useState(false)

  return (
    <div className="chart-embed draw draw-failed" role="status">
      <span>{copy.failed}</span>
      <div className="draw-failed-actions">
        <button className="draw-button draw-main" onClick={() => requestComposerSubmit(copy.prompt(type, error.slice(0, 200)), { target })} type="button">
          {copy.fix}
        </button>
        <button aria-expanded={open} className="draw-button" onClick={() => setOpen(!open)} type="button">
          {open ? copy.hide : copy.source}
        </button>
      </div>
      {open && <pre data-selectable-text="true">{code}</pre>}
    </div>
  )
}
