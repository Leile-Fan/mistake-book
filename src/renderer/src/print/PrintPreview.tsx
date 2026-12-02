import { useEffect, useLayoutEffect, useState } from 'react'
import type { KnowledgeCard, QuestionRecord, PrintVersion } from '../../../shared/types'
import { QuestionSheet } from './QuestionSheet'
import { AnalysisSheet } from './AnalysisSheet'
import { CardSheet } from './CardSheet'
import { toPrintAnalysis, toPrintQuestion, type PrintAnalysis } from './types'

interface Props {
  questions: QuestionRecord[]
  /** 打的是知识卡页时，这里放卡片；questions 留空 */
  cards?: KnowledgeCard[]
  density: 'compact' | 'comfort'
  version: PrintVersion
  /** 返回按钮文案：从错题集进来是「回错题集」，从题库是「返回题库」 */
  backLabel?: string
  onDensityChange: (d: 'compact' | 'comfort') => void
  onBack: () => void
  /** 打印成功后刷新题库 —— 卡片上要显示「已打印」 */
  onPrinted?: () => Promise<void> | void
}

/**
 * 粗估一道解析在 A4 上占多高（按 96dpi 的像素）。
 * 不求准，只求「长题别和下一题挤在一页」。
 */
function estimateAnalysisHeight(a: PrintAnalysis): number {
  let h = 86 // 题号 + 标签行
  if (a.question.figures.length) h += a.question.figures.length * 210
  if (a.myPath.length || a.rightPath.length) {
    h += 42 + Math.max(a.myPath.length, a.rightPath.length) * 36
  }
  if (a.fork) h += 48
  h += a.steps.length * 64 + a.steps.filter((x) => x.why).length * 20
  if (a.insight) h += 32 + Math.ceil(a.insight.length / 44) * 26
  if (a.extend.length) {
    h += 36 + Math.ceil(a.extend.join('').length / 44) * 26
  }
  if (a.reflect) h += 42
  return h
}

/** 一页 A4 扣掉页边距和页眉，大概能装这么高 */
const PAGE_CONTENT_H = 970

/**
 * 纯题卡的粗估高度（没量到之前先用它排一版）。
 */
function estimatePlainHeight(q: { stem: string; options?: string[]; answerSpaceMm: number; figures: string[] }): number {
  let h = 84
  h += Math.ceil(q.stem.length / 46) * 26
  if (q.options?.length) h += q.options.length * 26
  h += q.answerSpaceMm * 3.78
  if (q.figures.length) h += q.figures.length * 210
  return h
}

/** 通用分页：实测高度优先，没量到用估算 */
function paginateGeneric<T>(
  list: T[],
  maxPerPage: number,
  measured: number[],
  estimate: (item: T) => number
): T[][] {
  const pages: T[][] = []
  let cur: T[] = []
  let used = 0

  list.forEach((item, i) => {
    const h = measured[i] ?? estimate(item)
    const full = cur.length >= maxPerPage
    const overflow = cur.length > 0 && used + h > PAGE_CONTENT_H
    if (full || overflow) {
      pages.push(cur)
      cur = [item]
      used = h
    } else {
      cur.push(item)
      used += h
    }
  })
  if (cur.length) pages.push(cur)
  return pages
}

/** 按估算高度分页；maxPerPage 是上限，装不下会提前换页 */
function paginateAnalyses(
  list: PrintAnalysis[],
  maxPerPage: number,
  measured: number[] = []
): PrintAnalysis[][] {
  const pages: PrintAnalysis[][] = []
  let cur: PrintAnalysis[] = []
  let used = 0

  list.forEach((a, i) => {
    // 量到的真实高度优先，没量到就用估算值
    const h = measured[i] ?? estimateAnalysisHeight(a)
    const full = cur.length >= maxPerPage
    const overflow = cur.length > 0 && used + h > PAGE_CONTENT_H
    if (full || overflow) {
      pages.push(cur)
      cur = [a]
      used = h
    } else {
      cur.push(a)
      used += h
    }
  })
  if (cur.length) pages.push(cur)
  return pages
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

const TODAY = new Date().toISOString().slice(0, 10)

export function PrintPreview({
  questions,
  cards,
  density,
  version,
  backLabel = '返回题库',
  onDensityChange,
  onBack,
  onPrinted
}: Props) {
  /* 打印预览期间整页换成衬纸的灰 —— 不然滚到底会露出应用底色 */
  useEffect(() => {
    document.body.classList.add('is-print-preview')
    return () => document.body.classList.remove('is-print-preview')
  }, [])

  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState('')
  /** 直接打印的结果提示 */
  const [printMsg, setPrintMsg] = useState('')

  /**
   * 标出「内容超出一张 A4」的页。
   * 纸张在屏幕上是 min-height: 297mm，内容多了会变长 ——
   * 但打印时是硬切 A4，超出的部分会被截掉，得提前告诉用户。
   */
  useEffect(() => {
    const mark = (): void => {
      const probe = document.createElement('div')
      probe.style.cssText = 'position:absolute;height:297mm;width:1px;visibility:hidden'
      document.body.appendChild(probe)
      const pageHeight = probe.getBoundingClientRect().height
      probe.remove()

      document.querySelectorAll<HTMLElement>('.page').forEach((el) => {
        el.classList.toggle('is-overflow', el.getBoundingClientRect().height > pageHeight + 2)
      })
    }
    const id = window.setTimeout(mark, 120)
    return () => window.clearTimeout(id)
  }, [questions, cards, density, version])

  /* 题干配图存的是相对路径，打印前先一张张读成 data URL */
  const [figMap, setFigMap] = useState<Record<string, string[]>>({})
  useEffect(() => {
    const targets = questions.filter((q) => q.frontmatter.figures?.length)
    if (!targets.length) {
      setFigMap({})
      return
    }
    let alive = true
    void Promise.all(
      targets.map(async (q) => {
        const urls = await Promise.all(
          q.frontmatter.figures.map((f) => window.api.questions.image(f).catch(() => null))
        )
        return [q.frontmatter.id, urls.filter((u): u is string => !!u)] as const
      })
    ).then((entries) => {
      if (alive) setFigMap(Object.fromEntries(entries))
    })
    return () => {
      alive = false
    }
  }, [questions])

  /* 知识卡页：一页 6 张 */
  const cardPages = cards?.length ? chunk(cards, 6) : []

  // 纯题卷：每页最多 3 题（答题区大的自动减少）
  const plainQs =
    version === '只打详解'
      ? []
      : questions.map((q, i) => ({
          ...toPrintQuestion(q, i + 1),
          figures: figMap[q.frontmatter.id] ?? []
        }))
  // 纯题卷同理：固定两题一页，碰上带图或长题干的会顶出 A4
  /* 卡片实测高度：先按估算渲染一版，量到真实值后重排 */
  const [itemHeights, setItemHeights] = useState<number[]>([])
  const [plainHeights, setPlainHeights] = useState<number[]>([])

  const plainPages = paginateGeneric(plainQs, 2, plainHeights, estimatePlainHeight)

  // 解析页：一页两题（紧凑）/ 一页一题（舒适）
  const analyses =
    version === '只打空白'
      ? []
      : questions
          .filter((q) => q.body.steps || q.body.insight)
          .map((q, i) => {
            const a = toPrintAnalysis(q, i + 1)
            return { ...a, question: { ...a.question, figures: figMap[q.frontmatter.id] ?? [] } }
          })
  /*
   * 解析页分页：两题一页的固定切法会把长解析顶出 A4。
   * 先按估算渲染一版，量到每道题的真实高度后再重排 —— 第二轮就是准的。
   */
  /* 渲染完把每张卡的真实高度量下来 */
  useLayoutEffect(() => {
    const pick = (sel: string): number[] =>
      Array.from(document.querySelectorAll<HTMLElement>(sel)).map(
        (el) => el.getBoundingClientRect().height
      )
    const same = (a: number[], b: number[]): boolean =>
      a.length === b.length && a.every((h, i) => Math.abs(h - b[i]) < 1)

    const qs = pick('.q-item')
    if (qs.length) setPlainHeights((prev) => (same(prev, qs) ? prev : qs))
    const as = pick('.a-item')
    if (as.length) setItemHeights((prev) => (same(prev, as) ? prev : as))
  }, [analyses, version, density])

  const analysisPages = paginateAnalyses(
    analyses,
    density === 'comfort' ? 1 : 2,
    itemHeights
  )

  /** 打印成功后给这批题盖个「已打印」的戳，失败不影响打印本身 */
  async function markPrinted(): Promise<void> {
    const paths = questions.map((q) => q.filePath)
    if (!paths.length) return
    try {
      await window.api.questions.markPrinted(paths)
      await onPrinted?.()
    } catch {
      /* 记录失败就算了，题本身已经打出来了 */
    }
  }

  /**
   * 直接打印。弹的是系统打印对话框 —— 打印机、份数、单双面都在那儿选，
   * 我们只负责把当前这版 A4 排版送过去。
   */
  async function printNow() {
    setBusy(true)
    setPrintMsg('')
    try {
      await document.fonts.ready
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('.page img'))
      await Promise.all(imgs.map((img) => img.decode().catch(() => {})))
      await new Promise((r) => setTimeout(r, 200))
      const r = await window.api.p0.print(density)
      // 取消的写法各家不一样（'cancelled' / 'Print job canceled'），一律当没说话
      const cancelled = !r.reason || /cancel/i.test(r.reason)
      if (r.ok) {
        setPrintMsg('已经送去打印了')
        void markPrinted()
      } else if (!cancelled) {
        setPrintMsg(`没打出来：${r.reason}`)
      }
    } catch (err) {
      setPrintMsg(`没打出来：${(err as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  async function exportPdf() {
    setBusy(true)
    try {
      await document.fonts.ready
      // 配图是异步读进来的，导出前确认它们都解码完了
      const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('.page img'))
      await Promise.all(imgs.map((img) => img.decode().catch(() => {})))
      await new Promise((r) => setTimeout(r, 200))
      const path = await window.api.p0.exportPdf(density)
      setSaved(path)
      void markPrinted()
    } finally {
      setBusy(false)
    }
  }

  if (!questions.length && !cardPages.length) {
    return (
      <div className="app-body">
        <div className="card">
          <div className="empty">没有选中的内容。回上一页挑几道题或几张卡片。</div>
          <div style={{ textAlign: 'center' }}>
            <button className="btn" onClick={onBack}>
              {backLabel}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="preview-toolbar" data-noprint>
        <button className="btn" onClick={onBack}>
          ← {backLabel}
        </button>
        <span style={{ color: '#888', fontSize: 12.5 }}>
          {cardPages.length
            ? `${cards?.length ?? 0} 张卡 · ${cardPages.length} 页`
            : `${questions.length} 题 · ${
                version === '只打详解'
                  ? `详解 ${analysisPages.length} 页`
                  : version === '只打空白'
                    ? `空白 ${plainPages.length} 页`
                    : `纯题卷 ${plainPages.length} 页 · 解析页 ${analysisPages.length} 页`
              }`}
        </span>
        <span style={{ flex: 1 }} />
        {saved && (
          <button className="btn" onClick={() => void window.api.p0.reveal(saved)}>
            在访达中显示
          </button>
        )}
        {printMsg && (
          <span style={{ color: printMsg.startsWith('没') ? '#B34A36' : '#2E7D5B', fontSize: 12.5 }}>
            {printMsg}
          </span>
        )}
        {!cardPages.length && (
          <>
        <button
          className={`btn ${density === 'compact' ? 'btn--primary' : ''}`}
          onClick={() => onDensityChange('compact')}
        >
          一页两题
        </button>
        <button
          className={`btn ${density === 'comfort' ? 'btn--primary' : ''}`}
          onClick={() => onDensityChange('comfort')}
        >
          一页一题
        </button>
          </>
        )}
        <button className="btn" onClick={printNow} disabled={busy}>
          {busy ? '准备中…' : '直接打印'}
        </button>
        <button className="btn btn--primary" onClick={exportPdf} disabled={busy}>
          {busy ? '生成中…' : '导出 PDF'}
        </button>
      </div>

      <div className="page-wrap">
        {cardPages.map((page, i) => (
          <CardSheet
            key={`c${i}`}
            cards={page}
            pageNo={i + 1}
            totalPages={cardPages.length}
            date={TODAY}
          />
        ))}
        {plainPages.map((page, i) => (
          <QuestionSheet key={`q${i}`} questions={page} date={TODAY} />
        ))}
        {analysisPages.map((page, i) => (
          <AnalysisSheet key={`a${i}`} analyses={page} date={TODAY} />
        ))}
      </div>
    </>
  )
}
