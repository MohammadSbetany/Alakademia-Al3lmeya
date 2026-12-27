// Everything of the reader that touches pdfjs. Only the reader imports this file, and pdfjs itself
// is loaded only when a page is shown.
import { MAX_CANVAS_PIXELS } from './gestures'

/**
 * Undefined keeps the default of pdfjs. `false` halves the memory, but a page takes much longer.
 * Set it to `false` if a phone cannot read a book of 500 pages.
 */
export const IMAGE_DECODER_SUPPORTED: boolean | undefined = undefined

export type PdfPage = {
  /** The size of the page in points, already turned as the file says */
  width: number
  height: number
  render(canvas: HTMLCanvasElement, scale: number): { done: Promise<void>; cancel(): void }
}
export type PdfFile = { page: Promise<PdfPage>; destroy(): void }
export type PdfEngine = { open(bytes: Uint8Array): PdfFile; destroy(): void }

/** One browser worker for all pages of a visit */
export async function createPdfEngine(): Promise<PdfEngine> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
  const worker = new pdfjs.PDFWorker()
  // Copied there by scripts/copy-pdfjs.ts. A page loads them only when it needs them
  const files = `/pdfjs/${pdfjs.version}/`

  return {
    open(bytes) {
      const task = pdfjs.getDocument({
        data: bytes.slice(), // The worker takes the buffer away
        worker,
        wasmUrl: `${files}wasm/`,
        cMapUrl: `${files}cmaps/`,
        standardFontDataUrl: `${files}standard_fonts/`,
        iccUrl: `${files}iccs/`,
        isImageDecoderSupported: IMAGE_DECODER_SUPPORTED,
        canvasMaxAreaInBytes: MAX_CANVAS_PIXELS * 4,
        enableXfa: false,
      })
      const page = task.promise.then(async (document) => {
        const first = await document.getPage(1)
        const { width, height } = first.getViewport({ scale: 1 })
        return {
          width,
          height,
          render(canvas: HTMLCanvasElement, scale: number) {
            // Only the picture of the page: no links, forms or other annotations. pdfjs runs no scripts
            const drawing = first.render({
              canvas,
              viewport: first.getViewport({ scale }),
              annotationMode: pdfjs.AnnotationMode.DISABLE,
            })
            return { done: drawing.promise, cancel: () => drawing.cancel() }
          },
        }
      })
      return { page, destroy: () => void task.destroy().catch(() => {}) }
    },
    destroy: () => worker.destroy(),
  }
}
