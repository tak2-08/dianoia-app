/**
 * hermes-local: sizes of the agent work panel when it keeps the shape of the picture it shows.
 *
 * Only the proportions are fixed: any edge or corner still changes the size. `chrome` is what surrounds the picture
 * (title, control bar, margins), which does not scale. Used by the in-app panel and by its own window.
 */

export interface PanelShape {
  /** Picture width / height. */
  ratio: number
  /** Panel width minus picture width, panel height minus picture height. */
  chromeW: number
  chromeH: number
}

export interface PanelLimits {
  minW: number
  maxW: number
  maxH: number
}

/** Which side the user pulls: `width` for left and right, `height` for top and bottom, `both` for corners. */
export type PanelLead = 'both' | 'height' | 'width'

export function fitPanelSize(
  size: { w: number; h: number },
  shape: PanelShape,
  limits: PanelLimits,
  lead: PanelLead = 'width',
  from: { w: number; h: number } = size
): { w: number; h: number } {
  const { ratio, chromeW, chromeH } = shape
  const widthFor = (h: number) => (h - chromeH) * ratio + chromeW
  let w = size.w

  if (lead === 'height') {
    w = widthFor(size.h)
  } else if (lead === 'both') {
    // A corner follows whichever direction the pointer went further.
    const byHeight = widthFor(size.h)

    w = Math.abs(byHeight - from.w) > Math.abs(size.w - from.w) ? byHeight : size.w
  }

  w = Math.max(limits.minW, Math.min(w, limits.maxW, widthFor(limits.maxH)))

  return { w: Math.round(w), h: Math.round((w - chromeW) / ratio + chromeH) }
}

export function validShape(value: unknown): null | PanelShape {
  if (!value || typeof value !== 'object') {
    return null
  }

  const { ratio, chromeW, chromeH } = value as Record<string, unknown>
  const [r, w, h] = [ratio, chromeW, chromeH].map(Number)

  return r > 0.2 && r < 6 && w >= 0 && w < 400 && h >= 0 && h < 600 ? { ratio: r, chromeW: w, chromeH: h } : null
}
