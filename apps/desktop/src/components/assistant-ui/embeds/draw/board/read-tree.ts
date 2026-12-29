import { isRaw, pick, type Raw, text } from '../fields'

import { readChain } from './read-flow'
import { squash } from './read-table'
import { NAMES, teach, tidyText } from './words'

const MOST = 300
const DEEPEST = 12
const CHILDREN = ['children', 'child', 'items', 'nodes', 'branches', 'sub', 'subs', 'subtopics', 'topics', 'leaves', '하위', '자식', '가지']
const ABOUT = ['text', 'description', 'desc', 'detail', 'note', 'role', 'value']
const EXAMPLE = '{"type":"tree","root":"동물","children":[{"name":"척추동물","children":["포유류","조류"]},"무척추동물"]}'

export interface Branch {
  about: string
  children: Branch[]
  /** Its place in the tree, "0/2/1"; stays the same while branches fold. */
  id: string
  name: string
}

interface Bare {
  about: string
  children: Bare[]
  name: string
}

const bare = (name: string, children: Bare[] = [], about = ''): Bare => ({ about, children, name })

/** Anything that can stand for a branch, with the budget of nodes it may still use. */
function branchOf(value: unknown, left: { nodes: number }, depth = 0): Bare | null {
  if (left.nodes <= 0 || depth > DEEPEST) {
    return null
  }

  left.nodes -= 1

  if (Array.isArray(value)) {
    // ["척추동물", ["포유류", "조류"]]
    const [first, ...rest] = value
    const name = Array.isArray(first) ? '' : tidyText(isRaw(first) ? pick(first, ...NAMES) : first)

    return name ? bare(name, branchesOf(rest.length === 1 && Array.isArray(rest[0]) ? rest[0] : rest, left, depth + 1)) : null
  }

  if (isRaw(value)) {
    const name = tidyText(pick(value, ...NAMES, 'root', 'id', 'topic'))
    const children = pick(value, ...CHILDREN)

    if (name) {
      return bare(name, branchesOf(children, left, depth + 1), tidyText(pick(value, ...ABOUT)))
    }

    // {"척추동물": ["포유류", "조류"]}
    const entries = Object.entries(value)

    return entries.length > 0 ? bare(entries[0]![0], branchesOf(entries[0]![1], left, depth + 1)) : null
  }

  const said = tidyText(value)
  const listed = /^([^:：]{1,40})[:：]\s*(\S[^:：]*,.*)$/.exec(said)

  // "척추동물: 포유류, 조류"
  return listed ? bare(listed[1]!, branchesOf(listed[2]!.split(/\s*,\s*/), left, depth + 1)) : said ? bare(said) : null
}

function branchesOf(value: unknown, left: { nodes: number }, depth: number): Bare[] {
  if (value === undefined || value === null || value === '') {
    return []
  }

  if (isRaw(value) && !pick(value, ...NAMES)) {
    return Object.entries(value).flatMap(([name, inner]) => {
      const found = branchOf({ children: inner, name }, left, depth)

      return found ? [found] : []
    })
  }

  const entries = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\n|\s*,\s*/) : [value]

  // A map of several branches written as one entry of the list.
  return entries.flatMap(entry => (isRaw(entry) && !pick(entry, ...NAMES, 'root', 'id', 'topic') && Object.keys(entry).length > 1 ? branchesOf(entry, left, depth) : [branchOf(entry, left, depth)])).filter(entry => entry !== null)
}

/** Branches from ways down the tree: [["동물", "척추동물"], …]. */
function fromPaths(paths: readonly (readonly string[])[]): Bare[] {
  const top = bare('')
  let left = MOST

  for (const path of paths) {
    let at = top

    for (const name of path.slice(0, DEEPEST)) {
      let next = at.children.find(child => squash(child.name) === squash(name))

      if (!next) {
        if (left <= 0) {
          break
        }

        next = bare(name)
        at.children.push(next)
        left -= 1
      }

      at = next
    }
  }

  return top.children
}

/** Branches from who belongs to whom; a link that would close a circle is left out. */
function fromLinks(links: readonly { from: string; to: string }[], names = new Map<string, string>()): Bare[] {
  const nodes = new Map<string, Bare>()
  const above = new Map<string, string>()

  const node = (given: string) => {
    const key = squash(given)

    if (!nodes.has(key) && nodes.size < MOST) {
      nodes.set(key, bare(names.get(key) ?? given))
    }

    return key
  }

  for (const link of links.slice(0, MOST * 2)) {
    const [parent, child] = [node(link.from), node(link.to)]
    let up: string | undefined = parent

    while (up !== undefined && up !== child) {
      up = above.get(up)
    }

    if (up === undefined && !above.has(child) && nodes.has(parent) && nodes.has(child)) {
      above.set(child, parent)
      nodes.get(parent)!.children.push(nodes.get(child)!)
    }
  }

  return [...nodes].filter(([key]) => !above.has(key)).map(([, found]) => found)
}

/** Lines whose indent says what belongs to what. */
function fromOutline(source: string): Bare[] {
  const top = bare('')
  const open: { indent: number; node: Bare }[] = [{ indent: -1, node: top }]

  for (const line of source.split('\n').filter(entry => entry.trim()).slice(0, MOST)) {
    const [, lead = '', marks = '', rest = ''] = /^(\s*)((?:[-*•+├└│─\s]|#+\s|\d+[.)]\s)*)(.*)$/.exec(line.replace(/\t/g, '    ')) ?? []
    const heading = /^#+/.exec(marks.trim())
    const indent = heading ? heading[0].length : lead.length + marks.replace(/[-*•+\d.)]\s+$/, '').length
    const name = tidyText(rest)

    if (!name) {
      continue
    }

    while (open.length > 1 && open.at(-1)!.indent >= indent) {
      open.pop()
    }

    const node = bare(name)
    open.at(-1)!.node.children.push(node)

    if (open.length <= DEEPEST) {
      open.push({ indent, node })
    }
  }

  return top.children
}

const numbered = (node: Bare, id: string): Branch => ({ ...node, children: node.children.map((child, at) => numbered(child, `${id}/${at}`)), id })

export function readTree(raw: Raw, ko = true): Branch {
  const title = tidyText(raw.title)
  const paths = pick(raw, 'paths', 'path', '경로')
  const links = pick(raw, 'links', 'edges', 'connections')
  let tops: Bare[] = []

  if (paths !== undefined) {
    tops = fromPaths((Array.isArray(paths) ? paths : text(paths).split('\n')).slice(0, MOST).map(path => (Array.isArray(path) ? path.map(tidyText) : text(path).split(/\s*(?:->|→|>|›|\/|\\)\s*/).map(tidyText)).filter(Boolean)))
  } else if (links !== undefined) {
    const nodes = pick(raw, 'nodes')
    const names = new Map((Array.isArray(nodes) ? nodes : []).filter(isRaw).map(node => [squash(text(pick(node, 'id', 'key'))), tidyText(pick(node, 'label', 'name', 'text', 'title', 'id'))]))
    tops = fromLinks(
      (Array.isArray(links) ? links : text(links).split('\n')).flatMap(link => (isRaw(link) ? [{ from: text(pick(link, 'from', 'source', 'parent')), to: text(pick(link, 'to', 'target', 'child')) }] : Array.isArray(link) ? [{ from: text(link[0]), to: text(link[1]) }] : readChain(text(link)))).filter(link => link.from && link.to),
      names
    )
  }

  if (tops.length === 0) {
    const root = pick(raw, 'root', 'center', 'topic', 'tree', 'data', '뿌리', '중심', '주제')
    const children = pick(raw, ...CHILDREN)
    const flat = [children, raw.data, root].find(value => Array.isArray(value) && value.some(entry => isRaw(entry) && pick(entry, 'parent', 'parentid', 'pid', '부모') !== undefined)) as Raw[] | undefined

    if (flat) {
      const key = (entry: Raw) => text(pick(entry, 'id', 'key')) || tidyText(pick(entry, ...NAMES))
      const names = new Map(flat.filter(isRaw).map(entry => [squash(key(entry)), tidyText(pick(entry, ...NAMES)) || key(entry)]))
      tops = fromLinks(
        flat.filter(isRaw).flatMap(entry => {
          const parent = text(pick(entry, 'parent', 'parentid', 'pid', '부모'))

          return parent ? [{ from: parent, to: key(entry) }] : []
        }),
        names
      )
    } else {
      const outline = [raw.text, raw.outline, root, children].find((value): value is string => typeof value === 'string' && value.includes('\n'))
      const left = { nodes: MOST }

      if (outline) {
        tops = fromOutline(outline)

        if (typeof root === 'string' && root !== outline) {
          tops = [bare(tidyText(root), tops)]
        }
      } else if (root !== undefined && !(Array.isArray(root) && root.length === 0)) {
        const found = typeof root === 'string' || typeof root === 'number' ? [bare(tidyText(root))] : Array.isArray(root) ? branchesOf(root, left, 1) : isRaw(root) && !pick(root, ...NAMES) ? branchesOf(root, left, 0) : [branchOf(root, left)].filter(entry => entry !== null)
        const more = branchesOf(children, left, 1)
        tops = found.length === 1 ? [{ ...found[0]!, children: [...found[0]!.children, ...more] }] : [...found, ...more]
      } else {
        const name = tidyText(pick(raw, 'name', 'label'))
        const more = branchesOf(children, left, 1)
        tops = name && more.length > 0 ? [bare(name, more)] : more
      }
    }
  }

  if (tops.length === 0 || (tops.length === 1 && tops[0]!.children.length === 0)) {
    throw teach('A tree needs a "root" and its "children"', EXAMPLE)
  }

  return numbered(tops.length === 1 ? tops[0]! : bare(title || (ko ? '전체' : 'All'), tops), '0')
}

/** Every branch below, itself included. */
export const countOf = (node: Branch): number => 1 + node.children.reduce((sum, child) => sum + countOf(child), 0)
export const depthOf = (node: Branch): number => 1 + Math.max(0, ...node.children.map(depthOf))
