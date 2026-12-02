/**
 * 一题一档的文件层：路径规则、原子写、mtime 冲突检测、目录扫描。
 *
 * 目录约定（按 人 → 科目 → 年-月 分，避免单目录文件过万）：
 *   <dataDir>/<student>/questions/<subject>/<YYYY-MM>/<id>.md
 *   <dataDir>/<student>/images/<subject>/<YYYY-MM>/<id>.jpg
 */
import { promises as fs } from 'fs'
import { join, dirname, basename, relative } from 'path'
import { parseQuestion, serializeQuestion, type ParsedQuestion } from './schema'
import type { QuestionRecord, QuestionFrontmatter } from '../../shared/types'

/** 月份目录：YYYY-MM */
function monthDir(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function studentRoot(dataDir: string, student: string): string {
  return join(dataDir, student)
}

export function questionPath(
  dataDir: string,
  student: string,
  subject: string,
  id: string,
  date = new Date()
): string {
  return join(studentRoot(dataDir, student), 'questions', subject, monthDir(date), `${id}.md`)
}

export function imagePath(
  dataDir: string,
  student: string,
  subject: string,
  id: string,
  ext = '.jpg',
  date = new Date()
): string {
  return join(studentRoot(dataDir, student), 'images', subject, monthDir(date), `${id}${ext}`)
}

export async function ensureStudentDirs(dataDir: string, student: string): Promise<void> {
  const root = studentRoot(dataDir, student)
  for (const sub of ['questions', 'images', 'cards', 'plans', 'batches', 'exports', 'backups', '收件箱']) {
    await fs.mkdir(join(root, sub), { recursive: true })
  }
}

/* ------------------------------------------------------------------
   读
   ------------------------------------------------------------------ */

export async function readQuestion(filePath: string): Promise<QuestionRecord | null> {
  try {
    const [raw, stat] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)])
    const parsed = parseQuestion(raw)
    return { ...parsed, filePath, mtimeMs: stat.mtimeMs }
  } catch {
    // iCloud 占位符、文件被删、编码异常 —— 一律当"读不到"，不抛
    return null
  }
}

/** 递归扫描某学生的全部题目 */
export async function listQuestions(
  dataDir: string,
  student: string
): Promise<QuestionRecord[]> {
  const root = join(studentRoot(dataDir, student), 'questions')
  const out: QuestionRecord[] = []

  async function walk(dir: string): Promise<void> {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) await walk(p)
      else if (e.isFile() && e.name.endsWith('.md')) {
        const q = await readQuestion(p)
        if (q) out.push(q)
      }
    }
  }

  await walk(root)
  // 新的在前
  out.sort((a, b) => b.frontmatter.created_at.localeCompare(a.frontmatter.created_at))
  return out
}

/* ------------------------------------------------------------------
   写
   ------------------------------------------------------------------ */

export interface WriteResult {
  ok: boolean
  code?: 'conflict' | 'error'
  currentMtime?: number
  message?: string
  mtimeMs?: number
}

/**
 * 原子写。
 * expectedMtime 给了就必须一致 —— 两台机器同步时，文件被别人改过就拒绝写。
 */
export async function writeQuestion(
  filePath: string,
  parsed: ParsedQuestion,
  expectedMtime?: number
): Promise<WriteResult> {
  try {
    if (expectedMtime !== undefined) {
      const stat = await fs.stat(filePath).catch(() => null)
      if (stat && Math.abs(stat.mtimeMs - expectedMtime) > 1) {
        return { ok: false, code: 'conflict', currentMtime: stat.mtimeMs }
      }
    }

    await fs.mkdir(dirname(filePath), { recursive: true })
    const text = serializeQuestion(parsed)
    const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`
    await fs.writeFile(tmp, text, 'utf8')
    await fs.rename(tmp, filePath)

    const stat = await fs.stat(filePath)
    return { ok: true, mtimeMs: stat.mtimeMs }
  } catch (err) {
    return { ok: false, code: 'error', message: (err as Error).message }
  }
}

export async function deleteQuestion(filePath: string): Promise<void> {
  await fs.unlink(filePath).catch(() => {})
}

/* ------------------------------------------------------------------
   图片
   ------------------------------------------------------------------ */

export async function saveImageFile(target: string, buffer: Buffer): Promise<string> {
  await fs.mkdir(dirname(target), { recursive: true })
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(tmp, buffer)
  await fs.rename(tmp, target)
  return target
}

/** 相对路径（存进 frontmatter.images 用，换机器也能对上） */
export function relativeImage(dataDir: string, student: string, abs: string): string {
  return relative(studentRoot(dataDir, student), abs).split('\\').join('/')
}

export function absoluteImage(dataDir: string, student: string, rel: string): string {
  return join(studentRoot(dataDir, student), rel)
}

/* ------------------------------------------------------------------
   冲突副本
   ------------------------------------------------------------------ */

/**
 * iCloud 冲突会生成 "xxx 2.md"。启动时扫出来交给用户处理。
 */
export async function findConflictCopies(
  dataDir: string,
  student: string
): Promise<string[]> {
  const root = join(studentRoot(dataDir, student), 'questions')
  const found: string[] = []

  async function walk(dir: string): Promise<void> {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isDirectory()) await walk(p)
      else if (e.isFile() && / \d+\.md$/.test(e.name)) found.push(p)
    }
  }

  await walk(root)
  return found
}

export { monthDir, basename }
