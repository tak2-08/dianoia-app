import './markdown-reader.css'

import { useEffect, useRef, useState } from 'react'

import { useI18n } from '@/i18n'

import { MarkdownPreview } from './preview-file'

const FEWEST = 3

interface Heading {
  element: HTMLElement
  level: number
  text: string
}

/** A Markdown file to read: the page with its table of contents, beside it when there is room and above it when not. */
export function MarkdownReader({ filePath, text }: { filePath?: string; text: string }) {
  const { locale } = useI18n()
  const body = useRef<HTMLDivElement>(null)
  const [headings, setHeadings] = useState<Heading[]>([])
  const [at, setAt] = useState(0)
  const title = locale.startsWith('ko') ? '목차' : 'Contents'

  useEffect(() => {
    const root = body.current

    if (!root) {
      return
    }

    // Read off the page itself: the list can then never disagree with what a click scrolls to.
    const read = () => {
      const found = [...root.querySelectorAll<HTMLElement>('h1, h2, h3')].map(element => ({
        element,
        level: Number(element.tagName[1]),
        text: element.textContent?.trim() ?? ''
      }))

      setHeadings(current =>
        current.length === found.length && current.every((row, index) => row.element === found[index]!.element && row.text === found[index]!.text) ? current : found
      )
    }

    read()
    const observer = new MutationObserver(read)
    observer.observe(root, { childList: true, subtree: true })

    return () => observer.disconnect()
  }, [text])

  useEffect(() => {
    const onScroll = (event: Event) => {
      const scroller = event.target

      if (scroller instanceof HTMLElement && body.current && scroller.contains(body.current)) {
        const top = scroller.getBoundingClientRect().top + 48
        setAt(Math.max(0, headings.findLastIndex(heading => heading.element.getBoundingClientRect().top <= top)))
      }
    }

    // Scrolling does not bubble; the scroller belongs to whoever shows this.
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })

    return () => document.removeEventListener('scroll', onScroll, { capture: true })
  }, [headings])

  const top = Math.min(...headings.map(heading => heading.level))

  const list = (
    <ul>
      {headings.map((heading, index) => (
        <li key={index} style={{ paddingInlineStart: `${(heading.level - top) * 0.75}rem` }}>
          <button aria-current={index === at || undefined} onClick={() => heading.element.scrollIntoView({ block: 'start' })} type="button">
            {heading.text}
          </button>
        </li>
      ))}
    </ul>
  )

  const listed = headings.length >= FEWEST

  return (
    <div className="markdown-reader">
      {listed && (
        <details className="markdown-contents-top">
          <summary>{title}</summary>
          {list}
        </details>
      )}
      <div className="markdown-reader-body">
        <div className="min-w-0 flex-1" ref={body}>
          <MarkdownPreview filePath={filePath} text={text} />
        </div>
        {listed && (
          <nav aria-label={title} className="markdown-contents-side">
            <p>{title}</p>
            {list}
          </nav>
        )}
      </div>
    </div>
  )
}
