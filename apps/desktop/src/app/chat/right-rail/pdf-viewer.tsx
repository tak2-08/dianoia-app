import './pdf-viewer.css'

import { type FormEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { PageLoader } from '@/components/page-loader'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { ChevronDown, ChevronLeft, Download, Search, X } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { loadPdfLibrary, type PdfDocument, type PdfPage, pdfSource, type PdfTextItem, type PdfTextLayer } from './pdf-library'
import { findInPage, type PdfMark } from './pdf-search'

const KOREAN = {
  close: '찾기 닫기',
  download: '파일 받기',
  find: '찾기',
  fit: '너비에 맞추기',
  larger: '크게',
  next: '다음',
  none: '없음',
  open: '열기',
  page: '쪽',
  pages: '쪽 목록',
  password: '비밀번호가 걸린 파일이에요',
  previous: '이전',
  smaller: '작게',
  wrong: '비밀번호가 맞지 않아요'
}

const ENGLISH: typeof KOREAN = {
  close: 'Close search',
  download: 'Download',
  find: 'Find',
  fit: 'Fit width',
  larger: 'Zoom in',
  next: 'Next',
  none: 'None',
  open: 'Open',
  page: 'Page',
  pages: 'Pages',
  password: 'This file needs a password',
  previous: 'Previous',
  smaller: 'Zoom out',
  wrong: 'That password is not right'
}

const MAX_PIXELS = 16_000_000
const THUMB_WIDTH = 112
const WRONG_PASSWORD = 2

interface PdfViewerProps {
  label: string
  onDownload: () => void
  /** A blob: address of the checked file. */
  url: string
}

export function PdfViewer({ label, onDownload, url }: PdfViewerProps) {
  const { locale, t } = useI18n()
  const copy = locale.startsWith('ko') ? KOREAN : ENGLISH
  const [doc, setDoc] = useState<null | PdfDocument>(null)
  const [failed, setFailed] = useState(false)
  const [ask, setAsk] = useState<null | { answer: (password: string) => void; wrong: boolean }>(null)
  const [first, setFirst] = useState<null | { height: number; width: number }>(null)

  useEffect(() => {
    let gone = false
    let stop: (() => void) | undefined
    setDoc(null)
    setFailed(false)
    setAsk(null)

    void (async () => {
      try {
        const [library, data] = await Promise.all([loadPdfLibrary(), fetch(url).then(response => response.arrayBuffer())])

        if (gone) {
          return
        }

        const loading = library.getDocument(pdfSource(data))
        stop = () => void loading.destroy().catch(() => undefined)
        loading.onPassword = (answer, reason) => setAsk({ answer, wrong: reason === WRONG_PASSWORD })
        const opened = await loading.promise
        const { height, width } = (await opened.getPage(1)).getViewport({ scale: 1 })

        if (!gone) {
          setAsk(null)
          setFirst({ height, width })
          setDoc(opened)
        }
      } catch {
        if (!gone) {
          setFailed(true)
        }
      }
    })()

    return () => {
      gone = true
      stop?.()
    }
  }, [url])

  // The browser's own viewer still opens some files this one cannot.
  if (failed) {
    return (
      <div className="h-full w-full overflow-hidden bg-transparent">
        <iframe aria-label={label} className="h-full w-full border-0 bg-white" src={url} title={label} />
      </div>
    )
  }

  if (ask) {
    return <PasswordForm copy={copy} key={String(ask.wrong)} onAnswer={ask.answer} wrong={ask.wrong} />
  }

  return doc && first ? (
    <Pages copy={copy} doc={doc} first={first} label={label} onDownload={onDownload} />
  ) : (
    <PageLoader label={t.preview.loading} />
  )
}

function PasswordForm({ copy, onAnswer, wrong }: { copy: typeof KOREAN; onAnswer: (password: string) => void; wrong: boolean }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onAnswer(String(new FormData(event.currentTarget).get('password') ?? ''))
  }

  return (
    <form className="pdf-password" onSubmit={submit}>
      <label htmlFor="pdf-password">{wrong ? copy.wrong : copy.password}</label>
      <input autoComplete="off" autoFocus id="pdf-password" name="password" type="password" />
      <button type="submit">{copy.open}</button>
    </form>
  )
}

const plain = (items: readonly PdfTextItem[]) => items.filter(item => item.str !== undefined)

function Pages({ copy, doc, first, label, onDownload }: { copy: typeof KOREAN; doc: PdfDocument; first: { height: number; width: number }; label: string; onDownload: () => void }) {
  const scroller = useRef<HTMLDivElement>(null)
  const findBox = useRef<HTMLInputElement>(null)
  const [width, setWidth] = useState(0)
  const [zoom, setZoom] = useState<null | number>(null)
  const [page, setPage] = useState(1)
  const [typed, setTyped] = useState<null | string>(null)
  const [list, setList] = useState(false)
  const [finding, setFinding] = useState(false)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<{ marks: PdfMark[]; match: number; page: number }[]>([])
  const [at, setAt] = useState(0)
  const texts = useRef(new Map<number, PdfTextItem[]>())
  const scale = zoom ?? Math.min(1.8, Math.max(0.2, (width - 32) / first.width))
  const numbers = useMemo(() => Array.from({ length: doc.numPages }, (_value, index) => index + 1), [doc])

  useEffect(() => {
    const element = scroller.current

    if (!element) {
      return
    }

    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    setWidth(element.clientWidth)

    return () => observer.disconnect()
  }, [])

  const go = useCallback((number: number) => {
    const wanted = Math.min(doc.numPages, Math.max(1, number))
    scroller.current?.querySelector(`[data-pdf-page="${wanted}"]`)?.scrollIntoView({ block: 'start' })
    setPage(wanted)
  }, [doc])

  useEffect(() => {
    let gone = false

    const timer = setTimeout(async () => {
      const rows: typeof found = []

      for (const number of query.trim() ? numbers : []) {
        let items = texts.current.get(number)

        if (!items) {
          items = plain((await (await doc.getPage(number)).getTextContent()).items)
          texts.current.set(number, items)
        }

        if (gone) {
          return
        }

        const { count, marks } = findInPage(items, query)

        for (let match = 0; match < count; match += 1) {
          rows.push({ marks, match, page: number })
        }
      }

      setFound(rows)
      setAt(0)
    }, 200)

    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [doc, numbers, query])

  const current = found[at]

  useEffect(() => {
    if (current) {
      go(current.page)
    }
  }, [current, go])

  const step = (by: number) => found.length > 0 && setAt((at + by + found.length) % found.length)

  const closeFind = () => {
    setFinding(false)
    setQuery('')
  }

  const marksOf = useMemo(() => new Map(found.map(row => [row.page, row.marks])), [found])
  const button = (name: string, icon: ReactNode, act: () => void, pressed?: boolean) => (
    <Tip label={name}>
      <button aria-label={name} aria-pressed={pressed} className={cn(pressed && 'pdf-on')} onClick={act} type="button">
        {icon}
      </button>
    </Tip>
  )

  return (
    <div
      className="pdf-viewer"
      onKeyDown={event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault()
          event.stopPropagation()
          setFinding(true)
          requestAnimationFrame(() => findBox.current?.focus())
        } else if ((event.ctrlKey || event.metaKey) && ['+', '-', '0', '='].includes(event.key)) {
          event.preventDefault()
          event.stopPropagation()
          setZoom(event.key === '0' ? null : Math.min(5, Math.max(0.2, scale * (event.key === '-' ? 0.8 : 1.25))))
        }
      }}
    >
      <div className="pdf-bar" role="toolbar">
        {button(copy.pages, <span className="pdf-list-icon" />, () => setList(!list), list)}
        <form
          className="pdf-page-box"
          onSubmit={event => {
            event.preventDefault()
            go(Number(typed) || page)
            setTyped(null)
          }}
        >
          <input
            aria-label={copy.page}
            inputMode="numeric"
            onBlur={() => setTyped(null)}
            onChange={event => setTyped(event.target.value.replace(/\D/g, ''))}
            onFocus={event => event.target.select()}
            value={typed ?? page}
          />
          <span>/ {doc.numPages}</span>
        </form>
        <span className="pdf-space" />
        {button(copy.smaller, '−', () => setZoom(Math.max(0.2, scale * 0.8)))}
        <Tip label={copy.fit}>
          <button className="pdf-percent" onClick={() => setZoom(null)} type="button">
            {Math.round(scale * 100)}%
          </button>
        </Tip>
        {button(copy.larger, '+', () => setZoom(Math.min(5, scale * 1.25)))}
        <span className="pdf-space" />
        {button(
          copy.find,
          <Search />,
          () => {
            if (finding) {
              closeFind()
            } else {
              setFinding(true)
              requestAnimationFrame(() => findBox.current?.focus())
            }
          },
          finding
        )}
        {button(copy.download, <Download />, onDownload)}
      </div>
      {finding && (
        <div className="pdf-find" role="search">
          <input
            aria-label={copy.find}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                step(event.shiftKey ? -1 : 1)
              } else if (event.key === 'Escape') {
                event.stopPropagation()
                closeFind()
              }
            }}
            placeholder={copy.find}
            ref={findBox}
            value={query}
          />
          <span aria-live="polite">{query.trim() ? (found.length > 0 ? `${at + 1} / ${found.length}` : copy.none) : ''}</span>
          {button(copy.previous, <ChevronLeft className="rotate-90" />, () => step(-1))}
          {button(copy.next, <ChevronDown />, () => step(1))}
          {button(copy.close, <X />, closeFind)}
        </div>
      )}
      <div className="pdf-body">
        {list && (
          <nav aria-label={copy.pages} className="pdf-list">
            {numbers.map(number => (
              <button aria-current={number === page ? 'page' : undefined} key={number} onClick={() => go(number)} type="button">
                <Page doc={doc} first={first} number={number} scale={THUMB_WIDTH / first.width} thumb />
                {number}
              </button>
            ))}
          </nav>
        )}
        <div
          aria-label={label}
          className="pdf-pages"
          onScroll={event => {
            const box = event.currentTarget.getBoundingClientRect()
            const middle = box.top + box.height / 3
            const pages = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-pdf-page]')]
            const seen = pages.findIndex(element => element.getBoundingClientRect().bottom > middle)
            setPage(seen < 0 ? pages.length : seen + 1)
          }}
          ref={scroller}
          role="document"
          tabIndex={0}
        >
          {width > 0 &&
            numbers.map(number => (
              <Page
                current={current?.page === number ? current.match : undefined}
                doc={doc}
                first={first}
                key={number}
                marks={marksOf.get(number)}
                number={number}
                scale={scale}
              />
            ))}
        </div>
      </div>
    </div>
  )
}

/** One page. It is drawn while near the view and let go of when far, so a long file costs what is looked at. */
function Page({
  current,
  doc,
  first,
  marks,
  number,
  scale,
  thumb = false
}: {
  current?: number
  doc: PdfDocument
  first: { height: number; width: number }
  marks?: PdfMark[]
  number: number
  scale: number
  thumb?: boolean
}) {
  const box = useRef<HTMLSpanElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const layer = useRef<HTMLSpanElement>(null)
  const [near, setNear] = useState(false)
  const [size, setSize] = useState(first)
  const [divs, setDivs] = useState<HTMLElement[]>([])

  useEffect(() => {
    const element = box.current

    if (!element) {
      return
    }

    const observer = new IntersectionObserver(entries => setNear(Boolean(entries.at(-1)?.isIntersecting)), { rootMargin: '800px 0px' })
    observer.observe(element)

    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const surface = canvas.current

    if (!near || !surface) {
      return
    }

    let gone = false
    let page: PdfPage | undefined
    let drawing: ReturnType<PdfPage['render']> | undefined
    let words: PdfTextLayer | undefined

    void (async () => {
      const [{ TextLayer }, loaded] = await Promise.all([loadPdfLibrary(), doc.getPage(number)])
      page = loaded

      if (gone) {
        return
      }

      const viewport = loaded.getViewport({ scale })
      setSize({ height: viewport.height / scale, width: viewport.width / scale })
      const sharp = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)))
      surface.width = Math.floor(viewport.width * sharp)
      surface.height = Math.floor(viewport.height * sharp)
      drawing = loaded.render({ canvas: surface, transform: sharp === 1 ? undefined : [sharp, 0, 0, sharp, 0, 0], viewport })
      await drawing.promise

      if (gone || thumb || !layer.current) {
        return
      }

      layer.current.replaceChildren()
      words = new TextLayer({ container: layer.current, textContentSource: await loaded.getTextContent(), viewport })
      await words.render()

      if (!gone) {
        setDivs([...words.textDivs])
      }
    })().catch(() => undefined)

    return () => {
      gone = true
      drawing?.cancel()
      words?.cancel()
      page?.cleanup()
      setDivs([])
      // A canvas keeps its memory for as long as it has a size.
      surface.width = 0
      surface.height = 0
    }
  }, [doc, near, number, scale, thumb])

  useEffect(() => {
    if (divs.length === 0 || !marks) {
      return
    }

    const touched = new Map<HTMLElement, string>()

    for (const [item, div] of divs.entries()) {
      const here = marks.filter(mark => mark.item === item)

      if (here.length === 0) {
        continue
      }

      const text = div.textContent ?? ''
      touched.set(div, text)
      let end = 0

      const parts = here.flatMap(mark => {
        const tag = document.createElement('mark')
        tag.textContent = text.slice(mark.from, mark.to)
        tag.className = mark.match === current ? 'pdf-current' : ''
        const before = text.slice(end, mark.from)
        end = mark.to

        return [before, tag]
      })

      div.replaceChildren(...parts, text.slice(end))
    }

    layer.current?.querySelector('.pdf-current')?.scrollIntoView({ block: 'center' })

    return () => touched.forEach((text, div) => (div.textContent = text))
  }, [current, divs, marks])

  return (
    <span
      className="pdf-page"
      data-pdf-page={thumb ? undefined : number}
      ref={box}
      style={{ height: size.height * scale, width: size.width * scale, ['--total-scale-factor' as string]: scale }}
    >
      <canvas ref={canvas} />
      {!thumb && <span className="pdf-text" data-selectable-text="true" ref={layer} />}
    </span>
  )
}
