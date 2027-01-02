// @vitest-environment jsdom
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

import { group, split } from '@/components/pane-shell/tree/model'
import { $hiddenTreePanes, $layoutTree, $narrowViewport } from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import { installBrand } from '@/lib/brand'
import { clearPaneWidthOverride, setPaneWidthOverride } from '@/store/panes'
import { $shellChoice } from '@/store/shell-variant'

import { $panelKind, $toolPanelWidths, installDeveloperToolPanelWidth, panelKindOf } from './developer-tool-panel'

const panel = (active: string) =>
  split('row', [group(['workspace'], { id: 'chat' }), group(['portal-overview', 'files', 'terminal', 'review'], { active, id: 'panel' })], [3, 1], 'root')

beforeAll(() => {
  installBrand(true)

  for (const id of ['workspace', 'portal-overview', 'files', 'terminal', 'review']) {
    registry.register({ area: 'panes', data: {}, id, render: () => null, title: id })
  }
})

afterAll(() => installBrand(false))

beforeEach(() => {
  $shellChoice.set(true)
  $narrowViewport.set(false)
  $hiddenTreePanes.set(new Set())
  $toolPanelWidths.set({})
})

it('keeps one width for each kind of tab and follows the one in front', () => {
  const root = document.createElement('div')
  const width = () => root.style.getPropertyValue('--developer-tool-panel-width')
  $layoutTree.set(panel('portal-overview'))
  const stop = installDeveloperToolPanelWidth(root)

  expect(width()).toBe('20rem')

  // A drag writes the new size to every pane of the zone; it is the front tab's.
  for (const id of ['portal-overview', 'files', 'terminal', 'review']) {
    setPaneWidthOverride(id, 300)
  }

  expect($toolPanelWidths.get()).toEqual({ overview: 300 })

  $layoutTree.set(panel('terminal'))
  expect($panelKind.get()).toBe('code')
  expect(width()).toBe('min(50%, 64rem)')
  expect(root.dataset.panelShift).toBe('')

  setPaneWidthOverride('terminal', 700)
  $layoutTree.set(panel('portal-overview'))
  expect(width()).toBe('300px')

  clearPaneWidthOverride('portal-overview')
  expect($toolPanelWidths.get()).toEqual({ code: 700 })
  expect(width()).toBe('20rem')
  stop()
})

it('tells the kinds apart', () => {
  expect(['portal-overview', 'files', 'review', 'preview-tile:x', 'plugin-workspace:y'].map(panelKindOf)).toEqual(['overview', 'files', 'code', 'page', 'work'])
})
