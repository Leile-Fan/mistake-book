/**
 * 解析正文的解析器。
 *
 * 「解题步骤」「错路 vs 正确路」「延伸」在 md 里是排好版的文本
 * （见 services/progress.ts 写回时的格式约定），展示时要还原成结构。
 *
 * 打印页、家长端详情、孩子端详情、讲题卡都读这套 —— 格式改这里一处。
 */

/** `1. 做什么` + 缩进的 `▸ 为什么` */
export function parseSteps(raw: string): { text: string; why: string }[] {
  const out: { text: string; why: string }[] = []
  for (const line of raw.split('\n')) {
    const step = /^\s*\d+\.\s*(.+)$/.exec(line)
    if (step) {
      out.push({ text: step[1].trim(), why: '' })
      continue
    }
    const why = /^\s*▸\s*(.+)$/.exec(line)
    if (why && out.length) out[out.length - 1].why = why[1].trim()
  }
  return out
}

export interface PathCompare {
  myPath: string[]
  rightPath: string[]
  fork: string
}

/** `我的思路：a → b` / `正确思路：…` / `分叉点：…` */
export function parsePathCompare(raw: string): PathCompare {
  const split = (s: string): string[] =>
    s
      .split('→')
      .map((x) => x.trim())
      .filter(Boolean)
  return {
    myPath: split(/我的思路[:：]\s*(.+)/.exec(raw)?.[1] ?? ''),
    rightPath: split(/正确思路[:：]\s*(.+)/.exec(raw)?.[1] ?? ''),
    fork: /分叉点[:：]\s*(.+)/.exec(raw)?.[1]?.trim() ?? ''
  }
}

/** `- xxx` 一行一条 */
export function parseExtend(raw: string): string[] {
  return raw
    .split('\n')
    .map((l) => l.replace(/^\s*[-·]\s*/, '').trim())
    .filter(Boolean)
}

/** 这道题有没有生成过解析 —— 决定详情页是展示还是给「让 AI 讲讲」 */
export function hasExplanation(body: {
  steps: string
  insight: string
  correctAnswer: string
}): boolean {
  return !!(body.steps.trim() || body.insight.trim() || body.correctAnswer.trim())
}
