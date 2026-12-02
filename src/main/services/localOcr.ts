/**
 * 本地 OCR 服务（PaddleOCR）。
 *
 * 主进程 spawn 一个 Python 子进程，用 stdin/stdout 一行一个 JSON 通信。
 * 它的活是「把卷子看成文字和公式」，切题、归类这些语义判断仍然交给大模型。
 *
 * 起不来就返回 null，调用方退回纯云端识别 —— 不能让本地服务挂掉整个流程。
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { existsSync } from 'fs'
import { join } from 'path'
import { app } from 'electron'

export interface OcrBlock {
  type: 'text' | 'title' | 'formula' | 'table' | 'image'
  bbox: [number, number, number, number] | null
  text?: string
  latex?: string
  score?: number
}

export interface OcrResult {
  width: number
  height: number
  ms: number
  blocks: OcrBlock[]
}

interface Waiter {
  resolve: (v: OcrResult | null) => void
  timer: NodeJS.Timeout
}

let child: ChildProcessWithoutNullStreams | null = null
let ready = false
let starting: Promise<boolean> | null = null
let seq = 0
let stdoutBuf = ''
let lastError = ''
const waiters = new Map<string, Waiter>()

const ANALYZE_TIMEOUT = 180_000
/** 首次启动要下载模型，给足时间 */
const START_TIMEOUT = 15 * 60_000

function venvPython(): string {
  return join(app.getAppPath(), 'python', '.venv', 'bin', 'python')
}

function scriptPath(): string {
  return join(app.getAppPath(), 'python', 'ocr_service.py')
}

export function localOcrAvailable(): boolean {
  return existsSync(venvPython()) && existsSync(scriptPath())
}

export function localOcrStatus(): { available: boolean; running: boolean; ready: boolean; error: string } {
  return { available: localOcrAvailable(), running: !!child, ready, error: lastError }
}

/** 起服务（幂等）。返回是否可用 */
export function startLocalOcr(onLog?: (line: string) => void): Promise<boolean> {
  if (starting) return starting

  starting = new Promise<boolean>((resolve) => {
    if (!localOcrAvailable()) {
      lastError = '没找到 python/.venv，先按 README 装一次依赖'
      resolve(false)
      return
    }

    const py = venvPython()
    const script = scriptPath()
    onLog?.(`[ocr] 启动 ${py} ${script}`)

    try {
      child = spawn(py, [script], {
        cwd: app.getAppPath(),
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      }) as ChildProcessWithoutNullStreams
    } catch (err) {
      lastError = (err as Error).message
      resolve(false)
      return
    }

    let settled = false
    const done = (ok: boolean): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }

    const timer = setTimeout(() => {
      lastError = '启动超时（首次要下载模型，可能网络太慢）'
      onLog?.(`[ocr] ${lastError}`)
      stopLocalOcr()
      done(false)
    }, START_TIMEOUT)

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8')
      let idx: number
      while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
        const line = stdoutBuf.slice(0, idx).trim()
        stdoutBuf = stdoutBuf.slice(idx + 1)
        if (line) handleLine(line, onLog, done)
      }
    })

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').trim()
      if (text) {
        lastError = text.split('\n').slice(-1)[0]
        onLog?.(`[ocr] ${text}`)
      }
    })

    child.on('exit', (code) => {
      onLog?.(`[ocr] 进程退出 code=${code}`)
      child = null
      ready = false
      starting = null
      for (const [, w] of waiters) {
        clearTimeout(w.timer)
        w.resolve(null)
      }
      waiters.clear()
      done(false)
    })
  })

  return starting
}

function handleLine(line: string, onLog?: (s: string) => void, done?: (ok: boolean) => void): void {
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(line)
  } catch {
    onLog?.(`[ocr] 无法解析：${line.slice(0, 120)}`)
    return
  }

  if (msg.event === 'ready') {
    ready = true
    lastError = ''
    onLog?.('[ocr] 就绪')
    done?.(true)
    return
  }
  if (msg.event === 'error') {
    lastError = String(msg.message ?? '启动失败')
    onLog?.(`[ocr] 启动失败：${lastError.split('\n')[0]}`)
    done?.(false)
    return
  }

  const id = String(msg.id ?? '')
  const waiter = waiters.get(id)
  if (!waiter) return
  waiters.delete(id)
  clearTimeout(waiter.timer)

  if (msg.ok === false) {
    lastError = String(msg.message ?? '识别失败')
    onLog?.(`[ocr] ${lastError}`)
    waiter.resolve(null)
    return
  }

  waiter.resolve({
    width: Number(msg.width ?? 0),
    height: Number(msg.height ?? 0),
    ms: Number(msg.ms ?? 0),
    blocks: (msg.blocks as OcrBlock[]) ?? []
  })
}

/**
 * 识别一张图。
 *
 * **服务没启动就返回 null，绝不自动拉起** —— 实测这台 8G 的 Mac 上整页要 50 秒，
 * 比云端还慢，只能由用户在设置页明确开启。悄悄热起来会让第二次识别突然变慢，
 * 用户根本不知道发生了什么。
 */
export async function analyzeLocally(
  jpeg: Buffer,
  onLog?: (line: string) => void
): Promise<OcrResult | null> {
  if (!ready || !child) return null

  const id = String(++seq)
  return await new Promise<OcrResult | null>((resolve) => {
    const timer = setTimeout(() => {
      waiters.delete(id)
      lastError = '这张图识别超时'
      resolve(null)
    }, ANALYZE_TIMEOUT)

    waiters.set(id, { resolve, timer })
    try {
      child!.stdin.write(
        JSON.stringify({ id, image: jpeg.toString('base64') }) + '\n',
        'utf8'
      )
    } catch (err) {
      clearTimeout(timer)
      waiters.delete(id)
      lastError = (err as Error).message
      resolve(null)
    }
  })
}

export function stopLocalOcr(): void {
  if (child) {
    try {
      child.stdin.write(JSON.stringify({ cmd: 'exit' }) + '\n')
    } catch {
      // 管道已经断了就算了
    }
    setTimeout(() => child?.kill(), 1500)
    child = null
  }
  ready = false
  starting = null
}
