import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'

import { type AskKind, askPage, getAnswer, type Picked, pickAt, stopAnswer } from '@/api/browser-help'
import { startChatWith } from '@/app/local-manage/start-chat'
import { CompactMarkdown } from '@/components/chat/compact-markdown'
import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { copyTextToClipboard } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'

import { $aiPrefs, chosenModel, ModelSelect, setAiPrefs } from './ai-prefs'
import { useAssistCopy } from './assist-copy'
import type { PagePointer } from './page-view'

const SOLID = 'bg-foreground text-(--ui-bg-card)'

/** The one place to type from the browser. */
export function AgentInput({
  value,
  onChange,
  onSubmit,
  placeholder,
  large = false,
  icon = 'arrow-up',
  autoFocus = false,
  left,
  right
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  placeholder: string
  large?: boolean
  icon?: string
  autoFocus?: boolean
  left?: React.ReactNode
  right?: React.ReactNode
}) {
  const copy = useAssistCopy()

  return (
    <form
      className="rounded-2xl shadow-[0_4px_16px_rgb(0_0_0/0.1)] ring-1 ring-(--ui-stroke-secondary) focus-within:ring-(--ui-text-tertiary)"
      onSubmit={event => {
        event.preventDefault()

        if (value.trim()) {
          onSubmit()
        }
      }}
    >
      <div className={cn('flex min-w-0 items-center gap-1.5 rounded-2xl bg-(--ui-bg-elevated,var(--color-popover)) pr-1.5', large ? 'h-13 pl-4' : 'h-10 pl-3')}>
        {left}
        <input
          aria-label={placeholder}
          autoFocus={autoFocus}
          className={cn('min-w-0 flex-1 border-0 bg-transparent text-foreground outline-none placeholder:text-(--ui-text-tertiary)', large ? 'text-[0.9375rem]' : 'text-[0.8125rem]')}
          maxLength={4000}
          onChange={event => onChange(event.target.value)}
          onKeyDown={event => event.stopPropagation()}
          placeholder={placeholder}
          value={value}
        />
        {right}
        <button
          aria-label={copy.send}
          className={cn('grid shrink-0 cursor-pointer place-items-center rounded-xl border-0 transition-opacity disabled:cursor-default disabled:opacity-25', SOLID, large ? 'size-10' : 'size-7')}
          disabled={!value.trim()}
          title={copy.send}
          type="submit"
        >
          <Codicon name={icon} size={large ? '1.05rem' : '0.85rem'} />
        </button>
      </div>
    </form>
  )
}

const CHIP =
  'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-(--ui-bg-elevated,var(--color-popover)) px-2.5 text-xs font-medium text-foreground ring-1 ring-(--ui-stroke-secondary) transition-colors hover:bg-(--ui-bg-tertiary)'

interface Asked {
  kind: AskKind
  text: string
  question: string
  /** Shown as the panel's subtitle: what was asked. */
  label: string
}

const failed = (error: unknown, title: string) => notifyError(error, title, { id: 'browser-assist' })

interface Turn extends Asked {
  answer: string
  done: boolean
  error: string
}

/** A conversation about the page, beside it. */
function SideChat({ tab, url, first, onClose }: { tab: string; url: string; first: Asked | null; onClose: () => void }) {
  const copy = useAssistCopy()
  const { locale } = useI18n()
  const [turns, setTurns] = useState<Turn[]>([])
  const [more, setMore] = useState('')
  const model = useStore($aiPrefs).pageModel
  const job = useRef('')
  const alive = useRef(true)
  const end = useRef<HTMLDivElement>(null)
  const subject = first?.text ?? ''
  const last = turns.at(-1)
  const busy = Boolean(last && !last.done)

  const patch = (index: number, change: Partial<Turn>) => setTurns(rows => rows.map((row, i) => (i === index ? { ...row, ...change } : row)))

  const send = async (asked: Asked, before: Turn[]) => {
    const index = before.length
    setTurns([...before, { ...asked, answer: '', done: false, error: '' }])
    const { provider = '', model: name = '' } = chosenModel(model) ?? {}

    try {
      const { job: id } = await askPage({
        tab,
        kind: asked.kind,
        text: asked.text,
        question: asked.question,
        language: String(locale),
        provider,
        model: name,
        history: before.filter(t => t.answer).map(t => ({ question: t.question || t.label, answer: t.answer }))
      })
      job.current = id

      while (alive.current) {
        const next = await getAnswer(id)
        patch(index, { answer: next.text, done: next.done, error: next.error })

        if (next.done) {
          return
        }

        await new Promise(resolve => window.setTimeout(resolve, 350))
      }

      void stopAnswer(id).catch(() => undefined)
    } catch (error) {
      patch(index, { done: true, error: error instanceof Error ? error.message : String(error) })
    }
  }

  useEffect(() => {
    alive.current = true

    // Not in the effect body itself: a double mount would ask twice.
    const timer = window.setTimeout(() => first?.label && void send(first, []), 0)

    return () => {
      alive.current = false
      window.clearTimeout(timer)
    }
    // One chat per question the page asked with; the parent remounts for a new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [last?.answer, turns.length])

  return (
    <aside className="flex w-80 min-w-0 shrink-0 flex-col border-l border-(--ui-stroke-tertiary) bg-(--ui-bg-card) max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:max-w-[90%] max-lg:shadow-[-8px_0_24px_rgb(0_0_0/0.18)]">
      <header className="flex items-center gap-2 border-b border-(--ui-stroke-tertiary) py-2 pr-2 pl-3.5">
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="text-[0.8125rem] font-semibold">{copy.answerTitle}</span>
          <ModelSelect className="h-6 max-w-full text-[0.6875rem]" label={copy.modelLabel} onChange={pageModel => setAiPrefs({ pageModel })} value={model} />
        </span>
        <button aria-label={copy.close} className="grid size-7 cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-(--ui-text-tertiary) hover:bg-(--ui-bg-tertiary) hover:text-foreground" onClick={onClose} type="button">
          <Codicon name="close" size="0.8rem" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-3 select-text">
        {turns.length === 0 && <p className="text-xs leading-relaxed text-(--ui-text-tertiary)">{copy.chatHint}</p>}
        <div className="grid gap-4">
          {turns.map((turn, i) => (
            <div className="grid gap-2" key={i}>
              <p className="max-w-[90%] justify-self-end rounded-xl bg-(--ui-bg-tertiary) px-3 py-1.5 text-[0.8125rem] break-words" title={turn.text || undefined}>
                {turn.label}
              </p>
              {turn.answer ? (
                <CompactMarkdown className="text-[0.8125rem] text-foreground" text={turn.answer} />
              ) : (
                !turn.done && (
                  <p className="flex items-center gap-2 text-xs text-(--ui-text-tertiary)">
                    <Codicon className="animate-spin" name="loading" size="0.85rem" />
                    {copy.thinking}
                  </p>
                )
              )}
              {turn.error && <p className="text-xs text-destructive">{copy.failed}: {turn.error}</p>}
            </div>
          ))}
        </div>
        <div ref={end} />
      </div>
      <footer className="grid gap-2 p-2.5">
        <div className="flex flex-wrap gap-1.5">
          {busy && (
            <button className={CHIP} onClick={() => job.current && void stopAnswer(job.current)} type="button">
              <Codicon name="debug-stop" size="0.8rem" />
              {copy.stop}
            </button>
          )}
          {!busy && last?.answer && (
            <>
              <button className={CHIP} onClick={() => void copyTextToClipboard(last.answer)} type="button">
                <Codicon name="copy" size="0.8rem" />
                {copy.copy}
              </button>
              <button
                className={CHIP}
                onClick={() => startChatWith([last.question, subject && copy.quoted(subject), copy.onPage(url)].filter(Boolean).join('\n\n'), { submit: false })}
                type="button"
              >
                <Codicon name="hubot" size="0.8rem" />
                {copy.continueInChat}
              </button>
            </>
          )}
        </div>
        <AgentInput
          onChange={setMore}
          onSubmit={() => {
            if (busy) {
              return
            }

            void send({ kind: 'ask', text: subject, question: more.trim(), label: more.trim() }, turns)
            setMore('')
          }}
          placeholder={copy.followUp}
          value={more}
        />
      </footer>
    </aside>
  )
}

interface Menu {
  at: PagePointer
  picked: Picked
}

/** The bar under the page, the menu on a selection, picture or link, and the answer beside the page. */
export function BrowserAssist({
  tab,
  url,
  title,
  pointer,
  onPointerDone,
  onOpen,
  onBack,
  onReload,
  children
}: {
  tab: string
  url: string
  title: string
  /** A right click, a finished selection or a click on a picture, from the page view. */
  pointer: null | PagePointer
  onPointerDone: () => void
  onOpen: (url: string) => void
  onBack: () => void
  onReload: () => void
  children: React.ReactNode
}) {
  const copy = useAssistCopy()
  const [chat, setChat] = useState<null | { id: number; first: Asked | null }>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [bar, setBar] = useState(true)
  const [mode, setMode] = useState<'ask' | 'do'>('ask')
  const [text, setText] = useState('')
  const [about, setAbout] = useState('')

  useEffect(() => {
    setChat(null)
    setMenu(null)
    setAbout('')
  }, [tab])

  useEffect(() => {
    if (!pointer) {
      return
    }

    if (pointer.why === 'none') {
      setMenu(null)

      return
    }

    let stale = false

    void pickAt(tab, pointer.x, pointer.y)
      .then(picked => {
        if (stale) {
          return
        }

        const wanted = pointer.why === 'menu' || (pointer.why === 'select' ? Boolean(picked.selection) : Boolean(picked.image && !picked.link))
        setMenu(wanted ? { at: pointer, picked } : null)
      })
      .catch(error => failed(error, copy.failed))

    return () => {
      stale = true
    }
  }, [copy.failed, pointer, tab])

  const close = () => {
    setMenu(null)
    onPointerDone()
  }

  const ask = (kind: AskKind, selected: string, label: string, question = '') => {
    setChat({ id: Date.now(), first: { kind, text: selected, question, label } })
    close()
  }

  const give = (lines: (false | string | undefined)[], submit = true) => {
    startChatWith(lines.filter(Boolean).join('\n\n'), { submit, model: chosenModel($aiPrefs.get().agentModel) })
    close()
  }

  const short = (value: string) => (value.length > 60 ? `${value.slice(0, 60)}…` : value)

  const items: ([string, string, () => void] | null)[] = []

  if (menu) {
    const { selection, image, link } = menu.picked

    if (selection) {
      items.push(
        ['comment-discussion', copy.chat, () => (setChat({ id: Date.now(), first: { kind: 'ask', text: selection, question: '', label: '' } }), close())],
        ['list-flat', copy.summary, () => ask('summary', selection, short(selection))],
        ['lightbulb', copy.explain, () => ask('explain', selection, short(selection))],
        ['globe', copy.translate, () => ask('translate', selection, short(selection))],
        ['search', copy.search, () => (onOpen(selection.slice(0, 200)), close())],
        ['hubot', copy.task, () => (setAbout(selection), setMode('do'), setBar(true), close())],
        ['copy', copy.copy, () => (void copyTextToClipboard(selection), close())]
      )
    }

    if (image && menu.at.why !== 'select') {
      items.push(
        ['eye', copy.describeImage, () => give([copy.describeTask, copy.imageAt(image.src), copy.onPage(url)])],
        ['hubot', copy.askImage, () => give([copy.imageAt(image.src), copy.onPage(url), ''], false)],
        ['link', copy.copyImage, () => (void copyTextToClipboard(image.src), close())],
        /^https?:/.test(image.src) ? ['go-to-file', copy.openImage, () => (onOpen(image.src), close())] : null
      )
    }

    if (link && menu.at.why === 'menu') {
      items.push(
        ['list-flat', copy.summarizeLink, () => give([copy.linkTask, link.href])],
        ['link-external', copy.openLink, () => (onOpen(link.href), close())]
      )
    }

    if (menu.at.why === 'menu' && !selection) {
      items.push(
        ['comment-discussion', copy.chat, () => (setChat({ id: Date.now(), first: null }), close())],
        ['list-flat', copy.pageSummary, () => ask('summary', '', title || url)],
        ['arrow-left', copy.back, () => (onBack(), close())],
        ['refresh', copy.reload, () => (onReload(), close())]
      )
    }
  }

  const shown = items.filter(Boolean) as [string, string, () => void][]
  const flat = menu?.at.why === 'select'

  const chatButton = (
    <button
      aria-label={copy.chat}
      className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-(--ui-text-tertiary) hover:text-foreground"
      onClick={() => setChat(open => (open ? null : { id: Date.now(), first: null }))}
      title={copy.chat}
      type="button"
    >
      <Codicon name="comment-discussion" size="0.85rem" />
    </button>
  )

  const submit = () => {
    const value = text.trim()

    if (mode === 'ask') {
      ask('ask', about, value, value)
    } else {
      give([value, about && copy.quoted(about), copy.onPage(url)])
    }

    setText('')
    setAbout('')
  }

  return (
    <div className="relative flex size-full min-h-0 min-w-0">
      <div className="relative min-h-0 min-w-0 flex-1">
        {children}
        {menu && shown.length > 0 && (
          <div
            className={cn(
              'absolute z-30 rounded-xl bg-(--ui-bg-elevated,var(--color-popover)) p-1 shadow-[0_12px_36px_rgb(0_0_0/0.3)] ring-1 ring-(--ui-stroke-secondary)',
              flat ? 'flex gap-0.5' : 'grid w-56'
            )}
            data-slot="browser-menu"
            role="menu"
            style={{
              left: `clamp(8px, ${menu.at.cx}px, calc(100% - ${flat ? 420 : 232}px))`,
              top: `clamp(8px, ${menu.at.cy + 10}px, calc(100% - ${flat ? 48 : shown.length * 32 + 16}px))`
            }}
          >
            {shown.map(([icon, label, run]) => (
              <button
                className={cn(
                  'flex h-8 cursor-pointer items-center gap-2 border-0 bg-transparent text-left text-xs text-foreground hover:bg-(--ui-bg-tertiary)',
                  flat ? 'rounded-lg px-2 font-medium' : 'rounded-lg px-2.5'
                )}
                key={label}
                onClick={run}
                role="menuitem"
                title={label}
                type="button"
              >
                <Codicon className="shrink-0 text-(--ui-text-tertiary)" name={icon} size="0.85rem" />
                {(!flat || !['comment-discussion', 'copy', 'search'].includes(icon)) && <span className="truncate">{label}</span>}
              </button>
            ))}
          </div>
        )}
        {bar ? (
          <div className={cn('absolute inset-x-3 bottom-3 z-20 mx-auto grid max-w-xl gap-1.5', chat && 'max-lg:hidden')}>
            {about && (
              <button className={cn(CHIP, 'max-w-full justify-self-start')} onClick={() => setAbout('')} title={about} type="button">
                <span className="truncate">“{short(about)}”</span>
                <Codicon name="close" size="0.7rem" />
              </button>
            )}
            {!text && !about && !chat && (
              <div className="flex justify-center gap-1.5">
                {([['summary', copy.summary, 'list-flat'], ['explain', copy.explain, 'lightbulb'], ['translate', copy.translate, 'globe']] as const).map(([kind, label, icon]) => (
                  <button className={CHIP} key={kind} onClick={() => ask(kind, '', label)} type="button">
                    <Codicon className="text-(--ui-text-tertiary)" name={icon} size="0.8rem" />
                    {label}
                  </button>
                ))}
              </div>
            )}
            <AgentInput
              onChange={setText}
              onSubmit={submit}
              placeholder={copy.barPlaceholder}
              right={
                <>
                  {chatButton}
                  <div className="flex shrink-0 rounded-lg bg-(--ui-bg-tertiary) p-0.5" role="radiogroup">
                    {(['ask', 'do'] as const).map(id => (
                      <button
                        aria-checked={mode === id}
                        className={cn('cursor-pointer rounded-md border-0 px-2 py-1 text-[0.6875rem] font-semibold', mode === id ? 'bg-(--ui-bg-elevated,var(--color-popover)) text-foreground shadow-sm' : 'bg-transparent text-(--ui-text-tertiary)')}
                        key={id}
                        onClick={() => setMode(id)}
                        role="radio"
                        title={id === 'ask' ? copy.modeAskHint : copy.modeDoHint}
                        type="button"
                      >
                        {id === 'ask' ? copy.modeAsk : copy.modeDo}
                      </button>
                    ))}
                  </div>
                  <button aria-label={copy.hide} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent text-(--ui-text-tertiary) hover:text-foreground" onClick={() => setBar(false)} title={copy.hide} type="button">
                    <Codicon name="chevron-down" size="0.8rem" />
                  </button>
                </>
              }
              value={text}
            />
          </div>
        ) : (
          <button
            aria-label={copy.open}
            className={cn('absolute right-3 bottom-3 z-20 grid size-10 cursor-pointer place-items-center rounded-xl border-0 shadow-[0_6px_18px_rgb(0_0_0/0.2)]', SOLID)}
            onClick={() => setBar(true)}
            title={copy.open}
            type="button"
          >
            <Codicon name="comment-discussion" size="1.05rem" />
          </button>
        )}
      </div>
      {chat && <SideChat first={chat.first} key={chat.id} onClose={() => setChat(null)} tab={tab} url={url} />}
    </div>
  )
}
