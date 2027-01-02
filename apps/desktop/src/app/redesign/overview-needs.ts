import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import { $clarifyRequests } from '@/store/clarify'
import { $approvalRequests, $secretRequests, $sudoRequests } from '@/store/prompts'

const REVIEW_TARGETS = [
  '[data-approval-stack]',
  '[data-slot="tool-approval-stack"]',
  '[data-slot="clarify-card"]',
  '[data-slot="sudo-card"]',
  '[data-slot="secret-card"]'
] as const

export interface NeedsItem {
  key: string
  kind: 'approval' | 'password' | 'question' | 'secret'
  label: string
}

/** The review card that belongs to the active chat, when the chat has one. */
const approvalLabel = (request: { command?: string; description?: string; risk?: string; target?: unknown }): string => {
  const target = request.target

  if (target && typeof target === 'object') {
    if ('path' in target && typeof target.path === 'string') {
      return target.path
    }

    if ('host' in target && typeof target.host === 'string') {
      return target.host
    }
  }

  return request.description?.trim() || request.command?.trim() || request.risk?.trim() || 'Approval needed'
}

export function useNeedsItems(runtimeId: null | string, focusedId: null | string): NeedsItem[] {
  const approvals = useStore($approvalRequests)
  const clarify = useStore($clarifyRequests)
  const sudo = useStore($sudoRequests)
  const secret = useStore($secretRequests)

  return useMemo(() => {
    const keys = [...new Set([runtimeId, focusedId, ''].filter((key): key is string => key !== null))]
    const items: NeedsItem[] = []
    const seen = new Set<string>()

    const add = (kind: NeedsItem['kind'], key: string, label: string) => {
      if (seen.has(key)) {
        return
      }

      seen.add(key)
      items.push({ key, kind, label })
    }

    for (const key of keys) {
      const approval = approvals[key]

      if (approval) {
        add('approval', `approval:${approval.requestId ?? key}`, approvalLabel(approval))
      }

      const question = clarify[key]

      if (question) {
        add('question', `clarify:${question.requestId}`, question.questions[0]?.question || 'A question needs your answer')
      }

      const password = sudo[key]

      if (password) {
        add(
          'password',
          `sudo:${password.requestId}`,
          password.description?.trim() || password.command?.trim() || 'Administrator password'
        )
      }

      const credential = secret[key]

      if (credential) {
        add('secret', `secret:${credential.requestId}`, credential.prompt?.trim() || credential.envVar)
      }
    }

    return items
  }, [approvals, clarify, focusedId, runtimeId, secret, sudo])
}

/** Bring the card that waits for an answer into view, with the keyboard on it. */
export function focusReviewTarget() {
  const target = REVIEW_TARGETS.map(selector => document.querySelector<HTMLElement>(selector)).find(Boolean)

  if (!target) {
    return
  }

  target.scrollIntoView?.({ block: 'nearest' })

  const focusable =
    target.matches('a, button, input, select, textarea, [tabindex]')
      ? target
      : target.querySelector<HTMLElement>('a, button, input, select, textarea, [tabindex]:not([tabindex="-1"])')

  focusable?.focus()
}
