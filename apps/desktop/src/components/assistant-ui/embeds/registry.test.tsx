import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { $drawings, setDrawingsFromConfig } from '@/store/drawings'

import { RichCodeBlock } from './registry'

vi.mock('@/lib/brand', async original => ({ ...(await original<object>()), isOwnBuild: () => true }))

const show = (language: string, code: string) => render(<RichCodeBlock code={code} fallback={<i>plain source</i>} language={language} />)
const chart = '{"type":"pie","title":"과일","data":{"a":1}}'
const page = '<h2>놀이</h2><script>1</script>'

// The chunks load slowly on a busy machine; the waits below are for drawing, not for loading.
beforeAll(() => Promise.all([import('./draw-embed'), import('./draw/charts/bars'), import('./visual-embed')]), 120_000)
beforeEach(() => $drawings.set({ drawings: true, pages: true }))
afterEach(cleanup)

describe('the two switches', () => {
  it('draws both kinds while they are on', async () => {
    show('chart', chart)
    expect(await screen.findByText('과일')).toBeTruthy()
    const { container } = show('html', page)
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull())
  })

  it('shows the source of what is switched off, and only that', async () => {
    setDrawingsFromConfig({ drawings: false })
    show('chart', chart)
    show('json', chart)
    expect(screen.getAllByText('plain source')).toHaveLength(2)
    const { container } = show('visual', page)
    await waitFor(() => expect(container.querySelector('iframe')).not.toBeNull())
    cleanup()

    setDrawingsFromConfig({ drawn_pages: false })
    show('visual', page)
    show('html', page)
    expect(screen.getAllByText('plain source')).toHaveLength(2)
    show('chart', chart)
    expect(await screen.findByText('과일')).toBeTruthy()
  })
})
