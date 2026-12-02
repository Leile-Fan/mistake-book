/**
 * 错因分析 —— 家长端。
 *
 * 不按科目切，按「怎么错的」切。孩子复盘时说的那句话，
 * 在这里被归成七类，看多了就知道该往哪儿使劲。
 */
import { useMemo, useState } from 'react'
import type { QuestionFrontmatter, QuestionRecord } from '../../../shared/types'
import { ERROR_TYPES } from '../../../shared/types'
import { addDays, todayStr } from '../../../shared/review/schedule'
import { ParentBackButton } from './ParentBackButton'
import './analytics.css'

interface Props {
  questions: QuestionRecord[]
  /** 看完分析直接去定一条改进计划，问题描述带过去 */
  onMakePlan?: (topic: string) => void
  /** 回孩子端 */
  onExit: () => void
}

type Range = 'week' | 'month' | 'term'

/** 孩子复盘时选的情况 → 错因。家长没手动归类的题也能进统计 */
const FROM_SITUATION: Record<string, string> = {
  完全不会: '知识空白',
  中途卡住: '思路断裂',
  算错了: '计算失误',
  时间不够: '时间策略',
  看错题: '审题偏差'
}

function deriveErrorType(fm: QuestionFrontmatter): string {
  if (fm.error_type) return fm.error_type
  return FROM_SITUATION[fm.situation] ?? '未归类'
}

const RANGE_DAYS: Record<Range, number> = { week: 7, month: 30, term: 120 }

/** 条形颜色：越靠前越醒目 */
const BAR_COLORS = ['#B34A36', '#C4703F', '#C99A3D', '#5E8F7E', '#4A7A69', '#3D6B5F', '#2F5750']

export function AnalyticsPage({ questions, onMakePlan , onExit }: Props) {
  const [range, setRange] = useState<Range>('month')

  const today = todayStr()
  const since = addDays(today, -RANGE_DAYS[range])
  const inRange = useMemo(
    () => questions.filter((q) => q.frontmatter.created_at.slice(0, 10) >= since),
    [questions, since]
  )

  /* ------------------------------ KPI ------------------------------ */

  const mastered = inRange.filter((q) => q.frontmatter.status === '已掌握').length
  const masteredPct = inRange.length ? Math.round((mastered / inRange.length) * 100) : 0
  const avgReview = inRange.length
    ? (inRange.reduce((n, q) => n + q.frontmatter.review_count, 0) / inRange.length).toFixed(1)
    : '0'

  /* 错因分布 */
  const dist = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of inRange) {
      const t = deriveErrorType(q.frontmatter)
      m.set(t, (m.get(t) ?? 0) + 1)
    }
    const list = [...m.entries()].sort((a, b) => b[1] - a[1])
    const total = inRange.length || 1
    return list.map(([name, n]) => ({
      name,
      n,
      pct: Math.round((n / total) * 100)
    }))
  }, [inRange])

  const top = dist[0]

  /* 掌握度环 */
  const ringPct = questions.length
    ? Math.round(
        (questions.filter((q) => q.frontmatter.status === '已掌握').length / questions.length) * 100
      )
    : 0
  const notMastered = questions.length - questions.filter((q) => q.frontmatter.status === '已掌握').length
  const needPractice = questions.filter((q) => q.frontmatter.status === '需再练').length
  const pendingReview = questions.filter((q) => q.frontmatter.status === '待复核').length

  /* ------------------------------ 8 周趋势 ------------------------------ */

  const weeks = useMemo(() => {
    // 以今天所在的 ISO 周往前推 8 周
    const list: { label: string; start: string; end: string; added: number; mastered: number }[] = []
    const now = new Date()
    for (let i = 7; i >= 0; i -= 1) {
      const end = new Date(now)
      end.setDate(end.getDate() - i * 7)
      const start = new Date(end)
      start.setDate(start.getDate() - 6)
      const s = todayStr(start)
      const e = todayStr(end)
      list.push({
        label: i === 0 ? '本周' : `${start.getMonth() + 1}/${start.getDate()}`,
        start: s,
        end: e,
        added: questions.filter((q) => {
          const d = q.frontmatter.created_at.slice(0, 10)
          return d >= s && d <= e
        }).length,
        // 掌握时间没有单独字段，用 updated_at 近似
        mastered: questions.filter((q) => {
          if (q.frontmatter.status !== '已掌握') return false
          const d = q.frontmatter.updated_at.slice(0, 10)
          return d >= s && d <= e
        }).length
      })
    }
    return list
  }, [questions])

  const maxWeek = Math.max(1, ...weeks.map((w) => Math.max(w.added, w.mastered)))

  return (
    <div className="pa-root">
      <header className="pg-head">
        <h1 className="pg-title">错因分析</h1>
        <span className="pg-sub">看清楚了再练，比多刷十道题管用</span>
        <div className="pg-acts">
          <div className="pseg">
            {(
              [
                ['week', '本周'],
                ['month', '本月'],
                ['term', '本学期']
              ] as [Range, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`pseg-item ${range === k ? 'is-on' : ''}`}
                onClick={() => setRange(k)}
              >
                {label}
              </button>
            ))}
          </div>
                  <ParentBackButton onExit={onExit} />
        </div>
      </header>

      <div className="pg-body">
        {/* KPI */}
        <div className="pa-kpis">
          <div className="pa-kpi">
            <div className="pa-kpi-label">
              {range === 'week' ? '本周' : range === 'month' ? '本月' : '本学期'}新增错题
            </div>
            <div className="pa-kpi-row">
              <span className="pa-kpi-num">{inRange.length}</span>
              <span className="pa-kpi-unit">道</span>
            </div>
          </div>
          <div className="pa-kpi">
            <div className="pa-kpi-label">已掌握比例</div>
            <div className="pa-kpi-row">
              <span className="pa-kpi-num">{masteredPct}</span>
              <span className="pa-kpi-unit">%</span>
            </div>
          </div>
          <div className="pa-kpi">
            <div className="pa-kpi-label">平均复习次数</div>
            <div className="pa-kpi-row">
              <span className="pa-kpi-num">{avgReview}</span>
              <span className="pa-kpi-unit">次 / 题</span>
            </div>
          </div>
          <div className="pa-kpi">
            <div className="pa-kpi-label">最多的错因</div>
            <div className="pa-kpi-row">
              <span className="pa-kpi-num pa-kpi-num--sm">{top?.name ?? '—'}</span>
              {top && (
                <span className="pa-kpi-delta is-warn">
                  {top.pct}%
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="pa-mid">
          {/* 错因分布 */}
          <div className="pcard pa-dist">
            <div className="pcard-title">错因分布</div>
            <div className="pcard-sub">
              按元认知复盘的答案自动归类 · 共 {inRange.length} 道
            </div>

            <div className="pa-bars">
              {dist.length === 0 && <div className="pa-dist-empty">这段时间还没有错题</div>}
              {dist.map((d, i) => (
                <div className="pa-bar-row" key={d.name}>
                  <span className="pa-bar-label">{d.name}</span>
                  <div className="pa-bar-track">
                    <div
                      className="pa-bar-fill"
                      style={{
                        width: `${Math.max(d.pct, 4)}%`,
                        background: BAR_COLORS[i % BAR_COLORS.length]
                      }}
                    >
                      {d.pct >= 8 && <span>{d.pct}%</span>}
                    </div>
                  </div>
                  <span className="pa-bar-count">{d.n}</span>
                </div>
              ))}
            </div>
          </div>

          {/* 右列 */}
          <div className="pa-right">
            <div className="pa-insight">
              <div className="pa-insight-title">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#F2C14E" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 18h6" />
                  <path d="M10 21h4" />
                  <path d="M12 3a6 6 0 0 0-3.5 10.9c.5.4.8 1 .8 1.6V16h5.4v-.5c0-.6.3-1.2.8-1.6A6 6 0 0 0 12 3z" />
                </svg>
                错因画像
              </div>
              <div className="pa-insight-p">
                {top ? (
                  <>
                    这段时间最多的是 <b>{top.name}</b>，{top.n} 道，占 {top.pct}%。
                    {dist[1] ? (
                      <>
                        <br />
                        其次是 <b>{dist[1].name}</b>（{dist[1].n} 道）。
                      </>
                    ) : null}
                    <br />
                    <span className="pa-insight-hl">
                      {advice(top.name)}
                    </span>
                  </>
                ) : (
                  '还没有足够的数据。孩子多交几道、复盘几次，这里就能看出规律。'
                )}
              </div>

              {top && top.name !== '未归类' && onMakePlan && (
                <button
                  type="button"
                  className="pa-to-plan"
                  onClick={() => onMakePlan(`${top.name}偏多`)}
                >
                  针对「{top.name}」定个改进计划
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M5 12h13" />
                    <path d="M12.5 6l6 6-6 6" />
                  </svg>
                </button>
              )}
            </div>

            <div className="pcard pa-mastery">
              <div className="pa-ring-wrap">
                <svg width="104" height="104" viewBox="0 0 104 104">
                  <circle cx="52" cy="52" r="44" fill="none" stroke="#F0EDE5" strokeWidth="12" />
                  {ringPct > 0 && (
                    <circle
                      cx="52"
                      cy="52"
                      r="44"
                      fill="none"
                      stroke="#16403C"
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={`${(ringPct / 100) * 276.5} 276.5`}
                      transform="rotate(-90 52 52)"
                    />
                  )}
                </svg>
                <div className="pa-ring-center">
                  <div className="pa-ring-num">{ringPct}%</div>
                  <div className="pa-ring-label">已掌握</div>
                </div>
              </div>
              <div className="pa-legend">
                <div className="pa-lg">
                  <span className="pa-lg-dot" style={{ background: '#16403C' }} />
                  已掌握 <b>{questions.length - notMastered}</b>
                </div>
                <div className="pa-lg">
                  <span className="pa-lg-dot" style={{ background: '#EDE9DF' }} />
                  还没掌握 <b>{notMastered}</b>
                </div>
                <div className="pa-lg-note">
                  其中 需再练 {needPractice} · 待复核 {pendingReview}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 趋势 */}
        <div className="pcard pa-trend">
          <div className="pa-trend-head">
            <span className="pcard-title">最近 8 周 · 新增与掌握</span>
            <div className="pa-trend-legend">
              <span className="pa-li">
                <span className="pa-lg-dot" style={{ background: '#D9694F' }} /> 新增
              </span>
              <span className="pa-li">
                <span className="pa-lg-dot" style={{ background: '#16403C' }} /> 掌握
              </span>
            </div>
          </div>

          <div className="pa-chart">
            <svg width="100%" height="140" viewBox="0 0 800 140" preserveAspectRatio="none">
              {[20, 60, 100].map((y) => (
                <line key={y} x1="0" y1={y} x2="800" y2={y} stroke="#F0EDE5" strokeWidth="1" />
              ))}
              <polyline
                points={weeks
                  .map((w, i) => `${40 + i * 100},${120 - (w.added / maxWeek) * 90}`)
                  .join(' ')}
                fill="none"
                stroke="#D9694F"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={weeks
                  .map((w, i) => `${40 + i * 100},${120 - (w.mastered / maxWeek) * 90}`)
                  .join(' ')}
                fill="none"
                stroke="#16403C"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {weeks.map((w, i) => (
                <circle
                  key={`a${i}`}
                  cx={40 + i * 100}
                  cy={120 - (w.added / maxWeek) * 90}
                  r="3.5"
                  fill="#D9694F"
                />
              ))}
              {weeks.map((w, i) => (
                <circle
                  key={`m${i}`}
                  cx={40 + i * 100}
                  cy={120 - (w.mastered / maxWeek) * 90}
                  r="3.5"
                  fill="#16403C"
                />
              ))}
            </svg>
            <div className="pa-chart-labels">
              {weeks.map((w, i) => (
                <span key={i}>{w.label}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** 按最多的错因给一句具体的建议，不说套话 */
function advice(errorType: string): string {
  switch (errorType) {
    case '审题偏差':
      return '审题上的问题，多半是漏看限制词。做题时把「至少 / 至多 / 不高于」圈出来再动笔。'
    case '计算失误':
      return '计算错说明方法已经会了，问题在过程。建议每步只写一行，别跳步。'
    case '方法选择困难':
      return '会做但选不出方法，多半是题型见得少。把同一类题放一起对比着做。'
    case '知识遗忘':
      return '忘了说明当时就没记牢。隔几天就拿出来看一眼，比考前突击强。'
    case '思路断裂':
      return '做到一半断掉，通常是关键那一步没想透。复盘时把「卡在哪一步」说清楚。'
    case '知识空白':
      return '完全不会的题要回到课本，先把定义和例题弄懂，别急着刷题。'
    case '时间策略':
      return '时间不够不是手慢，是分配问题。定个规矩：一道题卡住超过 5 分钟就先跳过。'
    default:
      return '错因还没归类，孩子复盘时选的选项会自动归到七类里。'
  }
}
