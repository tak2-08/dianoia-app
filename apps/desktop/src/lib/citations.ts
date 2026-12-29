/** Source marks as they are written in an answer: [3], and what the chat makes of them. */

const RUN = /(?:\[(?:(?:cite|출처|source)s?:?\s*|\^)?\d{1,3}(?:\s*,\s*\d{1,3})*\][ \t]?){1,6}(?![(:])/giu

/** The numbers an answer cites, in the order they first appear; code is not read. */
export function citesIn(text: string): number[] {
  const prose = text.replace(/```[\s\S]*?(?:```|$)|`[^`\n]*`|\$\$[\s\S]*?\$\$/g, ' ')

  return [...new Set([...prose.matchAll(RUN)].flatMap(([run]) => [...run.matchAll(/\d+/g)].map(([digits]) => Number(digits))))]
}

const CITE = '#cite/'

/**
 * [3], [3][4], [3, 4], [출처 3] or 【3】 as a link the chat draws as a source mark. What stands in for a mark that
 * leads nowhere is kept with it: nothing for one glued to a word, as before, and the text itself otherwise.
 */
export function linkCitations(text: string, listed: ReadonlySet<string>): string {
  return text.replace(/【\s*(\d{1,3})\s*】/g, '[$1]').replace(RUN, (run: string, at: number, whole: string) => {
    // "- [1] https://…" opens a line of a written list of sources: that is no citation.
    if (/^[\s*>+-]*(?:\d+\.\s*)?$/.test(whole.slice(whole.lastIndexOf('\n', at - 1) + 1, at))) {
      return run
    }

    const ids = [...run.matchAll(/\d+/g)].map(([digits]) => digits)
    const glued = /[\p{L}\p{N})\].,!?:;"'”’*]/u.test(whole[at - 1]!) && !ids.some(id => listed.has(id))

    return `[${ids.join(', ')}](${CITE}${glued ? 'g' : 't'}/${ids.join('-')})${/[ \t]$/.exec(run)?.[0] ?? ''}`
  })
}

/** What a #cite/ address says, or null for any other. */
export function citationOf(href: string | undefined): null | { cites: number[]; glued: boolean; matched: boolean } {
  const match = /^#cite\/([gtm])\/(\d{1,3}(?:-\d{1,3})*)$/.exec(href ?? '')

  return match ? { cites: match[2]!.split('-').map(Number), glued: match[1] !== 't', matched: match[1] === 'm' } : null
}

/** The numbers `matchCitations` put in. */
export const matchedIn = (text: string): number[] => [...new Set([...text.matchAll(/\(#cite\/m\/(\d+)\)/g)].map(([, cite]) => Number(cite)))]

export interface CitedPage {
  cite: number
  text: string
}

const LETTERS = /[\p{L}\p{N}]/u
// "494km이다." → 494; "13기가" → 13; 1,500 → 1500.
const NUMBER = /\d+(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g
// Words every page has, which prove nothing.
const COMMON = /^(?:그리고|그러나|하지만|또한|이번|이후|이전|현재|통해|대한|대해|위해|따라|있는|있다|있습|없는|없다|하는|했다|했습|한다|합니|되는|됐다|되었|이다|입니|the|and|for|with|that|this|from|was|were|are|has|have|its|into|which|also|been)/i

const flat = (text: string) => text.toLowerCase().replace(/(\d),(?=\d{3})/g, '$1')

/** What a line says that a page could confirm: its figures, and its words without the Korean particle at their end. */
function evidence(line: string): { figures: string[]; words: string[] } {
  const plain = flat(line.replace(/\]\([^)]*\)|https?:\/\/\S+|[*_`#>|[\]]/g, ' '))
  const words = plain.split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1 && !/^\d/.test(word) && !COMMON.test(word))

  return {
    figures: [...new Set([...plain.matchAll(NUMBER)].map(([figure]) => figure).filter(figure => figure.length > 1))],
    words: [...new Set(words.map(word => (/[가-힣]$/.test(word) && word.length > 2 ? word.slice(0, -1) : word)))]
  }
}

function holdsFigure(page: string, figure: string): boolean {
  for (let at = page.indexOf(figure); at >= 0; at = page.indexOf(figure, at + 1)) {
    if (!/[\d.]/.test(page[at - 1] ?? '') && !/^\.?\d/.test(page.slice(at + figure.length, at + figure.length + 2))) {
      return true
    }
  }

  return false
}

/** The page that says what this line says, or 0. It must hold most of the line, figures above all, and enough of it. */
function pageOf(line: string, pages: readonly CitedPage[]): number {
  const { figures, words } = evidence(line)
  const whole = figures.length * 2 + words.length
  let best = { cite: 0, score: 0 }

  for (const page of pages) {
    const right = figures.filter(figure => holdsFigure(page.text, figure)).length
    const score = right * 2 + words.filter(word => page.text.includes(word)).length

    // A figure the page does not have speaks against it.
    if (score > best.score && score >= 6 && score >= whole * 0.6 && right * 3 >= figures.length * 2) {
      best = { cite: page.cite, score }
    }
  }

  return best.cite
}

/**
 * Marks for an answer that uses its searches but cites nothing, as small models do: each line is held against the text
 * of the pages. Lines in a row from one page share one mark at their end. An answer with marks of its own is left alone.
 */
export function matchCitations(text: string, given: readonly CitedPage[]): string {
  if (given.length === 0 || text.length > 20_000 || citesIn(text).length > 0) {
    return text
  }

  const pages = given.map(page => ({ cite: page.cite, text: flat(page.text) }))
  const lines = text.split('\n')
  let fenced = false
  let run = { cite: 0, line: -1 }
  const close = () => {
    if (run.cite) {
      lines[run.line] = `${lines[run.line]!.trimEnd()} [${run.cite}](${CITE}m/${run.cite})`
    }

    run = { cite: 0, line: -1 }
  }

  lines.forEach((line, at) => {
    if (/^\s*(?:```|~~~)/.test(line)) {
      fenced = !fenced
      close()
    } else if (!fenced && LETTERS.test(line)) {
      // A heading ends what came before it; a table row has no place for a mark, a line of sources no need.
      const cite = /^\s*(?:#{1,6}\s|\|)|^\W*(?:출처|참고\s*자료|sources?|references?)\W/i.test(line) ? 0 : pageOf(line, pages)

      if (cite !== run.cite && (cite !== 0 || /^\s*#/.test(line))) {
        close()
      }

      if (cite) {
        run = { cite, line: at }
      }
    }
  })
  close()

  return lines.join('\n')
}
