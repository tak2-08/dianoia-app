import { isRaw, pick, type Raw, text } from '../fields'

import { squash } from './read-table'
import { NAMES, teach, tidyText } from './words'

const MOST_NODES = 60
const MOST_LINKS = 120
const EXAMPLE = '{"type":"flow","links":["주문 -> 결제","결제 -> 포장: 승인","결제 -> 취소: 실패"]}'

export type NodeLook = 'ask' | 'box' | 'end'

export interface FlowNode {
  look: NodeLook
  name: string
}

export interface FlowLink {
  /** Whether it points both ways. */
  both: boolean
  from: number
  label: string
  to: number
}

export interface Flow {
  /** The direction the block asks for, if any. */
  across: boolean | null
  links: FlowLink[]
  nodes: FlowNode[]
}

/* The ways an arrow is written, the longer ones first:  --label-->   -->|label|   <->   ->  →  */
const ARROW = /\s*-{2,}\s*([^\s\->|<][^>|<]{0,60}?)\s*-+>\s*|\s*[-=]+>\s*\|([^|]{0,60})\|\s*|\s*(<[-=]+>|↔|⇔|⟷)\s*|\s*(?:[-=.~–—]+>|[→➜➔⇒⟶▶])\s*/g

interface Hop {
  both: boolean
  from: string
  label: string
  to: string
}

/** "A -> B: 승인 -> C" as its links. */
export function readChain(line: string): Hop[] {
  const parts: { both: boolean; label: string; name: string }[] = []
  // ">" alone only when the line has no real arrow in it.
  const written = line.search(ARROW) < 0 ? line.replace(/\s+>\s+/g, ' -> ') : line
  let at = 0
  let label = ''
  let both = false

  for (const match of written.matchAll(ARROW)) {
    parts.push({ both, label, name: written.slice(at, match.index) })
    label = (match[1] ?? match[2] ?? '').trim()
    both = Boolean(match[3])
    at = match.index + match[0].length
  }

  parts.push({ both, label, name: written.slice(at) })

  const read = parts.map((part, index) => {
    const name = tidyText(part.name).replace(/^["']|["']$/g, '')
    // What follows the colon belongs to the link that leads here.
    const split = index > 0 && !part.label ? /^(.+?)\s*[:：](?!\d|\/\/)\s*(.+)$/.exec(name) : null

    return split ? { ...part, label: split[2]!, name: split[1]! } : { ...part, name }
  })

  // "A & B -> C" stands for both.
  const names = (name: string) => (/\s&\s/.test(name) ? name.split(/\s+&\s+/) : [name]).filter(Boolean)

  return read.slice(1).flatMap((part, index) => names(read[index]!.name).flatMap(from => names(part.name).map(to => ({ both: part.both, from, label: part.label, to }))))
}

const ASKS = /decision|condition|diamond|rhombus|branch|question|판단|조건|분기|선택/i
const ENDS = /^(?:시작|start|begin|끝|종료|end|stop|finish|완료)$/i

/** A name as Mermaid writes it, "A[주문]" or "B{결제?}": its short name, its text and its shape. */
function mermaid(name: string): { key: string; look: NodeLook | null; name: string } {
  const match = /^([\w-]{1,24})\s*(\[|\{|\(\(|\(\[)\s*(.+?)\s*(?:\]\)|\)\)|\]|\})$/.exec(name)

  return match ? { key: match[1]!, look: match[2] === '{' ? 'ask' : match[2]!.startsWith('(') ? 'end' : null, name: tidyText(match[3]).replace(/^["']|["']$/g, '') } : { key: name, look: null, name }
}

export function readFlow(raw: Raw): Flow {
  const nodes: FlowNode[] = []
  const places = new Map<string, number>()
  const links: FlowLink[] = []

  const node = (given: string, look?: string): null | number => {
    const read = mermaid(tidyText(given))
    const key = squash(read.key)

    if (!key) {
      return null
    }

    let at = places.get(key)

    if (at === undefined) {
      if (nodes.length >= MOST_NODES) {
        return null
      }

      at = nodes.length
      nodes.push({ look: 'box', name: read.name })
      places.set(key, at)
    } else if (read.name !== read.key) {
      nodes[at]!.name = read.name
    }

    const shape = `${look ?? ''}`

    if (read.look || shape) {
      nodes[at]!.look = read.look ?? (ASKS.test(shape) ? 'ask' : /start|end|terminal|oval|round|pill/i.test(shape) ? 'end' : nodes[at]!.look)
    }

    return at
  }

  const link = ({ both, from, label, to }: Hop) => {
    const a = node(from)
    const b = node(to)

    if (a !== null && b !== null && links.length < MOST_LINKS && !links.some(other => other.from === a && other.to === b && other.label === label)) {
      links.push({ both, from: a, label, to: b })
    }
  }

  const nodesGiven = pick(raw, 'nodes', 'boxes', 'states', 'vertices', '노드')
  const pending: Hop[] = []
  const listed: string[] = []

  for (const [at, entry] of (isRaw(nodesGiven) ? Object.entries(nodesGiven).map(([id, value]) => (isRaw(value) ? { id, ...value } : { id, name: value })) : Array.isArray(nodesGiven) ? nodesGiven : []).entries()) {
    if (isRaw(entry)) {
      const name = tidyText(pick(entry, 'label', 'name', 'text', 'title', 'id'))
      const id = text(pick(entry, 'id', 'key')) || name || String(at)
      const place = node(id, text(pick(entry, 'type', 'shape')))

      if (place !== null) {
        nodes[place]!.name = name || id
        places.set(squash(name || id), place)
        listed.push(id)
      }

      const next = pick(entry, 'next', 'to', 'links', 'edges', 'children', 'targets')

      for (const to of Array.isArray(next) ? next : next === undefined ? [] : isRaw(next) ? Object.entries(next).map(([label, target]) => ({ label, to: target })) : text(next).split(/\s*,\s*/)) {
        pending.push({ both: false, from: id, label: isRaw(to) ? tidyText(pick(to, 'label', 'text', 'condition')) : '', to: text(isRaw(to) ? pick(to, 'to', 'target', 'id', 'name') : to) })
      }
    } else if (text(entry)) {
      node(text(entry))
      listed.push(mermaid(tidyText(entry)).key)
    }
  }

  const given = pick(raw, 'links', 'edges', 'connections', 'arrows', 'relations', 'transitions', 'flow', 'steps', 'items', 'data', 'path', 'text', '연결', '흐름', '단계')
  const hops: Hop[] = []
  const alone: string[] = []

  const read = (entry: unknown, name = ''): void => {
    if (typeof entry === 'string') {
      for (const line of entry.split(/\n|;|,(?=[^,]*(?:->|→))/)) {
        const found = readChain(line.trim())

        if (found.length > 0) {
          hops.push(...found)
        } else if (line.trim()) {
          alone.push(line.trim())
        }
      }
    } else if (Array.isArray(entry)) {
      const [from, to, label] = entry.map(value => text(isRaw(value) ? pick(value, ...NAMES, 'id') : value))

      if (from && to) {
        hops.push({ both: false, from, label: tidyText(label), to })
      } else if (from) {
        read(from)
      }
    } else if (isRaw(entry)) {
      const from = pick(entry, 'from', 'source', 'start', 'src', 'a')
      const to = pick(entry, 'to', 'target', 'end', 'dst', 'dest', 'b', 'next')
      const label = tidyText(pick(entry, 'label', 'text', 'name', 'condition', 'title', 'when'))

      if (from !== undefined && to !== undefined) {
        for (const source of Array.isArray(from) ? from : [from]) {
          for (const target of Array.isArray(to) ? to : [to]) {
            hops.push({ both: entry.both === true || entry.bidirectional === true, from: text(source), label, to: text(target) })
          }
        }
      } else if (label) {
        alone.push(label)
      }
    } else if (name) {
      alone.push(name)
    }
  }

  if (isRaw(given)) {
    // {"주문": "결제", "결제": ["포장", "취소"]}
    Object.entries(given).forEach(([from, to]) => (Array.isArray(to) ? to : [to]).forEach(target => hops.push({ both: false, from, label: '', to: text(target) })))
  } else {
    ;(Array.isArray(given) ? given : [given]).forEach(entry => read(entry))
  }

  // Edges may name their nodes by place in the list.
  const byPlace = listed.length > 0 && hops.length > 0 && hops.every(hop => /^\d+$/.test(hop.from) && /^\d+$/.test(hop.to)) && !hops.every(hop => places.has(hop.from) && places.has(hop.to))
  const named = (name: string) => (byPlace ? (listed[Number(name)] ?? name) : name)
  ;[...pending, ...hops].forEach(hop => link({ ...hop, from: named(hop.from), to: named(hop.to) }))

  // Steps without a single arrow follow one another.
  if (links.length === 0) {
    const chain = listed.length > 1 ? listed : alone
    chain.slice(1).forEach((to, at) => link({ both: false, from: chain[at]!, label: '', to }))
  }

  if (links.length === 0) {
    throw teach('A flow needs "links" between things', EXAMPLE)
  }

  const heading = text(pick(raw, 'direction', 'dir', 'orientation', 'layout', 'rankdir')).toLowerCase()

  return {
    across: /^(?:lr|rl|right|across|horizontal|가로)/.test(heading) ? true : /^(?:td|tb|down|vertical|세로)/.test(heading) ? false : null,
    links,
    nodes: nodes.map(entry => ({ ...entry, look: entry.look !== 'box' ? entry.look : /[?？]$/.test(entry.name) ? 'ask' : ENDS.test(entry.name) ? 'end' : 'box' }))
  }
}
