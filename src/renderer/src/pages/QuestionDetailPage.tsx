/**
 * 一道错题的全屏详情 —— 孩子端。
 *
 * 左边题目、右边解析，各占一半，谁也不挤谁。
 * 解析没生成过就给一个「让 AI 讲讲」的按钮，讲完写回题目里，下次进来直接看。
 */
import { useEffect, useMemo, useState } from 'react'
import type { QuestionRecord } from '../../../shared/types'
import { Rich } from '../components/Tex'
import { dueLabel } from '../../../shared/review/schedule'
import { splitOptions, tidyStem } from '../../../shared/stem'
import { parseSteps, parsePathCompare, parseExtend } from '../../../shared/qanalysis'
import './question-detail.css'

interface Props {
  q: QuestionRecord
  /** 已经在错题集里了 */
  picked: boolean
  onPick: () => void
  onBack: () => void
  /** AI 讲完写回了盘，让上面重新拉题库 */
  onReload: () => Promise<void> | void
}

const STATUS_TAG: Record<string, { text: string; cls: string }> = {
  待复核: { text: '待复盘', cls: 'is-warm' },
  已复核: { text: '复习中', cls: 'is-blue' },
  需再练: { text: '需再练', cls: 'is-warm' },
  已掌握: { text: '已经会了', cls: 'is-ok' }
}

export function QuestionDetailPage({ q, picked, onPick, onBack, onReload }: Props) {
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  const fm = q.frontmatter
  const { stem, options } = useMemo(() => splitOptions(q.body.stem), [q.body.stem])

  const steps = useMemo(() => parseSteps(q.body.steps), [q.body.steps])
  const path = useMemo(() => parsePathCompare(q.body.pathCompare), [q.body.pathCompare])
  const extend = useMemo(() => parseExtend(q.body.extend), [q.body.extend])

  const insight = q.body.insight.trim()
  const hasExplain = !!(steps.length || insight || path.myPath.length || path.rightPath.length || extend.length)
  const statusTag = STATUS_TAG[fm.status] ?? STATUS_TAG.待复核

  async function generate(): Promise<void> {
    if (generating) return
    setGenerating(true)
    setError('')
    setNote('')
    try {
      const r = await window.api.questions.explain(q.filePath)
      if (!r.ok) {
        setError(r.message || 'AI 这次没讲出来，再试一次')
        return
      }
      if (r.cardTitle) {
        setNote(
          r.cardNote
            ? `顺手存了张知识卡片「${r.cardTitle}」：${r.cardNote}`
            : `顺手存了张知识卡片「${r.cardTitle}」`
        )
      }
      await onReload()
    } catch (err) {
      setError((err as Error).message.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/, ''))
    } finally {
      setGenerating(false)
    }
  }

  /** 手动标记「已学会」/ 取消 —— 不用等五次复习 */
  async function toggleMastered(): Promise<void> {
    await window.api.questions.setMastered({
      filePath: q.filePath,
      mastered: fm.status !== '已掌握'
    })
    await onReload()
  }

  return (
    <div className="qd-root">
      <header className="qd-top">
        <button type="button" className="qd-back" onClick={onBack}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H6" />
            <path d="M11 6l-6 6 6 6" />
          </svg>
          <span>回错题本</span>
        </button>

        <div className="qd-tags">
          <span className="qd-tag is-subject">{fm.subject}</span>
          {fm.chapter && <span className="qd-tag">{fm.chapter}</span>}
          {fm.knowledge.slice(0, 2).map((k) => (
            <span key={k} className="qd-tag">
              {k}
            </span>
          ))}
          <span className={`qd-tag ${statusTag.cls}`}>{statusTag.text}</span>
          {fm.printed_at && (
            <span className="qd-tag is-print" title={`最后一次打印：${fm.printed_at}`}>
              已打印
            </span>
          )}
        </div>

        <span className="qd-next">{dueLabel(fm.next_review)}</span>
      </header>

      <div className="qd-body">
        {/* 左：题目 */}
        <section className="qd-left">
          <div className="qd-stem-card">
            <div className="qd-stem">
              <Rich text={tidyStem(stem)} />
            </div>

            {options.length > 0 && (
              <div className="qd-options">
                {options.map((o, i) => (
                  <div key={i} className="qd-option">
                    <Rich text={o} />
                  </div>
                ))}
              </div>
            )}

            {!!fm.figures?.length && (
              <div className="qd-figures">
                {fm.figures.map((f, i) => (
                  <FigureImage key={i} rel={f} alt={`配图 ${i + 1}`} />
                ))}
              </div>
            )}
          </div>

          <div className="qd-answers">
            <div className="qd-ans is-bad">
              <div className="qd-ans-label">我当时写的</div>
              <div className="qd-ans-text">
                {q.body.myAnswer ? <Rich text={q.body.myAnswer} /> : '（没写）'}
              </div>
            </div>
            <div className="qd-ans is-good">
              <div className="qd-ans-label">标准答案</div>
              <div className="qd-ans-text">
                {q.body.correctAnswer ? <Rich text={q.body.correctAnswer} /> : '（还没有）'}
              </div>
            </div>
          </div>

          {!!q.body.reviewLog.trim() && (
            <div className="qd-log">
              <div className="qd-log-title">一路走过来的记录</div>
              <pre className="qd-log-text">{q.body.reviewLog}</pre>
            </div>
          )}
        </section>

        {/* 右：解析 */}
        <aside className="qd-right">
          {hasExplain ? (
            <>
              {(fm.knowledge.length > 0 || (fm.chapter && fm.chapter !== '待确认')) && (
                <div className="qd-card">
                  <div className="qd-card-title">考点</div>
                  <div className="qd-ks">
                    {fm.chapter && fm.chapter !== '待确认' && (
                      <span className="qd-ks-chip is-chapter">{fm.chapter}</span>
                    )}
                    {fm.knowledge.map((k) => (
                      <span key={k} className="qd-ks-chip">
                        {k}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {insight && (
                <div className="qd-card">
                  <div className="qd-card-title">思路</div>
                  <div className="qd-insight">
                    <Rich text={insight} />
                  </div>
                </div>
              )}

              {steps.length > 0 && (
                <div className="qd-card">
                  <div className="qd-card-title">一步一步怎么做</div>
                  {steps.map((s, i) => (
                    <div key={i} className="qd-step">
                      <span className="qd-step-num">{i + 1}</span>
                      <div className="qd-step-body">
                        <div className="qd-step-text">
                          <Rich text={s.text} />
                        </div>
                        {s.why && (
                          <div className="qd-step-why">
                            为什么：<Rich text={s.why} />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(path.myPath.length > 0 || path.rightPath.length > 0) && (
                <div className="qd-card">
                  <div className="qd-card-title">我是怎么走岔的</div>
                  <div className="qd-path">
                    <div className="qd-path-col is-bad">
                      <div className="qd-path-label">我的思路</div>
                      {path.myPath.length ? (
                        path.myPath.map((s, i) => (
                          <div key={i} className="qd-path-step">
                            <span className="qd-path-num is-bad">{i + 1}</span>
                            <span className="qd-path-text">
                              <Rich text={s} />
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="qd-path-step">—</div>
                      )}
                    </div>
                    <div className="qd-path-col is-good">
                      <div className="qd-path-label">正确的路</div>
                      {path.rightPath.length ? (
                        path.rightPath.map((s, i) => (
                          <div key={i} className="qd-path-step">
                            <span className="qd-path-num is-good">{i + 1}</span>
                            <span className="qd-path-text">
                              <Rich text={s} />
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="qd-path-step">—</div>
                      )}
                    </div>
                  </div>
                  {path.fork && (
                    <div className="qd-fork">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#B8860B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12L13 2z" />
                      </svg>
                      <span className="qd-fork-text">
                        岔在：<Rich text={path.fork} />
                      </span>
                    </div>
                  )}
                </div>
              )}

              {extend.length > 0 && (
                <div className="qd-card">
                  <div className="qd-card-title">再往外想一层</div>
                  <ul className="qd-extend">
                    {extend.map((x, i) => (
                      <li key={i}>
                        <Rich text={x} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <button type="button" className="qd-regen" onClick={() => void generate()} disabled={generating}>
                {generating ? 'AI 正在重新想…' : '让 AI 重新讲一遍'}
              </button>
            </>
          ) : (
            <div className="qd-empty">
              <span className="qd-empty-mark">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3a6 6 0 0 0-3.6 10.8c.5.4.8 1 .9 1.6l.2 1.1h5l.2-1.1c.1-.6.4-1.2.9-1.6A6 6 0 0 0 12 3z" />
                  <path d="M9.5 19.5h5" />
                  <path d="M10.5 22h3" />
                </svg>
              </span>
              <p className="qd-empty-title">这道题还没人讲过</p>
              <p className="qd-empty-sub">
                AI 会先想清楚思路，再一步一步拆开讲
                <br />
                顺便把值得记的考点存成知识卡片
              </p>
              <button type="button" className="qd-generate" onClick={() => void generate()} disabled={generating}>
                {generating ? (
                  <>
                    <span className="qd-spin" />
                    AI 正在想，通常 20-40 秒
                  </>
                ) : (
                  '让 AI 讲讲这道题'
                )}
              </button>
            </div>
          )}

          {error && <div className="qd-error">{error}</div>}
          {note && <div className="qd-note">{note}</div>}
        </aside>
      </div>

      <footer className="qd-foot">
        <span className="qd-src">{fm.source || '拍的照片'}</span>
        <button
          type="button"
          className={`qd-master ${fm.status === '已掌握' ? 'is-on' : ''}`}
          onClick={() => void toggleMastered()}
          title={fm.status === '已掌握' ? '取消已学会，明天重新进复习' : '标为已学会，不用再复习'}
        >
          {fm.status === '已掌握' ? '取消已学会' : '标为已学会'}
        </button>
        <button type="button" className={`qd-pick ${picked ? 'is-on' : ''}`} onClick={onPick}>
          {picked ? '从错题集里去掉' : '挑进错题集'}
        </button>
      </footer>
    </div>
  )
}

/** 配图存的是相对路径，读成 data URL 才显示得出来 */
function FigureImage({ rel, alt }: { rel: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void window.api.questions
      .image(rel)
      .then((u) => {
        if (alive) setUrl(u)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [rel])
  if (!url) return null
  return <img src={url} alt={alt} draggable={false} />
}
