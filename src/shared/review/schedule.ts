/**
 * 复习排程 —— 间隔重复（Leitner 的变体，够用就行）。
 *
 * 孩子第一次复盘一道错题之后，隔 1 天再考他一次；做对了就拉长到 3 天，
 * 再对 7 天、15 天、30 天、60 天。连对 5 次就当掌握了，不再往复习队列里塞。
 *
 * 做错就掉回 1 天 —— 这不是惩罚，是把这道题重新放回「明天还得看一眼」。
 */

/** 复习间隔（天），下标 = 已经连续答对的次数 - 1 */
export const REVIEW_LADDER = [1, 3, 7, 15, 30, 60] as const

/** 连对这么多次算掌握 */
export const MASTER_AFTER = 5

export type ReviewStatus = '已复核' | '需再练' | '已掌握'

/**
 * 本地日期 YYYY-MM-DD。
 *
 * ⚠️ 不能用 toISOString() —— 那会转成 UTC，东八区早上 8 点前会退回前一天，
 * 导致「今天到期的题」少一天、刚复习完的题立刻又到期。
 */
export function todayStr(d = new Date()): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** 把 YYYY-MM-DD 往后推 n 天（本地时区，跨月跨年交给 Date 算） */
export function addDays(base: string, days: number): string {
  const [y, m, d] = base.split('-').map(Number)
  const dt = new Date(y, (m ?? 1) - 1, d ?? 1)
  dt.setDate(dt.getDate() + days)
  return todayStr(dt)
}

/** b 比 a 晚几天（b - a），用于显示「还有 3 天」 */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number)
  const [by, bm, bd] = b.split('-').map(Number)
  const at = new Date(ay, (am ?? 1) - 1, ad ?? 1).getTime()
  const bt = new Date(by, (bm ?? 1) - 1, bd ?? 1).getTime()
  return Math.round((bt - at) / 86400000)
}

export interface ReviewPlan {
  nextReview: string
  reviewCount: number
  status: ReviewStatus
  /** 这次排到了多少天之后 */
  intervalDays: number
}

/**
 * 一次复习的结果 → 下次什么时候再考。
 *
 * @param correct     这次做对了没有
 * @param reviewCount 之前复习过几次
 * @param today       今天（默认本地今天）
 */
export function planReview(opts: {
  correct: boolean
  reviewCount: number
  today?: string
}): ReviewPlan {
  const today = opts.today ?? todayStr()
  const reviewCount = opts.reviewCount + 1

  if (!opts.correct) {
    // 做错：掉回 1 天，标记需再练
    return {
      nextReview: addDays(today, 1),
      reviewCount,
      status: '需再练',
      intervalDays: 1
    }
  }

  // 做对：按复习次数取下一档间隔。
  // 第 1 次复习对 = LADDER[1]（3 天）—— LADDER[0] 留给「复盘完到第一次复习」的那 1 天。
  const intervalDays = REVIEW_LADDER[Math.min(reviewCount, REVIEW_LADDER.length - 1)]
  const mastered = reviewCount >= MASTER_AFTER

  return {
    nextReview: addDays(today, mastered ? 0 : intervalDays),
    reviewCount,
    status: mastered ? '已掌握' : '已复核',
    intervalDays
  }
}

/** 元认知复盘完：状态转「已复核」，明天进第一次复习 */
export function planAfterReflect(opts: {
  today?: string
}): { nextReview: string; status: ReviewStatus } {
  const today = opts.today ?? todayStr()
  return { nextReview: addDays(today, 1), status: '已复核' }
}

/** 给界面用的：还有几天 / 今天到期 / 已过期 */
export function dueLabel(nextReview: string, today = todayStr()): string {
  if (!nextReview) return '还没排复习'
  const d = daysBetween(today, nextReview)
  if (d === 0) return '今天复习'
  if (d === 1) return '明天复习'
  if (d > 1) return `${d} 天后复习`
  return `晚了 ${-d} 天`
}
