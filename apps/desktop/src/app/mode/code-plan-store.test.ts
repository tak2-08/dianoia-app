import { beforeEach, describe, expect, it } from 'vitest'

import { $planFirst, planAnswer, setPlanFirst, takePlanFirst } from './code-plan-store'

describe('takePlanFirst', () => {
  beforeEach(() => $planFirst.set(new Set()))

  it('turns one message of its own box into /plan, then switches off', () => {
    setPlanFirst('main', true)

    expect(takePlanFirst('tile:a', 'hello')).toBeNull()
    expect(takePlanFirst('main', ' add a login page ')).toBe('/plan add a login page')
    expect(takePlanFirst('main', 'next')).toBeNull()
  })

  it('leaves commands and empty messages as they are and stays on', () => {
    setPlanFirst('main', true)

    expect(takePlanFirst('main', '/undo')).toBeNull()
    expect(takePlanFirst('main', '  ')).toBeNull()
    expect($planFirst.get().has('main')).toBe(true)
  })
})

describe('planAnswer', () => {
  const user = (content: string) => ({ content: [{ text: content, type: 'text' }], role: 'user' })
  const says = (text: string) => ({ content: [{ text, type: 'text' }], role: 'assistant' })

  const writes = (path: string) => ({
    content: [{ args: { path }, toolName: 'write_file', type: 'tool-call' }],
    role: 'assistant'
  })

  it('finds the saved plan, from the call first', () => {
    const path = 'G:\\app\\.hermes\\plans\\2027-01-03_120000-login.md'

    expect(planAnswer([user('/plan login'), writes(path), says('Saved.')])).toBe(path)
    expect(planAnswer([user('[/plan — plan mode]\n\nFor this turn'), says('In `.hermes/plans/a-b.md`.')])).toBe(
      '.hermes/plans/a-b.md'
    )
  })

  it('is empty when the plan is only in the answer', () => {
    expect(planAnswer([user('/plan login'), says('1. Add the form.')])).toBe('')
  })

  it('is null for a question back, no answer, or no plan asked for', () => {
    expect(planAnswer([user('/plan login'), says('Which framework?')])).toBeNull()
    expect(planAnswer([user('/plan login')])).toBeNull()
    expect(planAnswer([user('/plan login'), says('Plan.'), user('go'), says('Done.')])).toBeNull()
    expect(planAnswer([user('/planet facts'), says('Mars.')])).toBeNull()
  })
})
