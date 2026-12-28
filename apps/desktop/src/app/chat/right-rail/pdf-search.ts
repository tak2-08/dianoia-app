import type { PdfTextItem } from './pdf-library'

/** A found stretch inside one text item of a page; `match` counts from the first match of the page. */
export interface PdfMark {
  from: number
  item: number
  match: number
  to: number
}

/**
 * Finds `query` in a page's text. PDFs break text anywhere (a line end, even every letter), so both sides are compared
 * without spaces and each hit is mapped back to the items it covers.
 */
export function findInPage(items: readonly PdfTextItem[], query: string): { count: number; marks: PdfMark[] } {
  const wanted = query.toLowerCase().replace(/\s+/g, '')
  const places: { at: number; item: number }[] = []
  let text = ''

  if (!wanted) {
    return { count: 0, marks: [] }
  }

  items.forEach((item, index) => {
    const str = item.str ?? ''

    for (let at = 0; at < str.length; at += 1) {
      // A letter whose lower case is longer would shift every place after it.
      const lower = str[at]!.toLowerCase()

      if (!/\s/.test(lower)) {
        text += lower.length === 1 ? lower : str[at]!
        places.push({ at, item: index })
      }
    }
  })

  const marks: PdfMark[] = []
  let count = 0

  for (let start = text.indexOf(wanted); start >= 0; start = text.indexOf(wanted, start + wanted.length)) {
    for (const place of places.slice(start, start + wanted.length)) {
      const last = marks.at(-1)

      if (last && last.match === count && last.item === place.item) {
        last.to = place.at + 1
      } else {
        marks.push({ from: place.at, item: place.item, match: count, to: place.at + 1 })
      }
    }

    count += 1
  }

  return { count, marks }
}
