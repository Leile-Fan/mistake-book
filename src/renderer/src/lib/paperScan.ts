/* ============================================================
   试卷取景：找纸张四角 + 透视还原

   拍卷子最常见的毛病是「拍歪了、拍斜了」—— 纸在画面里是个梯形，
   AI 读起来吃力。这里把纸张的四条边找出来，再把这四点拉成正矩形。

   分两步：
   1. detectPaperCorners 在缩略图上找四个角（亮纸 vs 暗桌面）
   2. warpPaper 按四个角做透视变换，把梯形还原成矩形

   纯 canvas，不依赖 OpenCV。
   ============================================================ */

export interface Pt {
  x: number
  y: number
}

/** 四点必须按「左上、右上、右下、左下」的顺序排 */
export type Corners = [Pt, Pt, Pt, Pt]

const DETECT_WIDTH = 420

/** Otsu 阈值：把直方图切成两类，取类间方差最大的那个 */
function otsu(hist: number[], total: number): number {
  let sum = 0
  for (let i = 0; i < 256; i += 1) sum += i * hist[i]

  let sumB = 0
  let wB = 0
  let best = 0
  let bestVar = 0

  for (let t = 0; t < 256; t += 1) {
    wB += hist[t]
    if (wB === 0) continue
    const wF = total - wB
    if (wF === 0) break

    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)

    if (between > bestVar) {
      bestVar = between
      best = t
    }
  }
  return best
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}

/**
 * 找纸张四角，返回归一化坐标（0-1）。
 * 找不到像样的四边形就返回 null —— 宁可不切，也别把卷子切坏。
 */
export async function detectPaperCorners(src: string): Promise<Corners | null> {
  let img: HTMLImageElement
  try {
    img = await loadImage(src)
  } catch {
    return null
  }

  const W = DETECT_WIDTH
  const H = Math.max(Math.round((img.height / img.width) * W), 40)

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(img, 0, 0, W, H)

  let data: Uint8ClampedArray
  try {
    data = ctx.getImageData(0, 0, W, H).data
  } catch {
    return null
  }

  const total = W * H
  const gray = new Uint8Array(total)
  const hist = new Array(256).fill(0)
  for (let i = 0; i < total; i += 1) {
    const p = i * 4
    const g = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2])
    gray[i] = g
    hist[g] += 1
  }

  const t = otsu(hist, total)

  let bright = 0
  for (let i = 0; i < total; i += 1) if (gray[i] > t) bright += 1
  const ratio = bright / total
  // 太少说明没找到纸；太多说明整张都亮，分不出边界
  if (ratio < 0.12 || ratio > 0.94) return null

  // 沿四条边往内扫，收集亮区的边界点
  const pts: Pt[] = []
  const step = 2

  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      if (gray[y * W + x] > t) {
        pts.push({ x, y })
        break
      }
    }
    for (let x = W - 1; x >= 0; x -= step) {
      if (gray[y * W + x] > t) {
        pts.push({ x, y })
        break
      }
    }
  }
  for (let x = 0; x < W; x += step) {
    for (let y = 0; y < H; y += step) {
      if (gray[y * W + x] > t) {
        pts.push({ x, y })
        break
      }
    }
    for (let y = H - 1; y >= 0; y -= step) {
      if (gray[y * W + x] > t) {
        pts.push({ x, y })
        break
      }
    }
  }

  if (pts.length < 24) return null

  // 四点极值法：正方形度量的四个方向
  let tl = pts[0]
  let tr = pts[0]
  let br = pts[0]
  let bl = pts[0]
  let minSum = Infinity
  let maxSum = -Infinity
  let maxDiff = -Infinity
  let minDiff = Infinity

  for (const p of pts) {
    const sum = p.x + p.y
    const diff = p.x - p.y
    if (sum < minSum) {
      minSum = sum
      tl = p
    }
    if (sum > maxSum) {
      maxSum = sum
      br = p
    }
    if (diff > maxDiff) {
      maxDiff = diff
      tr = p
    }
    if (diff < minDiff) {
      minDiff = diff
      bl = p
    }
  }

  const norm = (p: Pt): Pt => ({
    x: Math.min(Math.max(p.x / W, 0), 1),
    y: Math.min(Math.max(p.y / H, 0), 1)
  })
  const [ntl, ntr, nbr, nbl] = [tl, tr, br, bl].map(norm) as Corners

  // 四边形面积太小，说明没框住整张纸
  const area =
    Math.abs(
      ntl.x * (ntr.y - nbl.y) +
        ntr.x * (nbr.y - ntl.y) +
        nbr.x * (nbl.y - ntr.y) +
        nbl.x * (ntl.y - nbr.y)
    ) / 2
  if (area < 0.3) return null

  // 四个角都得挨着画面边，否则多半是被手指、阴影之类的东西骗了。
  // 宁可不让它推荐校正，也别按错误的框把卷子切一半。
  const near = (p: Pt, xs: 'left' | 'right', ys: 'top' | 'bottom'): boolean => {
    const xOk = xs === 'left' ? p.x < 0.22 : p.x > 0.78
    const yOk = ys === 'top' ? p.y < 0.22 : p.y > 0.78
    return xOk && yOk
  }
  if (
    !near(ntl, 'left', 'top') ||
    !near(ntr, 'right', 'top') ||
    !near(nbr, 'right', 'bottom') ||
    !near(nbl, 'left', 'bottom')
  ) {
    return null
  }

  return [ntl, ntr, nbr, nbl] as Corners
}

/* ------------------------------------------------------------------ */
/* 透视变换                                                            */
/* ------------------------------------------------------------------ */

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * 解单应矩阵：把目标矩形 (0,0)-(w,0)-(w,h)-(0,h) 映射到 src 的四个点。
 * 返回 8 个系数（h33 固定为 1）。
 */
function solveHomography(dst: Corners, src: Corners): number[] | null {
  // 8x8 线性方程组 A·h = b
  const A: number[][] = []
  const b: number[] = []

  for (let i = 0; i < 4; i += 1) {
    const { x: X, y: Y } = dst[i]
    const { x: U, y: V } = src[i]
    A.push([X, Y, 1, 0, 0, 0, -X * U, -Y * U])
    b.push(U)
    A.push([0, 0, 0, X, Y, 1, -X * V, -Y * V])
    b.push(V)
  }

  // 高斯消元
  const n = 8
  for (let col = 0; col < n; col += 1) {
    let pivot = col
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row
    }
    if (Math.abs(A[pivot][col]) < 1e-9) return null

    if (pivot !== col) {
      const tmpRow = A[col]
      A[col] = A[pivot]
      A[pivot] = tmpRow
      const tmpB = b[col]
      b[col] = b[pivot]
      b[pivot] = tmpB
    }

    const div = A[col][col]
    for (let j = col; j < n; j += 1) A[col][j] /= div
    b[col] /= div

    for (let row = 0; row < n; row += 1) {
      if (row === col) continue
      const factor = A[row][col]
      if (Math.abs(factor) < 1e-12) continue
      for (let j = col; j < n; j += 1) A[row][j] -= factor * A[col][j]
      b[row] -= factor * b[col]
    }
  }

  return b
}

/**
 * 把四个角围起来的梯形，透视还原成矩形。
 * 输出长边最多 2200，够认字又不至于太慢。
 */
export async function warpPaper(
  src: string,
  corners: Corners,
  maxSide = 2200
): Promise<string | null> {
  let img: HTMLImageElement
  try {
    img = await loadImage(src)
  } catch {
    return null
  }

  const iw = img.naturalWidth
  const ih = img.naturalHeight

  // 归一化 → 像素
  const px = corners.map((p) => ({ x: p.x * iw, y: p.y * ih })) as Corners
  const [tl, tr, br, bl] = px

  // 输出尺寸取四条边的较长者
  let outW = Math.round(Math.max(dist(tl, tr), dist(bl, br)))
  let outH = Math.round(Math.max(dist(tl, bl), dist(tr, br)))
  if (outW < 40 || outH < 40) return null

  const longSide = Math.max(outW, outH)
  if (longSide > maxSide) {
    const k = maxSide / longSide
    outW = Math.max(Math.round(outW * k), 1)
    outH = Math.max(Math.round(outH * k), 1)
  }

  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const octx = out.getContext('2d', { willReadFrequently: true })
  if (!octx) return null

  // 原图先画进一个 canvas，方便逐像素取色
  const srcCanvas = document.createElement('canvas')
  srcCanvas.width = iw
  srcCanvas.height = ih
  const sctx = srcCanvas.getContext('2d', { willReadFrequently: true })
  if (!sctx) return null
  sctx.drawImage(img, 0, 0)
  let sdata: Uint8ClampedArray
  try {
    sdata = sctx.getImageData(0, 0, iw, ih).data
  } catch {
    return null
  }

  const H = solveHomography(
    [
      { x: 0, y: 0 },
      { x: outW, y: 0 },
      { x: outW, y: outH },
      { x: 0, y: outH }
    ],
    px
  )
  if (!H) return null

  const outImg = octx.createImageData(outW, outH)
  const dst = outImg.data

  for (let y = 0; y < outH; y += 1) {
    for (let x = 0; x < outW; x += 1) {
      const denom = H[6] * x + H[7] * y + 1
      if (Math.abs(denom) < 1e-9) continue
      const u = (H[0] * x + H[1] * y + H[2]) / denom
      const v = (H[3] * x + H[4] * y + H[5]) / denom

      // 双线性插值
      const x0 = Math.floor(u)
      const y0 = Math.floor(v)
      const fx = u - x0
      const fy = v - y0
      const o = (y * outW + x) * 4

      if (x0 < 0 || y0 < 0 || x0 >= iw - 1 || y0 >= ih - 1) {
        // 边界外补白，别留黑边
        dst[o] = 255
        dst[o + 1] = 255
        dst[o + 2] = 255
        dst[o + 3] = 255
        continue
      }

      for (let c = 0; c < 3; c += 1) {
        const p00 = sdata[(y0 * iw + x0) * 4 + c]
        const p10 = sdata[(y0 * iw + x0 + 1) * 4 + c]
        const p01 = sdata[((y0 + 1) * iw + x0) * 4 + c]
        const p11 = sdata[((y0 + 1) * iw + x0 + 1) * 4 + c]
        dst[o + c] = Math.round(
          p00 * (1 - fx) * (1 - fy) +
            p10 * fx * (1 - fy) +
            p01 * (1 - fx) * fy +
            p11 * fx * fy
        )
      }
      dst[o + 3] = 255
    }
  }

  octx.putImageData(outImg, 0, 0)
  // 重采样本身就会掉一点锐度，压缩比给足，别再糊上加糊
  return out.toDataURL('image/jpeg', 0.95)
}
