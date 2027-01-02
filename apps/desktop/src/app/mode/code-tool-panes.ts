import { computed } from 'nanostores'

import { prepareDeveloperToolPanel } from '@/app/redesign/developer-tool-panel'
import { setTerminalTakeover } from '@/app/right-sidebar/store'
import { toggleTerminalPane } from '@/app/right-sidebar/terminal/reveal-focus'
import { togglePaneReveal } from '@/components/pane-shell'
import { $narrowOverlayPaneIds } from '@/components/pane-shell/narrow-overlay-state'
import { findGroupOfPane } from '@/components/pane-shell/tree/model'
import {
  $collapsedTreeSides,
  $dismissedPanes,
  $hiddenTreePanes,
  $layoutTree,
  $narrowViewport,
  activateTreePane,
  closeTreePane,
  dismissTreePane,
  isPaneVisible,
  revealTreePane,
  shownPanesInGroup
} from '@/components/pane-shell/tree/store'
import { $fileBrowserOpen, $rightRailActiveTabId, selectRightRailTab, setFileBrowserOpen } from '@/store/layout'
import { $visiblePreviewTabs, openBrowserTab } from '@/store/preview'
import { PREVIEW_TILE_PREFIX } from '@/store/preview-explicit'
import { closeReview, openReview } from '@/store/review'

/** The panes a code chat opens from its header. Each has its own open state; none of them changes the interface mode. */
export type CodeTool = 'files' | 'preview' | 'review' | 'terminal'

export const CODE_TOOLS: readonly CodeTool[] = ['review', 'files', 'terminal', 'preview']

/** Whose changes the review shows: a split chat's own folder, or the main chat (null). */
export interface ReviewOrigin {
  cwd: null | string
  target: string
}

/** The page or file the preview button brings back: the tab last in front, else the newest. */
function previewPane(): null | string {
  const tabs = $visiblePreviewTabs.get()
  const tab = tabs.find(candidate => candidate.id === $rightRailActiveTabId.get()) ?? tabs.at(-1)

  return tab ? `${PREVIEW_TILE_PREFIX}:${tab.id}` : null
}

const onScreen = (pane: string) => ($narrowViewport.get() ? $narrowOverlayPaneIds.get().has(pane) : isPaneVisible(pane))

const openPane = (tool: CodeTool): null | string =>
  tool === 'preview'
    ? ($visiblePreviewTabs
        .get()
        .map(tab => `${PREVIEW_TILE_PREFIX}:${tab.id}`)
        .find(onScreen) ?? null)
    : onScreen(tool)
      ? tool
      : null

/** The tools on screen now, as one value ("files preview") so a resize does not redraw the header. */
export const $openCodeTools = computed(
  [
    $layoutTree,
    $dismissedPanes,
    $hiddenTreePanes,
    $collapsedTreeSides,
    $narrowViewport,
    $narrowOverlayPaneIds,
    $visiblePreviewTabs
  ],
  () => CODE_TOOLS.filter(openPane).join(' ')
)

/** Puts another open tab of the same panel in front; false when the pane is the only one there. */
function frontSibling(pane: string): boolean {
  const tree = $layoutTree.get()
  const group = tree ? findGroupOfPane(tree, pane) : null
  const sibling = group && !group.panes.includes('workspace') && shownPanesInGroup(group).findLast(id => id !== pane)

  if (!group || !sibling) {
    return false
  }

  activateTreePane(group.id, sibling)

  return true
}

function closeTool(tool: CodeTool, pane: string): void {
  if ($narrowViewport.get()) {
    togglePaneReveal(pane, 'close')

    return
  }

  const shared = frontSibling(pane)

  if (tool === 'review') {
    closeReview()
  } else if (tool === 'terminal') {
    setTerminalTakeover(false)
  } else if (tool === 'preview') {
    dismissTreePane(pane)
  } else if (shared) {
    // The tree's own Close folds the whole side, with the tab just put in front.
    $fileBrowserOpen.set(false)
  } else {
    closeTreePane(pane)
  }
}

function showTool(tool: CodeTool, origin: ReviewOrigin): void {
  const narrow = $narrowViewport.get()

  if (tool === 'terminal' && !narrow) {
    toggleTerminalPane()

    return
  }

  if (tool === 'review') {
    openReview(origin.cwd, origin.target)
  } else if (tool === 'files') {
    setFileBrowserOpen(true)
  } else if (tool === 'terminal') {
    setTerminalTakeover(true)
  } else if (!previewPane()) {
    openBrowserTab()
  }

  const pane = tool === 'preview' ? previewPane() : tool

  if (!pane) {
    return
  }

  if (tool === 'preview') {
    selectRightRailTab(pane.slice(PREVIEW_TILE_PREFIX.length + 1) as Parameters<typeof selectRightRailTab>[0])
  }

  prepareDeveloperToolPanel(pane)
  revealTreePane(pane)

  if (narrow) {
    togglePaneReveal(pane, 'open')
  }
}

export function toggleCodeTool(tool: CodeTool, origin: ReviewOrigin = { cwd: null, target: 'main' }): void {
  const pane = openPane(tool)

  if (pane) {
    closeTool(tool, pane)
  } else {
    showTool(tool, origin)
  }
}
