const PAINTED = ['fill', 'stroke', 'fill-opacity', 'font-family', 'font-size', 'font-weight', 'opacity', 'stroke-width'] as const
const SCALE = 2
const TITLE_BAND = 34

/** The drawing as a picture file: colours are read as they are on screen, since a file has no theme to look them up in. */
export async function svgToPng(source: SVGSVGElement, title: string): Promise<Blob | null> {
  const copy = source.cloneNode(true) as SVGSVGElement
  const originals = [source, ...source.querySelectorAll<SVGElement>('*')]
  const copies = [copy, ...copy.querySelectorAll<SVGElement>('*')]

  originals.forEach((element, index) => {
    const style = getComputedStyle(element)

    for (const property of PAINTED) {
      copies[index]!.style.setProperty(property, style.getPropertyValue(property))
    }
  })

  const width = source.width.baseVal.value
  const height = source.height.baseVal.value
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')

  const root = getComputedStyle(source)
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  await image.decode()

  const band = title ? TITLE_BAND : 0
  const canvas = document.createElement('canvas')
  canvas.width = (width + 32) * SCALE
  canvas.height = (height + band + 32) * SCALE
  const paint = canvas.getContext('2d')

  if (!paint) {
    return null
  }

  paint.scale(SCALE, SCALE)
  paint.fillStyle = root.getPropertyValue('--chart-surface').trim() || '#ffffff'
  paint.fillRect(0, 0, canvas.width, canvas.height)

  if (title) {
    paint.fillStyle = root.getPropertyValue('--chart-ink').trim() || '#161616'
    paint.font = `600 15px ${root.fontFamily}`
    paint.fillText(title, 16, 32, width)
  }

  paint.drawImage(image, 16, 16 + band, width, height)

  return new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
}
