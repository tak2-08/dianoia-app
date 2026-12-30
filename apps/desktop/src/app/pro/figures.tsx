import { compactNumber } from '@hermes/shared'

import { formatDuration } from '@/lib/statusbar'
import type { MachineLoad } from '@/types/hermes'

import type { ProCopy } from './copy'
import type { Readings } from './readings'

const GB = 2 ** 30
const known = (value: null | number | undefined): value is number => typeof value === 'number' && Number.isFinite(value)
export const rate = (value: number) => (value >= 100 ? String(Math.round(value)) : value.toFixed(1))

/** The last readings as one fine line, the newest at the right edge. */
export function Curve({ values }: { values: readonly number[] }) {
  const top = Math.max(...values, 1) * 1.15
  const line = values.map((value, index) => `${index ? 'L' : 'M'}${(100 - ((values.length - 1 - index) / Math.max(values.length - 1, 30)) * 100).toFixed(2)} ${(20 - (value / top) * 18).toFixed(2)}`).join('')

  return (
    <svg aria-hidden className="pro-curve" preserveAspectRatio="none" viewBox="0 0 100 21">
      {values.length > 3 && <path d={line} vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

/** One figure. The hairline under it is its gauge where there is a share to show. */
function Figure({ label, more, share, value }: { label: string; more?: string; share?: number; value: string }) {
  return (
    <div className="pro-line" title={more}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {known(share) && <i aria-label={label} aria-valuemax={100} aria-valuemin={0} aria-valuenow={Math.round(share)} role="meter" style={{ inlineSize: `${Math.min(100, Math.max(0, share))}%` }} />}
    </div>
  )
}

interface FiguresProps {
  copy: ProCopy
  ko: boolean
  machine: MachineLoad | null
  readings: Readings
}

export function Speed({ copy, ko, readings: { history, live, usage } }: Omit<FiguresProps, 'machine'>) {
  const { avg_tps: average, last_tps: last, ttft_s: first } = usage.speed ?? {}
  // While it writes, what it does now; then the answer it just finished.
  const shown = live?.tps ?? last

  return (
    <div className="pro-speed">
      <p>
        <b data-empty={!known(shown) || undefined}>{known(shown) ? rate(shown) : '0'}</b> {copy.tps}
      </p>
      <Curve values={history} />
      <small>
        {[known(average) && `${copy.average} ${rate(average)}`, known(first) && `${copy.first} ${first < 10 ? first.toFixed(1) : Math.round(first)}${ko ? '초' : ' s'}`].filter(Boolean).join('  ·  ')}
      </small>
    </div>
  )
}

export function Figures({ copy, machine, readings: { activeS, live, usage } }: FiguresProps) {
  const share = (used: number, total: number) => (used / total) * 100
  const memory = (used: number, total: number) => `${(used / GB).toFixed(1)} / ${Math.round(total / GB)} GB`
  const input = usage.prompt || usage.input || 0
  // The counters move when a call ends; until then the words being written are added.
  const output = (usage.output ?? 0) + (live?.tokens ?? 0)
  const card = machine?.gpu_name && [machine.gpu_name.replace(/^NVIDIA (GeForce )?/, ''), known(machine.gpu_temp_c) && `${Math.round(machine.gpu_temp_c)}°C`, known(machine.gpu_watts) && `${Math.round(machine.gpu_watts)} W`].filter(Boolean).join(' · ')
  const spent = usage.speed && `${copy.writing} ${formatDuration((usage.speed.write_s ?? 0) * 1000)} · ${copy.waiting} ${formatDuration((usage.speed.wait_s ?? 0) * 1000)}`

  return (
    <dl className="pro-figures">
      <div>
        {machine && known(machine.gpu_percent) && <Figure label={copy.gpu} more={card || undefined} share={machine.gpu_percent} value={`${Math.round(machine.gpu_percent)}%`} />}
        {machine && <Figure label={copy.cpu} share={machine.cpu_percent} value={`${Math.round(machine.cpu_percent)}%`} />}
        {machine?.vram_total_bytes ? <Figure label={copy.vram} share={share(machine.vram_used_bytes ?? 0, machine.vram_total_bytes)} value={memory(machine.vram_used_bytes ?? 0, machine.vram_total_bytes)} /> : null}
        {machine && <Figure label={copy.memory} share={share(machine.ram_used_bytes, machine.ram_total_bytes)} value={memory(machine.ram_used_bytes, machine.ram_total_bytes)} />}
      </div>
      <div>
        <Figure
          label={copy.context}
          more={usage.context_max ? `${compactNumber(usage.context_used ?? 0)} / ${compactNumber(usage.context_max)}` : undefined}
          share={usage.context_max ? (usage.context_percent ?? 0) : 0}
          value={usage.context_max ? `${Math.round(usage.context_percent ?? 0)}%` : '–'}
        />
        <Figure
          label={copy.cache}
          more={usage.cache_read ? `${copy.cacheHit} ${compactNumber(usage.cache_read)}` : undefined}
          share={usage.cache_hit_pct ?? 0}
          value={known(usage.cache_hit_pct) ? `${Math.round(usage.cache_hit_pct)}%` : '–'}
        />
        <Figure label={copy.tokens} more={copy.calls(usage.calls ?? 0)} value={input + output > 0 ? `${compactNumber(input)} → ${compactNumber(output)}` : '–'} />
        <Figure label={copy.active} more={spent} value={formatDuration(activeS * 1000)} />
      </div>
    </dl>
  )
}
