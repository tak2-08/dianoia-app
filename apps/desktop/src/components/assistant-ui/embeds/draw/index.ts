import { type ComponentType, createElement, lazy, type LazyExoticComponent } from 'react'

import { isRaw, pick, type Raw, text, tidy } from './fields'
import { useKo } from './frame'
import { readLoose } from './loose'
import { type Kind, kindNamed } from './names'
import { speak } from './plot'

export interface DrawProps {
  raw: Raw
  /** The name the model used, in lower case without separators: "triangle" for a geometry block. */
  type: string
}

type Loader = LazyExoticComponent<ComponentType<DrawProps>>

/** Loads a drawing, and has its numbers written in the language of the app: 만 or K, whatever the computer speaks. */
const load = (from: () => Promise<{ default: ComponentType<DrawProps> }>): Loader =>
  lazy(async () => {
    const { default: Draw } = await from()

    return {
      default: function Spoken(props: DrawProps) {
        speak(useKo())

        return createElement(Draw, props)
      }
    }
  })

/** Each kind is its own chunk, loaded the first time one is drawn. A drawing throws when it cannot read its block. */
export const DRAWINGS: Record<Kind, Loader> = {
  bars: load(() => import('./charts/bars')),
  binomial: load(() => import('./charts/binomial')),
  box: load(() => import('./charts/box')),
  calc: load(() => import('./play/calc')),
  cards: load(() => import('./play/cards')),
  compare: load(() => import('./board/compare')),
  cycle: load(() => import('./board/cycle')),
  flow: load(() => import('./board/flow')),
  fraction: load(() => import('./math/fraction')),
  funnel: load(() => import('./charts/funnel')),
  gauge: load(() => import('./charts/gauge')),
  geometry: load(() => import('./math/geometry')),
  heatmap: load(() => import('./charts/heatmap')),
  histogram: load(() => import('./charts/histogram')),
  normal: load(() => import('./charts/normal')),
  numberline: load(() => import('./math/numberline')),
  plane: load(() => import('./math/plane')),
  proscons: load(() => import('./board/proscons')),
  quadrant: load(() => import('./board/quadrant')),
  quiz: load(() => import('./play/quiz')),
  radar: load(() => import('./charts/radar')),
  schedule: load(() => import('./board/schedule')),
  search: load(() => import('./play/search')),
  sim: load(() => import('./play/sim')),
  solid: load(() => import('./math/solid')),
  sort: load(() => import('./play/sort')),
  stat: load(() => import('./charts/stat')),
  steps: load(() => import('./board/steps')),
  surface: load(() => import('./math/surface')),
  table: load(() => import('./board/table')),
  timeline: load(() => import('./board/timeline')),
  transform: load(() => import('./math/transform')),
  tree: load(() => import('./board/tree')),
  unitcircle: load(() => import('./math/unitcircle')),
  vectors: load(() => import('./math/vectors')),
  venn: load(() => import('./board/venn')),
  waterfall: load(() => import('./charts/waterfall'))
}

export interface Drawing extends DrawProps {
  kind: Kind
}

const plain = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, '')

/** What a block without a usable type must be, from the fields only one kind has. */
function guess(raw: Raw): string {
  const has = (...names: string[]) => names.some(name => raw[name] !== undefined)

  if (has('pros', 'cons')) {
    return 'proscons'
  }

  if (has('questions') || (has('options') && has('answer'))) {
    return 'quiz'
  }

  if (has('events')) {
    return 'timeline'
  }

  if (has('links', 'edges')) {
    return 'flow'
  }

  if (has('columns', 'headers') && has('rows', 'data')) {
    return 'table'
  }

  if (has('sets')) {
    return 'venn'
  }

  if (has('results', 'outputs')) {
    return 'calc'
  }

  if (has('shapes')) {
    return 'geometry'
  }

  if (has('expr', 'expression', 'equation', 'function')) {
    return 'function'
  }

  if (has('steps')) {
    return 'steps'
  }

  const first = Array.isArray(raw.series) ? raw.series[0] : undefined

  return typeof first === 'string' ? 'function' : has('series', 'datasets', 'labels', 'values', 'data', 'x') ? 'bar' : ''
}

/** The block's own fields, out of any wrapper: {"chart": {…}}, {"type": "chart", "spec": {…}}. */
function unwrap(raw: Raw): Raw {
  const keys = Object.keys(raw)

  if (keys.length === 1 && isRaw(raw[keys[0]!])) {
    const inner = raw[keys[0]!] as Raw

    return { ...(kindNamed(keys[0]!) && !inner.type ? { type: keys[0] } : {}), ...inner }
  }

  const inner = pick(raw, 'spec', 'config', 'chart', 'content')

  return isRaw(inner) && !kindNamed(text(raw.type)) ? { ...raw, ...inner } : raw
}

/** ECharts and Plotly put the title in an object and the type in each series. */
function plainFields(raw: Raw): Raw {
  const title = raw.title ?? (isRaw(raw.layout) ? raw.layout.title : undefined)
  const first = [raw.series, raw.data].map(entry => (Array.isArray(entry) ? entry[0] : undefined)).find(entry => isRaw(entry) && kindNamed(text(entry.type)))

  return {
    ...raw,
    ...(isRaw(title) ? { title: text(pick(title, 'text', 'name')) } : title === undefined ? {} : { title }),
    ...(isRaw(first) && !text(raw.type) ? { type: first.type } : {})
  }
}

/** The drawings a block asks for: one, or several written as a list. Throws, in words a model can act on. */
export function readDrawings(source: string, fence = ''): Drawing[] {
  const read = tidy(readLoose(source))
  const blocks = Array.isArray(read) ? read.filter(isRaw) : isRaw(read) ? [read] : []

  if (blocks.length === 0) {
    throw new Error('The block is not a JSON object')
  }

  return blocks.slice(0, 12).map(block => {
    const raw = plainFields(unwrap(block))
    const given = text(raw.type)
    const named = kindNamed(given) ? given : kindNamed(fence) && !['chart', 'graph'].includes(plain(fence)) ? fence : guess(raw)
    const kind = kindNamed(named)

    if (!kind) {
      throw new Error(given ? `There is no drawing of type "${given}"` : 'The block has no "type"')
    }

    // "chart" and "graph" say nothing about which: the fields do.
    const vague = ['chart', 'graph', 'plot', 'diagram', 'distribution'].includes(plain(named)) ? kindNamed(guess(raw)) : undefined

    return { kind: vague ?? kind, raw, type: plain(vague ? guess(raw) : named) }
  })
}
