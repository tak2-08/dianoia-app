import { useStore } from '@nanostores/react'
import { useEffect, useState } from 'react'

import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { $appMode } from '@/store/session-mode'

import { type ComposerTarget, requestComposerInsertAcked } from '../chat/composer/focus'
import { RICH_INPUT_SLOT } from '../chat/composer/rich-editor'

import { type ModeCopy, useModeCopy } from './copy'
import { selectFirstBlank, type Starter, startersFor } from './starters'

export function dayPart(hour: number): keyof ModeCopy['greeting'] {
  return hour < 5 || hour >= 22 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
}

/** Above the box of an empty chat: the time of day, and what this side is for. */
export function HomeGreeting() {
  const copy = useModeCopy()
  const mode = useStore($appMode)
  const [part, setPart] = useState(() => dayPart(new Date().getHours()))

  useEffect(() => {
    const timer = window.setInterval(() => setPart(dayPart(new Date().getHours())), 60_000)

    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="home-greeting">
      <h1>{copy.greeting[part]}</h1>
      <p>{copy.about[mode]}</p>
    </div>
  )
}

/** Under the box while it is empty. A click writes the request into the box and never sends it. */
export function HomeStarters({ target }: { target: ComposerTarget }) {
  const { locale } = useI18n()
  const copy = useModeCopy()
  const mode = useStore($appMode)

  const start = async (starter: Starter, button: HTMLElement) => {
    const editor = button
      .closest('[data-slot="composer-dock"]')
      ?.querySelector<HTMLElement>(`[data-slot="${RICH_INPUT_SLOT}"]`)

    await requestComposerInsertAcked(starter.prompt, { target })
    // The box puts its own caret at the end first.
    window.setTimeout(() => editor?.isConnected && (editor.focus(), selectFirstBlank(editor)), 60)
  }

  return (
    <ul aria-label={copy.starters} className="home-starters">
      {startersFor(mode, locale).map(starter => (
        <li key={starter.icon}>
          <button onClick={event => void start(starter, event.currentTarget)} type="button">
            <Codicon name={starter.icon} />
            <span>{starter.label}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
