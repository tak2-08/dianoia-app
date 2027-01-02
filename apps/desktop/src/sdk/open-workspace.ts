import { createElement } from 'react'

import { DEVELOPER_TOOL_PANEL_WIDTH } from '@/app/redesign/developer-tool-panel'
import {
  registerPaneCloser,
  removeTreePane,
  revealTreePane,
  setTreeSideCollapsed
} from '@/components/pane-shell/tree/store'
import { registry } from '@/contrib/registry'
import type { PluginWorkspaceOptions } from '@/contrib/types'
import { isOwnBuild } from '@/lib/brand'
import { openOverviewPane, OVERVIEW_PANE_ID } from '@/store/overview-pane'
import { $portalShell } from '@/store/shell-variant'
import {
  prepareRegisteredToolPanel,
  registerToolPanelPane,
  unregisterToolPanelPane
} from '@/store/tool-panel-panes'

/** Open (or re-front) a plugin-rendered workspace tile, or dock it into the redesign's right-hand
 *  tool panel when `surface === 'tool-panel'` (HADESK-194). */
export function openPluginWorkspace(id: string, options: PluginWorkspaceOptions): () => void {
  const key = (id ?? '').trim()

  if (!key || typeof options?.render !== 'function') {
    throw new Error('openWorkspace: an id and a render function are required')
  }

  const paneId = `plugin-workspace:${key}`
  const inToolPanel = options.surface === 'tool-panel' && $portalShell.get()

  if (inToolPanel) {
    registerToolPanelPane(paneId)
  }

  const dispose = registry.register({
    area: 'panes',
    data: {
      approvalScope: options.approvalScope,
      // In a narrow window the panel lies over the chat instead of squeezing it.
      collapsible: inToolPanel && isOwnBuild() ? true : undefined,
      dock:
        options.dock ??
        (inToolPanel ? { pane: OVERVIEW_PANE_ID, pos: 'center' } : { pane: 'workspace', pos: 'center' }),
      headerVeto: options.headerVeto,
      minWidth: options.minWidth ?? '22rem',
      placement: inToolPanel ? 'right' : 'main',
      tabLead: options.tabLead,
      uncloseable: options.uncloseable,
      // One width for whatever the tool panel shows. Without it a panel that holds this tab alone falls back to a share
      // of the window, narrower than its own controls.
      width: inToolPanel ? DEVELOPER_TOOL_PANEL_WIDTH : undefined
    },
    id: paneId,
    render: options.headerVeto
      ? () =>
          createElement(
            'div',
            { className: 'flex h-full min-h-0 w-full flex-col', 'data-plugin-page': '' },
            createElement('div', { className: 'relative flex min-h-0 w-full flex-1 flex-col' }, options.render())
          )
      : options.render,
    title: options.title ?? key
  })

  const close = () => {
    registerPaneCloser(paneId)
    unregisterToolPanelPane(paneId)
    dispose()
    removeTreePane(paneId)
    options.onClose?.()
  }

  registerPaneCloser(paneId, close)

  if (inToolPanel) {
    openOverviewPane()
    setTreeSideCollapsed('right', false)
    prepareRegisteredToolPanel(paneId)
  }

  revealTreePane(paneId)

  return close
}
