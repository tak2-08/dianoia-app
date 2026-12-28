import { cn } from '@/lib/utils'

// The Dianoia mark (work/brand/make.py draws the same geometry for the icons): a D of blocks in the
// brand navy, white on dark surfaces, with one orange bar that never changes colour.
const BODY =
  'M0 0H79V66H0ZM0 166.5H79V232.5H0ZM0 249.5H79V315.5H0ZM96 0H141.5A157.75 157.75 0 0 1 141.5 315.5H96V249.25H141.5A91.5 91.5 0 0 0 141.5 66.25H96Z'

const BAR = 'M0 83H149.5V149.5H0Z'

/** The bare mark; size it with a class (default 1.25rem high). */
export function BrandGlyph({ className, ...props }: React.ComponentProps<'svg'>) {
  return (
    <svg
      aria-hidden="true"
      className={cn('brand-glyph h-5 w-auto shrink-0', className)}
      viewBox="0 0 299.25 315.5"
      {...props}
    >
      <path className="brand-glyph-body" d={BODY} />
      <path className="brand-glyph-bar" d={BAR} />
    </svg>
  )
}

/** The mark centred in a square box (default size-14), for dialogs and first-run screens. */
export function BrandMark({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span className={cn('inline-flex size-14 shrink-0 items-center justify-center', className)} {...props}>
      <BrandGlyph className="h-4/5" />
    </span>
  )
}
