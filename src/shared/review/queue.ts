/* ============================================================
   今日复核 —— 一屏一题的队列

   跟「识别核对」（孩子端）的区别：
   - 核对是粗筛：AI 认的对不对，孩子点对/不对
   - 复核是精修：字段填得对不对，家长直接改内容再确认

   这屏的灵魂是键盘流：Enter 确认 / E 编辑 / S 跳过 / ←→ 切题。
   15 分钟清 7 题靠的就是全程不摸鼠标。
   ============================================================ */

import type { BBox } from '../recognize/state'

/** 一道题在复核队列里的状态 */
export type ItemState = 'pending' | 'confirmed' | 'skipped'

export const MASTERY_OPTIONS = ['待复核', '需再练', '已掌握'] as const
export type Mastery = (typeof MASTERY_OPTIONS)[number]

export const ERROR_TYPE_OPTIONS = [
  '知识空白',
  '知识遗忘',
  '方法选择困难',
  '思路断裂',
  '计算失误',
  '时间策略',
  '审题偏差'
] as const
export type ErrorType = (typeof ERROR_TYPE_OPTIONS)[number]

/** 可以手改的三个长文本字段 */
export type EditableField = 'stem' | 'myAnswer' | 'correctAnswer'

export interface Analysis {
  steps: string[]
  insight: string
}

/** 孩子点选出来的复盘结果，只读展示 */
export interface Metacognition {
  situation: string
  blocking: string
  thinking: string
}

export interface PendingQuestion {
  id: string
  /** 原图地址，复核时左侧要显示它 */
  imageUrl: string
  bbox?: BBox
  subject: string
  grade: string
  questionType: string
  /** 1-5 星 */
  difficulty: number
  stem: string
  myAnswer: string
  correctAnswer: string
  knowledge: string[]
  errorType: string
  mastery: Mastery
  /** AI 自评置信度，<0.7 会在卡片上标黄 */
  confidence: number
  analysis: Analysis
  meta: Metacognition
  state: ItemState
  /** 改过哪些字段，卡片上打「已改」标 */
  edited: EditableField[]
}

export interface QueueState {
  items: PendingQuestion[]
  index: number
}

export type QueueAction =
  | { type: 'GO_TO'; index: number }
  | { type: 'NEXT' }
  | { type: 'PREV' }
  | { type: 'CONFIRM' }
  | { type: 'SKIP' }
  | { type: 'UPDATE'; patch: Partial<PendingQuestion> }
  | { type: 'SET_ERROR_TYPE'; value: string }
  | { type: 'SET_MASTERY'; value: Mastery }
  | { type: 'ADD_KNOWLEDGE'; value: string }
  | { type: 'REMOVE_KNOWLEDGE'; value: string }
  | { type: 'CONFIRM_ALL' }

/* ------------------------------------------------------------------ */

export function createQueueState(items: PendingQuestion[]): QueueState {
  return {
    items: items.map((item) => ({ ...item, edited: [...item.edited] })),
    index: 0
  }
}

function patchCurrent(state: QueueState, fn: (item: PendingQuestion) => PendingQuestion): QueueState {
  const current = state.items[state.index]
  if (!current) return state
  return {
    ...state,
    items: state.items.map((item, i) => (i === state.index ? fn(item) : item))
  }
}

/** 往下走一格，到底了停在原地 */
function stepForward(state: QueueState): QueueState {
  return state.index < state.items.length - 1 ? { ...state, index: state.index + 1 } : state
}

export function queueReducer(state: QueueState, action: QueueAction): QueueState {
  switch (action.type) {
    case 'GO_TO': {
      if (action.index < 0 || action.index >= state.items.length) return state
      return { ...state, index: action.index }
    }

    case 'NEXT':
      return stepForward(state)

    case 'PREV':
      return state.index > 0 ? { ...state, index: state.index - 1 } : state

    case 'CONFIRM': {
      const next = patchCurrent(state, (item) => ({ ...item, state: 'confirmed' }))
      return stepForward(next)
    }

    case 'SKIP': {
      const next = patchCurrent(state, (item) => ({ ...item, state: 'skipped' }))
      return stepForward(next)
    }

    case 'UPDATE':
      return patchCurrent(state, (item) => {
        const edited = new Set(item.edited)
        for (const key of ['stem', 'myAnswer', 'correctAnswer'] as const) {
          if (action.patch[key] !== undefined && action.patch[key] !== item[key]) edited.add(key)
        }
        return { ...item, ...action.patch, edited: [...edited] }
      })

    case 'SET_ERROR_TYPE':
      return patchCurrent(state, (item) => ({ ...item, errorType: action.value }))

    case 'SET_MASTERY':
      return patchCurrent(state, (item) => ({ ...item, mastery: action.value }))

    case 'ADD_KNOWLEDGE': {
      const value = action.value.trim()
      if (!value) return state
      return patchCurrent(state, (item) =>
        item.knowledge.includes(value)
          ? item
          : { ...item, knowledge: [...item.knowledge, value] }
      )
    }

    case 'REMOVE_KNOWLEDGE':
      return patchCurrent(state, (item) => ({
        ...item,
        knowledge: item.knowledge.filter((k) => k !== action.value)
      }))

    case 'CONFIRM_ALL': {
      const items = state.items.map((item) =>
        item.state === 'pending' ? { ...item, state: 'confirmed' as const } : item
      )
      const last = items.length - 1
      return { items, index: last >= 0 ? last : 0 }
    }

    default:
      return state
  }
}

/* -------------------------------- selectors -------------------------------- */

export interface QueueProgress {
  total: number
  confirmed: number
  skipped: number
  pending: number
  /** 全部处理过一遍 */
  done: boolean
}

export function queueProgress(state: QueueState): QueueProgress {
  let confirmed = 0
  let skipped = 0
  for (const item of state.items) {
    if (item.state === 'confirmed') confirmed += 1
    else if (item.state === 'skipped') skipped += 1
  }
  const total = state.items.length
  const pending = total - confirmed - skipped
  return { total, confirmed, skipped, pending, done: pending === 0 }
}

export function currentItem(state: QueueState): PendingQuestion | undefined {
  return state.items[state.index]
}

export function stateHint(item: PendingQuestion): string {
  if (item.state === 'confirmed') return '已确认'
  if (item.state === 'skipped') return '已跳过'
  return `${item.subject} · ${item.questionType}`
}
