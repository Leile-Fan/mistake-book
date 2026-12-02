/**
 * 错题详情 —— 家长端。
 *
 * 一道题的全部家当：原图、档案、两条路径怎么岔开的、步骤、孩子自己说的话、复习流水。
 * 家长来这里通常是两件事：确认 AI 讲得对不对，或者把题干/答案改一改再打印。
 */
import { useEffect, useMemo, useState } from 'react'
import type { QuestionFrontmatter, QuestionRecord } from '../../../shared/types'
import { ERROR_TYPES } from '../../../shared/types'
import { dueLabel } from '../../../shared/review/schedule'
import { splitOptions } from '../../../shared/stem'
import { parseSteps, parsePathCompare, parseExtend } from '../../../shared/qanalysis'
import { Rich } from '../components/Tex'
import './detail.css'

interface Props {
  q: QuestionRecord
  studentName: string
  onBack: () => void
  onReload: () => Promise<void>
  onPrint: () => void
}

interface DetailDraft {
  stem: string
  myAnswer: string
  correctAnswer: string
  errorType: string
  /** 四个状态之一，下拉里是字符串 */
  status: string
}

export function LibraryDetail({ q, studentName, onBack, onReload, onPrint }: Props) {
  const fm = q.frontmatter
  const { stem, options } = useMemo(() => splitOptions(q.body.stem), [q.body.stem])
  const path = useMemo(() => parsePathCompare(q.body.pathCompare), [q.body.pathCompare])
  const steps = useMemo(() => parseSteps(q.body.steps), [q.body.steps])
  const extend = useMemo(() => parseExtend(q.body.extend), [q.body.extend])

  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<DetailDraft>({
    stem: q.body.stem,
    myAnswer: q.body.myAnswer,
    correctAnswer: q.body.correctAnswer,
    errorType: fm.error_type ?? '',
    status: fm.status
  })
  const [saving, setSaving] = useState(false)

  const firstImage = fm.images?.[0]
  useEffect(() => {
    let alive = true
    setImageUrl(null)
    if (!firstImage) return
    void window.api.questions
      .image(firstImage, studentName)
      .then((url: string | null) => {
        if (alive) setImageUrl(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [firstImage, studentName])

  useEffect(() => {
    setDraft({
      stem: q.body.stem,
      myAnswer: q.body.myAnswer,
      correctAnswer: q.body.correctAnswer,
      errorType: fm.error_type ?? '',
      status: fm.status
    })
    setEditing(false)
  }, [q, fm.error_type, fm.status])

  async function save(): Promise<void> {
    setSaving(true)
    try {
      const r = await window.api.questions.save({
        filePath: q.filePath,
        frontmatter: {
          status: draft.status as QuestionFrontmatter['status'],
          error_type: draft.errorType || undefined
        },
        body: {
          stem: draft.stem,
          myAnswer: draft.myAnswer,
          correctAnswer: draft.correctAnswer
        },
        expectedMtime: q.mtimeMs
      })
      if (!r?.ok) {
        window.alert(r?.code === 'conflict' ? '这题在别处被改过了' : (r?.message ?? '存不进去'))
        return
      }
      setEditing(false)
      await onReload()
    } finally {
      setSaving(false)
    }
  }

  const reflect = [fm.situation, fm.blocking_step].filter(Boolean).join(' → ')

  return (
    <div className="pd-root">
      <header className="pg-head">
        <button type="button" className="pd-back" onClick={onBack}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6F7C78" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H6" />
            <path d="M11 6l-6 6 6 6" />
          </svg>
          题库
        </button>
        <span className="pd-crumb">
          / {fm.subject} / <b>{fm.knowledge[0] ?? fm.chapter}</b>
        </span>

        <div className="pg-acts">
          <button type="button" className="pbtn" onClick={onPrint}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9V4h12v5" />
              <rect x="4" y="9" width="16" height="7" rx="2" />
              <path d="M7 16h10v4H7z" />
            </svg>
            打印这题
          </button>
          {editing ? (
            <>
              <button type="button" className="pbtn" onClick={() => setEditing(false)} disabled={saving}>
                取消
              </button>
              <button type="button" className="pbtn pbtn--dark" onClick={() => void save()} disabled={saving}>
                {saving ? '保存中…' : '保存'}
              </button>
            </>
          ) : (
            <button type="button" className="pbtn pbtn--dark" onClick={() => setEditing(true)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5z" />
              </svg>
              编辑
            </button>
          )}
        </div>
      </header>

      <div className="pg-body pd-body">
        {/* 左列 */}
        <div className="pd-left">
          <div className="pd-imgcard">
            <div className="pd-imghead">原图</div>
            <div className="pd-shot">
              {imageUrl ? (
                <img src={imageUrl} alt="题目原图" draggable={false} />
              ) : (
                <span className="pd-noimg">没有原图</span>
              )}
            </div>
          </div>

          <div className="pcard pd-info">
            <div className="pcard-title">题目档案</div>
            <div className="pd-irow">
              <span className="pd-ikey">来源</span>
              <span className="pd-ival">{fm.source || '—'}</span>
            </div>
            <div className="pd-irow">
              <span className="pd-ikey">年级</span>
              <span className="pd-ival">
                {fm.grade} · {fm.question_type}
                {fm.deep_reviewed ? ' · 已深复盘' : ''}
              </span>
            </div>
            <div className="pd-irow">
              <span className="pd-ikey">知识点</span>
              <span className="pd-ival">
                {fm.knowledge.length ? (
                  fm.knowledge.map((k) => (
                    <span key={k} className="ptag ptag--blue" style={{ marginRight: 6 }}>
                      {k}
                    </span>
                  ))
                ) : (
                  '—'
                )}
              </span>
            </div>
            <div className="pd-irow">
              <span className="pd-ikey">复盘</span>
              <span className="pd-ival">{reflect || '孩子还没复盘'}</span>
            </div>
          </div>
        </div>

        {/* 右列 */}
        <div className="pd-right">
          <div className="pd-titlerow">
            <span className="ptag ptag--green">{fm.subject}</span>
            <span className="ptag ptag--gray">
              {fm.chapter || '待确认'}
              {fm.knowledge[0] ? ` · ${fm.knowledge[0]}` : ''}
            </span>
            <span className="ptag ptag--gray">{fm.question_type}</span>
            <span className="pd-status">
              <span
                className={`ptag ${
                  fm.status === '已掌握'
                    ? 'ptag--green'
                    : fm.status === '需再练'
                      ? 'ptag--bad'
                      : fm.status === '已复核'
                        ? 'ptag--blue'
                        : 'ptag--warm'
                }`}
              >
                {fm.status}
              </span>
            </span>
            <span className="pd-next">{dueLabel(fm.next_review)}</span>
          </div>

          {/* 题干 */}
          <div className="pcard pd-stem-card">
            <div className="pcard-title">题干</div>
            {editing ? (
              <textarea
                className="pd-input"
                rows={4}
                value={draft.stem}
                onChange={(e) => setDraft({ ...draft, stem: e.target.value })}
              />
            ) : (
              <div className="pd-stem">
                <Rich text={stem} />
                {options.map((o, i) => (
                  <div key={i} className="pd-option">
                    {o}
                  </div>
                ))}
              </div>
            )}

            <div className="pd-ansrow">
              <div className="pd-ans pd-ans--bad">
                <div className="pd-anslabel">我的答案</div>
                {editing ? (
                  <textarea
                    className="pd-input pd-input--sm"
                    rows={2}
                    value={draft.myAnswer}
                    onChange={(e) => setDraft({ ...draft, myAnswer: e.target.value })}
                  />
                ) : (
                  <div className="pd-anstext">{q.body.myAnswer || '（没写）'}</div>
                )}
              </div>
              <div className="pd-ans pd-ans--good">
                <div className="pd-anslabel">标准答案</div>
                {editing ? (
                  <textarea
                    className="pd-input pd-input--sm"
                    rows={2}
                    value={draft.correctAnswer}
                    onChange={(e) => setDraft({ ...draft, correctAnswer: e.target.value })}
                  />
                ) : (
                  <div className="pd-anstext">{q.body.correctAnswer || '（还没有）'}</div>
                )}
              </div>
            </div>

            {editing && (
              <div className="pd-editrow">
                <span className="pd-ikey">错因</span>
                <select
                  className="pselect"
                  value={draft.errorType}
                  onChange={(e) => setDraft({ ...draft, errorType: e.target.value })}
                >
                  <option value="">未归类</option>
                  {ERROR_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <span className="pd-ikey">掌握度</span>
                <select
                  className="pselect"
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                >
                  {['待复核', '已复核', '需再练', '已掌握'].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* 路径对比 */}
          {(path.myPath.length > 0 || path.rightPath.length > 0) && (
            <div className="pcard pd-compare">
              <div className="pd-cmp-head">
                <span className="pcard-title">错误路径 vs 正确路径</span>
                <span className="pd-cmp-note">打印解析页时会放在顶部</span>
              </div>
              <div className="pd-cmp-cols">
                <div className="pd-cmp-col pd-cmp--bad">
                  <div className="pd-cmp-label">你的思路</div>
                  {path.myPath.map((s, i) => (
                    <div key={i} className="pd-cmp-step">
                      <span className="pd-cmp-num is-bad">{i + 1}</span>
                      {s}
                    </div>
                  ))}
                  {!path.myPath.length && <div className="pd-cmp-step">—</div>}
                </div>
                <div className="pd-cmp-col pd-cmp--good">
                  <div className="pd-cmp-label">正确思路</div>
                  {path.rightPath.map((s, i) => (
                    <div key={i} className="pd-cmp-step">
                      <span className="pd-cmp-num is-good">{i + 1}</span>
                      {s}
                    </div>
                  ))}
                  {!path.rightPath.length && <div className="pd-cmp-step">—</div>}
                </div>
              </div>
              {path.fork && (
                <div className="pd-fork">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B8860B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12L13 2z" />
                  </svg>
                  分叉点：{path.fork}
                </div>
              )}
            </div>
          )}

          {/* 步骤 + 思路 */}
          {(steps.length > 0 || q.body.insight.trim()) && (
            <div className="pcard pd-explain">
              {steps.length > 0 && (
                <div className="pd-ex-col">
                  <div className="pd-ex-title">解题步骤</div>
                  {steps.map((s, i) => (
                    <div key={i} className="pd-ex-step">
                      <span className="pd-ex-num">{'①②③④⑤⑥⑦⑧'[i] ?? '·'}</span>
                      <div>
                        <div className="pd-ex-text">{s.text}</div>
                        {s.why && <div className="pd-ex-why">为什么：{s.why}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {(q.body.insight.trim() || extend.length > 0) && (
                <div className="pd-ex-col">
                  <div className="pd-ex-title">思路讲解</div>
                  {q.body.insight.trim() && (
                    <div className="pd-ex-p">
                      <Rich text={q.body.insight} />
                    </div>
                  )}
                  {extend.length > 0 && (
                    <div className="pd-ex-p pd-ex-extend">
                      延伸：
                      {extend.map((x, i) => (
                        <div key={i}>· {x}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 复习记录 */}
          <div className="pcard pd-revlog">
            <span className="pd-rl-title">复习记录</span>
            <div className="pd-rl-items">
              {q.body.reviewLog.trim() ? (
                q.body.reviewLog
                  .split('\n')
                  .filter(Boolean)
                  .slice(0, 5)
                  .map((line, i) => (
                    <div key={i} className="pd-rl-item">
                      <span
                        className={`pd-rl-dot ${
                          line.includes('✓') ? 'is-ok' : line.includes('✗') ? 'is-bad' : ''
                        }`}
                      />
                      {line.replace(/^-\s*/, '')}
                    </div>
                  ))
              ) : (
                <span className="pd-rl-empty">还没有复习记录</span>
              )}
            </div>
            <span className="pd-rl-next">
              下次复习 <b>{dueLabel(fm.next_review)}</b>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
