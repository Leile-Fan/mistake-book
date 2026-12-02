/**
 * 从 build/icon.svg 生成 macOS 应用图标。
 *
 *   node scripts/build-icon.mjs
 *
 * 产出：
 *   build/icon.png          1024×1024（开发时给 dock 用）
 *   build/iconset/*.png     各尺寸
 *   build/icon.icns         打包用
 */
import sharp from 'sharp'
import { promises as fs } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const run = promisify(execFile)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const svgPath = join(root, 'build/icon.svg')
const iconsetDir = join(root, 'build/icon.iconset')
const icnsPath = join(root, 'build/icon.icns')

const SIZES = [
  ['icon_16x16', 16],
  ['icon_16x16@2x', 32],
  ['icon_32x32', 32],
  ['icon_32x32@2x', 64],
  ['icon_128x128', 128],
  ['icon_128x128@2x', 256],
  ['icon_256x256', 256],
  ['icon_256x256@2x', 512],
  ['icon_512x512', 512],
  ['icon_512x512@2x', 1024]
]

const svg = await fs.readFile(svgPath)

await fs.rm(iconsetDir, { recursive: true, force: true })
await fs.mkdir(iconsetDir, { recursive: true })

for (const [name, size] of SIZES) {
  await sharp(svg, { density: 384 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(join(iconsetDir, `${name}.png`))
}

// 给开发模式 dock 用的大图
await sharp(svg, { density: 384 }).resize(1024, 1024).png().toFile(join(root, 'build/icon.png'))

try {
  await run('iconutil', ['-c', 'icns', iconsetDir, '-o', icnsPath])
  console.log('✓ build/icon.icns')
} catch (err) {
  console.error('iconutil 失败（非 macOS？）：', err.message)
}

console.log('✓ build/icon.png')
console.log(`✓ build/iconset/ (${SIZES.length} 个尺寸)`)
