/**
 * 收件箱后台识别队列。
 *
 * 卷子一放进收件箱就开始认，孩子有空回来时已经是「认好了」。
 * 串行执行 —— 一次只认一张图：并发打同一个模型，
 * 既容易被限流，账单也不好算。
 */
import { compressImage } from './image'
import { recognizeImage } from './recognize'
import {
  listInboxSheets,
  patchInboxSheet,
  readInboxPhotos,
  resetStuckSheets,
  writeInboxResult,
  type RecognizedPhoto
} from './sheetInbox'
import type { AppSettings, Provider } from '../../shared/types'

export interface EnqueueOptions {
  dataDir: string
  provider: Provider
  apiKey: string
  visionModel: string
  /** 状态变了就喊一声，渲染层据此刷新列表 */
  onChange: (sheetId: string) => void
}

interface Job {
  sheetId: string
  opts: EnqueueOptions
}

const queue: Job[] = []
let running = false

export function enqueueSheetRecognition(sheetId: string, opts: EnqueueOptions): void {
  // 同一批已经在排队或正在认了，就别重复塞
  if (queue.some((j) => j.sheetId === sheetId)) return
  queue.push({ sheetId, opts })
  void drain()
}

/** 把上次没跑完的标回待识别，应用启动时调一次 */
export async function recoverOnStartup(
  dataDir: string,
  onChange: (sheetId: string) => void
): Promise<void> {
  await resetStuckSheets(dataDir)
  onChange('*')
}

async function drain(): Promise<void> {
  if (running) return
  running = true
  try {
    while (queue.length) {
      const job = queue.shift() as Job
      await runOne(job)
    }
  } finally {
    running = false
  }
}

async function runOne({ sheetId, opts }: Job): Promise<void> {
  const { dataDir, onChange } = opts

  await patchInboxSheet(dataDir, sheetId, {
    status: 'recognizing',
    startedAt: Date.now(),
    error: undefined
  })
  onChange(sheetId)

  try {
    const photos = await readInboxPhotos(dataDir, sheetId)
    if (!photos.length) throw new Error('这批图读不出来了')

    const result: RecognizedPhoto[] = []
    let totalQuestions = 0

    for (let i = 0; i < photos.length; i += 1) {
      const url = photos[i]
      const raw = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
      const { jpeg } = compressImage(raw)
      const items = await recognizeImage({
        provider: opts.provider,
        apiKey: opts.apiKey,
        model: opts.visionModel,
        imageBuffer: jpeg
      })
      result.push({ photoIndex: i, items })
      totalQuestions += items.length
    }

    await writeInboxResult(dataDir, sheetId, result)
    await patchInboxSheet(dataDir, sheetId, {
      status: 'recognized',
      questionCount: totalQuestions,
      startedAt: undefined,
      error: undefined
    })
  } catch (err) {
    await patchInboxSheet(dataDir, sheetId, {
      status: 'failed',
      startedAt: undefined,
      error: (err as Error).message
    })
  } finally {
    onChange(sheetId)
  }
}

/** 待识别的批次在应用启动后自动补跑 */
export async function pickUpPending(
  dataDir: string,
  settings: AppSettings,
  apiKey: string | null,
  onChange: (sheetId: string) => void
): Promise<void> {
  if (!apiKey) return
  const sheets = await listInboxSheets(dataDir)
  for (const sheet of sheets) {
    if (sheet.status !== 'pending') continue
    enqueueSheetRecognition(sheet.id, {
      dataDir,
      // 识别任务可以单独配服务商，不再跟着 settings.provider 走
      provider: settings.visionTask.provider,
      apiKey,
      visionModel: settings.visionTask.model,
      onChange
    })
  }
}
