/**
 * 我的错题本 —— 孩子端。
 *
 * 这是他能「看见自己有多少存粮」的地方：一道一道摆出来，
 * 哪些还没学会、哪些已经会了，下次什么时候再见。
 *
 * 勾几道就能去做一本错题集，打出来装进错题夹。
 */
import { useEffect, useMemo, useState } from 'react'
import type { QuestionRecord, StudentProfile } from '../../../shared/types'
import { Rich } from '../components/Tex'
import { dueLabel, todayStr } from '../../../shared/review/schedule'
import { splitOptions, tidyStem } from '../../../shared/stem'
import { QuestionDetailPage } from './QuestionDetailPage'
import { ChildTopBar } from '../components/ChildTopBar'
import './my-library.css'

interface Props {
  questions: QuestionRecord[]
  studentName: string
  onExit: () => void
  /** 挑了题 → 去做错题集 */
  onMakeWorkbook: (ids: string[]) => void
  onParentMode: () => void
  /** 详情页让 AI 讲过题之后，刷新题库 */
  onReload: () => Promise<void> | void
  /* 顶栏那排 —— 每个孩子端页面都长一样 */
  students: StudentProfile[]
  activeIndex: number
  onSwitch: (i: number) => void
  onInbox: () => void
  inboxCount: number
}

type StatusFilter = '' | 'learning' | 'mastered'

const STATUS_TAG: Record<string, { text: string; cls: string }> = {
  待复核: { text: '待复盘', cls: 'is-warm' },
  已复核: { text: '复习中', cls: 'is-blue' },
  需再练: { text: '需再练', cls: 'is-warm' },
  已掌握: { text: '已经会了', cls: 'is-ok' }
}

/** 圆点颜色：按下次复习的紧迫程度 */
function dotClass(q: QuestionRecord): string {
  const fm = q.frontmatter
  if (fm.status === '已掌握') return 'is-ok'
  if (!fm.next_review) return 'is-wait'
  return fm.next_review <= todayStr() ? 'is-now' : 'is-ok'
}

export function MyLibraryPage({
  questions,
  studentName,
  onExit,
  onMakeWorkbook,
  onParentMode,
  onReload,
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount
}: Props) {
  const [subject, setSubject] = useState('')
  const [status, setStatus] = useState<StatusFilter>('')
  const [knowledge, setKnowledge] = useState('')
  /** 关键词搜索：题干 / 知识点 / 章节 / 来源 */
  const [keyword, setKeyword] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  /** 批量生成解析：进行中 / 进度 / 结果 */
  const [explaining, setExplaining] = useState(false)
  const [explainProgress, setExplainProgress] = useState<{ done: number; total: number } | null>(
    null
  )
  const [explainMsg, setExplainMsg] = useState('')

  useEffect(() => {
    return window.api.questions.onExplainProgress((p) => {
      setExplainProgress({ done: p.done, total: p.total })
    })
  }, [])
  /**
   * 详情页开的是哪一道。
   * 存 id 不存对象 —— AI 讲完题会重新拉题库，存对象的话详情页还看着旧数据。
   */
  const [openedId, setOpenedId] = useState<string | null>(null)
  const opened = useMemo(
    () => (openedId ? (questions.find((q) => q.frontmatter.id === openedId) ?? null) : null),
    [questions, openedId]
  )

  /* ------------------------------ 统计 ------------------------------ */

  const total = questions.length

  const thisMonth = useMemo(() => {
    const prefix = todayStr().slice(0, 7)
    return questions.filter((q) => q.frontmatter.created_at.slice(0, 7) === prefix).length
  }, [questions])

  const subjectCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions) {
      const s = q.frontmatter.subject
      m.set(s, (m.get(s) ?? 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [questions])

  /** 当前科目下各类计数，筛选按钮上要用 */
  const counts = useMemo(() => {
    const base = subject ? questions.filter((q) => q.frontmatter.subject === subject) : questions
    return {
      all: base.length,
      learning: base.filter((q) => q.frontmatter.status !== '已掌握').length,
      mastered: base.filter((q) => q.frontmatter.status === '已掌握').length
    }
  }, [questions, subject])

  const knowledgeList = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions) {
      for (const k of q.frontmatter.knowledge) m.set(k, (m.get(k) ?? 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)
  }, [questions])

  /* ------------------------------ 筛选 ------------------------------ */

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return questions.filter((q) => {
      const fm = q.frontmatter
      if (subject && fm.subject !== subject) return false
      if (status === 'mastered' && fm.status !== '已掌握') return false
      if (status === 'learning' && fm.status === '已掌握') return false
      if (knowledge && !fm.knowledge.includes(knowledge)) return false

      // 模糊搜索：题干 / 知识点 / 章节 / 来源 / 答案，命中任意一处就算
      if (kw) {
        const hay = [
          q.body.stem,
          q.body.correctAnswer,
          q.body.insight,
          fm.knowledge.join(' '),
          fm.chapter,
          fm.source,
          fm.question_type
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [questions, subject, status, knowledge, keyword])

  const pickedIds = useMemo(
    () => questions.filter((q) => picked.has(q.frontmatter.id)).map((q) => q.frontmatter.id),
    [questions, picked]
  )

  /**
   * 批量生成解析。
   * 只挑「还没有解析」的题 —— 已经有解析的多半是家长手改过，重生成会把它冲掉。
   */
  async function explainPicked() {
    const pickedQuestions = questions.filter((q) => picked.has(q.frontmatter.id))

    /**
     * 该不该（重新）生成：
     *   · 没解析 → 生成
     *   · 有解析，但通篇是 `a^2` 这种纯文本上标、一个 $ 都没有 → 旧格式，重新生成
     *   · 其余（已经有 LaTeX 的）→ 跳过，别冲掉家长改过的内容
     */
    const needsWork = (q: (typeof questions)[number]): boolean => {
      const steps = q.body.steps
      if (!steps.trim()) return true
      return /[\^_]/.test(steps) && !steps.includes('$')
    }

    const targets = pickedQuestions.filter(needsWork)
    const skipped = pickedQuestions.length - targets.length

    if (!targets.length) {
      setExplainMsg(`这 ${skipped} 道题的解析都已经是新格式了`)
      return
    }

    setExplaining(true)
    setExplainMsg('')
    setExplainProgress({ done: 0, total: targets.length })
    try {
      const r = await window.api.questions.explainBatch(targets.map((q) => q.filePath))
      if (!r.ok) {
        setExplainMsg(r.message)
        return
      }
      const ok = r.results.filter((x) => x.ok).length
      const fail = r.results.length - ok
      setExplainMsg(
        `生成完成：${ok} 道成功${fail ? `，${fail} 道失败` : ''}${skipped ? `（跳过 ${skipped} 道已有解析的）` : ''}`
      )
      await onReload()
    } catch (err) {
      setExplainMsg(`生成失败：${(err as Error).message}`)
    } finally {
      setExplaining(false)
      setExplainProgress(null)
    }
  }

  function toggle(id: string): void {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  /** 手动标记「已学会」/ 取消 —— 不用等五次复习 */
  async function toggleMastered(q: QuestionRecord): Promise<void> {
    const mastered = q.frontmatter.status === '已掌握'
    await window.api.questions.setMastered({ filePath: q.filePath, mastered: !mastered })
    await onReload()
  }

  /* ------------------------------ 渲染 ------------------------------ */

  return (
    <div className="ml-root">
      <ChildTopBar
        students={students}
        activeIndex={activeIndex}
        onSwitch={onSwitch}
        onInbox={onInbox}
        inboxCount={inboxCount}
        onParentMode={onParentMode}
        onBack={onExit}
        backLabel="回首页"
      />

      <div className="ml-main">
        {total === 0 ? (
          <div className="ml-empty">
            <span className="ml-empty-mark">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 6.5C10.5 5 8 4.2 5.5 4.2c-.8 0-1.5.1-2 .3v14.4c.5-.2 1.2-.3 2-.3 2.5 0 5 .8 6.5 2.3" />
                <path d="M12 6.5c1.5-1.5 4-2.3 6.5-2.3.8 0 1.5.1 2 .3v14.4c-.5-.2-1.2-.3-2-.3-2.5 0-5 .8-6.5 2.3" />
                <path d="M12 6.5v14.4" />
              </svg>
            </span>
            <p className="ml-empty-title">还没有错题</p>
            <p className="ml-empty-sub">
              {studentName} 拍的题核对完之后，
              <br />
              会一道一道收到这里来。
            </p>
          </div>
        ) : (
          <>
            {/* 科目 */}
            <div className="ml-subjects">
              <button
                type="button"
                className={`ml-subj ${subject === '' ? 'is-on' : ''}`}
                onClick={() => {
                  setSubject('')
                  setKnowledge('')
                }}
              >
                <span>全部</span>
                <em>{total}</em>
              </button>
              {subjectCounts.map(([name, n]) => (
                <button
                  key={name}
                  type="button"
                  className={`ml-subj ${subject === name ? 'is-on' : ''}`}
                  onClick={() => {
                    setSubject(subject === name ? '' : name)
                    setKnowledge('')
                  }}
                >
                  <span>{name}</span>
                  <em>{n}</em>
                </button>
              ))}
            </div>

            {/* 状态筛选 */}
            <div className="ml-filters">
              <button
                type="button"
                className={`ml-f ${status === '' ? 'is-on' : ''}`}
                onClick={() => setStatus('')}
              >
                全部 {counts.all}
              </button>
              <button
                type="button"
                className={`ml-f ${status === 'learning' ? 'is-on' : ''}`}
                onClick={() => setStatus('learning')}
              >
                还没学会 {counts.learning}
              </button>
              <button
                type="button"
                className={`ml-f ${status === 'mastered' ? 'is-on' : ''}`}
                onClick={() => setStatus('mastered')}
              >
                已经会了 {counts.mastered}
              </button>

              <label className="ml-f-right ml-f-search">
                <input
                  type="text"
                  className="ml-search-input"
                  placeholder="搜题：题干 / 知识点 / 章节"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
                {keyword && (
                  <button
                    type="button"
                    className="ml-search-clear"
                    onClick={() => setKeyword('')}
                    title="清空搜索"
                  >
                    ×
                  </button>
                )}
              </label>

              <label className="ml-f-right">
                <select
                  value={knowledge}
                  onChange={(e) => setKnowledge(e.target.value)}
                  className="ml-knowledge-select"
                >
                  <option value="">按知识点看</option>
                  {knowledgeList.map(([k, n]) => (
                    <option key={k} value={k}>
                      {k}（{n}）
                    </option>
                  ))}
                </select>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </label>
            </div>

            {/* 卡片网格 */}
            <div className="ml-grid">
              {filtered.map((q) => {
                const fm = q.frontmatter
                const { stem } = splitOptions(q.body.stem)
                const tidy = tidyStem(stem)
                const statusTag = STATUS_TAG[fm.status] ?? STATUS_TAG.待复核
                const on = picked.has(fm.id)
                return (
                  <div
                    key={fm.id}
                    className={`ml-card ${on ? 'is-picked' : ''}`}
                    onClick={() => setOpenedId(fm.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setOpenedId(fm.id)
                    }}
                  >
                    <div className="ml-c-top">
                      <span className="ml-c-tag">{fm.knowledge[0] ?? fm.chapter}</span>
                      <span className={`ml-c-tag ${statusTag.cls}`}>{statusTag.text}</span>
                      {fm.printed_at && (
                        <span
                          className="ml-c-tag is-print"
                          title={`最后一次打印：${fm.printed_at}`}
                        >
                          已打印
                        </span>
                      )}
                      <button
                        type="button"
                        className={`ml-pick ${on ? 'is-on' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          toggle(fm.id)
                        }}
                        title={on ? '取消挑这道' : '挑这道'}
                      >
                        {on && (
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 12.5l4.5 4.5L19 7.5" />
                          </svg>
                        )}
                      </button>
                    </div>

                    {/* 不在这里截字符串 —— 会把 $…$ 公式切两半，露出原始的美元符。
                        卡片高度靠 CSS 的 line-clamp 兜住 */}
                    <div className="ml-c-stem">
                      <Rich text={tidy} />
                    </div>

                    <div className="ml-c-foot">
                      <span className={`ml-c-dot ${dotClass(q)}`} />
                      <span className="ml-c-src">
                        {fm.source || fm.subject} · {dueLabel(fm.next_review)}
                      </span>
                      <button
                        type="button"
                        className={`ml-master ${fm.status === '已掌握' ? 'is-on' : ''}`}
                        onClick={(e) => {
                          e.stopPropagation()
                          void toggleMastered(q)
                        }}
                        title={
                          fm.status === '已掌握'
                            ? '取消已学会，明天重新进复习'
                            : '标为已学会，不用再复习'
                        }
                      >
                        {fm.status === '已掌握' ? '取消已学会' : '标为已学会'}
                      </button>
                    </div>
                  </div>
                )
              })}
              {!filtered.length && (
                <div className="ml-no-match">这个筛选条件下没有题</div>
              )}
            </div>

            {/* 底部条 */}
            <div className={`ml-bar ${picked.size ? 'is-on' : ''}`}>
              <div className="ml-bar-text">
                {explainMsg
                  ? explainMsg
                  : explainProgress
                    ? `正在生成解析 ${explainProgress.done} / ${explainProgress.total}…`
                    : picked.size
                      ? `已经挑了 ${picked.size} 道，可以做成一本小错题集`
                      : '勾几道题，可以做成一本小错题集打出来'}
              </div>
              <button
                type="button"
                className="ml-bar-btn ml-bar-btn--ghost"
                disabled={!picked.size || explaining}
                onClick={() => void explainPicked()}
                title="给还没解析的题批量生成详解，详解版打印才有内容"
              >
                <span>{explaining ? '生成中…' : '生成解析'}</span>
              </button>
              <button
                type="button"
                className="ml-bar-btn"
                disabled={!picked.size || explaining}
                onClick={() => onMakeWorkbook(pickedIds)}
              >
                <span>做错题集</span>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16403C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h13" />
                  <path d="M12.5 6l6 6-6 6" />
                </svg>
              </button>
            </div>
          </>
        )}
      </div>

      {opened && (
        <div className="ml-detail-layer">
          <QuestionDetailPage
            q={opened}
            picked={picked.has(opened.frontmatter.id)}
            onPick={() => toggle(opened.frontmatter.id)}
            onBack={() => setOpenedId(null)}
            onReload={onReload}
          />
        </div>
      )}
    </div>
  )
}
