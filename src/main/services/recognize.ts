/**
 * 第一步：视觉抽取。
 * 视觉模型只负责「把纸上的字和公式变成结构」，不负责解题。
 * 解题放在第二步，这样识别错了能定位到是哪一步的问题。
 */
import { chatJson, imageToDataUrl, type ContentPart } from './llm'
import { analyzeLocally, type OcrBlock, type OcrResult } from './localOcr'
import { tidyStem } from '../../shared/stem'
import {
  ExtractionBatchSchema,
  ExtractedQuestionSchema,
  type ExtractedQuestion,
  type Provider
} from '../../shared/types'

const PROMPT = `你在帮一位初中生的家长整理纸质错题。逐题读取这张试卷照片，输出 json。

硬性要求：
1. 一页有多道题就必须拆成多条记录，绝不能把多道题合成一条。
2. 题干必须**完整抄录**：题号（"12."、"5."）、每一个单词、标点都要抄全，不许省略、不许只抄半句。
   **小题各占一行**：(1)(2)(3) 这种小题不要和题干连成一段，每个小题单独换行；
   表格、图注也各占一行。
   如果题目是让学生翻译 / 填空 / 改写，stem 抄题目的要求（含中文提示），学生写的内容放 my_answer。
   不要替学生"改对"答案。
   一个字都认不出的题不要输出，宁可少报一道，也不要交一条只有题号的空壳。
3. 所有数学公式写成 LaTeX：行内用 $...$，独立公式用 $$...$$。方程组用 $\\begin{cases}...\\end{cases}$。
4. 看不清的地方写 [无法辨认]，不要编造。
5. subject 只能是：语文、数学、英语、科学、社会。
6. 只有科学题才填 branch（物理/化学/生物/地理）和 branch_confidence（0-1）；别的科目这两个字段直接省掉，不要输出。
7. knowledge 用 2-6 字的短标签，例如 "利润问题"、"一元一次方程"、"不等式组"。不要用"数学""计算""应用"这种太粗的词。
8. chapter 写成教材章节名，例如 "第5章 一元一次方程"。不确定就写 "待确认"。
9. difficulty 1-5，1 最简单。
10. confidence 是你对本次识别的把握，0-1。

## 版面

{{COLUMNS}}

## 输出之前，先做一次「扫题」

从上到下把这张卷子扫一遍，**只找题号**，不看内容。每道题记一条：
- no：题号原文，比如 "19."、"5、"、"（3）"
- col：这道题在第几栏。单栏填 0；双栏左 0 右 1；三栏从左到右 0、1、2。
- y：这道题的上边缘**在这一栏里**的高度比例（0 是顶，1 是底），保留两位小数

col 和 y 决定后面框画在哪，尽量准。一道题如果横跨两栏，col 填它题号所在的栏。

扫描要求：
- 大题标题（一、二、三）不算题，不要进 scan。
- 卷子上印着的每一个题号都要有，哪怕那道题你看不清内容——看不清的照样列出来。
- y 要尽量准：它决定后面框画在哪。按题号所在那一行的上沿估。

然后逐题抄录时，在每条里带一个 start_no（就是上面 scan 里对应的题号原文），方便对上。

输出 json 结构：
{
  "scan": [
    { "no": "19.", "col": 0, "y": 0.16 },
    { "no": "20.", "col": 0, "y": 0.30 }
  ],
  "questions": [
    {
      "start_no": "19.",
      "subject": "数学",
      "branch": "",
      "branch_confidence": 1,
      "chapter": "第5章 一元一次方程",
      "knowledge": ["利润问题", "列函数关系式"],
      "question_type": "应用题",
      "difficulty": 3,
      "stem": "题干文本，公式用 LaTeX",
      "options": ["A. ...", "B. ..."],
      "my_answer": "学生写的答案",
      "correct_answer": "标准答案（老师批改或题本上有则填，没有就留空）",
      "confidence": 0.9
    }
  ]
}

bbox 不用你填 —— 拿到 scan 之后按题号位置自动算。`

/**
 * 从半截/写坏的 JSON 里逐条抠题目。
 *
 * 模型输出一长就容易出事：末尾被截断、某个字符串里的反斜杠没转义好，
 * 整段 parse 就全废。但每个题目对象本身通常是完整的，用括号配对扫一遍，
 * 一条坏了只丢那条。
 */
function salvageQuestions(raw: string): { questions: unknown[] } | null {
  const start = raw.indexOf('"questions"')
  if (start < 0) return null
  const arrStart = raw.indexOf('[', start)
  if (arrStart < 0) return null

  const out: unknown[] = []
  let i = arrStart + 1

  while (i < raw.length) {
    while (i < raw.length && raw[i] !== '{') i += 1
    if (i >= raw.length) break

    const begin = i
    let depth = 0
    let inStr = false
    let esc = false
    let end = -1

    for (; i < raw.length; i += 1) {
      const ch = raw[i]
      if (esc) {
        esc = false
        continue
      }
      if (ch === '\\') {
        esc = true
        continue
      }
      if (ch === '"') {
        inStr = !inStr
        continue
      }
      if (inStr) continue
      if (ch === '{') depth += 1
      else if (ch === '}') {
        depth -= 1
        if (depth === 0) {
          end = i
          break
        }
      }
    }

    if (end < 0) break // 这个对象没闭合，后面的也写完不了
    try {
      out.push(JSON.parse(raw.slice(begin, end + 1)))
    } catch {
      /* 这条坏了，跳过 */
    }
    i = end + 1
  }

  return out.length ? { questions: out } : null
}

/* ------------------------------ 扫题结果 ------------------------------ */

interface ScanItem {
  no: string
  /** 第几栏，从 0 开始 */
  col: number
  y: number
}

/** 题号比对前先归一化：全角转半角、去掉所有标点和空格 */
function normNo(raw: string): string {
  return raw
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[（(]/g, '(')
    .replace(/[）)]/g, ')')
    .replace(/[^0-9A-Za-z()]/g, '')
    .toLowerCase()
}

function parseScan(data: unknown): ScanItem[] {
  const list = (data as { scan?: unknown })?.scan
  if (!Array.isArray(list)) return []
  const out: ScanItem[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as { no?: unknown; col?: unknown; y?: unknown }
    const no = typeof item.no === 'string' ? item.no.trim() : ''
    const y = typeof item.y === 'number' ? item.y : Number(item.y)
    const col = typeof item.col === 'number' ? item.col : Number(item.col)
    if (!no || !Number.isFinite(y)) continue
    out.push({
      no,
      col: Number.isFinite(col) ? Math.max(0, Math.min(2, Math.round(col))) : 0,
      y: Math.max(0, Math.min(1, y))
    })
  }
  return out
}

/** 告诉模型这张卷子怎么排版 —— 靠它自己数栏很容易错，让人在旁边说一句最省事 */
function columnHint(columns?: number): string {
  if (columns === 3) {
    return '这张卷子是**三栏**排版，从左到右三栏。左栏 col 填 0，中栏填 1，右栏填 2；每栏都从顶读到底。'
  }
  if (columns === 2) {
    return '这张卷子是**双栏**排版，左右两栏。先把左栏从顶读到底，再读右栏。左栏的题 col 填 0，右栏填 1。'
  }
  return '这张卷子是**单栏**排版，题目一道接一道从上往下排。scan 里所有题的 col 都填 0。'
}

/* ------------------------------ 分栏 ------------------------------ */

interface ScanLayout {
  /** 按阅读顺序排好的题号：逐栏、每栏从上到下 */
  ordered: ScanItem[]
  /** 归一化题号 → 这道题的下边界 y（同栏下一题的位置） */
  bottomOf: Map<string, number>
  /** 卷子分几栏 */
  columns: number
}

/**
 * 把扫题结果排成阅读顺序，并算出每道题的下边界。
 *
 * 分栏靠模型自己标的 col —— 试过用坐标 x 聚类，同一张卷子两次识别 x 能差 0.3，
 * 分了等于没分。让它直接说「这是第几栏」反而可靠。
 */
function layoutScan(scan: ScanItem[], columns: number): ScanLayout {
  if (!scan.length) return { ordered: [], bottomOf: new Map(), columns }

  const byCol = new Map<number, ScanItem[]>()
  for (const item of scan) {
    const key = Math.min(item.col, columns - 1)
    if (!byCol.has(key)) byCol.set(key, [])
    byCol.get(key)!.push(item)
  }

  const ordered: ScanItem[] = []
  const bottomOf = new Map<string, number>()

  for (const col of [...byCol.keys()].sort((a, b) => a - b)) {
    const sorted = [...byCol.get(col)!].sort((a, b) => a.y - b.y)
    for (let i = 0; i < sorted.length; i += 1) {
      ordered.push(sorted[i])
      if (i + 1 < sorted.length) {
        bottomOf.set(normNo(sorted[i].no), sorted[i + 1].y)
      }
    }
  }

  return { ordered, bottomOf, columns }
}

/**
 * 用扫题结果算这道题的框。
 *
 * 高度不再让模型猜 —— 这题的底边就是**同一栏里**下一题的上边。
 * 最后一道题没有下一题，就沿用模型给的 h，或者给个保守的默认值。
 */
function bboxFromScan(
  item: { start_no?: unknown; bbox?: unknown },
  layout: ScanLayout,
  index: number
): { x: number; y: number; w: number; h: number } | undefined {
  const fallback = (item.bbox ?? undefined) as
    | { x: number; y: number; w: number; h: number }
    | undefined
  if (!layout.ordered.length) return fallback

  const key = normNo(typeof item.start_no === 'string' ? item.start_no : '')
  let slot = key ? layout.ordered.findIndex((s) => normNo(s.no) === key) : -1
  // 题号对不上就按顺序兜底 —— 模型偶尔会把 start_no 写歪
  if (slot < 0) slot = Math.min(index, layout.ordered.length - 1)

  const anchor = layout.ordered[slot]
  const y = anchor.y
  const bottom = layout.bottomOf.get(normNo(anchor.no))
  const tail = fallback?.h && fallback.h > 0 ? fallback.h : 0.14
  const rawH = bottom != null ? bottom - y : Math.min(tail, 1 - y)

  /* 框只盖本栏 —— 三栏卷也按栏切，不横跨到别的栏去。
     col 要夹住：模型偶尔会给个超出栏数的值（比如两栏卷给 col=2），
     不夹的话框会飞到图片外面去。 */
  const cols = Math.max(1, layout.columns)
  const col = Math.min(Math.max(0, anchor.col), cols - 1)
  const gap = 0.02
  const colW = (1 - gap * (cols + 1)) / cols
  const x = gap + col * (colW + gap)

  return {
    x: cols === 1 ? 0.04 : x,
    y: Math.max(0, Math.min(0.98, y)),
    w: cols === 1 ? 0.92 : colW,
    h: Math.max(0.03, Math.min(rawH, 0.65))
  }
}

export interface RecognizeOptions {
  provider: Provider
  apiKey: string
  /** 视觉模型名，从设置页配置读 */
  model: string
  imageBuffer: Buffer
  mime?: string
  /** 提示科目，帮模型收敛 */
  subjectHint?: string
  /** 这套卷子分几栏：1 单栏、2 双栏、3 三栏。默认单栏 */
  columns?: number
  /** 孩子自己在图上框出来的区域，归一化坐标。有的话让模型重点看这几块 */
  frames?: { x: number; y: number; w: number; h: number }[]
  signal?: AbortSignal
}

/* ============================================================
   走本地 OCR：先把卷子变成带坐标的文字稿，再让大模型切题
   ============================================================ */

const OCR_PROMPT = `你在帮一位初中生的家长整理纸质错题。

下面是一份 OCR 结果，按卷面从上到下的顺序排好了。每行格式：
[编号] (类型) (x1,y1,x2,y2) 内容
坐标是整张图的 0-1 归一化值，(x1,y1) 是左上角，(x2,y2) 是右下角。

类型：
- text   普通文字（可能是题目开头、续行、小题、答案）
- title  大标题（卷子名、大题标题，如「一、正确填空」）
- formula 公式，内容已经是 LaTeX
- table  表格，内容是 HTML
- image  插图，没有文字

要求：
1. 按题号把连续的块归成一道题。题号通常是 "12." "5、" "（3）" 这种。
   块是自上而下排的，一道题一般由连续的几块组成；大题标题（一、二、三）单独归到它下面的第一题里，不要单独成题。
2. block_ids 填这道题由哪些块组成（按块的编号，升序）。不要漏掉续行，也不要把下一题的第一块算进来。
3. stem 是把这些块的内容按顺序拼起来的完整题干。formula 块的内容要用 $...$ 包住放进 stem。
   题号要保留。一个字都不要省，也不要改写。
4. options：选择题的选项拆成数组；不是选择题就留空数组。
5. my_answer：学生**手写**的答案。OCR 认手写很差，通常会把它们认成乱码或半截词；
   如果某块内容明显是手写答案（不成句、只有数字、字母乱序、有 [无法辨认]），把它放 my_answer，不要放进 stem。
   实在判断不出来就留空，不要编。
6. correct_answer：卷面上印的或老师批改写的标准答案，没有就留空。
7. subject 只能是：语文、数学、英语、科学、社会。
8. knowledge 用 2-6 字的短标签。chapter 写教材章节名，不确定写 "待确认"。
9. question_type 例如：填空题、选择题、计算题、应用题、解答题、分析探究题。
10. difficulty 1-5，confidence 0-1（你对这道题切分和抄录的把握）。

输出 json：
{
  "questions": [
    {
      "block_ids": [3, 4, 5],
      "subject": "数学",
      "chapter": "第5章 一元一次方程",
      "knowledge": ["利润问题"],
      "question_type": "应用题",
      "difficulty": 3,
      "stem": "12. 某商店进了一批商品……",
      "options": [],
      "my_answer": "25",
      "correct_answer": "",
      "confidence": 0.9
    }
  ]
}`

function norm(v: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(1, v / total)) : 0
}

function formatBlock(i: number, b: OcrBlock, local: OcrResult): string {
  const box = b.bbox
    ? `(${norm(b.bbox[0], local.width).toFixed(3)},${norm(b.bbox[1], local.height).toFixed(3)},${norm(b.bbox[2], local.width).toFixed(3)},${norm(b.bbox[3], local.height).toFixed(3)})`
    : '(?)'
  const body = (b.latex ?? b.text ?? '').replace(/\s+/g, ' ').trim()
  return `[${i}] (${b.type}) ${box} ${body}`
}

/** 用模型挑出来的块编号，算一个精确的外接矩形 */
function bboxFromBlocks(
  ids: number[],
  local: OcrResult
): { x: number; y: number; w: number; h: number } | undefined {
  const boxes = ids
    .map((i) => local.blocks[i]?.bbox)
    .filter((b): b is [number, number, number, number] => Array.isArray(b) && b.length === 4)
  if (!boxes.length) return undefined

  const x1 = Math.min(...boxes.map((b) => b[0]))
  const y1 = Math.min(...boxes.map((b) => b[1]))
  const x2 = Math.max(...boxes.map((b) => b[2]))
  const y2 = Math.max(...boxes.map((b) => b[3]))

  return {
    x: norm(x1, local.width),
    y: norm(y1, local.height),
    w: norm(x2 - x1, local.width),
    h: norm(y2 - y1, local.height)
  }
}

async function extractFromOcr(
  opts: RecognizeOptions,
  local: OcrResult
): Promise<ExtractedQuestion[] | null> {
  const text = local.blocks.map((b, i) => formatBlock(i, b, local)).join('\n')
  const hint = opts.subjectHint ? `这张卷子属于「${opts.subjectHint}」科目。\n\n` : ''

  const { data } = await chatJson({
    provider: opts.provider,
    apiKey: opts.apiKey,
    model: opts.model,
    content: `${hint}${OCR_PROMPT}\n\n=== OCR 结果 ===\n${text}`,
    maxTokens: 16000,
    temperature: 0.1,
    signal: opts.signal,
    fallbackParse: (raw) => salvageQuestions(raw)
  })

  const raw = (data as { questions?: Record<string, unknown>[] })?.questions ?? []
  const out: ExtractedQuestion[] = []

  for (const q of raw) {
    const ids = Array.isArray(q.block_ids)
      ? (q.block_ids as unknown[]).filter((n): n is number => Number.isInteger(n))
      : []
    // bbox 由代码按块的坐标算，比让模型自己填准得多
    const bbox = bboxFromBlocks(ids, local) ?? (q.bbox as ExtractedQuestion['bbox'])
    const parsed = ExtractedQuestionSchema.safeParse({ ...q, bbox })
    if (parsed.success) out.push(parsed.data)
  }

  return out.length ? out : null
}

export async function recognizeImage(opts: RecognizeOptions): Promise<ExtractedQuestion[]> {
  // 本地 OCR 服务在跑的话，先让它把卷子转成带坐标的文字稿
  const local = await analyzeLocally(opts.imageBuffer)
  if (local && local.blocks.length) {
    try {
      const fromOcr = await extractFromOcr(opts, local)
      if (fromOcr?.length) return fromOcr.map((q) => ({ ...q, stem: tidyStem(q.stem) }))
    } catch (err) {
      console.error('[recognize] 本地 OCR 分支失败，退回看图识别：', (err as Error).message)
    }
  }

  const prompt = PROMPT.replace('{{COLUMNS}}', columnHint(opts.columns))

  const content: ContentPart[] = [
    { type: 'text', text: prompt },
    {
      type: 'image_url',
      // 不要带 detail：OpenAI 有这字段，但 DashScope 的多模态消息校验不认，
      // 带上会整个 content 结构解析失败（400 MultiModalMessage）
      image_url: {
        url: imageToDataUrl(opts.imageBuffer, opts.mime ?? 'image/jpeg')
      }
    }
  ]

  if (opts.subjectHint) {
    content.unshift({ type: 'text', text: `这张卷子属于「${opts.subjectHint}」科目。` })
  }

  // 孩子自己框过区域：告诉他只看这几块，别把整页都扫一遍
  if (opts.frames?.length) {
    const list = opts.frames
      .map(
        (f, i) =>
          `区域 ${i + 1}：左上角 (${f.x.toFixed(2)}, ${f.y.toFixed(2)})，宽 ${f.w.toFixed(2)}，高 ${f.h.toFixed(2)}`
      )
      .join('\n')
    content.unshift({
      type: 'text',
      text:
        `孩子已经在图上框出了 ${opts.frames.length} 块区域（坐标是整张图的 0-1 归一化比例，` +
        `左上角为原点）：\n${list}\n\n` +
        `请只识别这些框里的题目，框外的内容一律忽略。`
    })
  }

  const { data } = await chatJson({
    provider: opts.provider,
    apiKey: opts.apiKey,
    model: opts.model,
    content,
    // 一张卷子五六道题，5000 token 足够。
    // 上限开太大模型会写得又长又慢，还容易在末尾自说自话
    // 一页十几道题时，题干+选项+答案加起来很长，5000 会写到一半被截断
    maxTokens: 16000,
    temperature: 0.1,
    signal: opts.signal,
    fallbackParse: (raw) => salvageQuestions(raw)
  })

  /* 用扫题结果把每题的位置定死。
     模型自己估的 y/h 经常整块偏移，一页里错两三道；题号的位置反而认得准。 */
  const columnCount = [1, 2, 3].includes(opts.columns ?? 1) ? (opts.columns ?? 1) : 1
  const scan = parseScan(data)
  const layout = layoutScan(scan, columnCount)
  const rawList = (data as { questions?: unknown[] })?.questions ?? []

  /* 按扫题结果的位置重排 —— 模型吐出题目的顺序跟卷面上谁上谁下经常对不上 */
  const slotOf = new Map(layout.ordered.map((s, i) => [normNo(s.no), i]))
  const decorated = rawList
    .map((raw, i) => {
      const key = normNo(
        typeof (raw as { start_no?: unknown })?.start_no === 'string'
          ? String((raw as { start_no?: unknown }).start_no)
          : ''
      )
      const slot = slotOf.get(key)
      return { raw, order: slot ?? layout.ordered.length + i }
    })
    .sort((a, b) => a.order - b.order)

  const questions: ExtractedQuestion[] = []
  decorated.forEach(({ raw }, i) => {
    if (!raw || typeof raw !== 'object') return
    const patched = {
      ...(raw as Record<string, unknown>),
      bbox: bboxFromScan(raw as Record<string, unknown>, layout, i)
    }
    const parsed = ExtractedQuestionSchema.safeParse(patched)
    if (parsed.success) questions.push(parsed.data)
  })

  if (!questions.length) throw new Error('模型输出格式不对，一道题都没解析出来')

  // 扫到 8 道只认出 6 道：记一笔，核对页会提示孩子「可能漏了」
  if (scan.length && scan.length !== questions.length) {
    console.warn(
      `[recognize] 扫题 ${scan.length} 道，认出 ${questions.length} 道，可能漏题或重复`
    )
  }

  return questions.map((q) => ({ ...q, stem: tidyStem(q.stem) }))
}

/* ============================================================
   重认单题：孩子指出错了，带着他的反馈再问一次
   ============================================================ */

const RETRY_PROMPT = `你在帮一位初中生的家长整理纸质错题。这张试卷照片之前已经识别过一遍，
但孩子指出其中一道题认错了。请重新认这一道题，输出 json。

孩子指出的问题：
{{REASONS}}

{{PREVIOUS}}

要求：
1. 只输出这一道题，不要输出整张卷子上的其他题。
2. 题干、选项、学生手写的答案原样提取，不要替学生改对。
3. 数学公式写成 LaTeX：行内 $...$，独立 $$...$$。
4. 看不清就写 [无法辨认]，不要编造。
5. bbox 是这道题在这张图里的位置，0-1 归一化坐标。
6. confidence 是这次的把握，0-1。拿不准就给低分。

输出 json 结构：
{
  "questions": [
    {
      "subject": "数学",
      "chapter": "待确认",
      "knowledge": [],
      "question_type": "应用题",
      "difficulty": 3,
      "stem": "题干文本",
      "options": [],
      "my_answer": "",
      "correct_answer": "",
      "bbox": { "x": 0.05, "y": 0.1, "w": 0.9, "h": 0.25 },
      "confidence": 0.9,
      "notes": ""
    }
  ]
}`

export async function retryQuestion(opts: {
  provider: Provider
  apiKey: string
  model: string
  imageBuffer: Buffer
  mime?: string
  /** 孩子勾的错因，直接拼进提示词 */
  reasons: string[]
  /** 上一版的题干，帮模型定位是哪一道 */
  previousStem?: string
  subjectHint?: string
}): Promise<ExtractedQuestion | null> {
  const reasonText = opts.reasons.length
    ? opts.reasons.map((r) => `- ${r}`).join('\n')
    : '- 孩子觉得这一题认错了，但没说具体哪里'
  const previousText = opts.previousStem
    ? `之前认出来的题干是：\n${opts.previousStem}\n`
    : ''

  const prompt = RETRY_PROMPT.replace('{{REASONS}}', reasonText).replace(
    '{{PREVIOUS}}',
    previousText
  )

  const content: ContentPart[] = [
    { type: 'text', text: prompt },
    {
      type: 'image_url',
      image_url: {
        url: imageToDataUrl(opts.imageBuffer, opts.mime ?? 'image/jpeg')
      }
    }
  ]

  if (opts.subjectHint) {
    content.unshift({ type: 'text', text: `这张卷子属于「${opts.subjectHint}」科目。` })
  }

  const { data } = await chatJson({
    provider: opts.provider,
    apiKey: opts.apiKey,
    model: opts.model,
    content,
    maxTokens: 3000,
    temperature: 0.1
  })

  const parsed = ExtractionBatchSchema.parse(data)
  return parsed.questions[0] ?? null
}
