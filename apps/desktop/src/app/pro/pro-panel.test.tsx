import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $proKept, $proLayout, $proLive, noteProLive, readProLayout } from '@/store/pro-meter'
import { $activeSessionId, $busy, $currentUsage, $selectedStoredSessionId, $turnStartedAt } from '@/store/session'
import { $sessionStates } from '@/store/session-states'

import { dockAt, ProPanel } from './pro-panel'

const load = vi.hoisted(() => vi.fn())
vi.mock('@/api/local-models', () => ({ getMachineLoad: load }))

const GB = 2 ** 30
const machine = { cpu_percent: 18, cpu_threads: 16, gpu_name: 'NVIDIA GeForce RTX 3070', gpu_percent: 64, gpu_temp_c: 61, gpu_watts: 143, ram_total_bytes: 32 * GB, ram_used_bytes: 26 * GB, vram_total_bytes: 8 * GB, vram_used_bytes: 7 * GB }
const show = (narrow = false) => render(<ProPanel narrow={narrow} onBelow={() => undefined} place={$proLayout.get().dock} />).container

beforeEach(() => {
  $proLayout.set(readProLayout(null))
  $proKept.set({})
  $proLive.set({})
  $activeSessionId.set('run')
  $busy.set(false)
  $turnStartedAt.set(null)
  $currentUsage.set({ cache_hit_pct: 87, calls: 3, context_max: 64000, context_percent: 25, context_used: 16000, input: 100, output: 900, prompt: 15000, speed: { active_s: 75, avg_tps: 41.2, calls: 3, last_tps: 44.7, ttft_s: 1.84, wait_s: 10, write_s: 30 }, total: 1000 })
  load.mockResolvedValue(machine)
})
afterEach(cleanup)

describe('the PRO panel', () => {
  it('shows the figures of the chat and of the PC', async () => {
    const panel = show()
    await screen.findByText('64%')
    const text = panel.textContent!
    ;['44.7', 'Average 41.2', 'first token 1.8 s', '7.0 / 8 GB', '18%', '26.0 / 32 GB', '25%', '87%', '1:15', '15k → 900'].forEach(part => expect(text.toLowerCase()).toContain(part.toLowerCase()))
    expect(panel.querySelector('[title="RTX 3070 · 61°C · 143 W"]')).not.toBeNull()
    expect(screen.getByRole('meter', { name: 'GPU' }).style.inlineSize).toBe('64%')
  })

  it('follows the model while it thinks, and adds what it is writing', () => {
    $busy.set(true)
    noteProLive('run', { elapsed_s: 3, phase: 'thinking', tokens: 100, tps: 51.26 })
    noteProLive('another', { phase: 'writing', tps: 9 })
    const panel = show()
    expect(panel.querySelector('.pro-speed b')!.textContent).toBe('51.3')
    expect(panel.textContent).toContain('Thinking')
    expect(panel.textContent).toMatch(/15k → 1(?:\.0)?k/i)
  })

  it('says so when there is no such card or nothing was measured', async () => {
    load.mockResolvedValue({ cpu_percent: 5, cpu_threads: 4, ram_total_bytes: 8 * GB, ram_used_bytes: 4 * GB })
    $currentUsage.set({ calls: 0, input: 0, output: 0, total: 0 })
    const panel = show()
    await waitFor(() => expect(panel.textContent).toContain('4.0 / 8 GB'))
    expect(panel.textContent).not.toContain('GPU')
    expect(panel.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('folds to the figures one glances at, by itself where room is short', async () => {
    const panel = show(true)
    await screen.findByText('64%')
    expect(panel.querySelector('.pro-body')).toBeNull()
    expect(panel.querySelector('.pro-brief')!.textContent).toBe('44.7tok/s64%GPU18%CPU')
  })

  it('moves between its two places with the keyboard', () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: /Drag to move/ }), { detail: 1 })
    expect($proLayout.get().dock).toBe('side')
    fireEvent.click(screen.getByRole('button', { name: /Drag to move/ }), { detail: 0 })
    expect($proLayout.get().dock).toBe('below')
  })
})

it('never puts the figures of the chat before under the one being opened', () => {
  const state = (storedSessionId: string, speed: object) => ({ storedSessionId, usage: { calls: 1, input: 1, output: 1, speed, total: 2 } }) as never
  $sessionStates.set({ run: state('A', { avg_tps: 30, calls: 20, id: 'a' }) })
  $selectedStoredSessionId.set('B')
  show()
  expect(Object.keys($proKept.get())).toEqual(['A'])
  act(() => {
    $sessionStates.set({ ...$sessionStates.get(), next: state('B', { avg_tps: 60, calls: 2, id: 'b' }) })
    $activeSessionId.set('next')
  })
  expect($proKept.get().B).toMatchObject({ before: { calls: 0 }, now: { calls: 2 } })
  $selectedStoredSessionId.set(null)
  $sessionStates.set({})
})

it('is no higher than the room it has', () => {
  $proLayout.set(readProLayout({ dock: 'below', height: 600 }))
  const { container } = render(<ProPanel narrow={false} onBelow={() => undefined} place="below" room={260} />)
  expect(container.querySelector<HTMLElement>('.pro-panel')!.style.blockSize).toBe('260px')
  expect(screen.getByRole('separator').getAttribute('aria-valuemax')).toBe('260')
})

describe('where a dragged panel goes', () => {
  const stage = new DOMRect(260, 50, 960, 850)
  const tool = new DOMRect(1220, 50, 380, 850)

  it.each([
    [1400, 800, tool, 'below'],
    [1400, 200, tool, 'side'],
    [1000, 600, tool, 'side'],
    [300, 600, tool, undefined],
    [1100, 800, null, 'below'],
    [1100, 200, null, 'side']
  ])('%i, %i', (x, y, column, dock) => expect(dockAt(x, y, column, stage)?.dock).toBe(dock))
})
