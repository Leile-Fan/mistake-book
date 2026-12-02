/**
 * 打印中心 —— 家长端。
 *
 * 不按主题挑，按用途挑：该重做的打纯题卷，该看懂的打详解页。
 * 一次挑一批，页数先算好，别一按打印出来二十页。
 */
import { useMemo, useState } from 'react'
import type { PrintVersion, QuestionRecord } from '../../../shared/types'
import { addDays, todayStr } from '../../../shared/review/schedule'
import { splitOptions } from '../../../shared/stem'
import { ParentBackButton } from './ParentBackButton'
import './print-center.css'

interface Props {
  questions: QuestionRecord[]
  onPrint: (ids: string[], version: PrintVersion) => void
  /** 回孩子端 */
  onExit: () => void
}

type BatchKey = 'due' | 'analysis' | 'learning'

const PAGE_CAP = { plain: 3, analysis: 2 }

export function PrintCenterPage({ questions, onPrint , onExit }: Props) {
  const today = todayStr()
  const weekEnd = addDays(today, 7)

  const batches = useMemo(() => {
    const due = questions.filter(
      (q) =>
        q.frontmatter.status !== '已掌握' &&
        !!q.frontmatter.next_review &&
        q.frontmatter.next_review <= weekEnd
    )
    const withAnalysis = questions.filter((q) => q.body.steps.trim() || q.body.insight.trim())
    const learning = questions.filter((q) => q.frontmatter.status !== '已掌握')

    return {
      due: {
        title: '纯题卷 · 这周到期的',
        desc: '7 天内该重做的，只印题目，留出地方自己写',
        list: due,
        version: '只打空白' as PrintVersion,
        tag: '到期'
      },
      analysis: {
        title: '详解页 · 有解析的',
        desc: '带「你的思路 / 正确思路」对比和三步解析',
        list: withAnalysis,
        version: '只打详解' as PrintVersion,
        tag: '推荐'
      },
      learning: {
        title: '两样都要 · 还没学会的',
        desc: '先做空白卷，做完翻到后面对答案',
        list: learning,
        version: '空白 + 详解' as PrintVersion,
        tag: '整套'
      }
    }
  }, [questions, weekEnd])

  const [picked, setPicked] = useState<Set<BatchKey>>(
    () => new Set(batches.analysis.list.length ? (['analysis'] as BatchKey[]) : [])
  )

  const chosen = useMemo(
    () => [...picked].flatMap((k) => batches[k].list),
    [picked, batches]
  )

  const ids = [...new Set(chosen.map((q) => q.frontmatter.id))]

  /* 页数估算：空白 3 题/页、详解 2 题/页 */
  const plainCount = [...picked].some((k) => batches[k].version !== '只打详解')
    ? [...picked]
        .filter((k) => batches[k].version !== '只打详解')
        .flatMap((k) => batches[k].list).length
    : 0
  const analysisCount = [...picked]
    .filter((k) => batches[k].version !== '只打空白')
    .flatMap((k) =>
      batches[k].version === '只打详解'
        ? batches[k].list
        : batches[k].list.filter((q) => q.body.steps.trim() || q.body.insight.trim())
    ).length
  const plainPages = Math.ceil(plainCount / PAGE_CAP.plain)
  const analysisPages = Math.ceil(analysisCount / PAGE_CAP.analysis)

  /** 混选时按「两样都要」打；只选了一种就用那种 */
  const version: PrintVersion =
    plainCount > 0 && analysisCount > 0
      ? '空白 + 详解'
      : plainCount > 0
        ? '只打空白'
        : '只打详解'

  function toggle(key: BatchKey): void {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const preview = chosen.slice(0, 6)

  return (
    <div className="pt-root">
      <header className="pg-head">
        <h1 className="pg-title">打印中心</h1>
        <span className="pg-sub">纸上只印值得反复看的，其他留在屏幕里</span>
              <div className="pg-acts">
          <ParentBackButton onExit={onExit} />
        </div>
      </header>

      <div className="pg-body pt-body">
        <div className="pt-cols">
          {/* 左：批次 */}
          <div className="pt-left">
            <div className="pt-sec-title">本批推荐 · 按复习排程和解析情况自动挑</div>

            {(
              [
                ['analysis', batches.analysis],
                ['due', batches.due],
                ['learning', batches.learning]
              ] as [BatchKey, (typeof batches)[BatchKey]][]
            ).map(([key, b]) => {
              const on = picked.has(key)
              const pages =
                b.version === '只打空白'
                  ? Math.ceil(b.list.length / PAGE_CAP.plain)
                  : b.version === '只打详解'
                    ? Math.ceil(b.list.length / PAGE_CAP.analysis)
                    : Math.ceil(b.list.length / PAGE_CAP.plain) +
                      Math.ceil(b.list.length / PAGE_CAP.analysis)
              return (
                <button
                  key={key}
                  type="button"
                  className={`pt-pick ${on ? 'is-on' : ''}`}
                  onClick={() => toggle(key)}
                  disabled={!b.list.length}
                >
                  <span className={`pt-cbox ${on ? 'is-on' : ''}`}>
                    {on && (
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    )}
                  </span>
                  <span className="pt-pick-body">
                    <span className="pt-pick-title">{b.title}</span>
                    <span className="pt-pick-sub">{b.desc}</span>
                  </span>
                  <span className={`pt-pick-tag ${b.tag === '推荐' ? 'is-green' : b.tag === '到期' ? 'is-warm' : 'is-blue'}`}>
                    {b.tag}
                  </span>
                  <span className="pt-pick-pages">
                    {b.list.length ? `${b.list.length} 道 · ${pages} 页` : '没有'}
                  </span>
                </button>
              )
            })}

            <button
              type="button"
              className="pt-gen"
              disabled={!ids.length}
              onClick={() => onPrint(ids, version)}
            >
              <span>生成 PDF</span>
              <em>
                {ids.length
                  ? `共 ${plainPages + analysisPages} 页 · 生成后打开预览`
                  : '先在上面挑一批'}
              </em>
            </button>
          </div>

          {/* 右：这批里有什么 */}
          <div className="pt-preview">
            <div className="pt-pv-head">
              <span className="pcard-title">
                这一批里有什么
                {ids.length > 0 && ` · ${ids.length} 道`}
              </span>
              <div className="pt-pv-stats">
                {plainPages > 0 && <span className="ptag ptag--gray">空白 {plainPages} 页</span>}
                {analysisPages > 0 && <span className="ptag ptag--green">详解 {analysisPages} 页</span>}
              </div>
            </div>

            {preview.length === 0 ? (
              <div className="pempty">
                <span className="pempty-mark">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 9V4h12v5" />
                    <rect x="4" y="9" width="16" height="7" rx="2" />
                    <path d="M7 16h10v4H7z" />
                  </svg>
                </span>
                <p className="pempty-title">还没挑题</p>
                <p className="pempty-sub">左边勾一两批，这里会把要打的题列出来。</p>
              </div>
            ) : (
              <div className="pt-pv-list">
                {preview.map((q, i) => {
                  const { stem } = splitOptions(q.body.stem)
                  const hasAnalysis = !!(q.body.steps.trim() || q.body.insight.trim())
                  return (
                    <div key={q.frontmatter.id} className="pt-pv-row">
                      <span className="pt-pv-num">{i + 1}</span>
                      <div className="pt-pv-main">
                        <div className="pt-pv-stem">{stem.replace(/\n/g, ' ').slice(0, 70)}</div>
                        <div className="pt-pv-meta">
                          {q.frontmatter.subject} · {q.frontmatter.question_type}
                          {hasAnalysis ? ' · 有解析' : ' · 只有题目'}
                        </div>
                      </div>
                    </div>
                  )
                })}
                {chosen.length > preview.length && (
                  <div className="pt-pv-more">还有 {chosen.length - preview.length} 道…</div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
