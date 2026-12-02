import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { AppSettings, ExtractedQuestion, Hint, Provider } from '../shared/types'

type Unsubscribe = () => void

function on<T>(channel: string, cb: (payload: T) => void): Unsubscribe {
  const listener = (_e: unknown, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke('app:settings:get'),
    set: (patch: Partial<AppSettings>): Promise<AppSettings> =>
      ipcRenderer.invoke('app:settings:set', patch),
    openDataDir: (): Promise<void> => ipcRenderer.invoke('app:openDataDir')
  },

  /** 本机已装字体家族（设置页手写字体下拉用） */
  fonts: {
    list: (): Promise<string[]> => ipcRenderer.invoke('app:fonts')
  },

  secrets: {
    status: (): Promise<Record<string, { set: boolean; tail: string }>> =>
      ipcRenderer.invoke('app:secrets:status'),
    set: (name: string, key: string) => ipcRenderer.invoke('app:secrets:set', name, key),
    clear: (name: string) => ipcRenderer.invoke('app:secrets:clear', name)
  },

  sheetInbox: {
    /** 待核对的卷子，按时间倒序，带好缩略图 */
    list: (student?: string): Promise<
      {
        id: string
        createdAt: number
        /** 这批是谁拍的 */
        student: string
        title: string
        count: number
        photos: string[]
        thumb: string
        thumbUrl: string | null
        status: 'pending' | 'recognizing' | 'recognized' | 'failed'
        questionCount?: number
        error?: string
        startedAt?: number
      }[]
    > => ipcRenderer.invoke('sheetInbox:list', student),
    /** 把一批照片存进收件箱，返回这一批 */
    save: (dataUrls: string[], student?: string, opts?: { background?: boolean }) =>
      ipcRenderer.invoke('sheetInbox:save', dataUrls, student, opts),
    /** 读回原图（data URL），交给识别 */
    photos: (sheetId: string): Promise<string[]> =>
      ipcRenderer.invoke('sheetInbox:photos', sheetId),
    remove: (sheetId: string) => ipcRenderer.invoke('sheetInbox:remove', sheetId),
    /** 后台认好的结果；null 表示还没认 */
    result: (sheetId: string) =>
      ipcRenderer.invoke('sheetInbox:result', sheetId) as Promise<
        { photoIndex: number; items: unknown[] }[] | null
      >,
    /** 认失败了重排一次 */
    retry: (sheetId: string) => ipcRenderer.invoke('sheetInbox:retry', sheetId),
    /** 某一批状态变了（识别中 / 认好了 / 失败） */
    onChange: (cb: (sheetId: string) => void): Unsubscribe =>
      on('sheetInbox:changed', cb)
  },

  tutor: {
    /** 本地模型讲题：不依赖 EduTutor */
    solve: (payload: {
      imageDataUrl?: string
      text?: string
      grade?: string
      subject?: string
    }): Promise<{ text: string; model: string }> => ipcRenderer.invoke('tutor:solve', payload)
  },

  ai: {
    mapping: (provider?: Provider): Promise<{ vision: string; text: string; base: string }> =>
      ipcRenderer.invoke('app:ai:mapping', provider),
    models: (provider?: Provider): Promise<string[]> =>
      ipcRenderer.invoke('app:ai:models', provider),
    ping: (provider?: Provider): Promise<{ ok: boolean; model: string; ms: number }> =>
      ipcRenderer.invoke('app:ai:ping', provider)
  },

  inbox: {
    status: (): Promise<{ running: boolean }> => ipcRenderer.invoke('inbox:status'),
    start: (student?: string) => ipcRenderer.invoke('inbox:start', student),
    stop: () => ipcRenderer.invoke('inbox:stop'),
    onDone: (cb: (r: unknown) => void): Unsubscribe => on('inbox:done', cb),
    onError: (cb: (r: unknown) => void): Unsubscribe => on('inbox:error', cb)
  },

  recognize: {
    /** 批量识别，只认不入库。识别完孩子在核对页点头之后才写盘 */
    batch: (payload: {
      sheets: {
        id: string
        dataUrl: string
        columns?: number
        frames?: { x: number; y: number; w: number; h: number }[]
      }[]
      subjectHint?: string
      student?: string
    }): Promise<{
      results: { sheetId: string; items: ExtractedQuestion[]; error?: string }[]
    }> => ipcRenderer.invoke('recognize:batch', payload),
    /** 孩子说这道认错了，带着反馈重认一道 */
    retry: (payload: {
      dataUrl: string
      reasons: string[]
      previousStem?: string
      subjectHint?: string
    }): Promise<ExtractedQuestion | null> => ipcRenderer.invoke('recognize:retry', payload),
    onProgress: (cb: (p: { done: number; total: number; step: string }) => void): Unsubscribe =>
      on('recognize:progress', cb)
  },

  questions: {
    list: (student?: string) => ipcRenderer.invoke('questions:list', student),
    get: (filePath: string) => ipcRenderer.invoke('questions:get', filePath),
    save: (payload: unknown) => ipcRenderer.invoke('questions:save', payload),
    reveal: (filePath: string) => ipcRenderer.invoke('questions:reveal', filePath),
    /** 题目图（相对路径）→ data URL */
    image: (rel: string, student?: string) =>
      ipcRenderer.invoke('questions:image', rel, student),
    /** 核对完成后入库 */
    commit: (payload: { items: unknown[]; student?: string; grade?: string }) =>
      ipcRenderer.invoke('questions:commit', payload),
    /** 元认知复盘：写回孩子选的「当时什么情况」 */
    reflect: (payload: unknown) => ipcRenderer.invoke('questions:reflect', payload),
    /** 今日复习：记录这次做对没对，排下次复习 */
    review: (payload: unknown) => ipcRenderer.invoke('questions:review', payload),
    /** 手动标记 / 取消「已学会」 */
    setMastered: (payload: { filePath: string; mastered: boolean }) =>
      ipcRenderer.invoke('questions:setMastered', payload),
    /** 勾了「想搞懂」：让 AI 现场写解析并存进题目 */
    explain: (filePath: string) => ipcRenderer.invoke('questions:explain', filePath),
    /** 打印 / 导出 PDF 后，把这批题标成「已打印过」 */
    markPrinted: (filePaths: string[]): Promise<{ ok: boolean; updated: number }> =>
      ipcRenderer.invoke('questions:markPrinted', filePaths),
    /** 批量生成解析：勾一批，一次做完 */
    explainBatch: (filePaths: string[]): Promise<
      | { ok: true; results: { filePath: string; ok: boolean; message?: string }[] }
      | { ok: false; message: string }
    > => ipcRenderer.invoke('questions:explainBatch', filePaths),
    /** 批量生成进度 */
    onExplainProgress: (
      cb: (p: { done: number; total: number; filePath: string }) => void
    ): Unsubscribe => on('explain:progress', cb),
    /** 标准答案区：只给思路和考点，答案等孩子点「看答案」 */
    hint: (filePath: string): Promise<
      | { ok: true; hint: Hint; mtimeMs?: number }
      | { ok: false; message: string }
    > => ipcRenderer.invoke('questions:hint', filePath)
  },

  localOcr: {
    status: (): Promise<{ available: boolean; running: boolean; ready: boolean; error: string }> =>
      ipcRenderer.invoke('localOcr:status'),
    start: () => ipcRenderer.invoke('localOcr:start'),
    stop: () => ipcRenderer.invoke('localOcr:stop'),
    onLog: (cb: (line: string) => void): Unsubscribe => on('localOcr:log', cb)
  },

  cards: {
    list: (student?: string) => ipcRenderer.invoke('cards:list', student),
    save: (input: unknown) => ipcRenderer.invoke('cards:save', input),
    delete: (filePath: string) => ipcRenderer.invoke('cards:delete', filePath)
  },

  /** 学习改进计划（家长端） */
  plans: {
    list: (student?: string) => ipcRenderer.invoke('plans:list', student),
    save: (input: unknown) => ipcRenderer.invoke('plans:save', input),
    remove: (filePath: string) => ipcRenderer.invoke('plans:delete', filePath)
  },

  files: {
    /** Electron 32+ 移除了 File.path，必须走 webUtils */
    getPath: (file: File): string => webUtils.getPathForFile(file),
    /** 只弹选择框、返回路径；PDF 需要渲染层先转成图 */
    pick: (): Promise<string[]> => ipcRenderer.invoke('files:pick'),
    /** 读成 base64 交给渲染层 */
    readBase64: (filePath: string): Promise<string> =>
      ipcRenderer.invoke('files:readBase64', filePath)
  },

  debug: {
    restart: (): Promise<void> => ipcRenderer.invoke('app:restart'),
    devtools: (): Promise<void> => ipcRenderer.invoke('app:devtools'),
    info: (): Promise<{
      version: string
      electron: string
      node: string
      chrome: string
      userData: string
      isDev: boolean
      pid: number
    }> => ipcRenderer.invoke('app:debugInfo')
  },

  p0: {
    exportPdf: (density: string): Promise<string> => ipcRenderer.invoke('p0:export', density),
    /** 弹系统打印对话框。用户取消时 ok=false + reason='cancelled' */
    print: (density?: string): Promise<{ ok: boolean; reason?: string }> =>
      ipcRenderer.invoke('p0:print', density),
    /** 系统认到的打印机 —— 设置页拿它显示「当前打印机」 */
    printers: (): Promise<
      { name: string; displayName: string; isDefault: boolean }[]
    > => ipcRenderer.invoke('p0:printers'),
    reveal: (path: string): Promise<void> => ipcRenderer.invoke('p0:reveal', path)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api
