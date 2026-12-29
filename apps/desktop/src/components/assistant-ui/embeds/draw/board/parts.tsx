import './board.css'

import { type ReactNode, useEffect, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

import { INK, MUTED } from '../plot'

import { type Block, LINE } from './words'

/** A place that scrolls sideways when it must; its edge fades while there is more to see. */
export function ScrollBox({ children, className }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ any: false, right: false })

  useEffect(() => {
    const element = box.current

    if (!element) {
      return
    }

    const look = () => {
      const any = element.scrollWidth - element.clientWidth > 4 || element.scrollHeight - element.clientHeight > 4
      const right = element.scrollWidth - element.clientWidth - element.scrollLeft > 4
      setMore(now => (now.any === any && now.right === right ? now : { any, right }))
    }

    look()
    element.addEventListener('scroll', look, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(look) : null
    observer?.observe(element)

    if (element.firstElementChild) {
      observer?.observe(element.firstElementChild)
    }

    return () => {
      element.removeEventListener('scroll', look)
      observer?.disconnect()
    }
  }, [])

  return (
    <div className={cn('draw-scrolls', className)} data-more={more.right || undefined} ref={box} tabIndex={more.any ? 0 : undefined}>
      {children}
    </div>
  )
}

/** A thing that is on or off, with its name. */
export function Switch({ children, on, onChange }: { children: ReactNode; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button aria-checked={on} className="draw-switch" onClick={() => onChange(!on)} role="switch" type="button">
      <span aria-hidden="true" className="draw-switch-track" />
      {children}
    </button>
  )
}

/** One of a few ways to look at the same thing. */
export function Segments<Name extends string>({ label, names, now, onChange }: { label: string; names: readonly (readonly [Name, string])[]; now: Name; onChange: (name: Name) => void }) {
  return (
    <div aria-label={label} className="draw-segments" role="group">
      {names.map(([name, shown]) => (
        <button aria-pressed={name === now} key={name} onClick={() => onChange(name)} type="button">
          {shown}
        </button>
      ))}
    </div>
  )
}

/** A tick, a cross, a plus or a minus in a small round. */
export function Mark({ kind }: { kind: 'minus' | 'no' | 'plus' | 'yes' }) {
  const path = { minus: 'M5 8h6', no: 'M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8', plus: 'M5 8h6M8 5v6', yes: 'M4.8 8.3l2.2 2.2 4.2-4.8' }[kind]
  // Yes and no are neither good nor bad by themselves: a car that needs no charger is not worse for it.
  const color = { minus: 'var(--chart-bad)', no: MUTED, plus: 'var(--chart-good)', yes: INK }[kind]

  return (
    <svg aria-hidden="true" className="draw-mark" height="16" viewBox="0 0 16 16" width="16">
      <circle cx="8" cy="8" fill={color} fillOpacity={kind === 'yes' ? 0.1 : 0.14} r="8" />
      <path d={path} fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6" />
    </svg>
  )
}

/** Wrapped text, centred on (x, y) from top to bottom; a halo keeps lines behind it from running through the words. */
export function Lines({ anchor = 'middle', block, fill = INK, halo, weight, x, y }: { anchor?: 'end' | 'middle' | 'start'; block: Block; fill?: string; halo?: boolean; weight?: number; x: number; y: number }) {
  const step = block.size * LINE
  const first = y - ((block.lines.length - 1) * step) / 2 + block.size * 0.36

  return (
    <text
      fill={fill}
      fontSize={block.size}
      fontWeight={weight}
      stroke={halo ? 'var(--chart-surface)' : undefined}
      strokeLinejoin="round"
      strokeWidth={halo ? 5 : undefined}
      style={halo ? { paintOrder: 'stroke' } : undefined}
      textAnchor={anchor}
      x={x}
      y={first}
    >
      {block.lines.map((line, index) => (
        <tspan key={index} x={x} y={first + index * step}>
          {line}
        </tspan>
      ))}
    </text>
  )
}
