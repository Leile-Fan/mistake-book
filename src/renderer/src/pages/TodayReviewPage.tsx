/**
 * 今日复习 —— 孩子端。
 *
 * 到期的题一道一道过：先只给他题干，让他在纸上重做一遍，
 * 自己计时；写完了再翻答案，自己判对错。
 *
 * 判对判错不交给 AI，也不给老师看 —— 这一步只影响下次什么时候再考。
 * 说真话对他自己最有利，这是整个复盘体系能不能转起来的前提。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { QuestionRecord, StudentProfile } from '../../../shared/types'
import { Rich } from '../components/Tex'
import { daysBetween, addDays, planReview, todayStr, type ReviewPlan } from '../../../shared/review/schedule'
import { splitOptions } from '../../../shared/stem'
import { ChildTopBar } from '../components/ChildTopBar'
import './today-review.css'

interface Props {
  /** 今天到期要复习的题 */
  questions: QuestionRecord[]
  onSaved: () => Promise<void> | void
  onExit: () => void
  /* 顶栏那排 —— 每个孩子端页面都长一样 */
  students: StudentProfile[]
  activeIndex: number
  onSwitch: (i: number) => void
  onInbox: () => void
  inboxCount: number
  onParentMode: () => void
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function TodayReviewPage({
  questions,
  onSaved,
  onExit,
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount,
  onParentMode
}: Props) {
  /** 三个阶段的顶栏只差返回按钮上的字 */
  const bar = (backLabel: string) => (
    <ChildTopBar
      title="今日复习"
      students={students}
      activeIndex={activeIndex}
      onSwitch={onSwitch}
      onInbox={onInbox}
      inboxCount={inboxCount}
      onParentMode={onParentMode}
      onBack={onExit}
      backLabel={backLabel}
    />
  )
  /**
   * 同上：进页面时拍个快照。
   * 判完一道会让「今天到期」的列表变短，用实时 props 会跳题。
   */
  const [pool] = useState<QuestionRecord[]>(questions)

  const [index, setIndex] = useState(0)
  /**
   * doing   —— 在纸上做
   * checked —— 翻到答案，准备判对错
   * sched   —— 判完了，让他定下次什么时候再看
   */
  const [phase, setPhase] = useState<'doing' | 'checked' | 'sched'>('doing')
  /** 判完但还没落盘的那一次 —— 选完日子才算数 */
  const [pending, setPending] = useState<{ correct: boolean; plan: ReviewPlan } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<{ id: string; correct: boolean }[]>([])
  /** 跳过的不记录，但收尾页要说一声 */
  const [skipped, setSkipped] = useState(0)

  const total = pool.length
  const q = pool[index]
  const fm = q?.frontmatter
  const parsed = useMemo(() => (q ? splitOptions(q.body.stem) : { stem: '', options: [] }), [q])

  /* 每换一题，计时归零重新走 */
  useEffect(() => {
    setPhase('doing')
    setPending(null)
    setElapsed(0)
    setError('')
    const t = window.setInterval(() => setElapsed((n) => n + 1), 1000)
    return () => window.clearInterval(t)
  }, [index])

  const next = useCallback(async () => {
    if (index + 1 >= total) {
      setIndex(total)
      await onSaved()
      return
    }
    setIndex(index + 1)
  }, [index, total, onSaved])

  /** 判完先不写盘 —— 把系统排的日子摆给他看，他定下来才落盘 */
  const judge = useCallback(
    (correct: boolean) => {
      if (!q || saving) return
      const plan = planReview({ correct, reviewCount: fm?.review_count ?? 0 })
      setPending({ correct, plan })
      setPhase('sched')
    },
    [q, fm, saving]
  )

  /**
   * 定下下次哪天。传了 nextReview 就是孩子自己挑的，不传就是听系统的。
   */
  const confirm = useCallback(
    async (nextReview?: string) => {
      if (!q || saving || !pending) return
      setSaving(true)
      setError('')
      try {
        const r = await window.api.questions.review({
          filePath: q.filePath,
          correct: pending.correct,
          nextReview
        })
        if (!r?.ok) {
          setError(
            r?.code === 'conflict' ? '这道题在别处被改过了，先跳过再刷新一下' : (r?.message ?? '存不进去')
          )
          return
        }
        setResult((prev) => [...prev, { id: fm?.id ?? '', correct: pending.correct }])
        await next()
      } finally {
        setSaving(false)
      }
    },
    [q, fm, saving, pending, next]
  )

  /* ------------------------------ 收尾页 ------------------------------ */

  if (!total) {
    return (
      <div className="tr-root">
        {bar('回去')}
        <div className="tr-done">
          <span className="tr-done-mark">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#7B7469" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5V12l3 2" />
            </svg>
          </span>
          <h2 className="tr-done-title">今天没有要复习的</h2>
          <p className="tr-done-sub">
            复习按「1 天 → 3 天 → 7 天 → 15 天 → 30 天」排，
            <br />
            还没到时候的题不会来烦你。
          </p>
          <button type="button" className="tr-done-btn" onClick={onExit}>
            回首页
          </button>
        </div>
      </div>
    )
  }

  if (index >= total) {
    const right = result.filter((r) => r.correct).length
    const wrong = result.length - right
    return (
      <div className="tr-root">
        {bar('回首页')}
        <div className="tr-done">
          <span className={`tr-done-mark ${wrong === 0 ? '' : 'is-warm'}`}>
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke={wrong === 0 ? '#2E7D5B' : '#B06E22'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </span>
          <h2 className="tr-done-title">今天复习完了</h2>
          <p className="tr-done-sub">
            做了 {result.length} 道，对了 {right} 道{wrong > 0 ? `，错了 ${wrong} 道` : ''}。
            {skipped > 0 ? `还有 ${skipped} 道先放着了。` : ''}
            <br />
            {wrong > 0
              ? '错了的会排到明天，到时候再见一次。'
              : '全对，下次见它们的间隔会拉长一些。'}
          </p>
          <div className="tr-done-stats">
            <span className="tr-stat is-ok">对 {right}</span>
            <span className="tr-stat is-bad">错 {wrong}</span>
            {skipped > 0 && <span className="tr-stat">跳过 {skipped}</span>}
          </div>
          <button type="button" className="tr-done-btn" onClick={onExit}>
            回首页
          </button>
        </div>
      </div>
    )
  }

  /* ------------------------------ 复习页 ------------------------------ */

  const round = (fm?.review_count ?? 0) + 1
  const late = fm?.next_review ? daysBetween(fm.next_review, todayStr()) : 0

  return (
    <div className="tr-root">
      {bar('今天先到这')}

      <div className="tr-main">
        {/* 左：白纸 */}
        <div className="tr-paper">
          <div className="tr-paper-head">
            <span className="tr-paper-label">
              {fm?.subject}
              {fm?.chapter && fm.chapter !== '待确认' ? ` · ${fm.chapter}` : ''} · 第 {index + 1} 题
            </span>
            <span className="tr-round">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7.5V12l3 2" />
              </svg>
              <span>
                这是第 {round} 次复习{late > 1 ? ` · 晚了 ${late} 天` : ''}
              </span>
            </span>
          </div>

          <div className="tr-stem">
            <Rich text={parsed.stem} />
            {parsed.options.length > 0 && (
              <div className="tr-options">
                {parsed.options.map((o, i) => (
                  <div key={i} className="tr-option">
                    {o}
                  </div>
                ))}
              </div>
            )}
          </div>

          {phase === 'doing' ? (
            <>
              <div className="tr-no-answer">先别看答案，自己在纸上做一遍</div>
              <div className="tr-write-area">
                <span className="tr-write-icon">
                  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5z" />
                  </svg>
                </span>
                <div className="tr-write-title">在纸上写，写完了告诉我</div>
                <div className="tr-write-sub">对着纸算比在屏幕上划更接近考试</div>
              </div>
            </>
          ) : (
            <div className="tr-checked">
              <div className="tr-checked-label">标准答案</div>
              <div className="tr-checked-answer">
                {q.body.correctAnswer.trim() ? (
                  <Rich text={q.body.correctAnswer} />
                ) : (
                  <span className="tr-blank">这道题还没有标准答案</span>
                )}
              </div>
              {q.body.steps.trim() && (
                <>
                  <div className="tr-checked-label tr-checked-label--gap">解题步骤</div>
                  <div className="tr-checked-answer">
                    <Rich text={q.body.steps} />
                  </div>
                </>
              )}
              {q.body.insight.trim() && (
                <>
                  <div className="tr-checked-label tr-checked-label--gap">思路</div>
                  <div className="tr-checked-answer">
                    <Rich text={q.body.insight} />
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* 右：控制 */}
        <div className="tr-side">
          <div className="tr-timer">
            <span className="tr-timer-icon">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#1D514A" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="13" r="8" />
                <path d="M12 9v4l2.5 1.8" />
                <path d="M9 2.5h6" />
              </svg>
            </span>
            <div>
              <div className="tr-timer-num">{fmt(elapsed)}</div>
              <div className="tr-timer-label">从打开这道题开始算</div>
            </div>
          </div>

          {phase === 'doing' ? (
            <>
              <button
                type="button"
                className="tr-check-btn"
                onClick={() => setPhase('checked')}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                <span>我写完了，对答案</span>
              </button>
              <button
                type="button"
                className="tr-skip-btn"
                onClick={() => {
                  setSkipped((n) => n + 1)
                  void next()
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6F7C78" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h13" />
                  <path d="M13 6l6 6-6 6" />
                </svg>
                <span>还没想好，先放一放</span>
              </button>
            </>
          ) : phase === 'sched' && pending ? (
            <ScheduleChoice
              pending={pending}
              saving={saving}
              onPick={(date) => void confirm(date)}
            />
          ) : (
            <>
              <div className="tr-judge-hint">做对了吗？自己判就行，没别人看</div>
              <button
                type="button"
                className="tr-judge tr-judge--ok"
                disabled={saving}
                onClick={() => void judge(true)}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                做对了
              </button>
              <button
                type="button"
                className="tr-judge tr-judge--bad"
                disabled={saving}
                onClick={() => void judge(false)}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M6 6l12 12" />
                  <path d="M18 6L6 18" />
                </svg>
                做错了
              </button>
            </>
          )}

          {error && <div className="tr-error">{error}</div>}

          <div className="tr-note">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1D514A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
              <circle cx="12" cy="12" r="9" />
              <path d="M12 16v-4" />
              <path d="M12 8h.01" />
            </svg>
            <div className="tr-note-text">
              做对做错只影响下次什么时候再复习，
              <br />
              不扣分，也不会有记录给老师看。
            </div>
          </div>

          <div className="tr-queue">
            <div className="tr-queue-head">
              <div className="tr-queue-title">
                今天还有 {Math.max(0, total - index - 1)} 道
              </div>
            </div>
            <div className="tr-queue-row">
              {pool.map((_, i) => (
                <div
                  key={i}
                  className={`tr-qchip ${i === index ? 'is-cur' : ''} ${
                    i < index ? 'is-done' : ''
                  }`}
                >
                  {i < index ? '✓' : `第 ${i + 1} 题`}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* --------------------------------- 定下次什么时候 --------------------------------- */

/**
 * 判完对错的那一下：系统给个日子，他点头或者自己改。
 *
 * 主按钮就是系统建议 —— 不想动脑的直接点它；
 * 多这一次点击，换的是「什么时候再看是我自己定的」。
 */
function ScheduleChoice({
  pending,
  saving,
  onPick
}: {
  pending: { correct: boolean; plan: ReviewPlan }
  saving: boolean
  onPick: (nextReview?: string) => void
}) {
  const { correct, plan } = pending
  const mastered = plan.status === '已掌握'
  const today = todayStr()
  const systemDays = mastered ? 0 : plan.intervalDays

  // 和系统建议重复的那个不放，省得两个按钮一个意思
  const alternates: { label: string; days: number }[] = []
  if (systemDays !== 1) alternates.push({ label: '明天', days: 1 })
  if (systemDays !== 7) alternates.push({ label: '一周后', days: 7 })

  return (
    <div className="tr-sched">
      <div className={`tr-sched-mark ${correct ? 'is-ok' : 'is-bad'}`}>
        {correct ? (
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        ) : (
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M6 6l12 12" />
            <path d="M18 6L6 18" />
          </svg>
        )}
      </div>

      <div className="tr-sched-title">{correct ? '做对了' : '又错了'}</div>
      <p className="tr-sched-sub">
        {mastered
          ? '连对这么多次，这道题可以放下了'
          : correct
            ? `${systemDays} 天后再见一次，记得最牢`
            : '错了就早点再见一面'}
      </p>

      <button
        type="button"
        className="tr-sched-main"
        disabled={saving}
        onClick={() => onPick()}
      >
        {saving ? '正在存…' : mastered ? '就听你的 · 先放起来' : `就听你的 · ${systemDays} 天后`}
      </button>

      {alternates.length > 0 && (
        <>
          <div className="tr-sched-or">或者你自己定</div>
          <div className="tr-sched-row">
            {alternates.map((a) => (
              <button
                key={a.days}
                type="button"
                disabled={saving}
                onClick={() => onPick(addDays(today, a.days))}
              >
                {a.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/* ---------------------------------- 零件 ---------------------------------- */


