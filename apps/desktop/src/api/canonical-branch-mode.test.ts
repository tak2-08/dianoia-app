import { expect, it } from 'vitest'

import { CanonicalDesktopProtocol } from './canonical-protocol'

const opened = () => {
  const protocol = new CanonicalDesktopProtocol()
  protocol.event({ type: 'session.info', session_id: 's', payload: { execution_generation: 2, revision: 7 } })

  return protocol
}

it('a copy in another mode names it in the branch request, and a plain branch does not', () => {
  expect(opened().prepare('session.branch_whole', { mode: 'work', session_id: 's' })).toMatchObject({
    expected_generation: 2,
    expected_revision: 7,
    operation: 'branch',
    payload: { mode: 'work' },
    session_id: 's'
  })
  expect(opened().prepare('session.branch_stored', { mode: 'code', parent_session_id: 's' })).toMatchObject({
    payload: { mode: 'code' }
  })
  expect(opened().prepare('session.branch_whole', { session_id: 's' })).toMatchObject({ payload: {} })
})
