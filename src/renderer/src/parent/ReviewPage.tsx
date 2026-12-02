/**
 * 今日复核 —— 家长端。
 *
 * 孩子交上来的题，家长逐道过一遍：认对了吗、答案对不对、错因归得准不准。
 * 键盘流是这屏的灵魂：Enter 确认、E 编辑、S 跳过、←→ 切题，全程不摸鼠标。
 *
 * 下拉（错因 / 掌握度）不用先点「编辑」也能改 —— 那是判断，不是改文字。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { QuestionRecord } from '../../../shared/types'
import { ERROR_TYPES } from '../../../shared/types'
import { Rich } from '../components/Tex'
import { splitOptions } from '../../../shared/stem'
import { ParentBackButton } from './ParentBackButton'
import './review.css'

const MASTERY = ['已复核', '需再练', '已掌握'] as const

interface Props {
  questions: QuestionRecord[]
  student: { name: string; grade: string }
  onReload: () => Promise<void>
  onOpenLibrary: () => void
  /** 回孩子端 */
  onExit: () => void
}

interface Draft {
  stem: string
  myAnswer: string
  correctAnswer: string
  knowledge: string[]
  errorType: string
  mastery: string
}

function toDraft(q: QuestionRecord): Draft {
  return {
    stem: q.body.stem,
    myAnswer: q.body.myAnswer,
    correctAnswer: q.body.correctAnswer,
    knowledge: [...q.frontmatter.knowledge],
    errorType: q.frontmatter.error_type ?? '',
    mastery: q.frontmatter.status === '待复核' ? '已复核' : q.frontmatter.status
  }
}

export function ReviewPage({ questions, student, onReload, onOpenLibrary , onExit }: Props) {
  /** 进页面时锁一份待复核列表，保存后不会因为刷新而跳号 */
  const [pool] = useState<QuestionRecord[]>(() =>
    questions.filter((q) => q.frontmatter.status === '待复核')
  )
  const [index, setIndex] = useState(0)
  const [draft, setDraft] = useState<Draft>(() => (pool[0] ? toDraft(pool[0]) : blankDraft()))
  const [editing, setEditing] = useState(false)
  const [knowledgeInput, setKnowledgeInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<{ id: string; state: 'confirmed' | 'skipped' }[]>([])
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const stemRef = useRef<HTMLTextAreaElement>(null)

  const q = pool[index]
  const fm = q?.frontmatter
  const parsed = useMemo(() => (q ? splitOptions(q.body.stem) : { stem: '', options: [] }), [q])

  /* 换题：重置草稿 */
  useEffect(() => {
    if (q) setDraft(toDraft(q))
    setEditing(false)
    setKnowledgeInput('')
  }, [index, q])

  /* 有图就去读出来 —— 题目里存的是相对路径 */
  const firstImage = fm?.images?.[0]
  useEffect(() => {
    let alive = true
    setImageUrl(null)
    if (!firstImage) return
    void window.api.questions
      .image(firstImage, student.name)
      .then((url: string | null) => {
        if (alive) setImageUrl(url)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [firstImage, student.name])

  useEffect(() => {
    if (!editing) return
    const el = stemRef.current
    if (el) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [editing])

  const confirmed = done.filter((d) => d.state === 'confirmed').length
  const total = pool.length

  /** 存这一题并往下走 */
  const save = useCallback(
    async (state: 'confirmed' | 'skipped') => {
      if (!q || saving) return
      setSaving(true)
      try {
        if (state === 'confirmed') {
          const r = await window.api.questions.save({
            filePath: q.filePath,
            frontmatter: {
              status: draft.mastery,
              error_type: draft.errorType || undefined,
              knowledge: draft.knowledge
            },
            body: {
              stem: draft.stem,
              myAnswer: draft.myAnswer,
              correctAnswer: draft.correctAnswer
            },
            expectedMtime: q.mtimeMs
          })
          if (!r?.ok) {
            window.alert(
              r?.code === 'conflict'
                ? '这道题在别处被改过了，刷新一下再试'
                : (r?.message ?? '存不进去')
            )
            return
          }
        }
        setDone((prev) => [...prev, { id: fm?.id ?? '', state }])
        setEditing(false)
        if (index + 1 >= total) {
          setIndex(total)
          await onReload()
        } else {
          setIndex(index + 1)
        }
      } finally {
        setSaving(false)
      }
    },
    [q, fm, draft, index, total, saving, onReload]
  )

  /** 全部确认：把剩下的一次过完 */
  const confirmAll = useCallback(async () => {
    if (!pool.length || saving) return
    setSaving(true)
    try {
      for (const item of pool) {
        if (done.some((d) => d.id === item.frontmatter.id)) continue
        await window.api.questions.save({
          filePath: item.filePath,
          frontmatter: { status: '已复核' },
          body: {},
          expectedMtime: item.mtimeMs
        })
      }
      setDone(pool.map((x) => ({ id: x.frontmatter.id, state: 'confirmed' as const })))
      setIndex(pool.length)
      await onReload()
    } finally {
      setSaving(false)
    }
  }, [pool, done, saving, onReload])

  /* 键盘流 */
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const t = e.target as HTMLElement | null
      const tag = t?.tagName
      const typing = tag === 'TEXTAREA' || tag === 'INPUT'

      if (editing) {
        if (e.key === 'Escape') {
          e.preventDefault()
          setEditing(false)
          if (q) setDraft(toDraft(q))
        } else if (e.key === 'Enter' && !e.shiftKey && !typing) {
          e.preventDefault()
          void save('confirmed')
        }
        return
      }
      if (typing || tag === 'SELECT') return

      if (e.key === 'Enter') {
        e.preventDefault()
        void save('confirmed')
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault()
        setEditing(true)
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault()
        void save('skipped')
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setIndex((i) => Math.max(0, i - 1))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setIndex((i) => Math.min(total - 1, i + 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, q, save, total])

  /* ------------------------------ 空态 ------------------------------ */

  if (!total) {
    return (
      <div className="pr-root">
        <header className="pg-head">
          <h1 className="pg-title">今日复核</h1>
          <span className="pg-sub">{student.name} 交上来的题都看过了</span>
                <div className="pg-acts">
          <ParentBackButton onExit={onExit} />
        </div>
      </header>
        <div className="pempty">
          <span className="pempty-mark">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <p className="pempty-title">没有待复核的题</p>
          <p className="pempty-sub">
            孩子新交的错题会先落到这里，复核完才进错题本。
            <br />
            已经复核过的，去「错题题库」翻。
          </p>
          <button type="button" className="pbtn pbtn--dark" onClick={onOpenLibrary}>
            去错题题库
          </button>
        </div>
      </div>
    )
  }

  if (index >= total) {
    return (
      <div className="pr-root">
        <header className="pg-head">
          <h1 className="pg-title">今日复核</h1>
          <span className="pg-sub">这一批看完了</span>
          <div className="pg-acts">
            <button type="button" className="pbtn pbtn--dark" onClick={onOpenLibrary}>
              去错题题库
            </button>
                    <ParentBackButton onExit={onExit} />
        </div>
        </header>
        <div className="pempty">
          <span className="pempty-mark">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <p className="pempty-title">
            {confirmed} 道确认了，{done.length - confirmed} 道跳过
          </p>
          <p className="pempty-sub">
            确认的已经进错题本，跳过的还留在待复核。
            <br />
            孩子那边刷新一下就能看到新状态。
          </p>
        </div>
      </div>
    )
  }

  /* ------------------------------ 复核 ------------------------------ */

  return (
    <div className="pr-root">
      <header className="pg-head">
        <h1 className="pg-title">今日复核</h1>
        <span className="pg-sub">
          {student.name} · 共 {total} 道待复核，还有 {total - done.length} 道没看
        </span>
        <div className="pg-acts">
          <button type="button" className="pbtn" onClick={() => void confirmAll()} disabled={saving}>
            <IconCheck /> 全部确认
          </button>
                  <ParentBackButton onExit={onExit} />
        </div>
      </header>

      <div className="pg-body pr-body">
        <div className="pr-cols">
          {/* 左：原图 */}
          <div className="pr-imgcard">
            <div className="pr-imghead">
              <span>{imageUrl ? '原图' : '没有原图'}</span>
              <span className="pr-imghint">
                {index + 1} / {total}
              </span>
            </div>
            <div className="pr-shot">
              {imageUrl ? (
                <img src={imageUrl} alt="题目原图" draggable={false} />
              ) : (
                <div className="pr-noimg">
                  <span>说 / 打进来的题</span>
                  <small>没有照片可对照</small>
                </div>
              )}
            </div>
          </div>

          {/* 右：字段 */}
          <div className="pr-result">
            <div className="pr-chead">
              <span className="ptag ptag--green">{fm?.subject}</span>
              <span className="ptag ptag--gray">{fm?.grade ?? student.grade}</span>
              <span className="ptag ptag--gray">{fm?.question_type}</span>
              <span className="pr-stars">
                {Array.from({ length: 5 }, (_, i) => (
                  <svg key={i} width="14" height="14" viewBox="0 0 24 24" fill={i < (fm?.difficulty ?? 3) ? '#E8A33D' : '#E0DACC'}>
                    <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6-5.4-2.9-5.4 2.9 1-6-4.4-4.3 6.1-.9L12 3z" />
                  </svg>
                ))}
              </span>
              <span className="pr-src">{fm?.source}</span>
            </div>

            <div className="pr-field">
              <div className="pr-label">题干</div>
              {editing ? (
                <textarea
                  ref={stemRef}
                  className="pr-input"
                  rows={4}
                  value={draft.stem}
                  onChange={(e) => setDraft({ ...draft, stem: e.target.value })}
                />
              ) : (
                <div className="pr-stem">
                  <Rich text={parsed.stem} />
                  {parsed.options.map((o, i) => (
                    <div key={i} className="pr-option">
                      {o}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pr-ansrow">
              <div className="pr-ans pr-ans--bad">
                <div className="pr-anslabel">我的答案 · AI 识别</div>
                {editing ? (
                  <textarea
                    className="pr-input pr-input--sm"
                    rows={2}
                    value={draft.myAnswer}
                    onChange={(e) => setDraft({ ...draft, myAnswer: e.target.value })}
                  />
                ) : (
                  <div className="pr-anstext">{q.body.myAnswer.trim() || '（没写）'}</div>
                )}
              </div>
              <div className="pr-ans pr-ans--good">
                <div className="pr-anslabel">标准答案</div>
                {editing ? (
                  <textarea
                    className="pr-input pr-input--sm"
                    rows={2}
                    value={draft.correctAnswer}
                    onChange={(e) => setDraft({ ...draft, correctAnswer: e.target.value })}
                  />
                ) : (
                  <div className="pr-anstext">{q.body.correctAnswer.trim() || '（还没有）'}</div>
                )}
              </div>
            </div>

            <div className="pr-metarow">
              <span className="pr-label">知识点</span>
              {draft.knowledge.map((k) => (
                <span key={k} className="ptag ptag--blue">
                  {k}
                  <button
                    type="button"
                    className="pr-tagx"
                    onClick={() =>
                      setDraft({ ...draft, knowledge: draft.knowledge.filter((x) => x !== k) })
                    }
                    title="去掉"
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                className="pr-taginput"
                placeholder="+ 回车添加"
                value={knowledgeInput}
                onChange={(e) => setKnowledgeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  const v = knowledgeInput.trim()
                  if (!v) return
                  if (!draft.knowledge.includes(v)) {
                    setDraft({ ...draft, knowledge: [...draft.knowledge, v] })
                  }
                  setKnowledgeInput('')
                }}
              />
            </div>

            <div className="pr-metarow">
              <span className="pr-label">错因</span>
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
              <span className="pr-label pr-label--gap">掌握度</span>
              <select
                className="pselect"
                value={draft.mastery}
                onChange={(e) => setDraft({ ...draft, mastery: e.target.value })}
              >
                {MASTERY.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {/* 孩子复盘 */}
            {(fm?.situation || fm?.blocking_step) && (
              <div className="pr-reflect">
                <span className="pr-label">孩子复盘</span>
                <span className="pr-reflect-val">
                  {[fm.situation, fm.blocking_step].filter(Boolean).join(' → ')}
                </span>
                {fm.deep_reviewed && <span className="ptag ptag--green">想搞懂</span>}
              </div>
            )}

            {/* AI 解析预览 */}
            {q.body.steps.trim() && (
              <div className="pr-parse">
                <div className="pr-parse-head">
                  <span className="pr-parse-title">AI 解析 · 已生成</span>
                  <span className="ptag ptag--green">打印详解版用这个</span>
                </div>
                <div className="pr-parse-body">
                  {q.body.steps
                    .split('\n')
                    .filter((l) => /^\s*\d+\./.test(l))
                    .slice(0, 3)
                    .map((l, i) => (
                      <div key={i} className="pr-parse-step">
                        <span className="pr-parse-num">{'①②③'[i] ?? '·'}</span>
                        {l.replace(/^\s*\d+\.\s*/, '')}
                      </div>
                    ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 底栏 */}
        <div className="pr-actions">
          <button
            type="button"
            className="pbtn"
            onClick={() => {
              setEditing(!editing)
              if (editing && q) setDraft(toDraft(q))
            }}
            disabled={saving}
          >
            <kbd>E</kbd> {editing ? '取消编辑' : '编辑'}
          </button>
          <button
            type="button"
            className="pbtn pbtn--dark pr-act-main"
            onClick={() => void save('confirmed')}
            disabled={saving}
          >
            <kbd>Enter</kbd> {saving ? '保存中…' : '确认并下一题'}
          </button>
          <button type="button" className="pbtn" onClick={() => void save('skipped')} disabled={saving}>
            <kbd>S</kbd> 跳过
          </button>

          <div className="pr-progress">
            <div className="pr-bar">
              <div
                className="pr-bar-fill"
                style={{ width: `${(done.length / Math.max(total, 1)) * 100}%` }}
              />
            </div>
            <span className="pr-progress-text">
              已确认 {confirmed} / {total}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function blankDraft(): Draft {
  return {
    stem: '',
    myAnswer: '',
    correctAnswer: '',
    knowledge: [],
    errorType: '',
    mastery: '已复核'
  }
}

function IconCheck() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}
