/* ============================================================
   识别核对 —— 状态机

   这一屏要解决的是「AI 认出来的东西，孩子认不认」。
   状态必须显式表达，否则「部分确认、部分挂起」很容易退化成
   一堆布尔值互相打架。

   设计约定：
   - 状态只有流转一条路，reducer 里不做副作用
   - 提交时只分两类：ok 的入库、escalated 的进家长待办
   - pending / retrying / failed 不允许提交（由 selector 拦住）
   ============================================================ */

/** 一道题在核对环节的状态 */
export type ItemStatus =
  | 'pending' // 还没判断
  | 'ok' // 孩子确认没问题
  | 'flagged' // 标了有问题，正在选原因
  | 'retrying' // 正在让 AI 重认
  | 'failed' // 重认失败，等孩子再决定
  | 'escalated' // 交给家长了

/** 孩子可以勾的错因（与设计稿一致，可多选） */
export const FLAG_REASONS = [
  { key: 'wrong-range', label: '框错范围了，不是这道' },
  { key: 'wrong-text', label: '题干里的字认错了' },
  { key: 'wrong-answer', label: '我写的答案不对' },
  { key: 'wrong-class', label: '科目或知识点归错了' }
] as const

export type FlagReason = (typeof FLAG_REASONS)[number]['key']

/** 题干在原图中的位置，归一化 0-1（与 types.ts 的 bbox 同构） */
export interface BBox {
  x: number
  y: number
  w: number
  h: number
}

/** 识别结果里核对页不展示、但入库要用的那些字段 */
export interface ItemPayload {
  /** 原始题干（不含拼上去的选项），入库用这个 */
  rawStem?: string
  options?: string[]
  myAnswer?: string
  correctAnswer?: string
  knowledge?: string[]
  chapter?: string
  difficulty?: number
  branch?: string
  branchConfidence?: number
  /** 整张原图（data URL），入库时按 bbox 裁单题图 */
  sheetDataUrl?: string
  /** 题干配图（data URL）。示意图、几何图这类 AI 没抄下来的东西，孩子自己粘 */
  figures?: string[]
  /** 这一题是怎么来的，写进 frontmatter 的 source */
  sourceLabel?: string
}

export interface ReviewItem {
  id: string
  bbox?: BBox
  stem: string
  subject: string
  questionType: string
  /** AI 自评置信度，低于 0.7 时卡片上会标黄提醒 */
  confidence: number
  status: ItemStatus
  /** 要不要收进错题本。有些题太简单，认对了也不用留 */
  collect?: boolean
  /** 已勾选的错因 */
  reasons: FlagReason[]
  /** 重认失败时的说明 */
  retryError?: string
  /** 入库要用的原始数据 */
  payload?: ItemPayload
}

export interface ReviewSheet {
  id: string
  /** 原图地址（data URL）；说出来 / 打出来的题没有图 */
  imageUrl?: string
  /** 这一叠题怎么来的 */
  source?: 'photo' | 'voice' | 'type'
  /** 这张卷子分几栏（重认时要用同样的栏数） */
  columns?: number
  /** 顶上那行「第 N 张卷子」的说法，没有就用默认 */
  label?: string
  items: ReviewItem[]
}

export interface ReviewState {
  sheets: ReviewSheet[]
  activeSheet: number
  /** 左侧原图上高亮的题，点框/点卡片互相联动 */
  focusedItemId: string | null
}

export type ReviewAction =
  | { type: 'SELECT_SHEET'; index: number }
  | { type: 'FOCUS_ITEM'; id: string | null }
  | { type: 'MARK_OK'; itemId: string }
  | { type: 'MARK_COLLECT'; itemId: string }
  | { type: 'MARK_DISCARD'; itemId: string }
  | { type: 'UPDATE_ITEM'; itemId: string; patch: Partial<ReviewItem> }
  | { type: 'REPLACE_SHEET_ITEMS'; sheetId: string; items: ReviewItem[] }
  | { type: 'FLAG'; itemId: string }
  | { type: 'TOGGLE_REASON'; itemId: string; reason: FlagReason }
  | { type: 'RETRY_START'; itemId: string }
  | { type: 'RETRY_OK'; itemId: string; patch: Partial<ReviewItem> }
  | { type: 'RETRY_FAIL'; itemId: string; message: string }
  | { type: 'ESCALATE'; itemId: string }

/* ------------------------------------------------------------------ */

export function createInitialState(sheets: ReviewSheet[]): ReviewState {
  return {
    sheets: sheets.map((sheet) => ({
      ...sheet,
      items: sheet.items.map((item) => ({
        ...item,
        reasons: [...item.reasons],
        status: item.status ?? 'pending'
      }))
    })),
    activeSheet: 0,
    focusedItemId: null
  }
}

/** 把状态改动收敛到一个地方，避免在组件里散着 map */
function patchItem(
  state: ReviewState,
  itemId: string,
  fn: (item: ReviewItem) => ReviewItem
): ReviewState {
  return {
    ...state,
    sheets: state.sheets.map((sheet) => {
      if (!sheet.items.some((item) => item.id === itemId)) return sheet
      return {
        ...sheet,
        items: sheet.items.map((item) => (item.id === itemId ? fn(item) : item))
      }
    })
  }
}

export function reviewReducer(state: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case 'SELECT_SHEET': {
      if (action.index < 0 || action.index >= state.sheets.length) return state
      return { ...state, activeSheet: action.index, focusedItemId: null }
    }

    case 'FOCUS_ITEM':
      return { ...state, focusedItemId: action.id }

    case 'MARK_COLLECT':
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        status: 'ok',
        collect: true
      }))

    case 'MARK_DISCARD':
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        status: 'ok',
        collect: false
      }))

    case 'REPLACE_SHEET_ITEMS':
      return {
        ...state,
        sheets: state.sheets.map((sh) =>
          sh.id === action.sheetId ? { ...sh, items: action.items } : sh
        ),
        focusedItemId: null
      }

    case 'UPDATE_ITEM':
      return patchItem(state, action.itemId, (item) => ({ ...item, ...action.patch }))

    case 'MARK_OK':
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        status: 'ok',
        reasons: [],
        retryError: undefined
      }))

    case 'FLAG':
      return patchItem(state, action.itemId, (item) =>
        item.status === 'retrying' ? item : { ...item, status: 'flagged' }
      )

    case 'TOGGLE_REASON':
      return patchItem(state, action.itemId, (item) => {
        if (item.status !== 'flagged' && item.status !== 'failed') return item
        const has = item.reasons.includes(action.reason)
        return {
          ...item,
          reasons: has
            ? item.reasons.filter((r) => r !== action.reason)
            : [...item.reasons, action.reason]
        }
      })

    case 'RETRY_START':
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        status: 'retrying',
        retryError: undefined
      }))

    case 'RETRY_OK':
      // 重认回来要孩子再看一遍，所以回到 pending 而不是直接 ok
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        ...action.patch,
        status: 'pending',
        reasons: [],
        retryError: undefined
      }))

    case 'RETRY_FAIL':
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        status: 'failed',
        retryError: action.message
      }))

    case 'ESCALATE':
      return patchItem(state, action.itemId, (item) => ({
        ...item,
        status: 'escalated'
      }))

    default:
      return state
  }
}

/* -------------------------------- selectors -------------------------------- */

export interface SheetStats {
  total: number
  ok: number
  pending: number
  flagged: number
  retrying: number
  failed: number
  escalated: number
  /** 全部处理完（没有 pending / retrying / flagged / failed） */
  settled: boolean
}

export function sheetStats(sheet: ReviewSheet): SheetStats {
  const stats: SheetStats = {
    total: sheet.items.length,
    ok: 0,
    pending: 0,
    flagged: 0,
    retrying: 0,
    failed: 0,
    escalated: 0,
    settled: true
  }
  for (const item of sheet.items) {
    stats[item.status] += 1
    if (item.status !== 'ok' && item.status !== 'escalated') stats.settled = false
  }
  return stats
}

/** 当前页能不能提交：只有在重认中的题要等一下，其余随时可以 */
export function canCommit(state: ReviewState): boolean {
  const sheet = state.sheets[state.activeSheet]
  if (!sheet) return false
  return !sheet.items.some((it) => it.status === 'retrying')
}

/** 提交时把两份名单分开：入库的、留给家长的 */
export function splitForCommit(state: ReviewState): {
  accepted: ReviewItem[]
  escalated: ReviewItem[]
} {
  const accepted: ReviewItem[] = []
  const escalated: ReviewItem[] = []
  for (const sheet of state.sheets) {
    for (const item of sheet.items) {
      if (item.status === 'escalated') {
        escalated.push(item)
      } else if (item.status === 'retrying' || item.status === 'failed') {
        // 还在重认 / 重认挂了 —— 不替人做主，跳过
        continue
      } else if (item.collect === false) {
        // 点了 × 的，确认过但不要
        continue
      } else {
        /* 其余一律收下。
           包括没点过的（pending）—— 孩子核对的目的就是「挑出不要的」，
           不是逐题盖章。默认收、点 × 才丢，才符合真实用法。 */
        accepted.push(item)
      }
    }
  }
  return { accepted, escalated }
}

/** 题卡上那行小字：状态说明 */
export function statusHint(item: ReviewItem): string {
  switch (item.status) {
    case 'ok':
      return '没问题'
    case 'flagged':
      return '标了有问题'
    case 'retrying':
      return 'AI 正在重新认…'
    case 'failed':
      return item.retryError ?? '重认没成功'
    case 'escalated':
      return '已交家长复审'
    default:
      return `${item.subject} · ${item.questionType}`
  }
}
