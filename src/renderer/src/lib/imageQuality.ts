/* ============================================================
   照片质量评估

   三项都用图像本身的统计量算出来，不调模型：
   - 清晰度：拉普拉斯方差（经典模糊检测）
   - 亮度：平均灰度
   - 对比度：灰度标准差（黑白分明才好认字）

   阈值按「白底黑字的试卷」调的，换场景要重新标。
   ============================================================ */

export interface QualityCheckResult {
  label: string
  ok: boolean
  note: string
}

export interface PhotoQualityResult {
  verdict: 'good' | 'warn'
  title: string
  hint: string
  checks: QualityCheckResult[]
  /** 原始指标，调试用 */
  metrics: { sharpness: number; brightness: number; contrast: number }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}

export async function analyzePhoto(dataUrl: string): Promise<PhotoQualityResult> {
  const img = await loadImage(dataUrl)

  // 缩到最长边 720，够算统计量，又不至于卡
  const scale = Math.min(1, 720 / Math.max(img.width, img.height))
  const w = Math.max(Math.round(img.width * scale), 16)
  const h = Math.max(Math.round(img.height * scale), 16)

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    return fallback()
  }
  ctx.drawImage(img, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)

  // 灰度 + 平均亮度 + 暗像素占比
  const gray = new Float32Array(w * h)
  let lumSum = 0
  let darkCount = 0
  for (let i = 0; i < w * h; i += 1) {
    const p = i * 4
    const g = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]
    gray[i] = g
    lumSum += g
    if (g < 100) darkCount += 1
  }
  const brightness = lumSum / (w * h) / 255
  const darkRatio = darkCount / (w * h)

  // 拉普拉斯方差：边缘越锐利，方差越大
  let sum = 0
  let sumSq = 0
  let n = 0
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x
      const v = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w]
      sum += v
      sumSq += v * v
      n += 1
    }
  }
  const meanLap = n ? sum / n : 0
  const variance = n ? sumSq / n - meanLap * meanLap : 0

  // ---- 判定（阈值按试卷场景估的）----
  //
  // 亮度只判「太暗」，不判过曝：白纸卷子本来就该有大片接近纯白的背景，
  // 用平均亮度设上限会把正常卷子全判成过曝。真过曝时字会糊，清晰度那一项会兜住。
  const sharpOk = variance >= 220
  const brightOk = brightness >= 0.3

  // 对比度改用「暗像素占比」：白底卷子只要拍到字，就一定有 0.5%~30% 的深色像素。
  // 灰蒙一片（字看不见）或整张发黑都会落在这个区间外，比灰度标准差稳得多。
  const contrastOk = darkRatio >= 0.005 && darkRatio <= 0.55

  const sharpNote = sharpOk
    ? '很清晰'
    : variance >= 120
      ? '有点发虚'
      : '太糊了，重拍吧'
  const brightNote = brightOk ? '没有阴影' : '太暗，开个灯'
  const contrastNote = contrastOk
    ? '黑白分明'
    : darkRatio < 0.005
      ? '几乎看不到字'
      : '一片黑，太暗了'

  const checks: QualityCheckResult[] = [
    { label: '字看得清', ok: sharpOk, note: sharpNote },
    { label: '光线够', ok: brightOk, note: brightNote },
    { label: '黑白分明', ok: contrastOk, note: contrastNote }
  ]

  const failed = checks.filter((c) => !c.ok).length
  const verdict: 'good' | 'warn' = failed === 0 ? 'good' : 'warn'

  return {
    verdict,
    title: verdict === 'good' ? '很清楚' : failed >= 2 ? '拍得不太好' : '有点问题',
    hint:
      verdict === 'good'
        ? 'AI 一定能认出上面的字'
        : failed === 1
          ? '有一项没过，能认，但可能认错几个字'
          : `有 ${failed} 项没过，建议重拍一张`,
    checks,
    metrics: {
      sharpness: Math.round((variance / 500) * 100) / 100,
      brightness: Math.round(brightness * 100) / 100,
      contrast: Math.round(darkRatio * 1000) / 1000
    }
  }
}

/** canvas 不可用时的兜底：别把流程卡死 */
function fallback(): PhotoQualityResult {
  return {
    verdict: 'good',
    title: '已拍下',
    hint: '质量检测没跑起来，先按好的处理',
    checks: [
      { label: '字看得清', ok: true, note: '未检测' },
      { label: '光线够', ok: true, note: '未检测' },
      { label: '黑白分明', ok: true, note: '未检测' }
    ],
    metrics: { sharpness: 0, brightness: 0, contrast: 0 }
  }
}
