'use client'

import './visual.css'

import { useState } from 'react'

import { requestComposerSubmit } from '@/app/chat/composer/focus'
import { useComposerScope } from '@/app/chat/composer/scope'
import { BASE_STYLE, WidgetFrame } from '@/components/assistant-ui/inline-preview-directive'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { downloadTextFile } from '@/lib/download-text'
import { Download, FileText, Maximize } from '@/lib/icons'

import type { RichFenceProps } from './types'
import { repairedPage } from './visual-repair'

const KOREAN = { code: '코드 보기', drawing: '화면 그리는 중', expand: '크게 보기', failed: '이 화면이 제대로 움직이지 않아요.', fix: '고쳐 달라고 하기', lines: (count: number) => `${count}줄`, prompt: (error: string) => `방금 만든 시각 설명에서 오류가 났어: ${error}\n고쳐서 다시 보여 줘.`, save: '파일로 저장 (HTML)', title: '시각 설명' }
const ENGLISH: typeof KOREAN = { code: 'Show code', drawing: 'Drawing', expand: 'Open large', failed: 'This visual is not working properly.', fix: 'Ask for a fix', lines: count => `${count} lines`, prompt: error => `The visual you just made failed: ${error}\nPlease fix it and show it again.`, save: 'Save as file (HTML)', title: 'Visual' }

// A page that takes the height it is given says nothing of how tall it wants to be.
const FILLS_WINDOW = /\binnerHeight\b|\b100d?vh\b/

/** The name the page gives itself, for the window and the saved file. */
export function visualTitle(code: string): string {
  const match = /<(title|h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(code)

  return match ? match[2]!.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) : ''
}

/** A ```visual block: a small page the model wrote to explain something, running in place. It has no network and cannot
 *  reach the app; a control in it can ask the chat a question. */
export default function VisualRenderer({ code: written, streaming }: RichFenceProps) {
  const { locale } = useI18n()
  const copy = locale.startsWith('ko') ? KOREAN : ENGLISH
  const [large, setLarge] = useState(false)
  const [source, setSource] = useState(false)
  const [error, setError] = useState('')
  const [mended, setMended] = useState({ code: '', of: '' })
  const code = mended.of === written && mended.code ? mended.code : written

  const onError = (message: string) => {
    const next = repairedPage(code, message)

    if (next) {
      setMended({ code: next, of: written })
    } else {
      setError(message)
    }
  }

  const { target } = useComposerScope()
  const title = visualTitle(code) || copy.title

  if (streaming) {
    return (
      <div className="visual-embed visual-waiting" role="status">
        <span>
          {copy.drawing}
          <span aria-hidden className="visual-lines">
            {copy.lines(code.split('\n').length)}
          </span>
        </span>
      </div>
    )
  }

  if (!code.trim()) {
    return null
  }

  return (
    <div className="visual-embed" data-slot="visual-embed">
      <WidgetFrame doc={code} initialHeight={FILLS_WINDOW.test(code) ? 540 : null} offline onError={onError} title={title} />
      {source && (
        <pre className="visual-source" data-selectable-text="true">
          {code}
        </pre>
      )}
      {error && (
        <p className="visual-failed" role="status">
          {copy.failed}{' '}
          <button
            onClick={() => {
              if (requestComposerSubmit(copy.prompt(error), { target })) {
                setError('')
              }
            }}
            type="button"
          >
            {copy.fix}
          </button>
        </p>
      )}
      <div className="visual-actions">
        <Tip label={copy.code}>
          <button aria-label={copy.code} aria-pressed={source} onClick={() => setSource(!source)} type="button">
            <FileText />
          </button>
        </Tip>
        <Tip label={copy.expand}>
          <button aria-label={copy.expand} onClick={() => setLarge(true)} type="button">
            <Maximize />
          </button>
        </Tip>
        <Tip label={copy.save}>
          <button
            aria-label={copy.save}
            onClick={() => downloadTextFile(`${title.replace(/[\\/:*?"<>|]+/g, ' ').trim()}.html`, savedPage(code, title), 'text/html')}
            type="button"
          >
            <Download />
          </button>
        </Tip>
      </div>
      {large && (
        <Dialog onOpenChange={setLarge} open>
          <DialogContent className="visual-large">
            <DialogTitle>{title}</DialogTitle>
            <div className="visual-large-body">
              <WidgetFrame doc={code} initialHeight={560} offline title={title} />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/** On its own, the page needs the colours the app lends it here. */
function savedPage(code: string, title: string): string {
  return [
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${title.replace(/[<>&]/g, '')}</title>`,
    '<style>:root{color-scheme:light dark;--foreground:light-dark(#1d1d1f,#f4f4f5);--muted-foreground:light-dark(#6e6e73,#a1a1aa);' +
      '--accent:#ff6600;--border:light-dark(#e5e5ea,#303036);--card:light-dark(#f5f5f7,#202024)}' +
      'body{margin:24px auto;max-width:960px;padding:0 16px;font-family:system-ui,sans-serif;color:var(--foreground)}</style>',
    BASE_STYLE,
    '</head><body>',
    code,
    '</body></html>'
  ].join('\n')
}
