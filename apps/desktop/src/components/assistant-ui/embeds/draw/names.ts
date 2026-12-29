/**
 * The kinds of drawing, by the name a model writes. Light on purpose: the transcript asks here whether a block is a
 * drawing before any of the drawing code is loaded.
 */

export type Kind =
  | 'bars' | 'binomial' | 'box' | 'calc' | 'cards' | 'compare' | 'cycle' | 'flow' | 'fraction' | 'funnel' | 'gauge' | 'geometry'
  | 'heatmap' | 'histogram' | 'normal' | 'numberline' | 'plane' | 'proscons' | 'quadrant' | 'quiz' | 'radar' | 'schedule' | 'search'
  | 'sim' | 'solid' | 'sort' | 'stat' | 'steps' | 'surface' | 'table' | 'timeline' | 'transform' | 'tree' | 'unitcircle' | 'vectors'
  | 'venn' | 'waterfall'

/** Every accepted spelling. A figure or simulation named directly ("triangle", "pendulum") goes to the kind that draws it. */
const NAMES: Record<Kind, string> = {
  bars: 'line area bar bars column pie donut doughnut scatter bubble chart linechart barchart piechart',
  binomial: 'binomial binomialdistribution',
  box: 'box boxplot',
  calc: 'calc calculator formula calculation',
  cards: 'cards flashcards flashcard card',
  compare: 'compare comparison versus vs',
  cycle: 'cycle circular loop',
  flow: 'flow flowchart process network diagram',
  fraction: 'fraction fractions',
  funnel: 'funnel',
  gauge: 'gauge progress meter',
  geometry: 'geometry triangle circle rectangle square polygon parallelogram trapezoid rhombus ellipse angle shape shapes figure hexagon pentagon octagon heptagon sector semicircle kite quadrilateral righttriangle',
  heatmap: 'heatmap heat matrixmap',
  histogram: 'histogram hist distribution',
  normal: 'normal normaldistribution gaussian bell',
  numberline: 'numberline inequality interval',
  plane: 'function functions graph plot plane curve equation polar parametric implicit',
  proscons: 'proscons prosandcons pros',
  quadrant: 'quadrant matrix2x2 quadrants',
  quiz: 'quiz question questions test',
  radar: 'radar spider radarchart',
  schedule: 'schedule gantt',
  search: 'search binarysearch linearsearch',
  sim: 'sim simulation projectile pendulum spring wave waves refraction lens orbit gear gears dice coin coins',
  solid: 'solid cube cuboid box3d cylinder cone sphere pyramid prism frustum tetrahedron',
  sort: 'sort sorting bubblesort quicksort mergesort insertionsort selectionsort',
  stat: 'stat stats kpi numbers metrics',
  steps: 'steps step stepper howto procedure',
  surface: 'surface surface3d plot3d 3d',
  table: 'table datatable grid',
  timeline: 'timeline history chronology',
  transform: 'transform matrix lineartransform',
  tree: 'tree mindmap hierarchy org orgchart',
  unitcircle: 'unitcircle trig trigonometry',
  vectors: 'vector vectors',
  venn: 'venn venndiagram',
  waterfall: 'waterfall'
}

const BY_NAME = new Map<string, Kind>(Object.entries(NAMES).flatMap(([kind, names]) => names.split(' ').map(name => [name, kind as Kind] as const)))

const plain = (name: string) => name.toLowerCase().replace(/[\s_-]+/g, '')

export const kindNamed = (name: string): Kind | undefined => BY_NAME.get(plain(name))

export const KINDS = Object.keys(NAMES) as Kind[]

/** Fences that are always ours, and those that are ours only when the text says so. */
const OURS = new Set(['chart', 'draw', 'drawing'])
const TYPE = /(?:^|[{,\n])\s*["'“]?(?:type|kind|종류|유형)["'”]?\s*[:=：]\s*["'“]?([a-zA-Z0-9 _-]{2,24})/

/**
 * A page the model wrote to be tried out, under the name it was taught (```visual) or, out of habit, as ```html: a
 * fragment with something in it that runs or is drawn. A whole document is a file and keeps its own card.
 */
export const isPage = (language: string | undefined, code: string): boolean => {
  const fence = plain(language ?? '')

  return fence === 'visual' || (fence === 'html' && !/<!doctype|<html[\s>]|<head[\s>]/i.test(code) && /<(?:script|canvas)\b/i.test(code))
}

/** Whether a fenced block is a drawing. A ```json block counts only when it names a kind and nothing says it is code. */
export function isDrawing(language: string | undefined, code: string): boolean {
  const fence = plain(language ?? '')

  if (OURS.has(fence)) {
    return true
  }

  if (fence !== 'json' && fence !== 'json5' && fence !== 'yaml' && !BY_NAME.has(fence)) {
    return false
  }

  const named = TYPE.exec(code.slice(0, 2000))?.[1]
  const kind = named ? kindNamed(named) : undefined

  if (fence === 'json' || fence === 'json5' || fence === 'yaml') {
    return Boolean(kind) && /^\s*[{t"']/.test(code) && !/"(?:datasets|\$schema|options|properties)"/.test(code)
  }

  return Boolean(kind) || /^\s*\{/.test(code)
}
