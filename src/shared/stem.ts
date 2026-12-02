/**
 * 题干里混着选项（存储时把 A B C D 拼在最后一段），
 * 展示时得拆开：正文一段、选项一行一个。
 *
 * 这是数据格式的约定，跟主进程 store/schema.ts 的 splitOptions 是同一套规则。
 */

export interface SplitStem {
  stem: string
  options: string[]
}

export function splitOptions(text: string): SplitStem {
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

/**
 * 题干排版收拾。
 *
 * AI 抄题经常把 (1)(2)(3) 跟题干连成一整段。只在句号 / 分号后面补换行，
 * 这样不会碰到 f(x) 这类函数表达式。
 */
export function tidyStem(stem: string): string {
  return stem
    .replace(/([。；;！!？?])\s*[(（](\d{1,2})[)）]/g, '$1\n($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/* ============================================================
   题干层次：题号 / 主题干 / 小问
   ============================================================ */

export interface StemPart {
  /** 小问编号（'1'）；主题干没有 */
  no?: string
  text: string
}

export interface ParsedStem {
  /** 题号，如 '19'；没有就是空字符串 */
  number: string
  /** 主题干在前，小问按顺序在后 */
  parts: StemPart[]
}

/** 小问标记：(1) （1）—— 前一个字符必须是行首 / 空白 / 句末标点，避免把 f(1) 当成小问 */
const SUB_MARK = /(^|[\s\n。；;！!？?])[(（]\s*(\d{1,2})\s*[)）]/g

/**
 * 把题干拆成「题号 + 主题干 + 若干小问」。
 *
 * 只做展示分层 —— 不改原文件，也不改存储格式。
 */
export function parseStemParts(raw: string): ParsedStem {
  let text = tidyStem(raw)

  // 题号：开头的 19. / 19、 / 19．
  let number = ''
  const num = /^\s*(\d{1,3})\s*[.、．]\s*/.exec(text)
  if (num) {
    number = num[1]
    text = text.slice(num[0].length)
  }

  const marks: { no: string; start: number; end: number }[] = []
  SUB_MARK.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = SUB_MARK.exec(text))) {
    marks.push({
      no: m[2],
      start: m.index + m[1].length,
      end: m.index + m[0].length
    })
  }

  if (!marks.length) {
    return { number, parts: [{ text: text.trim() }] }
  }

  const parts: StemPart[] = []
  const intro = text.slice(0, marks[0].start).trim()
  if (intro) parts.push({ text: intro })
  marks.forEach((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].start : text.length
    parts.push({ no: mk.no, text: text.slice(mk.end, end).trim() })
  })
  return { number, parts }
}

/* ============================================================
   答案拆分与判定
   ============================================================ */

export interface AnswerPart {
  no: string
  text: string
}

/** 答案里的小问标记：(1)行 (2)公转 */
const ANSWER_MARK = /(^|[\s\n，,；;。、])[(（]\s*(\d{1,2})\s*[)）]\s*/g

/**
 * 把「(1)行 (2)公转 (3)西升东落」拆成结构化答案。
 * 没有小问标记时返回 null —— 调用方当整段处理。
 */
export function splitAnswerParts(raw: string): AnswerPart[] | null {
  const text = raw.replace(/\r\n/g, '\n').trim()
  if (!text) return null

  const marks: { no: string; start: number; end: number }[] = []
  ANSWER_MARK.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ANSWER_MARK.exec(text))) {
    marks.push({
      no: m[2],
      start: m.index + m[1].length,
      end: m.index + m[0].length
    })
  }
  if (!marks.length) return null

  const parts: AnswerPart[] = []
  marks.forEach((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].start : text.length
    parts.push({ no: mk.no, text: text.slice(mk.end, end).trim() })
  })
  return parts
}

/** 结构化答案写回文本：一空一行，读起来比空格分隔清楚 */
export function formatAnswerParts(parts: AnswerPart[]): string {
  return parts.map((p) => `(${p.no})${p.text.trim()}`).join('\n')
}

/** 比较用的规范化：全角转半角、去标点空格、忽略大小写 */
export function normalizeAnswer(s: string): string {
  return s
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[，。；：、！？“”‘’（）【】《》…—–]/g, '')
    .replace(/[\s"'.,;:!?()[\]{}<>/\\|·-]/g, '')
    .toLowerCase()
}

export type AnswerVerdict = 'correct' | 'wrong' | 'unknown'

/**
 * 判断一个空的答案对不对。
 *
 * 只做字面比对 —— 同义表述（「行星」vs「类地行星」）判不出来，
 * 这类交给 AI 的判定覆盖。
 */
export function judgeAnswerPart(myText: string, correctText: string): AnswerVerdict {
  const mine = normalizeAnswer(myText)
  const right = normalizeAnswer(correctText)
  if (!mine || !right) return 'unknown'
  if (mine === right) return 'correct'

  // 标准答案给了多种写法：「东升西落 / 西升东落」「行星（或 类地行星）」
  const alts = correctText
    .split(/[\/／|]|或/)
    .map(normalizeAnswer)
    .filter(Boolean)
  if (alts.length > 1 && alts.includes(mine)) return 'correct'

  /*
   * 包含关系：题干写着「同属于 ___ 星」，标准答案记「行」、孩子写「行星」，
   * 反过来也常见（答案「类地行星」，孩子写「行星」）。差两个字以内算同一个答案。
   * 再宽就会把「行」和「不行」判成一样。
   */
  const contained =
    (mine.includes(right) || right.includes(mine)) &&
    Math.abs(mine.length - right.length) <= 2
  if (contained) return 'correct'

  return 'wrong'
}

/** 逐空判定，返回 no → verdict。标准答案拆不开就整段比。 */
export function judgeAnswerParts(
  myParts: AnswerPart[] | null,
  correctText: string
): Record<string, AnswerVerdict> {
  const out: Record<string, AnswerVerdict> = {}
  if (!myParts) return out
  const correctParts = splitAnswerParts(correctText)
  for (const p of myParts) {
    const c = correctParts?.find((x) => x.no === p.no)
    out[p.no] = judgeAnswerPart(p.text, c?.text ?? (correctParts ? '' : correctText))
  }
  return out
}
