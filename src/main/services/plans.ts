/**
 * 学习改进计划 —— 家长端。
 *
 * 一条计划 = 一个针对孩子弱项的改进措施，带复查日期和进展记录。
 * 一计划一档，落在学生的 plans/ 目录下：
 *   <dataDir>/<student>/plans/<id>.md
 *
 * 跟 Obsidian 的任务文件刻意分开：那边管「我要做什么」，
 * 这边管「孩子这一块弱，接下来怎么练」。
 */
import { promises as fs } from 'fs'
import { join, dirname } from 'path'
import matter from 'gray-matter'
import { studentRoot } from '../store/files'
import { todayStr } from '../../shared/review/schedule'
import { PLAN_STATUSES, type ImprovementPlan, type PlanStatus } from '../../shared/types'

function plansDir(dataDir: string, student: string): string {
  return join(studentRoot(dataDir, student), 'plans')
}

export function newPlanId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `plan-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` +
    `-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}` +
    `-${Math.random().toString(36).slice(2, 6)}`
  )
}

function toStatus(v: unknown): PlanStatus {
  const s = String(v ?? '')
  return (PLAN_STATUSES as readonly string[]).includes(s) ? (s as PlanStatus) : '进行中'
}

export async function listPlans(
  dataDir: string,
  student: string
): Promise<ImprovementPlan[]> {
  const dir = plansDir(dataDir, student)
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const out: ImprovementPlan[] = []
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue
    const filePath = join(dir, e.name)
    try {
      const [raw, stat] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)])
      const { data, content } = matter(raw)
      out.push({
        id: String(data.id ?? e.name.replace(/\.md$/, '')),
        topic: String(data.topic ?? '未命名'),
        action: String(data.action ?? ''),
        subject: String(data.subject ?? ''),
        dueDate: String(data.due ?? ''),
        status: toStatus(data.status),
        log: content.trim(),
        createdAt: String(data.created_at ?? new Date(stat.mtimeMs).toISOString()),
        updatedAt: String(data.updated_at ?? new Date(stat.mtimeMs).toISOString()),
        filePath,
        mtimeMs: stat.mtimeMs
      })
    } catch {
      // 单个文件坏了不影响其它
    }
  }

  // 进行中的在前，同状态里新的在前
  const rank = (s: PlanStatus): number => (s === '进行中' ? 0 : s === '已完成' ? 1 : 2)
  out.sort((a, b) => {
    const d = rank(a.status) - rank(b.status)
    return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt)
  })
  return out
}

export interface PlanInput {
  dataDir: string
  student: string
  /** 有 id 就是改，没有就新建 */
  id?: string
  topic: string
  action?: string
  subject?: string
  dueDate?: string
  status?: PlanStatus
  /** 追加一条进展，不覆盖已有的 */
  appendLog?: string
}

export async function savePlan(input: PlanInput): Promise<ImprovementPlan | null> {
  const dir = plansDir(input.dataDir, input.student)
  await fs.mkdir(dir, { recursive: true })

  const id = input.id ?? newPlanId()
  const filePath = join(dir, `${id}.md`)
  const now = new Date().toISOString()

  // 改的时候保留创建时间和原来的进展
  let createdAt = now
  let log = ''
  if (input.id) {
    try {
      const parsed = matter(await fs.readFile(filePath, 'utf8'))
      createdAt = String(parsed.data.created_at ?? now)
      log = parsed.content.trim()
    } catch {
      // 文件没了就当新建
    }
  }

  const entry = input.appendLog?.trim()
  if (entry) {
    const line = `- ${todayStr()} ${entry}`
    log = log ? `${line}\n${log}` : line
  }

  const text = matter.stringify(log ? `\n${log}\n` : '\n', {
    id,
    topic: input.topic,
    action: input.action ?? '',
    subject: input.subject ?? '',
    due: input.dueDate ?? '',
    status: input.status ?? '进行中',
    created_at: createdAt,
    updated_at: now
  })

  await fs.mkdir(dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`
  await fs.writeFile(tmp, text, 'utf8')
  await fs.rename(tmp, filePath)

  const stat = await fs.stat(filePath)
  return {
    id,
    topic: input.topic,
    action: input.action ?? '',
    subject: input.subject ?? '',
    dueDate: input.dueDate ?? '',
    status: input.status ?? '进行中',
    log,
    createdAt,
    updatedAt: now,
    filePath,
    mtimeMs: stat.mtimeMs
  }
}

export async function removePlan(filePath: string): Promise<void> {
  await fs.unlink(filePath).catch(() => {})
}
