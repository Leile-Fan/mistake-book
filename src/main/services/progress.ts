/**
 * 孩子端的两个「往前走一步」动作：
 *
 *   reflect —— 元认知复盘：他当时是哪种卡法，具体卡在哪
 *   review  —— 复习：这次重做，做对了没有
 *
 * 两个动作都只改一题的 frontmatter + 复习记录，不碰题干和答案。
 * 排程规则在 shared/review/schedule.ts，这里只负责落盘。
 */
import { promises as fs } from 'fs'
import { absoluteImage, readQuestion, writeQuestion } from '../store/files'
import { explainQuestion, hintQuestion } from './explain'
import { listCards, saveCard } from './cards'
import type { Hint, Provider } from '../../shared/types'
import {
  addDays,
  planAfterReflect,
  planReview,
  todayStr,
  type ReviewStatus
} from '../../shared/review/schedule'

export type ProgressResult =
  | { ok: true; nextReview: string; status: ReviewStatus }
  | { ok: false; code: 'not-found' | 'conflict' | 'error'; message?: string }

/** 复习记录一行一行的追在正文里，孩子下次翻到能看到自己怎么一路走过来的 */
function appendLog(existing: string, line: string): string {
  const body = existing.trim()
  return body ? `${line}\n${body}` : line
}

export interface ReflectInput {
  filePath: string
  /** 当时是什么情况：完全不会 / 中途卡住 / 算错了 / 时间不够 / 看错题 */
  situation: string
  /** 具体卡在哪一句话，可以空 */
  blockingStep?: string
  /** 孩子勾了「这题我想搞懂」 */
  deepReview?: boolean
}

/**
 * 元认知复盘完一道题。
 * 状态从「待复核」转「已复核」，明天进第一次复习。
 */
export async function applyReflect(input: ReflectInput): Promise<ProgressResult> {
  const current = await readQuestion(input.filePath)
  if (!current) return { ok: false, code: 'not-found' }

  const today = todayStr()
  const plan = planAfterReflect({ today })
  const detail = [input.situation, input.blockingStep].filter(Boolean).join(' · ')
  const deep = input.deepReview ? '（想搞懂）' : ''

  const next = await writeQuestion(
    input.filePath,
    {
      frontmatter: {
        ...current.frontmatter,
        situation: input.situation,
        blocking_step: input.blockingStep ?? current.frontmatter.blocking_step,
        deep_reviewed: input.deepReview ?? current.frontmatter.deep_reviewed,
        status: plan.status,
        next_review: plan.nextReview,
        updated_at: new Date().toISOString()
      },
      body: {
        ...current.body,
        reviewLog: appendLog(current.body.reviewLog, `- ${today} 复盘：${detail}${deep}`)
      }
    },
    current.mtimeMs
  )

  if (!next.ok) {
    return { ok: false, code: next.code === 'conflict' ? 'conflict' : 'error', message: next.message }
  }
  return { ok: true, nextReview: plan.nextReview, status: plan.status }
}

/* ------------------------------------------------------------------
   现场生成解析 —— 孩子勾了「这题我想搞懂」
   ------------------------------------------------------------------ */

/** 一个任务用哪个服务商的哪个模型 + 它自己的 key */
export interface AiTask {
  provider: Provider
  apiKey: string
  model: string
}

export interface ExplainDeps {
  dataDir: string
  /** 解析（讲解）：无图时走这个 */
  text: AiTask
  /** 识别/看图：题目带配图时改走这个 —— 纯文本模型看不了图 */
  vision: AiTask
}

/**
 * 把题目自己的配图读成 data URL。
 *
 * 几何题、示意图，孩子是靠粘贴图片补进来的，题干里只有一句话。
 * 不把图一起发给模型，它只能瞎猜图形，解出来也是错的。
 * 读不出来的单张直接跳过 —— 少一张图也比整题讲不了强。
 */
async function loadFigureUrls(
  dataDir: string,
  student: string,
  figures: string[]
): Promise<string[]> {
  if (!figures.length) return []
  const urls = await Promise.all(
    figures.map(async (rel) => {
      try {
        const buf = await fs.readFile(absoluteImage(dataDir, student, rel))
        return `data:image/jpeg;base64,${buf.toString('base64')}`
      } catch {
        return null
      }
    })
  )
  return urls.filter((u): u is string => !!u)
}

/**
 * 让 AI 把这道题的解析写出来，存进题目的正文。
 *
 * 存下来的意义不只是这一次看 —— 详解版打印读的就是这几个字段，
 * 没有它们「做错题集」只能打空白页。
 */
export async function generateExplanation(
  filePath: string,
  deps: ExplainDeps
): Promise<
  | {
      ok: true
      steps: { text: string; why: string }[]
      insight: string
      fork: string
      /** AI 给出的完整答案（题库里已有答案时是原答案） */
      answer: string
      /** 顺手存下的知识卡片（没有可提炼的点时为空） */
      cardTitle?: string
      /** 卡片没建成的原因，不影响解析 */
      cardNote?: string
    }
  | { ok: false; message: string }
> {
  const current = await readQuestion(filePath)
  if (!current) return { ok: false, message: '这道题读不出来了' }

  const fm = current.frontmatter
  // 有配图就得连图一起发，并且换视觉模型 —— 纯文本模型收到图会直接报错
  const figures = await loadFigureUrls(deps.dataDir, fm.student, fm.figures ?? [])
  const target = figures.length ? deps.vision : deps.text
  const analysis = await explainQuestion({
    provider: target.provider,
    apiKey: target.apiKey,
    model: target.model,
    grade: fm.grade,
    subject: fm.subject,
    stem: current.body.stem,
    myAnswer: current.body.myAnswer,
    correctAnswer: current.body.correctAnswer,
    situation: fm.situation,
    rootCause: fm.blocking_step,
    imageDataUrls: figures
  })

  // 写回正文用的文本格式要和 print/types.ts 的解析器对得上：
  //   步骤 `1. 做什么` + 缩进的 `▸ 为什么`
  //   路径 `我的思路：a → b`
  //   延伸 `- xxx`
  const stepsText = analysis.steps
    .map((s, i) => `${i + 1}. ${s.text}\n▸ ${s.why}`)
    .join('\n')
  const pathText = [
    `我的思路：${analysis.path_compare.my_path.join(' → ')}`,
    `正确思路：${analysis.path_compare.right_path.join(' → ')}`,
    `分叉点：${analysis.path_compare.fork}`
  ].join('\n')
  const extendText = analysis.extend.map((x) => `- ${x}`).join('\n')

  // 答案是 AI 现算的？在复习记录里留一句 —— 家长翻到能知道这个数要核对
  const answerFilledByAi = !current.body.correctAnswer.trim() && !!analysis.answer.trim()

  const next = await writeQuestion(
    filePath,
    {
      frontmatter: {
        ...fm,
        breakthrough: analysis.breakthrough || fm.breakthrough,
        deep_reviewed: true,
        updated_at: new Date().toISOString()
      },
      body: {
        ...current.body,
        steps: stepsText,
        insight: analysis.insight,
        pathCompare: pathText,
        extend: extendText,
        // 标准答案空着才补 —— 家长手填的、识别时认出来的，都比 AI 现算的可信
        correctAnswer: current.body.correctAnswer.trim()
          ? current.body.correctAnswer
          : analysis.answer.trim() || '',
        reviewLog: answerFilledByAi
          ? appendLog(current.body.reviewLog, `- ${todayStr()} AI 讲解时补上了标准答案（AI 算的，核对一下）`)
          : current.body.reviewLog
      }
    },
    current.mtimeMs
  )

  if (!next.ok) {
    return { ok: false, message: next.code === 'conflict' ? '这题被别处改过了' : (next.message ?? '存不进去') }
  }

  /* 顺手把这道题最值得记住的那一点存成知识卡片。
     卡片失败不该影响解析 —— 解析已经写进题目了，这里是加分项。 */
  let cardTitle: string | undefined
  let cardNote: string | undefined
  const card = analysis.card
  if (card?.title?.trim()) {
    try {
      const existing = await listCards(deps.dataDir, fm.student)
      const dup = existing.some((c) => c.title.trim() === card.title.trim())
      if (dup) {
        cardNote = '这个知识点已经有卡片了'
        cardTitle = card.title.trim()
      } else {
        await saveCard({
          dataDir: deps.dataDir,
          student: fm.student,
          type: '二级结论',
          subject: fm.subject,
          title: card.title.trim(),
          body: card.body?.trim() ?? '',
          formula: card.formula?.trim() ?? '',
          source: fm.source || '复盘时提炼'
        })
        cardTitle = card.title.trim()
      }
    } catch (err) {
      cardNote = `卡片没建成：${(err as Error).message}`
    }
  }

  return {
    ok: true,
    steps: analysis.steps,
    insight: analysis.insight,
    fork: analysis.path_compare.fork,
    answer: current.body.correctAnswer.trim() || analysis.answer.trim() || '',
    cardTitle,
    cardNote
  }
}

/* ------------------------------------------------------------------
   引导解析 —— 标准答案区的「先看思路」
   ------------------------------------------------------------------ */

export type HintResult =
  | { ok: true; hint: Hint; mtimeMs?: number }
  | { ok: false; message: string }

/**
 * 生成「思路 + 考点 + 逐空判定」，答案顺手补进题库但不摆到明面上。
 *
 * 写回规则：
 *   insight 空着 → 存解题思路
 *   extend 空着  → 存考核知识点
 *   correctAnswer 空着 → 存完整答案（孩子点「看答案」才有东西可看）
 * 已经有内容的字段一律不动 —— 家长手填的解析比 AI 的更可信。
 */
export async function generateHint(filePath: string, deps: ExplainDeps): Promise<HintResult> {
  const current = await readQuestion(filePath)
  if (!current) return { ok: false, message: '这道题读不出来了' }

  const fm = current.frontmatter
  const figures = await loadFigureUrls(deps.dataDir, fm.student, fm.figures ?? [])
  const target = figures.length ? deps.vision : deps.text
  const hint = await hintQuestion({
    provider: target.provider,
    apiKey: target.apiKey,
    model: target.model,
    grade: fm.grade,
    subject: fm.subject,
    stem: current.body.stem,
    myAnswer: current.body.myAnswer,
    correctAnswer: current.body.correctAnswer,
    imageDataUrls: figures
  })

  const approachText = hint.approach
    .map((s, i) => `${i + 1}. ${s.text}${s.why ? `（为什么：${s.why}）` : ''}`)
    .join('\n')
  const knowledgeText = hint.knowledge.map((k) => `- ${k.name}：${k.note}`).join('\n')

  const body = { ...current.body }
  const patch: Record<string, string> = {}
  if (!body.insight.trim() && approachText) patch.insight = approachText
  if (!body.extend.trim() && knowledgeText) patch.extend = knowledgeText
  if (!body.correctAnswer.trim() && hint.full_answer.trim()) patch.correctAnswer = hint.full_answer

  if (Object.keys(patch).length) {
    const next = await writeQuestion(
      filePath,
      {
        frontmatter: { ...fm, updated_at: new Date().toISOString() },
        body: { ...body, ...patch }
      },
      current.mtimeMs
    )
    // 写盘失败不影响这次展示：内容已经在返回值里，下次进来再补存
    return { ok: true, hint, mtimeMs: next.ok ? next.mtimeMs : undefined }
  }

  return { ok: true, hint, mtimeMs: current.mtimeMs }
}

/* ------------------------------------------------------------------
   手动标记「已学会」—— 家长或孩子自己判断，不用等五次复习
   ------------------------------------------------------------------ */

export interface MasteredInput {
  filePath: string
  mastered: boolean
}

export async function applyMastered(input: MasteredInput): Promise<ProgressResult> {
  const current = await readQuestion(input.filePath)
  if (!current) return { ok: false, code: 'not-found' }

  const fm = current.frontmatter
  const today = todayStr()
  const status: ReviewStatus = input.mastered ? '已掌握' : '已复核'
  // 标已学会就不再排复习；取消标记就回到「明天再考一次」
  const nextReview = input.mastered ? '' : addDays(today, 1)

  const next = await writeQuestion(
    input.filePath,
    {
      frontmatter: {
        ...fm,
        status,
        next_review: nextReview,
        updated_at: new Date().toISOString()
      },
      body: {
        ...current.body,
        reviewLog: appendLog(
          current.body.reviewLog,
          `- ${today} ${input.mastered ? '手动标为已学会' : '取消已学会，回到复习'}`
        )
      }
    },
    current.mtimeMs
  )

  if (!next.ok) {
    return { ok: false, code: next.code === 'conflict' ? 'conflict' : 'error', message: next.message }
  }
  return { ok: true, nextReview, status }
}

export interface ReviewInput {
  filePath: string
  /** 这次重做做对了没有 */
  correct: boolean
  /**
   * 孩子自己挑的下次日期（YYYY-MM-DD）。
   * 不传就按系统阶梯 —— 他不想改的时候不该多点一下。
   */
  nextReview?: string
}

/** 记录一次复习的结果，按间隔重复排下次 */
export async function applyReview(input: ReviewInput): Promise<ProgressResult> {
  const current = await readQuestion(input.filePath)
  if (!current) return { ok: false, code: 'not-found' }

  const fm = current.frontmatter
  const plan = planReview({ correct: input.correct, reviewCount: fm.review_count })

  /*
   * 排哪天听孩子的，状态还是按对错走。
   *   · 做错的题被他挑个「一周后」，不该顺势变成「已复核」
   *   · 连对到该掌握的题，他既然还想再看，就先别盖章「已掌握」
   *     （盖了会从复习队列里消失，他排的日子就白选了）
   */
  const selfScheduled = !!input.nextReview
  const nextReview = input.nextReview || plan.nextReview
  const status = selfScheduled
    ? input.correct
      ? '已复核'
      : '需再练'
    : plan.status

  const today = todayStr()
  const mark = input.correct ? '✓ 做对了' : '✗ 又错了'
  const extra = selfScheduled ? ' · 自己排的' : ''
  const line = `- ${today} 复习 ${mark} · 第 ${plan.reviewCount} 次 · 下次 ${nextReview}${extra}`

  const next = await writeQuestion(
    input.filePath,
    {
      frontmatter: {
        ...fm,
        status,
        next_review: nextReview,
        review_count: plan.reviewCount,
        updated_at: new Date().toISOString()
      },
      body: { ...current.body, reviewLog: appendLog(current.body.reviewLog, line) }
    },
    current.mtimeMs
  )

  if (!next.ok) {
    return { ok: false, code: next.code === 'conflict' ? 'conflict' : 'error', message: next.message }
  }
  return { ok: true, nextReview, status }
}
