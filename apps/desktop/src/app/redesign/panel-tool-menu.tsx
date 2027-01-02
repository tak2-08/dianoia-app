import { useStore } from '@nanostores/react'
import type { ReactElement } from 'react'

import { toggleTerminalPane } from '@/app/right-sidebar/terminal/reveal-focus'
import { togglePaneReveal } from '@/components/pane-shell'
import { $narrowViewport, $paneVisible, isPaneVisible, revealTreePane } from '@/components/pane-shell/tree/store'
import { Codicon } from '@/components/ui/codicon'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { setFileBrowserOpen } from '@/store/layout'
import { focusedReviewOrigin, openReview } from '@/store/review'
import { $currentCwd } from '@/store/session'

import { prepareDeveloperToolPanel } from './developer-tool-panel'

const en = {
  browser: 'Browser',
  changes: 'Changes',
  files: 'Files',
  needsFolder: 'Needs a folder',
  open: 'Open in this panel',
  terminal: 'Terminal'
}

const ko: typeof en = {
  browser: '브라우저',
  changes: '변경 사항',
  files: '파일',
  needsFolder: '폴더 필요',
  open: '패널에 열기',
  terminal: '터미널'
}

type Tool = 'files' | 'review' | 'terminal'

/** Opens one of the tools in the side panel and brings its tab to the front, in either interface. */
export function openPanelTool(tool: Tool): void {
  if (!isPaneVisible(tool)) {
    if (tool === 'files') {
      setFileBrowserOpen(true)
    } else if (tool === 'terminal') {
      toggleTerminalPane()
    } else {
      const { cwd, target } = focusedReviewOrigin()
      openReview(cwd, target)
    }
  }

  prepareDeveloperToolPanel(tool)
  revealTreePane(tool)

  if ($narrowViewport.get()) {
    togglePaneReveal(tool, 'open')
  }
}

/** The panel's "+": what else can stand beside the chat. */
export function PanelToolMenu({ children, onBrowser }: { children: ReactElement; onBrowser: () => void }) {
  const { locale } = useI18n()
  const copy = locale.startsWith('ko') ? ko : en
  const hasFolder = Boolean(useStore($currentCwd).trim())

  const shown = {
    files: useStore($paneVisible('files')),
    review: useStore($paneVisible('review')),
    terminal: useStore($paneVisible('terminal'))
  }

  const tools: { icon: string; id: Tool; label: string; off?: boolean }[] = [
    { icon: 'files', id: 'files', label: copy.files, off: !hasFolder },
    { icon: 'terminal', id: 'terminal', label: copy.terminal },
    { icon: 'git-compare', id: 'review', label: copy.changes, off: !hasFolder }
  ]

  return (
    <DropdownMenu>
      <Tip label={copy.open} placement="toolbar">
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-44" sideOffset={6}>
        {tools.map(tool => (
          <DropdownMenuItem disabled={tool.off} key={tool.id} onSelect={() => openPanelTool(tool.id)}>
            <Codicon name={tool.icon} size="0.875rem" />
            <span className="flex-1">{tool.label}</span>
            {tool.off ? (
              <span className="text-xs text-(--ui-text-tertiary)">{copy.needsFolder}</span>
            ) : (
              shown[tool.id] && <Codicon name="check" size="0.8125rem" />
            )}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={onBrowser}>
          <Codicon name="globe" size="0.875rem" />
          <span className="flex-1">{copy.browser}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Its name for a screen reader and the tooltip. */
export const usePanelToolLabel = (): string => (useI18n().locale.startsWith('ko') ? ko.open : en.open)
