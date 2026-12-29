'use client'

import { useStore } from '@nanostores/react'
import { type ComponentType, lazy, type LazyExoticComponent, type ReactNode, Suspense } from 'react'

import { isOwnBuild } from '@/lib/brand'
import { $drawings } from '@/store/drawings'

import { isDrawing, isPage } from './draw/names'
import { RichBoundary } from './rich-boundary'
import type { RichFenceProps } from './types'

// Root renderer for fenced code blocks: a language → lazy-renderer table. Each
// renderer is split and loaded only when a block of that language appears. The
// Mermaid renderer defers its heavier runtime import until after its source
// fallback has had a chance to paint.
const LAZY_FENCE: Record<string, LazyExoticComponent<ComponentType<RichFenceProps>>> = {
  listing: lazy(() => import('./listing-embed')),
  mermaid: lazy(() => import('./mermaid-embed')),
  svg: lazy(() => import('./svg-embed')),
  visual: lazy(() => import('./visual-embed'))
}

// Charts, figures, boards and small simulations written as a few fields (draw/names.ts says which blocks these are).
const Draw = lazy(() => import('./draw-embed'))

export const RICH_FENCE_LANGUAGES: ReadonlySet<string> = new Set([...Object.keys(LAZY_FENCE), 'chart'])

interface RichCodeBlockProps extends RichFenceProps {
  /** Rendered for unhandled languages, while the chunk loads, and on failure
   *  (typically the normal syntax-highlighted code block). */
  fallback: ReactNode
  language?: string
}

export function RichCodeBlock({ code, fallback, language, streaming }: RichCodeBlockProps) {
  const on = useStore($drawings)

  // Switched off in Settings > Chat: the block is shown as the text it is.
  const page = language?.toLowerCase() === 'visual' || (isOwnBuild() && isPage(language, code))

  if (!on.pages && page) {
    return <>{fallback}</>
  }

  if (on.drawings && isDrawing(language, code)) {
    return (
      <RichBoundary fallback={fallback} resetKey={code} streaming={streaming}>
        <Suspense fallback={fallback}>
          <Draw code={code} language={language} streaming={streaming} />
        </Suspense>
      </RichBoundary>
    )
  }

  const Renderer = language ? LAZY_FENCE[page ? 'visual' : language.toLowerCase()] : undefined

  if (!Renderer) {
    return <>{fallback}</>
  }

  return (
    <RichBoundary fallback={fallback} resetKey={code} streaming={streaming}>
      <Suspense fallback={fallback}>
        <Renderer code={code} streaming={streaming} />
      </Suspense>
    </RichBoundary>
  )
}
