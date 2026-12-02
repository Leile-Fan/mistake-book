import { z } from 'zod'

/* ============================================================
   科目与枚举
   ============================================================ */

export const SUBJECTS = ['语文', '数学', '英语', '科学', '社会'] as const
export const BRANCHES = ['物理', '化学', '生物', '地理'] as const

export const STATUSES = ['待复核', '已复核', '需再练', '已掌握'] as const

/** 错因：由元认知自动推导，家长可改 */
export const ERROR_TYPES = [
  '知识空白',
  '知识遗忘',
  '方法选择困难',
  '思路断裂',
  '计算失误',
  '时间策略',
  '审题偏差'
] as const

/** 元认知第 1 步 */
export const SITUATIONS = ['完全不会', '中途卡住', '算错了', '时间不够', '看错题'] as const

/* ============================================================
   一题一档：frontmatter
   ============================================================ */

export const QuestionFrontmatterSchema = z.object({
  schema_version: z.number().default(1),

  // 身份
  id: z.string(),
  student: z.string().default('哥哥'),
  grade: z.string().default('初一上'),
  source: z.string().default(''), // 来源：哪张卷子 / 哪次作业

  // 分类
  subject: z.enum(SUBJECTS),
  branch: z.string().default(''), // 科学才填
  branch_confidence: z.number().min(0).max(1).default(1),
  chapter: z.string().default('待确认'),
  knowledge: z.array(z.string()).default([]),
  question_type: z.string().default('未知题型'),
  difficulty: z.number().min(1).max(5).default(3),

  // 状态
  status: z.enum(STATUSES).default('待复核'),
  error_type: z.enum(ERROR_TYPES).optional(),

  // 元认知（5 个字段）
  situation: z.string().default(''),
  blocking_step: z.string().default(''),
  root_cause: z.string().default(''),
  thinking_trap: z.string().default(''),
  breakthrough: z.string().default(''),
  deep_reviewed: z.boolean().default(false),
  /** 家长代录（三年级孩子） */
  by_parent: z.boolean().default(false),

  // 复习
  next_review: z.string().default(''),
  review_count: z.number().default(0),

  // 变式
  variant_of: z.string().default(''),
  ai_generated: z.boolean().default(false),

  // 资源
  images: z.array(z.string()).default([]),
  /** 题干配图（相对路径），示意图 / 几何图这类需要跟着题目走的图 */
  figures: z.array(z.string()).default([]),
  source_page: z.number().default(1),

  /** 最后一次打印 / 导出 PDF 的日期（YYYY-MM-DD），没打过为空 */
  printed_at: z.string().default(''),
  /** 累计打印次数 */
  print_count: z.number().default(0),

  created_at: z.string(),
  updated_at: z.string()
})

export type QuestionFrontmatter = z.infer<typeof QuestionFrontmatterSchema>

/* ============================================================
   正文小节
   ============================================================ */

export const SECTION_KEYS = [
  'stem',
  'myAnswer',
  'correctAnswer',
  'steps',
  'insight',
  'pathCompare',
  'extend',
  'reviewLog'
] as const

export type SectionKey = (typeof SECTION_KEYS)[number]

/** 正文小节的中文标题（写进 md，也是解析依据） */
export const SECTION_TITLES: Record<SectionKey, string> = {
  stem: '题干',
  myAnswer: '我的答案',
  correctAnswer: '标准答案',
  steps: '解题步骤',
  insight: '思路讲解',
  pathCompare: '错误路径 vs 正确路径',
  extend: '延伸',
  reviewLog: '复习记录'
}

export type QuestionBody = Record<SectionKey, string>

export interface QuestionRecord {
  frontmatter: QuestionFrontmatter
  body: QuestionBody
  /** 文件绝对路径 */
  filePath: string
  /** 文件 mtime（毫秒），用于冲突检测 */
  mtimeMs: number
}

/* ============================================================
   AI 输出契约
   ============================================================ */

/** 第一步：视觉抽取（deepseek-flash） */
export const ExtractedQuestionSchema = z.object({
  subject: z.enum(SUBJECTS).default('数学'),
  branch: z.string().default(''),
  branch_confidence: z.number().min(0).max(1).default(1),
  chapter: z.string().default('待确认'),
  knowledge: z.array(z.string()).default([]),
  question_type: z.string().default('未知题型'),
  difficulty: z.number().min(1).max(5).default(3),
  stem: z.string(),
  options: z.array(z.string()).default([]),
  my_answer: z.string().default(''),
  correct_answer: z.string().default(''),
  /** 题干在原图中的位置，归一化 0-1，用于裁图 */
  bbox: z
    .object({
      x: z.number(),
      y: z.number(),
      w: z.number(),
      h: z.number()
    })
    .optional(),
  confidence: z.number().min(0).max(1).default(0.8),
  notes: z.string().default('')
})

export const ExtractionBatchSchema = z.object({
  questions: z.array(ExtractedQuestionSchema)
})

export type ExtractedQuestion = z.infer<typeof ExtractedQuestionSchema>

/** 第二步：解析生成（deepseek-v4-pro） */
export const AnalysisSchema = z.object({
  /** 完整标准答案 —— 题库里没填的时候由 AI 补上 */
  answer: z.string().default(''),
  steps: z
    .array(
      z.object({
        text: z.string(),
        why: z.string()
      })
    )
    .default([]),
  insight: z.string().default(''),
  path_compare: z.object({
    my_path: z.array(z.string()).default([]),
    right_path: z.array(z.string()).default([]),
    fork: z.string().default('')
  }),
  extend: z.array(z.string()).default([]),
  /** 第 3 步「突破口选择题」的正确项 */
  breakthrough: z.string().default(''),
  /** 干扰项 */
  decoys: z.array(z.string()).default([]),
  /** 这道题里最值得记住的一个点，顺手存成知识卡片；没有就留空 */
  card: z
    .object({
      title: z.string().default(''),
      body: z.string().default(''),
      formula: z.string().default('')
    })
    .optional()
})

export type Analysis = z.infer<typeof AnalysisSchema>

/**
 * 标准答案区的「引导解析」—— 比 Analysis 轻一档：
 * 只讲思路和考点，不把答案摆在明面上。
 */
export const HintSchema = z.object({
  /** 解题思路：往哪个方向想 */
  approach: z
    .array(
      z.object({
        text: z.string(),
        why: z.string().default('')
      })
    )
    .default([]),
  /** 考核知识点分析 */
  knowledge: z
    .array(
      z.object({
        name: z.string(),
        note: z.string().default('')
      })
    )
    .default([]),
  /** 每个空的答案，点「看答案」之后才展示 */
  answers: z
    .array(
      z.object({
        no: z.string(),
        value: z.string()
      })
    )
    .default([]),
  /** 每个空当时写得对不对 */
  verdicts: z
    .array(
      z.object({
        no: z.string(),
        correct: z.boolean(),
        note: z.string().default('')
      })
    )
    .default([]),
  /** 完整标准答案，用来补全题库里没有的答案 */
  full_answer: z.string().default('')
})

export type Hint = z.infer<typeof HintSchema>

/* ============================================================
   知识卡片
   ============================================================ */

export const CARD_TYPES = ['二级结论', '课本定义', '高级表达'] as const
export type CardType = (typeof CARD_TYPES)[number]

export interface KnowledgeCard {
  id: string
  type: string
  subject: string
  title: string
  /** 可选的一行公式 / 例句 */
  formula: string
  /** 来自哪道题、哪本书 */
  source: string
  /** 正文解释 */
  body: string
  createdAt: string
  filePath: string
  mtimeMs: number
}

/* ============================================================
   学习改进计划（家长端）
   ============================================================ */

export const PLAN_STATUSES = ['进行中', '已完成', '已放弃'] as const
export type PlanStatus = (typeof PLAN_STATUSES)[number]

/**
 * 家长看完错因分析，跟孩子商量着定下的一条改进措施。
 *
 * 不是 Obsidian 里的任务 —— 那条线管的是「我要做什么」，
 * 这条管的是「孩子这一块弱，接下来怎么练」。
 * 正文是进展记录，一行一条，跟任务文件的进展日志一个意思。
 */
export interface ImprovementPlan {
  id: string
  /** 针对什么问题，一句话 */
  topic: string
  /** 打算怎么做 */
  action: string
  /** 相关科目，可空 */
  subject: string
  /** 什么时候回看（YYYY-MM-DD），可空 */
  dueDate: string
  status: PlanStatus
  /** 正文：一条一条的进展 */
  log: string
  createdAt: string
  updatedAt: string
  filePath: string
  mtimeMs: number
}

/* ============================================================
   设置
   ============================================================ */

export type Provider = 'deepseek' | 'dashscope'

/** 两个场景各用哪个模型，全部可配置 */
export interface ModelConfig {
  /** 识别（看图） */
  vision: string
  /** 解析（讲解） */
  text: string
}

/** 一个孩子的档案。除姓名年级外都可缺省，兼容早期只存了两项的旧数据 */
export interface StudentProfile {
  name: string
  /** 年级档位，如 初一上 / 三年级 */
  grade: string
  /** 男 / 女 */
  gender?: string
  /** 教材版本，如 浙教版 / 人教版 */
  textbook?: string
  /** 要学的科目；缺省时按年级档位的默认科目走 */
  subjects?: string[]
}

export const BINDING_OPTIONS = ['2 孔', '4 孔', '26 孔', '不装订'] as const
export const PRINT_VERSION_OPTIONS = ['空白 + 详解', '只打空白', '只打详解'] as const

/** 打哪几个版本 —— 孩子端「做错题集」第三步选的，也是打印页渲染的依据 */
export type PrintVersion = (typeof PRINT_VERSION_OPTIONS)[number]
export const PRINT_COLOR_OPTIONS = ['彩色', '黑白'] as const

/** 打印与装订偏好 */
export interface PrintPreferences {
  binding: (typeof BINDING_OPTIONS)[number]
  version: (typeof PRINT_VERSION_OPTIONS)[number]
  color: (typeof PRINT_COLOR_OPTIONS)[number]
}

export const DEFAULT_PRINT_PREFS: PrintPreferences = {
  binding: '2 孔',
  version: '空白 + 详解',
  color: '彩色'
}

/* ------------------------------------------------------------------
   手写字体：答案 / 解析 / 解题思路 / 考点统一用这套，和题目区分开
   ------------------------------------------------------------------ */

export interface HandwritingPreferences {
  /** 系统里已装字体的 Family 名 */
  fontFamily: string
  /** 基准字号（px），各处按它上下浮动 */
  fontSize: number
  /** 400 常规 / 500 中等 / 600 加粗 */
  fontWeight: number
}

export const HANDWRITING_WEIGHTS = [400, 500, 600] as const

export const DEFAULT_HANDWRITING: HandwritingPreferences = {
  fontFamily: '甜度爆表的爱恋',
  fontSize: 17,
  fontWeight: 400
}

/** 一个任务指定「哪个服务商的哪个模型」 */
export interface TaskModel {
  provider: Provider
  model: string
}

export interface AppSettings {
  dataDir: string
  density: 'compact' | 'comfort'
  provider: Provider
  /** 默认科目，导入时用 */
  defaultSubject: (typeof SUBJECTS)[number]
  /** 孩子列表 */
  students: StudentProfile[]
  /** 每个服务商各自的默认模型（给下拉做初值） */
  models: Record<Provider, ModelConfig>
  /**
   * 识别（看图）用哪个服务商的哪个模型。
   * 和 textTask 分开 —— 识别要能看图、解析要会讲题，未必是同一家的模型。
   */
  visionTask: TaskModel
  /** 解析（讲解）用哪个服务商的哪个模型 */
  textTask: TaskModel
  /** 手写字体（答案与解析） */
  handwriting: HandwritingPreferences
  /** 打印与装订偏好 */
  print: PrintPreferences
}
