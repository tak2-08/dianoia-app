import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'

import { ErrorBoundary } from '@/components/error-boundary'
import { I18nProvider } from '@/i18n/context'
import { queryClient } from '@/lib/query-client'
import { LiveMonitor } from '@/plugins/agent-center/live-monitor'
import { brandText } from '@/lib/brand'
import { ThemeProvider } from '@/themes/context'

/** The agent work panel in its own always-on-top window (while the main window is put away). */
export function mountWorkPanel(): void {
  document.title = brandText('Hermes')
  const style = document.createElement('style')
  style.textContent = 'html,body,#root{overflow:hidden;height:100%;}'
  document.head.appendChild(style)

  const root = document.getElementById('root')

  if (!root) {
    return
  }

  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary label="work-panel">
        <QueryClientProvider client={queryClient}>
          <I18nProvider configClient={null} initialLocale={window.localStorage.getItem('hermes.workPanel.locale') ?? undefined}>
            <ThemeProvider>
              <HashRouter>
                <LiveMonitor detached />
              </HashRouter>
            </ThemeProvider>
          </I18nProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>
  )
}
