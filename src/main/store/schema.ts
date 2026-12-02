/**
 * 一题一档的序列化 / 反序列化。
 *
 * 格式约定：
 *   - frontmatter 存结构化字段（YAML）
 *   - 正文用固定 `## 小节名` 存长文本
 *
 * ⚠️ 小节名是数据契约，改名字等于改数据结构，解析器要同步。
 */
import matter from 'gray-matter'
import {
  QuestionFrontmatterSchema,
  SECTION_TITLES,
  SECTION_KEYS,
  type QuestionBody,
  type QuestionFrontmatter,
  type SectionKey
} from '../../shared/types'

export interface ParsedQuestion {
  frontmatter: QuestionFrontmatter
  body: QuestionBody
}

/** 从 markdown 文本解析出题目 */
export function parseQuestion(raw: string): ParsedQuestion {
  const { data, content } = matter(raw)
  const frontmatter = QuestionFrontmatterSchema.parse(data)

  const body = Object.fromEntries(SECTION_KEYS.map((k) => [k, ''])) as QuestionBody
  const titleToKey = Object.fromEntries(
    SECTION_KEYS.map((k) => [SECTION_TITLES[k], k])
  ) as Record<string, SectionKey>

  // 按 `## 标题` 切分；标题必须整行匹配
  const lines = content.split('\n')
  let current: SectionKey | null = null
  const buf: string[] = []

  const flush = () => {
    if (current) body[current] = buf.join('\n').trim()
    buf.length = 0
  }

  for (const line of lines) {
    const m = /^##\s+(.+?)\s*$/.exec(line)
    if (m && titleToKey[m[1]]) {
      flush()
      current = titleToKey[m[1]]
      continue
    }
    if (current) buf.push(line)
  }
  flush()

  return { frontmatter, body }
}

/** 序列化回 markdown 文本 */
export function serializeQuestion(q: ParsedQuestion): string {
  const data: Record<string, unknown> = { ...q.frontmatter }

  const bodyText = SECTION_KEYS.map((k) => `## ${SECTION_TITLES[k]}\n${q.body[k] || ''}`).join('\n\n')

  return matter.stringify(`\n${bodyText}\n`, data)
}

/** 生成题目 id：YYYYMMDD-HHmmss-4位随机，两台机器同时创建也不会撞 */
export function newQuestionId(now = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  const stamp =
    `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}` +
    `-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  const rand = Math.random().toString(36).slice(2, 6)
  return `${stamp}-${rand}`
}

/** 把选项拼进题干（打印时当作题干的一部分） */
export function stemWithOptions(stem: string, options: string[]): string {
  if (!options.length) return stem
  const optText = options
    .map((o, i) => {
      const label = String.fromCharCode(65 + i) // A B C D
      return /^[A-D][.、．]/.test(o) ? o : `${label}. ${o}`
    })
    .join('　　')
  return `${stem}\n\n${optText}`
}

/** 题干和选项合在一起后的展示文本（把选项那行单独取出来） */
export function splitOptions(text: string): { stem: string; options: string[] } {
  const parts = text.split('\n\n')
  const last = parts[parts.length - 1] ?? ''
  if (/^[A-D][.、．]/.test(last) && last.includes('　　')) {
    return {
      stem: parts.slice(0, -1).join('\n\n'),
      options: last.split('　　').filter(Boolean)
    }
  }
  return { stem: text, options: [] }
}
