import type { QuestionRecord } from '../../../shared/types'
import { tidyStem } from '../../../shared/stem'

/** 打印页用的扁平结构（与存储解耦） */
export interface PrintQuestion {
  no: number
  subject: string
  chapter: string
  knowledge: string[]
  type: string
  difficulty: number
  status: string
  stem: string
  options?: string[]
  /** 题干配图（data URL）—— 打印页要先异步读好再塞进来 */
  figures: string[]
  answerSpaceMm: number
}

export interface PrintAnalysis {
  question: PrintQuestion
  myPath: string[]
  rightPath: string[]
  fork: string
  steps: { text: string; why: string }[]
  insight: string
  reflect: string
  extend: string[]
}

/** 答题区高度按题型给 */
export function answerSpaceFor(type: string): number {
  if (type.includes('选择')) return 0
  if (type.includes('填空')) return 20
  if (type.includes('证明')) return 70
  if (type.includes('应用')) return 60
  if (type.includes('计算') || type.includes('解答')) return 40
  return 40
}

/**
 * 步骤 / 路径 / 延伸的解析器已经挪到 shared —— 打印页、家长端详情、
 * 孩子端详情共用同一套，格式只要改那一处。
 */
import { parseSteps, parsePathCompare, parseExtend } from '../../../shared/qanalysis'

export { parseSteps, parsePathCompare, parseExtend }

/** QuestionRecord → 打印结构 */
export function toPrintQuestion(q: QuestionRecord, no: number): PrintQuestion {
  const fm = q.frontmatter
  // 识别时会把卷子上的题号一起抄进题干（「4. 25 + 50 = …」）。
  // 打印时我们自己编号，得先剥掉原题号，否则会出现「2. 3. 根据…」
  const raw = stripQuestionNo(q.body.stem)
  const lines = raw.split('\n')
  const optLine = lines.length > 2 ? lines[lines.length - 1] : ''
  const hasOptions = /^[A-D][.、．]/.test(optLine)
  return {
    no,
    subject: fm.subject,
    chapter: fm.chapter,
    knowledge: fm.knowledge,
    type: fm.question_type,
    difficulty: fm.difficulty,
    status: fm.status,
    stem: tidyStem(hasOptions ? lines.slice(0, -2).join('\n') : raw),
    options: hasOptions ? optLine.split('　　').filter(Boolean) : undefined,
    figures: [],
    answerSpaceMm: answerSpaceFor(fm.question_type)
  }
}

/** 题干开头的原卷题号：`4. ` / `3、` / `(2)` 这类，且后面不接数字（防误伤「40 元」） */
export function stripQuestionNo(stem: string): string {
  return stem.replace(/^\s*(?:\d{1,2}|[一二三四五六七八九十]{1,3})\s*[.、．)）]\s*/, '')
}

export function toPrintAnalysis(q: QuestionRecord, no: number): PrintAnalysis {
  const p = parsePathCompare(q.body.pathCompare)
  return {
    question: toPrintQuestion(q, no),
    myPath: p.myPath,
    rightPath: p.rightPath,
    fork: p.fork,
    steps: parseSteps(q.body.steps),
    insight: q.body.insight,
    reflect: [q.frontmatter.situation, q.frontmatter.root_cause].filter(Boolean).join(' · '),
    extend: parseExtend(q.body.extend)
  }
}
