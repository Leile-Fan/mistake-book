/**
 * 图片处理：压缩、按题框裁图。
 *
 * 走 Electron 的 nativeImage —— macOS 上 HEIC / TIF 也能直接读，
 * 不用额外装 sharp 那套原生依赖。
 */
import { nativeImage } from 'electron'
import type { ExtractedQuestion } from '../../shared/types'

const MAX_SIDE = 2000
const JPEG_QUALITY = 88

/** 压缩到长边 2000，返回 jpeg buffer 与像素尺寸 */
export function compressImage(buffer: Buffer): { jpeg: Buffer; width: number; height: number } {
  let img = nativeImage.createFromBuffer(buffer)
  if (img.isEmpty()) throw new Error('无法读取图片（格式不支持或文件损坏）')

  const { width, height } = img.getSize()
  const longSide = Math.max(width, height)
  if (longSide > MAX_SIDE) {
    const scale = MAX_SIDE / longSide
    img = img.resize({
      width: Math.round(width * scale),
      height: Math.round(height * scale),
      quality: 'best'
    })
  }
  const size = img.getSize()
  return { jpeg: img.toJPEG(JPEG_QUALITY), width: size.width, height: size.height }
}

/** 按归一化 bbox 裁出单题图；bbox 缺失或异常时退回整图 */
export function cropByBbox(
  jpeg: Buffer,
  width: number,
  height: number,
  bbox?: ExtractedQuestion['bbox']
): Buffer {
  if (!bbox) return jpeg
  const x = Math.max(0, Math.round(bbox.x * width))
  const y = Math.max(0, Math.round(bbox.y * height))
  const w = Math.min(width - x, Math.round(bbox.w * width))
  const h = Math.min(height - y, Math.round(bbox.h * height))
  if (w < 40 || h < 40) return jpeg // 太小说明 bbox 不可信

  const img = nativeImage.createFromBuffer(jpeg)
  const cropped = img.crop({ x, y, width: w, height: h })
  return cropped.isEmpty() ? jpeg : cropped.toJPEG(JPEG_QUALITY)
}
