import { describe, expect, it } from 'vitest'

import { fitPanelSize, validShape } from './work-panel-fit'

const shape = { ratio: 1.6, chromeW: 16, chromeH: 90 }
const limits = { minW: 240, maxW: 1200, maxH: 800 }
const pictureRatio = ({ w, h }: { w: number; h: number }) => (w - shape.chromeW) / (h - shape.chromeH)

describe('fitPanelSize', () => {
  it('keeps the picture ratio from every side, and the size free', () => {
    const from = fitPanelSize({ w: 336, h: 300 }, shape, limits)

    expect(from).toEqual({ w: 336, h: 290 })
    expect(fitPanelSize({ w: 656, h: from.h }, shape, limits, 'width')).toEqual({ w: 656, h: 490 })
    expect(fitPanelSize({ w: from.w, h: 490 }, shape, limits, 'height')).toEqual({ w: 656, h: 490 })
    expect(fitPanelSize({ w: from.w + 10, h: 490 }, shape, limits, 'both', from)).toEqual({ w: 656, h: 490 })
  })

  it('stays inside the limits without losing the ratio', () => {
    expect(fitPanelSize({ w: 100, h: 100 }, shape, limits).w).toBe(240)
    const large = fitPanelSize({ w: 5000, h: 100 }, shape, { ...limits, maxW: 5000 })

    expect(large.h).toBeLessThanOrEqual(800)
    expect(pictureRatio(large)).toBeCloseTo(1.6, 2)
  })

  it('ignores a shape that cannot be real', () => {
    expect(validShape({ ratio: 0, chromeW: 1, chromeH: 1 })).toBeNull()
    expect(validShape({ ratio: 'x', chromeW: 1, chromeH: 1 })).toBeNull()
    expect(validShape(shape)).toEqual(shape)
  })
})
