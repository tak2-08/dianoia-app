import type { MdastNode } from './remark-soft-breaks'

interface Placed extends MdastNode {
  position?: { end: { offset?: number }; start: { offset?: number } }
}

const MARK: MdastNode = { type: 'mark' }

/**
 * Markdown closes `**` after a quote or bracket only before a space, so Korean, which joins its particles to the word,
 * shows the asterisks: **"충전소"**와, **`npm`**을. What markdown left standing as text is paired up here.
 */
export function remarkKoreanEmphasis() {
  return (tree: MdastNode) => {
    const visit = (node: MdastNode) => {
      if (!node.children || node.type === 'link') {
        return
      }

      node.children.forEach(visit)

      if (node.children.some(child => child.type === 'text' && child.value?.includes('**'))) {
        node.children = paired(node.children.flatMap(split))
      }
    }

    visit(tree)
  }
}

/** Text cut at its `**`; text that was written with escapes means its asterisks as they stand. */
function split(node: Placed): MdastNode[] {
  const { end, start } = node.position ?? {}

  if (node.type !== 'text' || !node.value?.includes('**') || (end?.offset !== undefined && start?.offset !== undefined && end.offset - start.offset !== node.value.length)) {
    return [node]
  }

  return node.value.split('**').flatMap((value, index) => [...(index > 0 ? [MARK] : []), ...(value ? [{ type: 'text', value }] : [])])
}

function paired(tokens: MdastNode[]): MdastNode[] {
  const found: MdastNode[] = []
  const touches = (node: MdastNode | undefined, edge: RegExp) => node !== undefined && node !== MARK && node.type !== 'break' && !(node.type === 'text' && edge.test(node.value ?? ''))

  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at]!

    if (token !== MARK) {
      found.push(token)
      continue
    }

    const next = tokens.indexOf(MARK, at + 1)
    const inside = next < 0 ? [] : tokens.slice(at + 1, next)

    if (touches(inside[0], /^\s/) && touches(inside.at(-1), /\s$/) && !inside.some(node => node.value?.includes('\n\n'))) {
      found.push({ children: inside, type: 'strong' })
      at = next
    } else {
      found.push({ type: 'text', value: '**' })
    }
  }

  return found
}
