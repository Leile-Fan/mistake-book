/**
 * 平板同步：盯着 iCloud 里的 `收件箱/` 目录。
 *
 * iPhone/iPad 快捷指令把照片存进 `<学生>/收件箱/`，这里发现新图就
 * **当成一批收件箱卷子**存下来，然后走后台识别 —— 跟 App 里拍的照片同一条路。
 *
 * 不直接入库：识别的结果要让孩子核对过才写进错题本。
 * 原图处理完移到 `收件箱/已处理/`，读不出来移到 `收件箱/失败/`。
 */
import chokidar, { type FSWatcher } from 'chokidar'
import { promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { compressImage } from './image'
import { saveInboxSheet, type InboxSheet } from './sheetInbox'
import { enqueueSheetRecognition, type EnqueueOptions } from './inboxRecognizer'
import { studentRoot } from '../store/files'

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.tif', '.tiff', '.bmp'])

let watcher: FSWatcher | null = null
let running = false

export interface InboxEvents {
  onFound?: (file: string) => void
  onDone?: (sheet: InboxSheet) => void
  onError?: (file: string, err: Error) => void
}

async function moveTo(dir: string, file: string, bucket: string): Promise<void> {
  const target = join(dir, bucket, basename(file))
  await fs.mkdir(join(dir, bucket), { recursive: true })
  await fs.rename(file, target).catch(() => {})
}

export function startInbox(
  dataDir: string,
  student: string,
  opts: Omit<EnqueueOptions, 'dataDir'>,
  events: InboxEvents = {}
): void {
  stopInbox()

  const dir = join(studentRoot(dataDir, student), '收件箱')
  watcher = chokidar.watch(dir, {
    depth: 0,
    ignoreInitial: false,
    awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 200 }
  })

  const handle = async (file: string): Promise<void> => {
    if (!IMAGE_EXT.has(extname(file).toLowerCase())) return
    if (file.includes('/已处理/') || file.includes('/失败/')) return
    if (running) return // 一次一张，避免同时打爆 API
    running = true
    events.onFound?.(file)
    try {
      const raw = await fs.readFile(file)
      // HEIC / TIF 渲染层认不出来，这里统一转成 JPEG
      const { jpeg } = compressImage(raw)
      const sheet = await saveInboxSheet(
        dataDir,
        [`data:image/jpeg;base64,${jpeg.toString('base64')}`],
        student
      )
      if (!sheet) throw new Error('存不进收件箱')

      await moveTo(dir, file, '已处理')
      // 存好就排进识别队列 —— 孩子晚点打开 App 时已经认好了
      enqueueSheetRecognition(sheet.id, { ...opts, dataDir })
      events.onDone?.(sheet)
    } catch (err) {
      await moveTo(dir, file, '失败')
      events.onError?.(file, err as Error)
    } finally {
      running = false
    }
  }

  watcher.on('add', (f) => void handle(f))
}

export function stopInbox(): void {
  watcher?.close()
  watcher = null
}

export function isInboxRunning(): boolean {
  return !!watcher
}
