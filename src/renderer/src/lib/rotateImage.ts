/* ============================================================
   旋转图片

   手机拍卷子经常横着存，或者卷面歪了几度。
   这里用 canvas 转一次，输出新图 —— 后续的识别、校正、框题
   都基于转好的这张。
   ============================================================ */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}

/**
 * 顺时针旋转。deg 可以是 90 / -90 / 任意角度。
 * 90 的整数倍宽高互换，其它角度按外接矩形算，四周补白。
 */
export async function rotateImage(src: string, deg: number): Promise<string | null> {
  let img: HTMLImageElement
  try {
    img = await loadImage(src)
  } catch {
    return null
  }

  const rad = (deg * Math.PI) / 180
  const cos = Math.abs(Math.cos(rad))
  const sin = Math.abs(Math.sin(rad))
  const w = img.naturalWidth
  const h = img.naturalHeight

  const outW = Math.round(w * cos + h * sin)
  const outH = Math.round(w * sin + h * cos)
  if (outW < 2 || outH < 2) return null

  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // 转之后四周会露白，补纸色而不是黑边
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, outW, outH)

  ctx.translate(outW / 2, outH / 2)
  ctx.rotate(rad)
  ctx.drawImage(img, -w / 2, -h / 2)

  return canvas.toDataURL('image/jpeg', 0.95)
}
