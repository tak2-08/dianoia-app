/** What decides how a drawing looks; the rest of a computed style is either inherited or beside the point. */
const LOOK = [
  'align-content', 'align-items', 'align-self', 'aspect-ratio', 'background-color', 'background-image', 'background-position', 'background-repeat', 'background-size',
  'border-bottom', 'border-collapse', 'border-left', 'border-radius', 'border-right', 'border-spacing', 'border-top', 'box-shadow', 'box-sizing', 'clip-path', 'color', 'column-gap',
  'display', 'dominant-baseline', 'fill', 'fill-opacity', 'flex-basis', 'flex-direction', 'flex-grow', 'flex-shrink', 'flex-wrap', 'font-family', 'font-size', 'font-style',
  'font-variant-numeric', 'font-weight', 'grid-auto-flow', 'grid-column', 'grid-row', 'grid-template-columns', 'grid-template-rows', 'height', 'inset', 'justify-content', 'justify-items',
  'justify-self', 'letter-spacing', 'line-height', 'list-style-type', 'margin', 'max-width', 'min-height', 'min-width', 'opacity', 'order', 'overflow', 'overflow-wrap', 'padding',
  'paint-order', 'place-items', 'position', 'row-gap', 'stroke', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'stroke-width', 'text-align', 'text-anchor',
  'text-decoration', 'text-indent', 'text-overflow', 'transform', 'transform-origin', 'vertical-align', 'visibility', 'white-space', 'width', 'word-break', 'writing-mode', 'z-index', 'zoom'
]

/** Things to press, and the note under the pointer: not part of the picture. */
const LEFT_OUT = '.chart-actions, .draw-controls, .chart-zoom, .chart-tip, [data-not-saved]'
const MOST_ELEMENTS = 4000
const FULL = 'data-full'
const SCALE = 2
/** Browsers leave a canvas longer than this empty. */
const MOST_PIXELS = 16_000
const AIR = 20

function dress(from: Element, to: Element, pseudo?: string) {
  const style = getComputedStyle(from, pseudo)
  const target = (to as HTMLElement | SVGElement).style

  for (const name of LOOK) {
    target.setProperty(name, style.getPropertyValue(name))
  }

  return style
}

/** A copy that looks the same without the style sheets, with everything that scrolls laid open. */
export function copyOf(source: Element): Element {
  if (source instanceof HTMLCanvasElement) {
    const image = document.createElement('img')
    image.src = source.toDataURL('image/png')
    dress(source, image)

    return image
  }

  const copy = source.cloneNode(false) as Element
  copy.removeAttribute('class')
  copy.removeAttribute('popover')
  const style = dress(source, copy)

  // A card that can be turned over is flat in a picture, with the side that shows upright.
  if (style.transformStyle === 'preserve-3d' || style.backfaceVisibility === 'hidden') {
    ;(copy as HTMLElement).style.transform = 'none'
  }

  // What scrolls on screen is there in full, and what sticks to its edge is back in its place.
  if (source instanceof HTMLElement && /auto|scroll/.test(style.overflow) && (source.scrollHeight > source.clientHeight + 1 || source.scrollWidth > source.clientWidth + 1)) {
    Object.assign((copy as HTMLElement).style, { height: 'auto', maxHeight: 'none', overflow: 'visible', width: source.scrollWidth > source.clientWidth + 1 ? 'max-content' : style.width })
    copy.setAttribute(FULL, '')
  }

  if (style.position === 'sticky') {
    Object.assign((copy as HTMLElement).style, { inset: 'auto', position: 'relative' })
  }

  for (const child of source.childNodes) {
    if (child instanceof Element) {
      const look = getComputedStyle(child)

      if (!child.matches(LEFT_OUT) && look.display !== 'none' && !(look.backfaceVisibility === 'hidden' && child.ariaHidden === 'true')) {
        copy.append(copyOf(child))
      }
    } else {
      copy.append(child.cloneNode())
    }
  }

  // Whatever holds it grows with it.
  if (!copy.hasAttribute(FULL) && [...copy.children].some(child => child.hasAttribute(FULL))) {
    ;(copy as HTMLElement).style.height = 'auto'
    copy.setAttribute(FULL, '')
  }

  // A tick or a bullet drawn by the style sheet becomes an element of its own.
  for (const place of ['::before', '::after'] as const) {
    const content = source instanceof HTMLElement ? getComputedStyle(source, place).content : 'none'

    if (content !== 'none' && content !== 'normal') {
      const mark = document.createElement('span')
      dress(source, mark, place)
      mark.textContent = /^"(.*)"$/.exec(content)?.[1] ?? ''
      copy[place === '::before' ? 'prepend' : 'append'](mark)
    }
  }

  if (source instanceof HTMLInputElement) {
    copy.setAttribute('value', source.value)
  }

  return copy
}

/** The whole card as a picture file (title, legend, drawing, figures below), in the colours it has on screen. */
export async function savePicture(card: HTMLElement): Promise<Blob | null> {
  if (card.querySelectorAll('*').length > MOST_ELEMENTS) {
    return null
  }

  const box = card.getBoundingClientRect()
  const copy = copyOf(card) as HTMLElement
  Object.assign(copy.style, { borderRadius: '0', boxShadow: 'none', height: 'auto', inset: 'auto', margin: '0', maxHeight: 'none', overflow: 'visible', position: 'static', transform: 'none', width: `${box.width}px` })

  // How tall it is without what was left out is only known once it is laid out.
  const stand = document.createElement('div')
  stand.style.cssText = 'position:fixed;left:-99999px;top:0;visibility:hidden'
  stand.append(copy)
  document.body.append(stand)
  // A table wider than the card makes the picture wider.
  const wide = copy.scrollWidth > copy.clientWidth + 1 ? copy.scrollWidth + (parseFloat(copy.style.paddingRight) || 0) : 0
  const width = Math.ceil(Math.max(box.width, wide))
  copy.style.width = `${width}px`
  const height = Math.ceil(copy.getBoundingClientRect().height)
  stand.remove()

  const holder = document.createElement('div')
  holder.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml')
  holder.append(copy)
  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(holder)}</foreignObject></svg>`
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(page)}`
  await image.decode()

  const canvas = document.createElement('canvas')
  const scale = Math.min(SCALE, MOST_PIXELS / (Math.max(width, height) + AIR * 2))
  canvas.width = (width + AIR * 2) * scale
  canvas.height = (height + AIR * 2) * scale
  const paint = canvas.getContext('2d')

  if (!paint || height === 0) {
    return null
  }

  paint.scale(scale, scale)
  paint.fillStyle = getComputedStyle(card).backgroundColor
  paint.fillRect(0, 0, width + AIR * 2, height + AIR * 2)
  paint.drawImage(image, AIR, AIR, width, height)

  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
}
