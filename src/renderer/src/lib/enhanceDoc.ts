/**
 * 试卷照片增强：去阴影、压黄底、拉对比度。
 *
 * 手机拍的卷子有几个通病：桌面反光在纸上留一片阴影、室内灯光偏黄、
 * 纸本身发灰。这些对眼睛不碍事，对识别模型是实打实的干扰。
 *
 * 做法是「背景除法」而不是二值化：
 *   1. 分块取亮度最大值，估出一张「纯纸张应该多亮」的背景图
 *   2. 每个像素除以它所在位置的背景亮度 —— 阴影被除掉，笔迹保留
 *   3. 最后按 2% / 98% 分位拉伸一次对比度
 *
 * 关键是不二值化。二值化会把浅笔迹一起吃掉，而视觉模型看灰度图反而更准。
 */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片读不出来'))
    img.src = src
  })
}

const CELL = 24
/** 归一化之后纸张大概压到多亮 */
const PAPER_TARGET = 236

/** 分块估背景：每块取最亮的那个像素，纸张一定比字亮 */
function estimateBackground(
  data: Uint8ClampedArray,
  w: number,
  h: number
): Float32Array {
  const cw = Math.ceil(w / CELL)
  const ch = Math.ceil(h / CELL)
  const blocks = new Float32Array(cw * ch)

  for (let y = 0; y < h; y += 1) {
    const by = Math.floor(y / CELL)
    for (let x = 0; x < w; x += 1) {
      const bx = Math.floor(x / CELL)
      const i = (y * w + x) * 4
      const lum = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000
      const k = by * cw + bx
      if (lum > blocks[k]) blocks[k] = lum
    }
  }

  // 邻域平滑，避免块与块之间有硬边
  const smooth = new Float32Array(blocks.length)
  for (let by = 0; by < ch; by += 1) {
    for (let bx = 0; bx < cw; bx += 1) {
      let sum = 0
      let n = 0
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const yy = by + dy
          const xx = bx + dx
          if (yy < 0 || yy >= ch || xx < 0 || xx >= cw) continue
          sum += blocks[yy * cw + xx]
          n += 1
        }
      }
      smooth[by * cw + bx] = sum / Math.max(1, n)
    }
  }

  // 双线性放大回原尺寸
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y += 1) {
    const fy = y / CELL - 0.5
    const y0 = Math.min(ch - 1, Math.max(0, Math.floor(fy)))
    const y1 = Math.min(ch - 1, y0 + 1)
    const ty = Math.min(1, Math.max(0, fy - y0))
    for (let x = 0; x < w; x += 1) {
      const fx = x / CELL - 0.5
      const x0 = Math.min(cw - 1, Math.max(0, Math.floor(fx)))
      const x1 = Math.min(cw - 1, x0 + 1)
      const tx = Math.min(1, Math.max(0, fx - x0))

      const v00 = smooth[y0 * cw + x0]
      const v10 = smooth[y0 * cw + x1]
      const v01 = smooth[y1 * cw + x0]
      const v11 = smooth[y1 * cw + x1]
      const top = v00 + (v10 - v00) * tx
      const bot = v01 + (v11 - v01) * tx
      out[y * w + x] = top + (bot - top) * ty
    }
  }
  return out
}

/** 按 2% / 98% 分位拉伸，去掉发灰的底和死黑的字 */
function stretchContrast(data: Uint8ClampedArray): void {
  const hist = new Uint32Array(256)
  const pixels = data.length / 4
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000
    hist[Math.max(0, Math.min(255, Math.round(lum)))] += 1
  }

  const cut = pixels * 0.02
  let lo = 0
  let acc = 0
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v]
    if (acc > cut) {
      lo = v
      break
    }
  }
  let hi = 255
  acc = 0
  for (let v = 255; v >= 0; v -= 1) {
    acc += hist[v]
    if (acc > cut) {
      hi = v
      break
    }
  }
  if (hi - lo < 30) return // 对比度本来就够，别硬拉

  const scale = 255 / (hi - lo)
  for (let i = 0; i < data.length; i += 4) {
    data[i] = Math.max(0, Math.min(255, (data[i] - lo) * scale))
    data[i + 1] = Math.max(0, Math.min(255, (data[i + 1] - lo) * scale))
    data[i + 2] = Math.max(0, Math.min(255, (data[i + 2] - lo) * scale))
  }
}

/**
 * 增强一张图，返回新的 JPEG data URL。
 * 出错就原样返回 —— 增强是加分项，不能因为它挂掉整个识别。
 */
export async function enhanceDocument(dataUrl: string): Promise<string> {
  try {
    const img = await loadImage(dataUrl)
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!w || !h) return dataUrl

    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return dataUrl
    ctx.drawImage(img, 0, 0)

    const imageData = ctx.getImageData(0, 0, w, h)
    const data = imageData.data

    // 1) 背景除法 —— 阴影和黄底在这一步被压平
    const bg = estimateBackground(data, w, h)
    for (let p = 0; p < w * h; p += 1) {
      // 背景太暗说明这一块没有纸，别除出噪点
      const b = Math.max(70, bg[p])
      const i = p * 4
      const gain = PAPER_TARGET / b
      data[i] = Math.min(255, data[i] * gain)
      data[i + 1] = Math.min(255, data[i + 1] * gain)
      data[i + 2] = Math.min(255, data[i + 2] * gain)
    }

    // 2) 对比度拉伸 —— 把发灰的纸面推到白
    stretchContrast(data)

    ctx.putImageData(imageData, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch {
    return dataUrl
  }
}
