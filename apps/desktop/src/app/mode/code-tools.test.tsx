import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { computed } from 'nanostores'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { closeFilesPane } from '@/app/contrib/close-files-pane'
import { $terminalCollapsedRail, $terminalTakeover, setTerminalTakeover } from '@/app/right-sidebar/store'
import { group, split } from '@/components/pane-shell/tree/model'
import {
  $layoutTree,
  bindPaneVisibility,
  bindToolPaneCollapse,
  isPaneVisible,
  registerPaneCloser
} from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import { installBrand } from '@/lib/brand'
import { $interfaceMode, setInterfaceMode } from '@/store/interface-mode'
import { $fileBrowserOpen, setFileBrowserOpen } from '@/store/layout'
import { $reviewOpen, closeReview, openReviewFor } from '@/store/review'
import { $currentCwd, $selectedStoredSessionId } from '@/store/session'
import { $appMode, rememberSessionMode } from '@/store/session-mode'

import { PlanFirstChip } from './code-plan'
import { $planFirst } from './code-plan-store'
import { $openCodeTools, toggleCodeTool } from './code-tool-panes'
import { CodeTools } from './code-tools'

beforeAll(() => {
  registry.registerMany(
    ['sessions', 'workspace', 'files', 'review', 'terminal'].map(id => ({
      area: 'panes',
      data: {},
      id,
      render: () => null,
      title: id
    }))
  )
  bindPaneVisibility(
    'files',
    computed($fileBrowserOpen, open => open),
    () => setFileBrowserOpen(false),
    () => setFileBrowserOpen(true)
  )
  bindPaneVisibility(
    'review',
    computed($reviewOpen, open => open),
    closeReview,
    () => openReviewFor(null)
  )
  registerPaneCloser('files', closeFilesPane)
  bindToolPaneCollapse(
    'terminal',
    $terminalTakeover,
    () => setTerminalTakeover(false),
    () => setTerminalTakeover(true),
    $terminalCollapsedRail
  )
})

beforeEach(() => {
  installBrand()
  setInterfaceMode('simple')
  setFileBrowserOpen(false)
  closeReview()
  setTerminalTakeover(false)
  $layoutTree.set(
    split('row', [group(['sessions']), group(['workspace']), group(['files', 'review', 'terminal'])], [1, 3, 1])
  )
  $currentCwd.set('G:/app')
  $selectedStoredSessionId.set(null)
  $appMode.set('code')
  $planFirst.set(new Set())
})

afterEach(cleanup)
afterAll(() => installBrand(false))

describe('coding tools', () => {
  it('opens each pane beside the chat and closes only that one, in the simple interface', () => {
    toggleCodeTool('files')
    expect(isPaneVisible('files')).toBe(true)

    toggleCodeTool('review')
    expect($openCodeTools.get()).toBe('review')

    toggleCodeTool('review')
    expect($reviewOpen.get()).toBe(false)
    expect($openCodeTools.get()).toBe('files')

    toggleCodeTool('terminal')
    expect($openCodeTools.get()).toBe('terminal')
    toggleCodeTool('terminal')
    expect($openCodeTools.get()).toBe('files')

    toggleCodeTool('files')
    expect($openCodeTools.get()).toBe('')
    expect($interfaceMode.get()).toBe('simple')
  })

  it('shows its buttons only in a code chat and says what is open', () => {
    render(<CodeTools paneId="workspace" />)
    const files = screen.getByRole('button', { name: 'Files' })

    expect(files.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(files)
    expect(files.getAttribute('aria-pressed')).toBe('true')

    cleanup()
    rememberSessionMode('chat-1', 'chat')
    $selectedStoredSessionId.set('chat-1')
    render(<CodeTools paneId="workspace" />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('needs a folder for files and changes', () => {
    $currentCwd.set('')
    render(<CodeTools paneId="workspace" />)
    fireEvent.click(screen.getByRole('button', { name: 'Files: Choose a folder first' }))

    expect(isPaneVisible('files')).toBe(false)
  })
})

describe('PlanFirstChip', () => {
  it('is pressed while the next message asks for a plan, and forgets it in another chat', () => {
    const { rerender } = render(<PlanFirstChip disabled={false} scopeKey="a" />)
    const chip = screen.getByRole('button', { name: 'Plan first' })

    fireEvent.click(chip)
    expect(chip.getAttribute('aria-pressed')).toBe('true')

    rerender(<PlanFirstChip disabled={false} scopeKey="b" />)
    expect(chip.getAttribute('aria-pressed')).toBe('false')
  })
})
