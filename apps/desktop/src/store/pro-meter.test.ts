import { beforeEach, describe, expect, it } from 'vitest'

import { $proKept, $proLive, endProLive, keepSpeed, noteProLive, readProLayout, speedOf } from './pro-meter'

beforeEach(() => $proLive.set({}))

describe('the PRO panel layout', () => {
  it('starts beside the tool panel', () => {
    expect(readProLayout(null)).toEqual({ dock: 'side', folded: false, height: 300, width: 236 })
  })

  it('mends what was saved', () => {
    expect(readProLayout({ dock: 'below', height: 9999, width: 'x' })).toMatchObject({
      dock: 'below',
      height: 620,
      width: 236
    })
  })
})

describe('the live readout', () => {
  it('keeps the curve of each chat and drops what is no reading', () => {
    noteProLive('a', { elapsed_s: 0, phase: 'reading', tokens: 0 })
    noteProLive('a', { elapsed_s: 2, phase: 'thinking', tokens: 40, tps: 41.5 })
    noteProLive('b', { phase: 'dancing', tps: 9 })
    noteProLive('a', null)
    expect($proLive.get().a).toMatchObject({ history: [41.5], live: { phase: 'thinking', tokens: 40, tps: 41.5 } })
    expect($proLive.get().b).toBeUndefined()
    endProLive('a')
    expect($proLive.get().a).toEqual({ history: [41.5], live: null })
  })

  it('does not grow for ever', () => {
    for (let n = 0; n < 200; n += 1) {
      noteProLive('a', { phase: 'writing', tps: n })
    }

    expect($proLive.get().a!.history).toHaveLength(90)
    expect($proLive.get().a!.history.at(-1)).toBe(199)
  })
})

describe('what a chat keeps over a restart', () => {
  const first = { active_s: 10, avg_tps: 50, calls: 3, last_tps: 48, out: 500, wait_s: 4, write_s: 10 }

  it('goes on counting when the backend starts from nothing', () => {
    $proKept.set({})
    keepSpeed('a', { ...first, calls: 2 })
    keepSpeed('a', first)
    expect(speedOf($proKept.get().a)).toMatchObject({ avg_tps: 50, calls: 3, last_tps: 48 })
    keepSpeed('a', { active_s: 5, avg_tps: 25, calls: 1, last_tps: 25, out: 250, wait_s: 1, write_s: 10 })
    expect(speedOf($proKept.get().a)).toMatchObject({ active_s: 15, avg_tps: 37.5, calls: 4, last_tps: 25, wait_s: 5, write_s: 20 })
  })

  it('keeps the last chats only', () => {
    $proKept.set({})
    Array.from({ length: 130 }, (_value, n) => keepSpeed(`c${n}`, first))
    expect(Object.keys($proKept.get())).toHaveLength(120)
    expect(speedOf(undefined)).toBeUndefined()
  })

  it('tells a new start by its counter, whatever the number of calls', () => {
    $proKept.set({})
    keepSpeed('a', { ...first, calls: 1, id: 'x' })
    keepSpeed('a', { ...first, calls: 1, id: 'y' })
    expect(speedOf($proKept.get().a)).toMatchObject({ active_s: 20, calls: 2, out: 1000 })
    keepSpeed('a', { ...first, calls: 4, id: 'y' })
    expect(speedOf($proKept.get().a)).toMatchObject({ calls: 5 })
  })

  it('goes along when compression gives the chat a new id', () => {
    $proKept.set({})
    keepSpeed('old', { ...first, id: 'x' })
    keepSpeed('old', { ...first, id: 'y' })
    keepSpeed('new', { ...first, calls: 4, id: 'y' })
    expect(Object.keys($proKept.get())).toEqual(['new'])
    expect(speedOf($proKept.get().new)).toMatchObject({ calls: 7 })
  })
})

it('keeps the figures of a finished call while its tools run, off the curve', () => {
  $proLive.set({})
  noteProLive('a', { phase: 'writing', tokens: 40, tps: 50 })
  noteProLive('a', { phase: 'working', tokens: 80, tps: 48 })
  expect($proLive.get().a).toMatchObject({ history: [50], live: { phase: 'working', tokens: 80, tps: 48 } })
})
