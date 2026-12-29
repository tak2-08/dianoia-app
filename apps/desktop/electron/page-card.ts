/**
 * What a page says about itself (its picture, summary, name and date), for the card behind a source mark in an answer.
 * Pure parsing with the I/O injected, like favicon.ts; the guard on where a request may go lives with the I/O.
 */
import { absolute, attr } from './favicon'

export interface PageCard {
  description: string
  /** A data URL, or '' when the page shows none. */
  image: string
  /** As the page writes it; an ISO date where it follows the usual tags. */
  published: string
  site: string
  title: string
}

export interface PageCardIo {
  fetchPicture: (url: string) => Promise<string>
  fetchText: (url: string) => Promise<string>
}

export const EMPTY_CARD: PageCard = { description: '', image: '', published: '', site: '', title: '' }

const ENTITIES: Record<string, string> = { amp: '&', apos: "'", gt: '>', hellip: '…', ldquo: '“', lsquo: '‘', lt: '<', mdash: '—', middot: '·', nbsp: ' ', ndash: '–', quot: '"', rdquo: '”', rsquo: '’' }

const codePoint = (value: number) => (value > 0 && value <= 0x10ffff ? String.fromCodePoint(value) : '')

/** Attribute text as it is read, on one line. */
export function plainText(value: string, longest: number): string {
  const text = value
    .replace(/&#x([0-9a-f]{1,6});/gi, (_all, hex: string) => codePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d{1,7});/g, (_all, dec: string) => codePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, ' ')
    .trim()

  return text.length > longest ? `${text.slice(0, longest).trimEnd()}…` : text
}

/** The card's words, and the addresses its picture may be at, best first. */
export function readPage(html: string, pageUrl: string): Omit<PageCard, 'image'> & { pictures: string[] } {
  const head = html.slice(0, 400_000)
  const found: Record<string, string> = {}

  for (const rest of head.split(/<meta\s/i, 400).slice(1)) {
    const tag = ` ${rest.slice(0, rest.indexOf('>') + 1 || 4000)}`
    const name = (attr(tag, 'property') || attr(tag, 'name') || attr(tag, 'itemprop')).toLowerCase()
    const content = attr(tag, 'content')

    if (name && content) {
      found[name] ??= content
    }
  }

  const title = /<title[^>]*>([^<]{1,1000})/i.exec(head)?.[1] ?? ''
  const time = /<time\b[^>]{0,300}\bdatetime\s*=\s*["']([^"']{4,40})["']/i.exec(head)?.[1] ?? ''
  const pictures = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image', 'thumbnail'].map(name => found[name] && absolute(plainText(found[name], 2000), pageUrl))

  return {
    description: plainText(found['og:description'] || found['description'] || found['twitter:description'] || '', 600),
    pictures: [...new Set(pictures.filter((url): url is string => Boolean(url)))].slice(0, 3),
    published: plainText(found['article:published_time'] || found['og:article:published_time'] || found['datepublished'] || found['date'] || time, 40),
    site: plainText(found['og:site_name'] || found['application-name'] || '', 60),
    title: plainText(found['og:title'] || found['twitter:title'] || title, 200)
  }
}

export async function resolvePageCard(url: string, io: PageCardIo): Promise<PageCard> {
  const html = await io.fetchText(url)

  if (!html) {
    return EMPTY_CARD
  }

  const { pictures, ...words } = readPage(html, url)

  for (const picture of pictures) {
    const image = await io.fetchPicture(picture).catch(() => '')

    if (image) {
      return { ...words, image }
    }
  }

  return { ...words, image: '' }
}
