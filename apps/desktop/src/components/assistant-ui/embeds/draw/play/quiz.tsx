import './play.css'

import { type ReactNode, useId, useMemo, useRef, useState } from 'react'

import { text } from '../fields'
import { DrawFrame, say, useKo } from '../frame'
import type { DrawProps } from '../index'

import { accepts, type Question, readQuiz } from './quiz-read'

type Verdict = 'right' | 'unclear' | 'wrong'

interface Reply {
  /** Options picked, or nothing for a typed answer. */
  picked: number[]
  typed: string
  verdict: Verdict
}

export function judge(question: Question, picked: readonly number[], typed: string): Verdict {
  if (question.options.length === 0) {
    return question.expected.length === 0 ? 'unclear' : accepts(question.expected, typed) ? 'right' : 'wrong'
  }

  return question.correct.length === 0 ? 'unclear' : question.correct.length === picked.length && question.correct.every(at => picked.includes(at)) ? 'right' : 'wrong'
}

export function Tick({ good }: { good: boolean }) {
  return (
    <svg aria-hidden="true" className="draw-try-tick" height="16" viewBox="0 0 16 16" width="16">
      <circle cx="8" cy="8" fill={good ? 'var(--chart-good)' : 'var(--chart-bad)'} r="8" />
      <path d={good ? 'M4.6 8.3 7 10.7l4.6-5' : 'm5.4 5.4 5.2 5.2m0-5.2-5.2 5.2'} fill="none" stroke="var(--chart-surface)" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
    </svg>
  )
}

/** One question after another, each judged at once, with the score at the end. */
export default function Quiz({ raw }: DrawProps) {
  const ko = useKo()
  const all = useMemo(() => readQuiz(raw), [raw])
  // The questions of this round: all of them, or those missed the last time.
  const [round, setRound] = useState(() => all.map((_question, index) => index))
  const [at, setAt] = useState(0)
  const [replies, setReplies] = useState<Readonly<Record<number, Reply>>>({})
  const [picked, setPicked] = useState<number[]>([])
  const [typed, setTyped] = useState('')
  const [ended, setEnded] = useState(false)
  const board = useRef<HTMLDivElement>(null)
  const id = useId()
  const number = round[at]!
  const question = all[number]!
  const reply = replies[number]
  const several = question.correct.length > 1
  const options = question.truth ? [say(ko, 'O 맞아요', 'True'), say(ko, 'X 아니에요', 'False')] : question.options
  const counted = round.filter(index => replies[index] && replies[index].verdict !== 'unclear')
  const right = counted.filter(index => replies[index]!.verdict === 'right').length
  const missed = round.filter(index => replies[index]?.verdict === 'wrong')
  const last = at === round.length - 1

  const answer = (choice: number[], words = '') => setReplies(current => ({ ...current, [number]: { picked: choice, typed: words, verdict: judge(question, choice, words) } }))

  const start = (questions: number[]) => {
    setRound(questions)
    setReplies({})
    setPicked([])
    setTyped('')
    setAt(0)
    setEnded(false)
  }

  const next = () => {
    setPicked([])
    setTyped('')

    if (last) {
      setEnded(true)
    } else {
      setAt(at + 1)
    }

    // The pressed button is gone; the keyboard goes on from the board.
    board.current?.focus({ preventScroll: true })
  }

  const correctText = question.options.length === 0 ? question.expected[0] : question.correct.map(place => options[place]).join(', ')
  let body: ReactNode

  if (ended) {
    const total = counted.length
    const share = total > 0 ? right / total : 0

    body = (
      <div className="draw-try-quiz-end">
        <p className="draw-try-quiz-score">
          <b>{right}</b> / {total}
        </p>
        <p>
          {total === 0
            ? say(ko, '정답이 분명한 문제가 없어서 점수를 매기지 않았어요.', 'None of the questions had a clear answer key, so there is no score.')
            : share === 1
              ? say(ko, '모두 맞혔어요!', 'All correct!')
              : share >= 0.6
                ? say(ko, `잘했어요. ${missed.length}문제만 다시 보면 돼요.`, `Well done. Only ${missed.length} to look at again.`)
                : say(ko, `${missed.length}문제를 다시 풀어 보세요.`, `Try ${missed.length} of them again.`)}
        </p>
        <ol className="draw-try-quiz-list">
          {round.map(index => {
            const given = replies[index]
            const entry = all[index]!
            const words = entry.truth ? [say(ko, '맞아요', 'True'), say(ko, '아니에요', 'False')] : entry.options

            return (
              <li key={index}>
                {given?.verdict === 'unclear' ? <span className="draw-try-tick draw-try-tick-none">?</span> : <Tick good={given?.verdict === 'right'} />}
                <span>
                  <span className="sr-only">{given?.verdict === 'right' ? say(ko, '맞음: ', 'Right: ') : given?.verdict === 'wrong' ? say(ko, '틀림: ', 'Wrong: ') : ''}</span>
                  {entry.q}
                  {given?.verdict === 'wrong' && <small>{`${say(ko, '정답', 'Answer')}: ${entry.options.length > 0 ? entry.correct.map(place => words[place]).join(', ') : entry.expected[0]}`}</small>}
                </span>
              </li>
            )
          })}
        </ol>
        <div className="draw-try-choices">
          {missed.length > 0 && missed.length < all.length && (
            <button className="draw-button draw-main" onClick={() => start(missed)} type="button">
              {say(ko, '틀린 문제만 다시', 'Only the missed ones')}
            </button>
          )}
          <button className={missed.length > 0 && missed.length < all.length ? 'draw-button' : 'draw-button draw-main'} onClick={() => start(all.map((_question, index) => index))} type="button">
            {say(ko, '처음부터 다시', 'Start again')}
          </button>
        </div>
      </div>
    )
  } else {
    body = (
      <>
        <div className="draw-try-quiz-top" hidden={round.length === 1}>
          <span>{say(ko, `${round.length}문제 중 ${at + 1}번째`, `Question ${at + 1} of ${round.length}`)}</span>
          <span
            aria-label={
              Object.keys(replies).length > 0
                ? say(ko, `맞음 ${right}, 틀림 ${missed.length}, 남음 ${round.length - Object.keys(replies).length}`, `${right} right, ${missed.length} wrong, ${round.length - Object.keys(replies).length} to go`)
                : say(ko, '아직 푼 문제가 없어요', 'None answered yet')
            }
            className="draw-try-quiz-dots"
            role="img"
          >
            {round.length <= 20 && round.map((index, place) => <i data-now={place === at || undefined} data-verdict={replies[index]?.verdict} key={index} />)}
          </span>
        </div>
        <p className="draw-try-quiz-q" id={`${id}q`}>
          {question.q}
        </p>
        {several && !reply && <p className="draw-try-quiz-hint">{say(ko, '답이 여러 개예요. 모두 고르세요.', 'More than one is right. Pick them all.')}</p>}
        {options.length > 0 ? (
          <div aria-labelledby={`${id}q`} className="draw-try-options" role="group">
            {options.map((option, index) => {
              const good = reply && question.correct.includes(index)
              const bad = reply && reply.verdict !== 'unclear' && reply.picked.includes(index) && !good
              const chosen = reply ? reply.picked.includes(index) : picked.includes(index)

              return (
                <button
                  aria-disabled={Boolean(reply)}
                  aria-pressed={chosen}
                  className="draw-try-option"
                  data-verdict={good ? 'right' : bad ? 'wrong' : undefined}
                  key={index}
                  onClick={() => {
                    if (reply) {
                      return
                    }

                    if (several) {
                      setPicked(picked.includes(index) ? picked.filter(entry => entry !== index) : [...picked, index])
                    } else {
                      answer([index])
                    }
                  }}
                  type="button"
                >
                  <span className="draw-try-option-mark">{good || bad ? <Tick good={Boolean(good)} /> : question.truth ? '' : String.fromCharCode(65 + index)}</span>
                  <span>{option}</span>
                  {good && <span className="draw-try-option-says">{say(ko, '정답', 'Correct')}</span>}
                  {bad && <span className="draw-try-option-says">{say(ko, '고른 답', 'Your answer')}</span>}
                </button>
              )
            })}
          </div>
        ) : (
          <form
            className="draw-try-type"
            onSubmit={event => {
              event.preventDefault()

              if (typed.trim() && !reply) {
                answer([], typed.trim())
              }
            }}
          >
            <input aria-labelledby={`${id}q`} autoComplete="off" onChange={event => setTyped(event.target.value)} placeholder={say(ko, '답을 써 보세요', 'Type your answer')} readOnly={Boolean(reply)} type="text" value={reply ? reply.typed : typed} />
            {!reply && (
              <button className="draw-button draw-main" disabled={!typed.trim()} type="submit">
                {say(ko, '확인', 'Check')}
              </button>
            )}
          </form>
        )}
        {several && !reply && (
          <button className="draw-button draw-main" disabled={picked.length === 0} onClick={() => answer([...picked].sort((a, b) => a - b))} type="button">
            {say(ko, '확인', 'Check')}
          </button>
        )}
        <div aria-live="polite">
          {reply && (
            <div className="draw-try-verdict">
              <p className="draw-try-verdict-head" data-verdict={reply.verdict}>
                {reply.verdict === 'unclear' ? (
                  say(ko, '정답 표시가 분명하지 않아 채점하지 않았어요.', 'The answer key is unclear, so this one is not scored.')
                ) : (
                  <>
                    <Tick good={reply.verdict === 'right'} /> {reply.verdict === 'right' ? say(ko, '맞았어요', 'Correct') : say(ko, '아쉬워요', 'Not quite')}
                  </>
                )}
              </p>
              {reply.verdict === 'unclear' && question.key && <p>{`${say(ko, '적혀 있는 답', 'It says')}: ${question.key}`}</p>}
              {reply.verdict === 'wrong' && question.options.length === 0 && (
                <p>
                  {`${say(ko, '정답', 'Answer')}: ${correctText}`}{' '}
                  <button className="draw-try-link" onClick={() => setReplies(current => ({ ...current, [number]: { ...reply, verdict: 'right' } }))} type="button">
                    {say(ko, '내 답도 맞아요', 'Mine is right too')}
                  </button>
                </p>
              )}
              {question.why && <p>{question.why}</p>}
              <button className="draw-button draw-main" onClick={next} type="button">
                {last ? say(ko, '결과 보기', 'See the score') : say(ko, '다음 문제', 'Next question')}
              </button>
            </div>
          )}
        </div>
      </>
    )
  }

  return (
    <DrawFrame note={text(raw.note)} onReset={Object.keys(replies).length > 0 && !ended && (() => start(all.map((_question, index) => index)))} title={text(raw.title) || say(ko, '퀴즈', 'Quiz')}>
      <div className="draw-try-quiz" ref={board} tabIndex={-1}>
        {body}
      </div>
    </DrawFrame>
  )
}
