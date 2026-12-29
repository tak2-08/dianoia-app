import './play.css'

import { useMemo, useRef, useState } from 'react'

import { text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'

import { type Card, readCards } from './cards-read'

/** The same numbers in another order (Fisher–Yates). */
export function shuffled(order: readonly number[], random: () => number = Math.random): number[] {
  const mixed = [...order]

  for (let index = mixed.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[mixed[index], mixed[other]] = [mixed[other]!, mixed[index]!]
  }

  return mixed
}

/** Short words large, sentences at reading size. */
const sizeOf = (words: string) => ([...words].length <= 12 ? 'large' : [...words].length <= 60 ? 'middle' : 'small')

/** Cards to turn over and sort into known and not yet known. */
export default function Cards({ raw }: DrawProps) {
  const ko = useKo()
  const cards = useMemo(() => readCards(raw), [raw])
  const natural = useMemo(() => cards.map((_card, index) => index), [cards])
  const [order, setOrder] = useState(natural)
  const [at, setAt] = useState(0)
  const [turned, setTurned] = useState(false)
  const [known, setKnown] = useState<Readonly<Record<number, boolean>>>({})
  const [ended, setEnded] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const index = order[at]!
  const card: Card = cards[index]!
  const learned = order.filter(entry => known[entry] === true).length
  const again = order.filter(entry => known[entry] === false)

  const go = (to: number) => {
    setTurned(false)
    setAt(Math.min(order.length - 1, Math.max(0, to)))
  }

  const start = (next: number[], forget: boolean) => {
    setOrder(next)
    setAt(0)
    setTurned(false)
    setEnded(false)

    if (forget) {
      setKnown({})
    }
  }

  const mark = (knows: boolean) => {
    setKnown(current => ({ ...current, [index]: knows }))

    if (at === order.length - 1) {
      setEnded(true)
    } else {
      go(at + 1)
      button.current?.focus({ preventScroll: true })
    }
  }

  const side = (words: string, more: string, name: string, back: boolean) => (
    <span aria-hidden={back !== turned} className="draw-try-card-side" data-back={back || undefined} data-size={sizeOf(words)}>
      {/* On the front it says what to press, which a saved picture cannot do. */}
      <span className="draw-try-card-name" data-not-saved={back ? undefined : ''}>
        {name}
      </span>
      <span className="draw-try-card-words">{words}</span>
      {more && <span className="draw-try-card-more">{more}</span>}
    </span>
  )

  return (
    <DrawFrame
      note={text(raw.note)}
      onReset={(at > 0 || ended || Object.keys(known).length > 0 || order !== natural) && (() => start(natural, true))}
      table={() => ({ head: [say(ko, '앞면', 'Front'), say(ko, '뒷면', 'Back')], rows: cards.map(entry => [entry.front, entry.back]) })}
      title={text(raw.title) || say(ko, '암기 카드', 'Flash cards')}
    >
      {ended ? (
        <div className="draw-try-quiz-end">
          <p className="draw-try-quiz-score">
            <b>{learned}</b> / {order.length}
          </p>
          <p>{again.length === 0 ? say(ko, '모두 알고 있어요!', 'You know them all!') : say(ko, `${again.length}장은 한 번 더 보면 좋겠어요.`, `${again.length} to see once more.`)}</p>
          <div className="draw-try-choices">
            {again.length > 0 && (
              <button className="draw-button draw-main" onClick={() => start(again, true)} type="button">
                {say(ko, '모르는 카드만 다시', 'Only those again')}
              </button>
            )}
            <button className={again.length > 0 ? 'draw-button' : 'draw-button draw-main'} onClick={() => start(natural, true)} type="button">
              {say(ko, '처음부터 다시', 'Start again')}
            </button>
          </div>
        </div>
      ) : (
        <div
          className="draw-try-cards"
          onKeyDown={event => {
            const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0

            if (step) {
              event.preventDefault()
              go(at + step)
            }
          }}
        >
          <div className="draw-try-quiz-top">
            <span>{order.length > 1 && `${at + 1} / ${order.length}`}</span>
            <span>
              {learned + again.length > 0 && say(ko, `아는 카드 ${learned} · 다시 볼 카드 ${again.length}`, `Known ${learned} · Again ${again.length}`)}
            </span>
          </div>
          <button
            aria-label={turned ? `${say(ko, '뒷면', 'Back')}: ${card.back}${card.more ? `. ${card.more}` : ''}` : `${say(ko, '앞면', 'Front')}: ${card.front}. ${say(ko, '눌러서 뒤집기', 'Press to turn over')}`}
            className="draw-try-card"
            data-turned={turned || undefined}
            key={index}
            onClick={() => setTurned(!turned)}
            ref={button}
            type="button"
          >
            <span className="draw-try-card-turn">
              {side(card.front, '', say(ko, '눌러서 뒤집기', 'Press to turn over'), false)}
              {side(card.back, card.more, card.front.length <= 40 ? card.front : say(ko, '뒷면', 'Back'), true)}
            </span>
          </button>
          <div className="draw-try-card-controls" data-not-saved="">
            <span className="draw-player">
              <button aria-label={say(ko, '이전 카드', 'Previous card')} disabled={at === 0} onClick={() => go(at - 1)} type="button">
                ‹
              </button>
              <button aria-label={say(ko, '다음 카드', 'Next card')} disabled={at === order.length - 1} onClick={() => go(at + 1)} type="button">
                ›
              </button>
            </span>
            <span className="draw-try-choices">
              <button aria-pressed={known[index] === false} className="draw-try-choice" onClick={() => mark(false)} type="button">
                {say(ko, '다시 볼래요', 'Once more')}
              </button>
              <button aria-pressed={known[index] === true} className="draw-try-choice" onClick={() => mark(true)} type="button">
                {say(ko, '알아요', 'I know it')}
              </button>
            </span>
            {cards.length > 2 && (
              <button className="draw-try-link" onClick={() => start(shuffled(order), false)} type="button">
                {say(ko, '섞기', 'Shuffle')}
              </button>
            )}
          </div>
        </div>
      )}
    </DrawFrame>
  )
}
