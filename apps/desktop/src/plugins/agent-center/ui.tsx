import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** A titled block: one idea per card, title + one line of help, then its controls. */
export function Card({
  action,
  children,
  className,
  hint,
  title
}: {
  action?: ReactNode
  children: ReactNode
  className?: string
  hint?: ReactNode
  title: ReactNode
}) {
  return (
    <section className={cn('grid gap-3 rounded-xl bg-(--ui-bg-card) p-4 max-sm:p-3.5', className)}>
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="text-[0.9375rem] leading-snug font-semibold text-(--ui-text-primary)">{title}</h2>
          {hint && <p className="mt-0.5 text-[0.8125rem] leading-snug text-(--ui-text-tertiary)">{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  )
}

/** A row inside a card: label + optional help on the left, a control on the right (wraps on phones). */
export function Row({ children, hint, label }: { children?: ReactNode; hint?: ReactNode; label: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-0.5">
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-sm leading-snug text-(--ui-text-primary)">{label}</div>
        {hint && <div className="text-xs leading-snug text-(--ui-text-tertiary)">{hint}</div>}
      </div>
      {children}
    </div>
  )
}

export const mono = 'font-mono text-xs break-all text-(--ui-text-secondary)'
