/**
 * 收件箱：还没核对的卷子。
 *
 * 孩子拍完不一定马上有空核对 —— 一次拍三张，先堆着，之后慢慢来。
 * 所以这里不是内存里的临时状态，是真落盘：
 *   <dataDir>/inbox/index.json          每批一条
 *   <dataDir>/inbox/<batchId>/0.jpg …   原图
 *
 * 核对完（或删掉）就把这一批连同图片一起清掉，
 * 免得收件箱变成垃圾桶。
 */
import { promises as fs } from 'fs'
import { join } from 'path'

/** 批次在收件箱里的生命周期 */
export type SheetStatus =
  | 'pending' // 还没开始认
  | 'recognizing' // 后台正在认
  | 'recognized' // 认好了，等核对
  | 'failed' // 没认出来

export interface InboxSheet {
  id: string
  createdAt: number
  /** 这批是谁拍的 —— 切换孩子后不能把 A 的卷子记到 B 头上 */
  student: string
  /** 相对 dataDir 的图片路径，顺序按拍摄顺序 */
  photos: string[]
  /** 第一张，列表里当缩略图用 */
  thumb: string
  /** 一句话标题，先自动生成，以后可以让孩子自己改 */
  title: string
  /** 这批共几张 */
  count: number
  status: SheetStatus
  /** 认出几道题（认完之后才有） */
  questionCount?: number
  /** 认失败的原因 */
  error?: string
  /** 识别开始的时间，界面拿它显示「已经认了多久」 */
  startedAt?: number
}

/** 每张图的识别结果，核对页按图分屏显示 */
export interface RecognizedPhoto {
  photoIndex: number
  items: unknown[]
}

interface InboxIndex {
  sheets: InboxSheet[]
}

const INBOX_DIR = 'inbox'
const INDEX_FILE = 'index.json'

function inboxDir(dataDir: string): string {
  return join(dataDir, INBOX_DIR)
}

async function readIndex(dataDir: string): Promise<InboxIndex> {
  try {
    const raw = await fs.readFile(join(inboxDir(dataDir), INDEX_FILE), 'utf8')
    const parsed = JSON.parse(raw) as InboxIndex
    const sheets = Array.isArray(parsed.sheets) ? parsed.sheets : []
    // 老记录没有 status / student，补上
    return {
      sheets: sheets.map((s) => ({ ...s, status: s.status ?? 'pending', student: s.student ?? '' }))
    }
  } catch {
    return { sheets: [] }
  }
}

async function writeIndex(dataDir: string, index: InboxIndex): Promise<void> {
  await fs.mkdir(inboxDir(dataDir), { recursive: true })
  await fs.writeFile(
    join(inboxDir(dataDir), INDEX_FILE),
    JSON.stringify(index, null, 2),
    'utf8'
  )
}

/** 按时间倒序，最近拍的排最前。传了学生就只看他的 */
export async function listInboxSheets(
  dataDir: string,
  student?: string
): Promise<InboxSheet[]> {
  const index = await readIndex(dataDir)
  const list = student ? index.sheets.filter((s) => !s.student || s.student === student) : index.sheets
  return [...list].sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * 存一批照片进收件箱。
 * dataUrls 是渲染层给的 data:image/...;base64,...，这里落成真实文件 ——
 * index.json 里只留相对路径，不然一个 json 能撑到几十兆。
 */
export async function saveInboxSheet(
  dataDir: string,
  dataUrls: string[],
  student: string
): Promise<InboxSheet | null> {
  if (!dataUrls.length) return null

  const now = Date.now()
  const id = `sheet-${now}`
  const dir = join(inboxDir(dataDir), id)
  await fs.mkdir(dir, { recursive: true })

  const photos: string[] = []
  for (let i = 0; i < dataUrls.length; i += 1) {
    const url = dataUrls[i]
    const comma = url.indexOf(',')
    if (comma < 0) continue
    const buf = Buffer.from(url.slice(comma + 1), 'base64')
    const name = `${i}.jpg`
    await fs.writeFile(join(dir, name), buf)
    photos.push(join(INBOX_DIR, id, name))
  }

  if (!photos.length) {
    await fs.rm(dir, { recursive: true, force: true })
    return null
  }

  const now2 = new Date(now)
  const sheet: InboxSheet = {
    id,
    createdAt: now,
    student,
    photos,
    thumb: photos[0],
    title: `${now2.getMonth() + 1} 月 ${now2.getDate()} 日 · ${photos.length} 张卷子`,
    count: photos.length,
    status: 'pending'
  }

  const index = await readIndex(dataDir)
  index.sheets.unshift(sheet)
  await writeIndex(dataDir, index)
  return sheet
}

/** 读回图片（data URL），交给识别流程用 */
export async function readInboxPhotos(
  dataDir: string,
  sheetId: string
): Promise<string[]> {
  const index = await readIndex(dataDir)
  const sheet = index.sheets.find((s) => s.id === sheetId)
  if (!sheet) return []

  const out: string[] = []
  for (const rel of sheet.photos) {
    try {
      const buf = await fs.readFile(join(dataDir, rel))
      out.push(`data:image/jpeg;base64,${buf.toString('base64')}`)
    } catch {
      // 某张丢了就跳过，别让整批读不出来
    }
  }
  return out
}

/** 缩略图（给列表用，小图走 data URL 直接显示） */
export async function readInboxThumb(
  dataDir: string,
  sheetId: string
): Promise<string | null> {
  const index = await readIndex(dataDir)
  const sheet = index.sheets.find((s) => s.id === sheetId)
  if (!sheet) return null
  try {
    const buf = await fs.readFile(join(dataDir, sheet.thumb))
    return `data:image/jpeg;base64,${buf.toString('base64')}`
  } catch {
    return null
  }
}

/** 核对完了 / 不要了：连图带记录一起清 */
export async function removeInboxSheet(dataDir: string, sheetId: string): Promise<void> {
  const index = await readIndex(dataDir)
  const next = index.sheets.filter((s) => s.id !== sheetId)
  if (next.length === index.sheets.length) return

  await writeIndex(dataDir, { sheets: next })
  await fs.rm(join(inboxDir(dataDir), sheetId), { recursive: true, force: true })
}


/** 改一条记录的状态（识别中 / 认好了 / 认失败） */
export async function patchInboxSheet(
  dataDir: string,
  sheetId: string,
  patch: Partial<InboxSheet>
): Promise<InboxSheet | null> {
  const index = await readIndex(dataDir)
  const i = index.sheets.findIndex((s) => s.id === sheetId)
  if (i < 0) return null
  index.sheets[i] = { ...index.sheets[i], ...patch }
  await writeIndex(dataDir, index)
  return index.sheets[i]
}

const RESULT_FILE = 'recognized.json'

/** 识别结果落盘，跟图片放一起 —— 重开应用不用再认一遍 */
export async function writeInboxResult(
  dataDir: string,
  sheetId: string,
  result: RecognizedPhoto[]
): Promise<void> {
  const dir = join(inboxDir(dataDir), sheetId)
  await fs.mkdir(dir, { recursive: true })
  await fs.writeFile(join(dir, RESULT_FILE), JSON.stringify(result), 'utf8')
}

export async function readInboxResult(
  dataDir: string,
  sheetId: string
): Promise<RecognizedPhoto[] | null> {
  try {
    const raw = await fs.readFile(join(inboxDir(dataDir), sheetId, RESULT_FILE), 'utf8')
    const parsed = JSON.parse(raw) as RecognizedPhoto[]
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * 应用启动时把「上次还没认完」的批次退回 pending。
 * 进程都重启了，那个「识别中」是假的，不清掉会永远卡在那儿。
 */
export async function resetStuckSheets(dataDir: string): Promise<void> {
  const index = await readIndex(dataDir)
  let changed = false
  for (const sheet of index.sheets) {
    if (sheet.status === 'recognizing') {
      sheet.status = 'pending'
      sheet.startedAt = undefined
      changed = true
    }
  }
  if (changed) await writeIndex(dataDir, index)
}
