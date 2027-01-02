import type { ReactNode } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { displayPath } from '@/lib/display-path'
import { cn } from '@/lib/utils'

const en = { diff: 'Changes', rendered: 'Preview', source: 'Source' }
const ko: typeof en = { diff: '변경 사항', rendered: '미리보기', source: '소스' }

/** The names of the ways a file can be shown. */
export const useModeNames = (): typeof en => (useI18n().locale.startsWith('ko') ? ko : en)

/** The one row over a file beside the chat: controls, its name, how it is shown, what can be done with it. */
export function PreviewFileBar({
  children,
  leading,
  modes,
  path
}: {
  /** What can be done with the file, at the row's end. */
  children?: ReactNode
  leading?: ReactNode
  /** The ways it can be shown; one alone is no choice, so it is not offered. */
  modes?: readonly { active: boolean; id: string; label: string; onSelect: () => void }[]
  path: string
}) {
  return (
    <div
      className={cn(
        'flex min-h-[var(--portal-row-chrome,2.5rem)] shrink-0 items-center gap-0.5 border-b border-border/40 py-1 pr-1.5',
        leading ? 'pl-1.5' : 'pl-3'
      )}
      data-slot="preview-file-bar"
    >
      {leading}
      <div className={cn('min-w-0 flex-1', leading && 'pl-1.5')}>
        <Tip label={displayPath(path)}>
          <span className="block w-fit max-w-full truncate text-xs font-medium text-foreground">
            {path.split(/[\\/]/).filter(Boolean).at(-1) ?? path}
          </span>
        </Tip>
      </div>
      {modes && modes.length > 1 && (
        <div className="mx-1 inline-flex shrink-0 gap-0.5 rounded-[7px] bg-(--ui-bg-tertiary) p-0.5" role="group">
          {modes.map(mode => (
            <button
              aria-pressed={mode.active}
              className={cn(
                'h-6 rounded-[5px] px-2 text-[0.6875rem] font-medium transition-colors',
                mode.active ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              )}
              key={mode.id}
              onClick={mode.onSelect}
              type="button"
            >
              {mode.label}
            </button>
          ))}
        </div>
      )}
      {children && (
        <div className="flex shrink-0 items-center gap-0.5 [&_button]:min-h-7 [&_button]:min-w-7 [&_button]:px-1.5 [&_button]:justify-center [&_button]:rounded-md [&_button]:text-[0.6875rem] [&_button]:font-medium [&_button:hover]:bg-(--ui-control-hover-background) [&_button>svg]:mx-auto [&_button>svg]:size-3.5">
          {children}
        </div>
      )}
    </div>
  )
}
