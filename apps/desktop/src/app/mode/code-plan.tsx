import './code-mode.css'

import { useAuiState } from '@assistant-ui/react'
import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { requestComposerInsert, requestComposerSubmit } from '@/app/chat/composer/focus'
import { useComposerScope } from '@/app/chat/composer/scope'
import { useSessionView } from '@/app/chat/session-view'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import { isOwnBuild } from '@/lib/brand'
import { triggerHaptic } from '@/lib/haptics'
import { localPreviewTarget } from '@/lib/local-preview'
import { openPreview } from '@/store/preview'

import { useViewMode } from './code-chat-mode'
import { useCodeCopy } from './code-copy'
import { $planFirst, planAnswer, setPlanFirst } from './code-plan-store'

/** "Plan first" beside the message box of a code chat: the next message asks for a plan, not for changes. */
export function PlanFirstChip({ disabled, scopeKey }: { disabled: boolean; scopeKey: string }) {
  const copy = useCodeCopy()
  const { target } = useComposerScope()
  const code = useViewMode() === 'code'
  const on = useStore($planFirst).has(target)

  // The choice is for the message being written here, not for the next chat opened in this box.
  useEffect(() => () => setPlanFirst(target, false), [code, scopeKey, target])

  if (!code) {
    return null
  }

  return (
    <Tip label={copy.planHint}>
      <button
        aria-label={copy.planFirst}
        aria-pressed={on}
        className="code-chip"
        data-slot="plan-first-chip"
        disabled={disabled}
        onClick={() => {
          triggerHaptic('selection')
          setPlanFirst(target, !on)
        }}
        type="button"
      >
        <Codicon name="checklist" size="0.875rem" />
        <span className="code-chip-label">{copy.planFirst}</span>
      </button>
    </Tip>
  )
}

/** Under the newest answer when it was a plan: read it, or let the work begin. */
export function PlanApproval() {
  const answer = useAuiState(state => {
    const { isRunning, messages } = state.thread

    return !isOwnBuild() || isRunning || messages.at(-1)?.id !== state.message.id ? null : planAnswer(messages)
  })

  return answer === null ? null : <PlanApprovalRow path={answer} />
}

function PlanApprovalRow({ path }: { path: string }) {
  const copy = useCodeCopy()
  const { target } = useComposerScope()
  const cwd = useStore(useSessionView().$cwd)
  const plan = path ? localPreviewTarget(path, cwd) : null

  const approve = () => {
    const text = copy.planMessage(path)

    triggerHaptic('submit')

    // No message box can send right now: leave the words in it.
    if (!requestComposerSubmit(text, { target })) {
      requestComposerInsert(text, { target })
    }
  }

  return (
    <div className="plan-approval" data-slot="plan-approval">
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={approve} size="sm" type="button">
          {copy.planGo}
        </Button>
        {plan && (
          <Button onClick={() => openPreview(plan)} size="sm" type="button" variant="ghost">
            {copy.planOpen}
          </Button>
        )}
      </div>
      <p className="text-xs leading-5 text-(--ui-text-tertiary)">{copy.planNext}</p>
    </div>
  )
}
