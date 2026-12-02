/* ============================================================
   PDF → 图片

   在渲染层跑 pdfjs（浏览器构建），把每页画到 canvas 再导出 JPEG。
   走这条路是因为系统里没有 poppler，而 node-canvas 要在主进程装原生依赖。

   约束：
   - 最多导 20 页，再多请分批
   - 单页最长边压到 2000px，够识别又不至于爆内存
   ============================================================ */

import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export interface PdfRenderResult {
  /** 每页一张 JPEG data URL */
  pages: string[]
  /** PDF 实际页数 */
  pageCount: number
  /** 是否因为超限只导了前几页 */
  truncated: boolean
}

export async function pdfToImages(
  base64: string,
  opts: { maxPages?: number; maxSide?: number; quality?: number } = {}
): Promise<PdfRenderResult> {
  const { maxPages = 20, maxSide = 2000, quality = 0.9 } = opts

  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i)

  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise
  const pageCount = pdf.numPages
  const limit = Math.min(pageCount, maxPages)
  const pages: string[] = []

  for (let i = 1; i <= limit; i += 1) {
    const page = await pdf.getPage(i)
    const base = page.getViewport({ scale: 1 })
    // 2 倍够看清 10pt 的题目；超大页面按最长边压
    const scale = Math.min(2, maxSide / Math.max(base.width, base.height))
    const viewport = page.getViewport({ scale })

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(Math.floor(viewport.width), 1)
    canvas.height = Math.max(Math.floor(viewport.height), 1)
    const ctx = canvas.getContext('2d')
    if (!ctx) continue

    // 先铺白底：PDF 常是透明背景，直接转 JPEG 会变成黑底
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)

    await page.render({ canvas, canvasContext: ctx, viewport }).promise
    pages.push(canvas.toDataURL('image/jpeg', quality))

    // 及时释放，多页 PDF 不然会攒一堆画布
    canvas.width = 0
    canvas.height = 0
  }

  return { pages, pageCount, truncated: pageCount > limit }
}
