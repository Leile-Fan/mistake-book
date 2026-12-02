/**
 * IPC 注册。渲染层只能通过这里定义的通道访问主进程能力。
 */
import { app, ipcMain, dialog, BrowserWindow, shell } from 'electron'
import { promises as fs } from 'fs'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { extname } from 'path'
import { getSettings, setSettings } from './config'
import {
  clearSecret,
  getSecret,
  keyStatus,
  setSecret,
  type SecretName
} from './secrets'
import { solveQuestion } from './services/solve'
import {
  listInboxSheets,
  readInboxPhotos,
  readInboxResult,
  readInboxThumb,
  removeInboxSheet,
  saveInboxSheet
} from './services/sheetInbox'
import {
  enqueueSheetRecognition,
  pickUpPending,
  recoverOnStartup
} from './services/inboxRecognizer'
import { compressImage } from './services/image'
import { isInboxRunning, startInbox, stopInbox } from './services/inbox'
import { listModels, pingModel, providerBase } from './services/llm'
import { recognizeImage, retryQuestion } from './services/recognize'
import { commitItems } from './services/commit'
import type { CommitItem } from './services/commit'
import {
  applyMastered,
  applyReflect,
  applyReview,
  generateExplanation,
  generateHint,
  type AiTask,
  type MasteredInput,
  type ReflectInput,
  type ReviewInput
} from './services/progress'
import { ensureStudentDirs, listQuestions, readQuestion, writeQuestion } from './store/files'
import { todayStr } from '../shared/review/schedule'
import { deleteCard, listCards, saveCard, type CardInput } from './services/cards'
import { listPlans, savePlan, removePlan, type PlanInput } from './services/plans'
import { localOcrStatus, startLocalOcr, stopLocalOcr } from './services/localOcr'
import type { AppSettings, ExtractedQuestion, Provider } from '../shared/types'

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.tif', '.tiff', '.bmp'])

/**
 * 把设置里的「识别用谁 / 解析用谁」解析成两组可直接调用的参数。
 * 两个任务的 provider 可以不同，key 也就各自去取。
 */
async function resolveAi(): Promise<{ vision: AiTask; text: AiTask }> {
  const s = getSettings()
  return {
    vision: {
      provider: s.visionTask.provider,
      model: s.visionTask.model,
      apiKey: (await getSecret(s.visionTask.provider)) ?? ''
    },
    text: {
      provider: s.textTask.provider,
      model: s.textTask.model,
      apiKey: (await getSecret(s.textTask.provider)) ?? ''
    }
  }
}

/**
 * 系统已装字体的家族名（去重）。
 * system_profiler 第一次跑要几秒，缓存到进程退出 —— 字体不会中途变多。
 */
let fontFamilies: string[] | null = null
async function listFontFamilies(): Promise<string[]> {
  if (fontFamilies) return fontFamilies
  try {
    const run = promisify(execFile)
    const { stdout } = await run('/usr/sbin/system_profiler', ['SPFontsDataType', '-json'], {
      timeout: 20000,
      maxBuffer: 64 * 1024 * 1024
    })
    const parsed = JSON.parse(stdout) as {
      SPFontsDataType?: { typefaces?: { family?: string }[] }[]
    }
    const set = new Set<string>()
    for (const font of parsed.SPFontsDataType ?? []) {
      for (const face of font.typefaces ?? []) {
        if (face.family?.trim()) set.add(face.family.trim())
      }
    }
    fontFamilies = [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
  } catch {
    fontFamilies = []
  }
  return fontFamilies
}

function senderWindow(e: Electron.IpcMainInvokeEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(e.sender)
}

/** 收件箱状态变了就通知界面刷新 */
function notifyInboxChange(sheetId: string): void {
  for (const w of BrowserWindow.getAllWindows()) {
    w.webContents.send('sheetInbox:changed', sheetId)
  }
}

export function registerIpc(): void {
  // 启动就把目录建好，用户第一次打开设置页就能看到路径存在
  void (async () => {
    const s = getSettings()
    for (const stu of s.students) {
      await ensureStudentDirs(s.dataDir, stu.name).catch(() => {})
    }

    // 上次没认完的退回待识别，然后把所有待识别的补跑一遍
    await recoverOnStartup(s.dataDir, notifyInboxChange).catch(() => {})
    const apiKey = await getSecret(s.visionTask.provider).catch(() => null)
    await pickUpPending(s.dataDir, s, apiKey, notifyInboxChange).catch(() => {})
  })()

  /* ---------------- 设置 ---------------- */

  ipcMain.handle('app:settings:get', () => getSettings())

  ipcMain.handle('app:settings:set', async (_e, patch: Partial<AppSettings>) => {
    const next = setSettings(patch)
    // 数据目录或学生变了，确保目录存在
    for (const s of next.students) {
      await ensureStudentDirs(next.dataDir, s.name)
    }
    return next
  })

  /** 设置页「手写字体」的下拉用 —— 列出本机已装的字体家族 */
  ipcMain.handle('app:fonts', () => listFontFamilies())

  /* ---------------- 密钥 ---------------- */

  ipcMain.handle('app:secrets:status', () => keyStatus())

  ipcMain.handle('app:secrets:set', async (_e, name: SecretName, key: string) => {
    await setSecret(name, key)
    return keyStatus()
  })

  ipcMain.handle('app:secrets:clear', async (_e, name: SecretName) => {
    await clearSecret(name)
    return keyStatus()
  })

  /**
   * 讲题（本地模型版）：不依赖 EduTutor，用当前配置的视觉/文本模型讲。
   * EduTutor 没开通时，「问一道题」走这条。
   */
  ipcMain.handle(
    'tutor:solve',
    async (
      _e,
      payload: { imageDataUrl?: string; text?: string; grade?: string; subject?: string }
    ) => {
      // 有图走视觉任务，没图走解析任务 —— 两边可以是不同服务商
      const ai = await resolveAi()
      const target = payload.imageDataUrl ? ai.vision : ai.text
      if (!target.apiKey) throw new Error(`还没配置 ${target.provider} 的 API Key，先去设置页填`)
      return await solveQuestion({
        provider: target.provider,
        apiKey: target.apiKey,
        visionModel: target.model,
        textModel: target.model,
        ...payload
      })
    }
  )

  /* ---------------- AI 诊断 ---------------- */

  // 两个任务各自配的服务商与模型
  ipcMain.handle('app:ai:mapping', () => {
    const s = getSettings()
    return {
      vision: { ...s.visionTask, base: providerBase(s.visionTask.provider) },
      text: { ...s.textTask, base: providerBase(s.textTask.provider) }
    }
  })

  // 问服务商：这个 key 到底能用哪些模型
  ipcMain.handle('app:ai:models', async (_e, provider?: Provider) => {
    const p = provider ?? getSettings().textTask.provider
    const key = await getSecret(p)
    if (!key) throw new Error('还没配置 API Key')
    return await listModels(p, key)
  })

  // 连通性测试（测解析任务那个模型）
  ipcMain.handle('app:ai:ping', async (_e, provider?: Provider) => {
    const s = getSettings()
    const p = provider ?? s.textTask.provider
    const key = await getSecret(p)
    if (!key) throw new Error('还没配置 API Key')
    const model = p === s.textTask.provider ? s.textTask.model : s.models[p].text
    return await pingModel(p, key, model)
  })

  /* ---------------- 选文件 ---------------- */

  /** 只选文件、不立刻处理：PDF 要拿到渲染层先转成图 */
  ipcMain.handle('files:pick', async (e) => {
    const win = senderWindow(e)
    const picked = await dialog.showOpenDialog(win!, {
      title: '选择错题（PDF / 图片）',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: '全部支持', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'tif', 'tiff', 'bmp'] },
        { name: 'PDF', extensions: ['pdf'] },
        { name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'tif', 'tiff', 'bmp'] }
      ]
    })
    if (picked.canceled) return []
    return picked.filePaths
  })

  /** 读成 base64 交给渲染层（PDF 用 pdfjs 渲染，图片直接当 data URL） */
  ipcMain.handle('files:readBase64', async (_e, filePath: string) => {
    const ext = extname(filePath).toLowerCase()
    if (!IMAGE_EXT.has(ext) && ext !== '.pdf') {
      throw new Error(`不支持的文件类型：${ext}`)
    }
    const buf = await fs.readFile(filePath)
    return buf.toString('base64')
  })

  /* ---------------- 识别（只认，不入库） ---------------- */

  /**
   * 批量识别。识别和入库拆开：孩子核对完了才由 questions:commit 写盘。
   * 每张图单独成功/失败，一张失败不影响别的。
   */
  ipcMain.handle(
    'recognize:batch',
    async (
      e,
      payload: {
        sheets: {
          id: string
          dataUrl: string
          /** 这套卷子分几栏，默认单栏 */
          columns?: number
          frames?: { x: number; y: number; w: number; h: number }[]
        }[]
        subjectHint?: string
        student?: string
      }
    ) => {
      const ai = await resolveAi()
      const { provider, apiKey, model: visionModel } = ai.vision
      if (!apiKey) throw new Error('还没配置 API Key，先去设置页填')

      const win = senderWindow(e)
      const total = payload.sheets.length
      const results: { sheetId: string; items: ExtractedQuestion[]; error?: string }[] =
        new Array(total)

      // 几张图并行认，别一张一张排队 —— 一张要等二三十秒，三张就一分多钟
      const CONCURRENCY = 3
      let cursor = 0
      let finished = 0

      const worker = async (): Promise<void> => {
        for (;;) {
          const i = cursor
          cursor += 1
          if (i >= total) return

          const sheet = payload.sheets[i]
          try {
            const raw = Buffer.from(
              sheet.dataUrl.slice(sheet.dataUrl.indexOf(',') + 1),
              'base64'
            )
            const { jpeg, width, height } = compressImage(raw)

            const items = await recognizeImage({
              provider,
              apiKey,
              model: visionModel,
              imageBuffer: jpeg,
              subjectHint: payload.subjectHint,
              columns: sheet.columns ?? 1,
              frames: sheet.frames
            })

            results[i] = { sheetId: sheet.id, items }
          } catch (err) {
            results[i] = { sheetId: sheet.id, items: [], error: (err as Error).message }
          }

          finished += 1
          win?.webContents.send('recognize:progress', {
            done: finished,
            total,
            step:
              finished < total
                ? `已经认完 ${finished} 张（共 ${total} 张），通常每张 10-30 秒`
                : '认完了，马上就好'
          })
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker())
      )

      return { results }
    }
  )

  /** 孩子说这道认错了，带着他的反馈重认一道 */
  ipcMain.handle(
    'recognize:retry',
    async (
      _e,
      payload: {
        dataUrl: string
        reasons: string[]
        previousStem?: string
        subjectHint?: string
      }
    ) => {
      const { vision } = await resolveAi()
      if (!vision.apiKey) throw new Error('还没配置 API Key')

      const raw = Buffer.from(payload.dataUrl.slice(payload.dataUrl.indexOf(',') + 1), 'base64')
      const { jpeg } = compressImage(raw)
      return await retryQuestion({
        provider: vision.provider,
        apiKey: vision.apiKey,
        model: vision.model,
        imageBuffer: jpeg,
        reasons: payload.reasons,
        previousStem: payload.previousStem,
        subjectHint: payload.subjectHint
      })
    }
  )

  /** 核对完了，真正写盘 */
  ipcMain.handle(
    'questions:commit',
    async (
      _e,
      payload: { items: CommitItem[]; student?: string; grade?: string }
    ) => {
      const s = getSettings()
      const student = payload.student ?? s.students[0]?.name ?? '哥哥'
      const grade = payload.grade ?? s.students.find((x) => x.name === student)?.grade ?? '初一上'
      return await commitItems(payload.items, { dataDir: s.dataDir, student, grade })
    }
  )

  /* ---------------- 收件箱（待核对的卷子） ---------------- */

  ipcMain.handle('sheetInbox:list', async (_e, studentName?: string) => {
    const s = getSettings()
    const sheets = await listInboxSheets(s.dataDir, studentName)
    // 顺手把缩略图带上，列表就不用一张张再请求
    return await Promise.all(
      sheets.map(async (sheet) => ({
        ...sheet,
        thumbUrl: await readInboxThumb(s.dataDir, sheet.id)
      }))
    )
  })

  ipcMain.handle(
    'sheetInbox:save',
    async (
      _e,
      dataUrls: string[],
      studentName?: string,
      opts?: { background?: boolean }
    ) => {
      const s = getSettings()
      const student = studentName ?? s.students[0]?.name ?? '哥哥'
      const sheet = await saveInboxSheet(s.dataDir, dataUrls, student)
      // 存完立刻丢进识别队列，孩子不用等着点「去核对」。
      // 但调用方自己就在前台认的时候要传 background: false ——
      // 不然同一张图认两遍，烧两份钱，结果还写两个地方。
      if (sheet && opts?.background !== false) {
        const { vision } = await resolveAi()
        if (vision.apiKey) {
          enqueueSheetRecognition(sheet.id, {
            dataDir: s.dataDir,
            provider: vision.provider,
            apiKey: vision.apiKey,
            visionModel: vision.model,
            onChange: notifyInboxChange
          })
        }
      }
      return sheet
    }
  )

  ipcMain.handle('sheetInbox:photos', async (_e, sheetId: string) => {
    const s = getSettings()
    return await readInboxPhotos(s.dataDir, sheetId)
  })

  /** 已经认好的结果（核对页直接用它，不再重认） */
  ipcMain.handle('sheetInbox:result', async (_e, sheetId: string) => {
    const s = getSettings()
    return await readInboxResult(s.dataDir, sheetId)
  })

  /** 认失败了，重新排一次队 */
  ipcMain.handle('sheetInbox:retry', async (_e, sheetId: string) => {
    const s = getSettings()
    const { vision } = await resolveAi()
    if (!vision.apiKey) throw new Error('还没配置 API Key，先去设置页填')
    enqueueSheetRecognition(sheetId, {
      dataDir: s.dataDir,
      provider: vision.provider,
      apiKey: vision.apiKey,
      visionModel: vision.model,
      onChange: notifyInboxChange
    })
    return { ok: true }
  })

  ipcMain.handle('sheetInbox:remove', async (_e, sheetId: string) => {
    const s = getSettings()
    await removeInboxSheet(s.dataDir, sheetId)
    return { ok: true }
  })

  /* ---------------- 收件箱 ---------------- */

  ipcMain.handle('inbox:status', () => ({ running: isInboxRunning() }))

  ipcMain.handle('inbox:start', async (e, studentName?: string) => {
    const s = getSettings()
    const student = studentName ?? s.students[0]?.name ?? '哥哥'
    const { vision } = await resolveAi()
    if (!vision.apiKey) throw new Error('还没配置 API Key，先去设置页填')
    await ensureStudentDirs(s.dataDir, student)

    const win = senderWindow(e)
    startInbox(
      s.dataDir,
      student,
      {
        provider: vision.provider,
        apiKey: vision.apiKey,
        visionModel: vision.model,
        onChange: notifyInboxChange
      },
      {
        onDone: (sheet) => win?.webContents.send('inbox:done', sheet),
        onError: (file, err) =>
          win?.webContents.send('inbox:error', { file, message: err.message })
      }
    )
    return { running: true, student }
  })

  ipcMain.handle('inbox:stop', () => {
    stopInbox()
    return { running: false }
  })

  /* ---------------- 题库 ---------------- */

  ipcMain.handle('questions:list', async (_e, studentName?: string) => {
    const s = getSettings()
    const student = studentName ?? s.students[0]?.name ?? '哥哥'
    return await listQuestions(s.dataDir, student)
  })

  ipcMain.handle('questions:get', async (_e, filePath: string) => {
    return await readQuestion(filePath)
  })

  ipcMain.handle(
    'questions:save',
    async (
      _e,
      payload: { filePath: string; frontmatter: Record<string, unknown>; body: Record<string, string>; expectedMtime: number }
    ) => {
      const current = await readQuestion(payload.filePath)
      if (!current) return { ok: false, code: 'not-found' as const }
      return await writeQuestion(
        payload.filePath,
        {
          frontmatter: { ...current.frontmatter, ...payload.frontmatter } as typeof current.frontmatter,
          body: { ...current.body, ...payload.body } as typeof current.body
        },
        payload.expectedMtime
      )
    }
  )

  ipcMain.handle('questions:reveal', (_e, filePath: string) => {
    shell.showItemInFolder(filePath)
  })

  // 题目里存的是相对 studentRoot 的图片路径，渲染层拼不出绝对路径，这里帮忙读成 data URL
  ipcMain.handle('questions:image', async (_e, rel: string, studentName?: string) => {
    const s = getSettings()
    const student = studentName ?? s.students[0]?.name ?? '哥哥'
    try {
      const { absoluteImage } = await import('./store/files')
      const buf = await fs.readFile(absoluteImage(s.dataDir, student, rel))
      return `data:image/jpeg;base64,${buf.toString('base64')}`
    } catch {
      return null
    }
  })

  /* ---------------- 孩子端：复盘与复习 ---------------- */

  // 元认知复盘：这道题当时是什么情况、具体卡在哪
  ipcMain.handle('questions:reflect', async (_e, input: ReflectInput) => {
    return await applyReflect(input)
  })

  // 今日复习：这次重做对没对，按间隔重复排下次
  ipcMain.handle('questions:review', async (_e, input: ReviewInput) => {
    return await applyReview(input)
  })

  // 手动标记 / 取消「已学会」，不用等五次复习
  ipcMain.handle('questions:setMastered', async (_e, input: MasteredInput) => {
    return await applyMastered(input)
  })

  /* ---------------- 本地 OCR 引擎 ---------------- */

  ipcMain.handle('localOcr:status', () => localOcrStatus())

  ipcMain.handle('localOcr:start', async (e) => {
    const win = senderWindow(e)
    const ok = await startLocalOcr((line) => win?.webContents.send('localOcr:log', line))
    return { ok, ...localOcrStatus() }
  })

  ipcMain.handle('localOcr:stop', () => {
    stopLocalOcr()
    return localOcrStatus()
  })

  /* ---------------- 知识卡片 ---------------- */

  ipcMain.handle('cards:list', async (_e, studentName?: string) => {
    const s = getSettings()
    const student = studentName ?? s.students[0]?.name ?? '哥哥'
    return await listCards(s.dataDir, student)
  })

  ipcMain.handle('cards:save', async (_e, input: Omit<CardInput, 'dataDir'>) => {
    const s = getSettings()
    return await saveCard({ ...input, dataDir: s.dataDir })
  })

  ipcMain.handle('cards:delete', async (_e, filePath: string) => {
    await deleteCard(filePath)
    return { ok: true }
  })

  /* ---------------- 学习改进计划（家长端） ---------------- */

  ipcMain.handle('plans:list', async (_e, studentName?: string) => {
    const s = getSettings()
    const student = studentName ?? s.students[0]?.name ?? '哥哥'
    return await listPlans(s.dataDir, student)
  })

  ipcMain.handle('plans:save', async (_e, input: Omit<PlanInput, 'dataDir'>) => {
    const s = getSettings()
    return await savePlan({ ...input, dataDir: s.dataDir })
  })

  ipcMain.handle('plans:delete', async (_e, filePath: string) => {
    await removePlan(filePath)
    return { ok: true }
  })

  /**
   * 打印 / 导出 PDF 之后，把这批题标成「已打印过」。
   * 单题写失败不影响其它题 —— 打印已经完成了，这只是个记录。
   */
  ipcMain.handle('questions:markPrinted', async (_e, filePaths: string[]) => {
    const today = todayStr()
    let updated = 0
    for (const fp of filePaths) {
      const current = await readQuestion(fp)
      if (!current) continue
      const next = await writeQuestion(
        fp,
        {
          frontmatter: {
            ...current.frontmatter,
            printed_at: today,
            print_count: current.frontmatter.print_count + 1,
            updated_at: new Date().toISOString()
          },
          body: current.body
        },
        current.mtimeMs
      )
      if (next.ok) updated++
    }
    return { ok: true as const, updated }
  })

  // 孩子勾了「这题我想搞懂」→ 现场生成解析并存进题目
  ipcMain.handle('questions:explain', async (_e, filePath: string) => {
    const s = getSettings()
    const ai = await resolveAi()
    if (!ai.text.apiKey && !ai.vision.apiKey) {
      return { ok: false as const, message: '还没配置 API Key，先让家长去设置页填' }
    }
    try {
      return await generateExplanation(filePath, { dataDir: s.dataDir, ...ai })
    } catch (err) {
      return { ok: false as const, message: (err as Error).message }
    }
  })

  /**
   * 批量生成解析：错题本里勾一批，一次全做完。
   * 每做完一道推一个进度事件，界面上能看到"3/8"在走。
   */
  ipcMain.handle('questions:explainBatch', async (e, filePaths: string[]) => {
    const s = getSettings()
    const ai = await resolveAi()
    if (!ai.text.apiKey && !ai.vision.apiKey) {
      return { ok: false as const, message: '还没配置 API Key，先让家长去设置页填' }
    }

    const total = filePaths.length
    const results: { filePath: string; ok: boolean; message?: string }[] = []

    for (let i = 0; i < total; i += 1) {
      e.sender.send('explain:progress', { done: i, total, filePath: filePaths[i] })
      try {
        const r = await generateExplanation(filePaths[i], { dataDir: s.dataDir, ...ai })
        results.push({
          filePath: filePaths[i],
          ok: r.ok,
          message: r.ok ? undefined : r.message
        })
      } catch (err) {
        results.push({ filePath: filePaths[i], ok: false, message: (err as Error).message })
      }
    }

    e.sender.send('explain:progress', { done: total, total, filePath: '' })
    return { ok: true as const, results }
  })

  // 标准答案区：先给思路和考点，答案攥着等孩子点「看答案」
  ipcMain.handle('questions:hint', async (_e, filePath: string) => {
    const s = getSettings()
    const ai = await resolveAi()
    if (!ai.text.apiKey && !ai.vision.apiKey) {
      return { ok: false as const, message: '还没配置 API Key，先让家长去设置页填' }
    }
    try {
      return await generateHint(filePath, { dataDir: s.dataDir, ...ai })
    } catch (err) {
      return { ok: false as const, message: (err as Error).message }
    }
  })

  /* ---------------- 打开数据目录 ---------------- */

  ipcMain.handle('app:openDataDir', async () => {
    const s = getSettings()
    await shell.openPath(s.dataDir)
  })

  /* ---------------- 调试 ---------------- */

  // 重启整个应用（改主进程代码后不用切终端）
  ipcMain.handle('app:restart', () => {
    app.relaunch()
    app.exit(0)
  })

  // 打开渲染层开发者工具
  ipcMain.handle('app:devtools', (e) => {
    e.sender.openDevTools({ mode: 'detach' })
  })

  // 调试信息：版本、路径、模式
  ipcMain.handle('app:debugInfo', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    userData: app.getPath('userData'),
    isDev: !!process.env.ELECTRON_RENDERER_URL,
    pid: process.pid
  }))
}
