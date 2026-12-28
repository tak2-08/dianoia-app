/** PDF.js (public/pdfjs, Apache-2.0), loaded the first time a PDF is opened. Only what the viewer uses is typed. */

export interface PdfViewport {
  height: number
  width: number
}

export interface PdfTextItem {
  hasEOL?: boolean
  str?: string
}

export interface PdfPage {
  cleanup(): void
  getTextContent(): Promise<{ items: PdfTextItem[] }>
  getViewport(options: { scale: number }): PdfViewport
  render(options: { canvas: HTMLCanvasElement; transform?: number[]; viewport: PdfViewport }): { cancel(): void; promise: Promise<void> }
}

export interface PdfDocument {
  getPage(number: number): Promise<PdfPage>
  numPages: number
}

export interface PdfLoading {
  destroy(): Promise<void>
  onPassword?: (answer: (password: string) => void, reason: number) => void
  promise: Promise<PdfDocument>
}

export interface PdfTextLayer {
  cancel(): void
  render(): Promise<unknown>
  textDivs: HTMLElement[]
}

interface PdfLibrary {
  getDocument(options: Record<string, unknown>): PdfLoading
  GlobalWorkerOptions: { workerSrc: string }
  TextLayer: new (options: { container: HTMLElement; textContentSource: unknown; viewport: PdfViewport }) => PdfTextLayer
}

let library: null | Promise<PdfLibrary> = null

const folder = () => new URL(`${import.meta.env.BASE_URL}pdfjs/`, document.baseURI).href

export function loadPdfLibrary(): Promise<PdfLibrary> {
  library ??= (import(/* @vite-ignore */ `${folder()}pdf.min.mjs`) as Promise<PdfLibrary>).then(
    loaded => {
      loaded.GlobalWorkerOptions.workerSrc = `${folder()}pdf.worker.min.mjs`

      return loaded
    },
    error => {
      library = null

      throw error
    }
  )

  return library
}

/** Korean, Chinese and Japanese PDFs often name a character map or a standard font instead of carrying it. */
export const pdfSource = (data: ArrayBuffer) => ({
  cMapPacked: true,
  cMapUrl: `${folder()}cmaps/`,
  data,
  standardFontDataUrl: `${folder()}standard_fonts/`,
  wasmUrl: `${folder()}wasm/`
})
