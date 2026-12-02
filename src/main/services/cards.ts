/**
 * 知识卡片。
 *
 * 一张卡 = 一个能记住的小结论 / 定义 / 高级表达，不是一道题。
 * 一卡一档，跟题目一样落在学生的 cards/ 目录下：
 *   <dataDir>/<student>/cards/<id>.md
 *
 * 正文放解释，frontmatter 放标题、类型、公式、出处。
 */
import { promises as fs } from 'fs'
import { join, dirname } from 'path'
import matter from 'gray-matter'
import { studentRoot } from '../store/files'
import type { KnowledgeCard } from '../../shared/types'

export type { KnowledgeCard }

function cardsDir(dataDir: string, student: string): string {
  return join(studentRoot(dataDir, student), 'cards')
}

export function newCardId(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `card-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` +
    `-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}` +
    `-${Math.random().toString(36).slice(2, 6)}`
  )
}

export async function listCards(
  dataDir: string,
  student: string
): Promise<KnowledgeCard[]> {
  const dir = cardsDir(dataDir, student)
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const out: KnowledgeCard[] = []
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue
    const filePath = join(dir, e.name)
    try {
      const [raw, stat] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)])
      const { data, content } = matter(raw)
      out.push({
        id: String(data.id ?? e.name.replace(/\.md$/, '')),
        type: String(data.type ?? '二级结论'),
        subject: String(data.subject ?? '数学'),
        title: String(data.title ?? '未命名'),
        formula: String(data.formula ?? ''),
        source: String(data.source ?? ''),
        body: content.trim(),
        createdAt: String(data.created_at ?? new Date(stat.mtimeMs).toISOString()),
        filePath,
        mtimeMs: stat.mtimeMs
      })
    } catch {
      // 单个文件坏了不影响其它卡
    }
  }

  // 新的在前
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return out
}

export interface CardInput {
  dataDir: string
  student: string
  /** 有 id 就是改，没有就新建 */
  id?: string
  type: string
  subject: string
  title: string
  formula?: string
  source?: string
  body?: string
}

export async function saveCard(input: CardInput): Promise<KnowledgeCard | null> {
  const dir = cardsDir(input.dataDir, input.student)
  await fs.mkdir(dir, { recursive: true })

  const id = input.id ?? newCardId()
  const filePath = join(dir, `${id}.md`)
  const now = new Date().toISOString()

  // 改卡片时保留原来的创建时间
  let createdAt = now
  if (input.id) {
    try {
      const raw = await fs.readFile(filePath, 'utf8')
      createdAt = String(matter(raw).data.created_at ?? now)
    } catch {
      // 文件没了就当新建
    }
  }

  const text = matter.stringify(`\n${input.body ?? ''}\n`, {
    id,
    type: input.type,
    subject: input.subject,
    title: input.title,
    formula: input.formula ?? '',
    source: input.source ?? '',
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
    type: input.type,
    subject: input.subject,
    title: input.title,
    formula: input.formula ?? '',
    source: input.source ?? '',
    body: input.body ?? '',
    createdAt,
    filePath,
    mtimeMs: stat.mtimeMs
  }
}

export async function deleteCard(filePath: string): Promise<void> {
  await fs.unlink(filePath).catch(() => {})
}
