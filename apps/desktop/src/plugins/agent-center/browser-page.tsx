import { BrowserWorkspace } from './browser-workspace'

/** The browser as a first-class page: it fills the window like a browser does. */
export function BrowserPage() {
  return (
    <div className="h-full min-h-0 pt-(--titlebar-height,2.25rem)">
      <BrowserWorkspace only="user" className="h-full border-t border-(--ui-stroke-tertiary)" />
    </div>
  )
}
