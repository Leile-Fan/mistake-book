/**
 * 认知复盘（元认知复盘）—— 孩子端。
 *
 * 一道错题进来，先别急着看答案。问他一件事：
 * 「你当时是什么情况？」选了「中途卡住」，就再问「具体卡在哪」。
 *
 * 这一步的价值不在答案，在让他自己说出卡在哪 —— 说得出，下次才可能绕过去。
 * 选完自动进下一题，全程不摸「保存」按钮。
 *
 * 2026-11-23 改版：
 *   · 题干按「题号 / 主题干 / 小问」分层，填空补下划线
 *   · 「你当时写的」逐空可改、逐空判对错
 *   · 标准答案区先给 AI 思路和考点，答案要再点一次才露出来
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Hint, QuestionRecord, StudentProfile } from '../../../shared/types'
import { Rich } from '../components/Tex'
import {
  splitOptions,
  parseStemParts,
  splitAnswerParts,
  formatAnswerParts,
  judgeAnswerParts,
  type AnswerPart,
  type AnswerVerdict
} from '../../../shared/stem'
import { ChildTopBar } from '../components/ChildTopBar'
import './reflect.css'

interface Props {
  /** 待复盘的题（status === 待复核） */
  questions: QuestionRecord[]
  studentName: string
  /** 复盘写回了盘，让 App 重新拉题库 */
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

/** 第一问：当时是什么情况 */
const SITUATIONS = [
  { key: '完全不会', hint: '连题目都没看懂，或者根本没思路' },
  { key: '中途卡住', hint: '动笔了，做到一半不知道下一步' },
  { key: '算错了', hint: '思路是对的，算到最后发现错了' },
  { key: '时间不够', hint: '会做，但没时间做完或没检查' },
  { key: '看错题', hint: '题本身会，是题看错了' }
] as const

/** 第二问：具体卡在哪 —— 按第一问给不同选项 */
const BLOCKING: Record<string, string[]> = {
  完全不会: ['连题目问什么都没搞清', '不知道该用哪个知识点', '公式 / 定义记不住', '根本不知道从哪下手'],
  中途卡住: ['列不出关系式', '算到一半不知道下一步', '想不出辅助线 / 变形', '卡在一个具体计算上'],
  算错了: ['符号写错', '数字抄错', '跳步算错了', '单位 / 小数点错'],
  时间不够: ['前面几题花太久', '这道题想了太久', '没时间检查'],
  看错题: ['看漏了一个条件', '问的是什么看错了', '单位 / 范围没注意', '把题目理解反了']
}

/** 标准答案区的四种状态 */
type HintView =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | {
      state: 'ok'
      approach: { text: string; why: string }[]
      knowledge: { name: string; note: string }[]
      answers: { no: string; value: string }[]
      verdicts: { no: string; correct: boolean; note: string }[]
    }
  /** 题库里已经存过解析（以前「想搞懂」写的），直接展示，不再花钱 */
  | { state: 'stored'; insight: string; extend: string }

export function ReflectPage({
  questions,
  studentName,
  onSaved,
  onExit,
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount,
  onParentMode
}: Props) {
  /** 返回的行为和文案每个阶段不一样，其余那排是固定的 */
  const bar = (onBack: () => void, backLabel: string) => (
    <ChildTopBar
      title="认知复盘"
      students={students}
      activeIndex={activeIndex}
      onSwitch={onSwitch}
      onInbox={onInbox}
      inboxCount={inboxCount}
      onParentMode={onParentMode}
      onBack={onBack}
      backLabel={backLabel}
    />
  )
  /**
   * 进页面时把题库拍个快照。
   * 保存一道题会让 App 重新拉题库，这份 props 会把已复盘的题摘掉 ——
   * 直接用它的话，刚复盘完一道，列表就短一截，序号和总数都会乱。
   */
  const [pool] = useState<QuestionRecord[]>(questions)

  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<'situation' | 'blocking' | 'understand'>('situation')
  const [situation, setSituation] = useState('')
  const [deep, setDeep] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  /** 勾了「想搞懂」后现场生成的解析 */
  const [explain, setExplain] = useState<
    | { state: 'idle' }
    | { state: 'loading' }
    | {
        state: 'ok'
        steps: { text: string; why: string }[]
        insight: string
        fork: string
        cardTitle?: string
        cardNote?: string
      }
    | { state: 'error'; message: string }
  >({ state: 'idle' })
  const [showAnswer, setShowAnswer] = useState(false)
  /** 复盘完的题数 + 每题的选择，收尾页要用 */
  const [done, setDone] = useState<
    { id: string; situation: string; blocking: string }[]
  >([])

  /* ---------- 本页新增：答案编辑 + 逐空判定 + AI 引导解析 ---------- */

  /** null = 学生答案没有 (1)(2) 这类标记，按整段编辑 */
  const [answers, setAnswers] = useState<AnswerPart[] | null>(null)
  const [answerWhole, setAnswerWhole] = useState('')
  const [baseMtime, setBaseMtime] = useState(0)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveMsg, setSaveMsg] = useState('')
  /** 改过的空不再用 AI 的旧判定 */
  const [edited, setEdited] = useState<Record<string, boolean>>({})
  const [correctText, setCorrectText] = useState('')
  const [hint, setHint] = useState<HintView>({ state: 'idle' })

  /** 防并发：切题或重跑时，旧请求的结果直接丢掉 */
  const hintSeq = useRef(0)
  /** 已写盘的学生答案，避免 blur + Enter 重复写 */
  const lastSaved = useRef('')
  /** mtime 用 ref —— setState 是异步的，连续保存会拿旧值撞冲突 */
  const mtimeRef = useRef(0)

  const total = pool.length
  const q = pool[index]
  const fm = q?.frontmatter
  const parsed = useMemo(() => (q ? splitOptions(q.body.stem) : { stem: '', options: [] }), [q])
  const stemParsed = useMemo(() => parseStemParts(parsed.stem), [parsed.stem])

  const localVerdicts = useMemo(
    () => (answers ? judgeAnswerParts(answers, correctText) : {}),
    [answers, correctText]
  )

  // 换题就把这一题的临时状态清干净
  useEffect(() => {
    setPhase('situation')
    setSituation('')
    setDeep(false)
    setShowAnswer(false)
    setError('')
    setExplain({ state: 'idle' })
    setSaveState('idle')
    setSaveMsg('')
    setEdited({})
    setHint({ state: 'idle' })

    const current = pool[index]
    if (!current) return
    setAnswers(splitAnswerParts(current.body.myAnswer))
    setAnswerWhole(current.body.myAnswer.trim())
    setCorrectText(current.body.correctAnswer)
    setBaseMtime(current.mtimeMs)
    mtimeRef.current = current.mtimeMs
    lastSaved.current = current.body.myAnswer.trim()
  }, [index, pool])

  /** 让 AI 写「思路 + 考点 + 逐空判定」。答案会一起拿到，但界面先藏着。 */
  const runHint = useCallback(async (target: QuestionRecord | undefined) => {
    if (!target) return
    const seq = ++hintSeq.current
    setHint({ state: 'loading' })
    try {
      const r = await window.api.questions.hint(target.filePath)
      if (seq !== hintSeq.current) return
      if (!r?.ok) {
        setHint({ state: 'error', message: r?.message ?? 'AI 没写出来' })
        return
      }
      const h: Hint = r.hint
      setHint({
        state: 'ok',
        approach: h.approach,
        knowledge: h.knowledge,
        answers: h.answers,
        verdicts: h.verdicts
      })
      if (r.mtimeMs) {
        mtimeRef.current = r.mtimeMs
        setBaseMtime(r.mtimeMs)
      }
      if (h.full_answer.trim()) {
        setCorrectText((prev) => (prev.trim() ? prev : h.full_answer))
      }
    } catch (err) {
      if (seq === hintSeq.current) {
        setHint({ state: 'error', message: (err as Error).message })
      }
    }
  }, [])

  // 每道题第一次打开：题库里没解析就让 AI 写一份，写好了存回去，下次不再花钱
  useEffect(() => {
    const current = pool[index]
    if (!current) return
    hintSeq.current++
    const storedInsight = current.body.insight.trim()
    const storedExtend = current.body.extend.trim()
    if (storedInsight || storedExtend) {
      setHint({ state: 'stored', insight: current.body.insight, extend: current.body.extend })
      return
    }
    void runHint(current)
    // 只跟题走；runHint 是稳定的
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, pool])

  /** 让 AI 写这道题的解析 —— 顺带补上「详解版」打印要用的步骤和思路 */
  const runExplain = useCallback(async (target: QuestionRecord | undefined) => {
    if (!target) return
    setExplain({ state: 'loading' })
    try {
      const r = await window.api.questions.explain(target.filePath)
      if (!r?.ok) {
        setExplain({ state: 'error', message: r?.message ?? 'AI 没写出来' })
        return
      }
      setExplain({
        state: 'ok',
        steps: r.steps ?? [],
        insight: r.insight ?? '',
        fork: r.fork ?? '',
        cardTitle: r.cardTitle,
        cardNote: r.cardNote
      })
      // 深度解析写回的是同一份 insight，左边就不用再跑一遍引导解析了
      setHint((prev) =>
        prev.state === 'ok'
          ? prev
          : { state: 'stored', insight: r.insight ?? '', extend: '' }
      )
    } catch (err) {
      setExplain({ state: 'error', message: (err as Error).message })
    }
  }, [])

  const save = useCallback(
    async (blockingStep: string | undefined, deepReview: boolean, situationKey: string) => {
      if (!q) return
      setSaving(true)
      setError('')
      try {
        const r = await window.api.questions.reflect({
          filePath: q.filePath,
          situation: situationKey,
          blockingStep,
          deepReview
        })
        if (!r?.ok) {
          setError(
            r?.code === 'conflict'
              ? '这道题在别处被改过了，刷新一下再试'
              : (r?.message ?? '存不进去')
          )
          return false
        }
        setDone((prev) => [
          ...prev,
          { id: fm?.id ?? '', situation: situationKey, blocking: blockingStep ?? '' }
        ])
        return true
      } finally {
        setSaving(false)
      }
    },
    [q, fm]
  )

  /* ------------------------------ 答案编辑 ------------------------------ */

  const persistAnswer = useCallback(
    async (next: AnswerPart[] | null, whole: string) => {
      if (!q) return
      const text = next ? formatAnswerParts(next) : whole.trim()
      // 只比内容不比格式：原文件里是空格分隔，拆分后写回是换行分隔，
      // 点进输入框再点出来不该算「改过」
      const bare = (s: string): string => s.replace(/\s+/g, '')
      if (bare(text) === bare(lastSaved.current)) return
      setSaveState('saving')
      setSaveMsg('')
      try {
        const r = await window.api.questions.save({
          filePath: q.filePath,
          frontmatter: {},
          body: { myAnswer: text },
          expectedMtime: mtimeRef.current
        })
        if (!r?.ok) {
          setSaveState('error')
          setSaveMsg(
            r?.code === 'conflict' ? '文件被别处改过了，刷新后再改' : (r?.message ?? '存不进去')
          )
          return
        }
        if (r.mtimeMs) {
          mtimeRef.current = r.mtimeMs
          setBaseMtime(r.mtimeMs)
        }
        lastSaved.current = text
        setSaveState('saved')
        window.setTimeout(() => {
          setSaveState((s) => (s === 'saved' ? 'idle' : s))
        }, 1600)
      } catch (err) {
        setSaveState('error')
        setSaveMsg((err as Error).message)
      }
    },
    [q, baseMtime]
  )

  function updatePart(i: number, text: string): void {
    if (!answers) return
    const target = answers[i]
    setEdited((prev) => ({ ...prev, [target.no]: true }))
    setAnswers(answers.map((p, idx) => (idx === i ? { ...p, text } : p)))
  }

  function updateWhole(text: string): void {
    setAnswerWhole(text)
  }

  /** AI 有时把编号写成「（1）」「第 1 空」，统一抽成数字再对 */
  const bareNo = (s: string): string => s.replace(/[^0-9]/g, '')

  function verdictOf(no: string): { verdict: AnswerVerdict; note: string } {
    // 改过的空不再信 AI 对旧文本的判定
    if (!edited[no] && hint.state === 'ok') {
      const v = hint.verdicts.find((x) => bareNo(x.no) === bareNo(no))
      if (v) return { verdict: v.correct ? 'correct' : 'wrong', note: v.note }
    }
    return { verdict: localVerdicts[no] ?? 'unknown', note: '' }
  }

  /** 第一问选完 → 进第二问 */
  function pickSituation(key: string): void {
    setSituation(key)
    setPhase('blocking')
  }

  /** 第二问选完 → 保存；勾了「想搞懂」就翻到答案页，同时让 AI 写解析 */
  async function pickBlocking(text: string | null): Promise<void> {
    if (!q || saving) return
    const ok = await save(text ?? undefined, deep, situation)
    if (!ok) return
    if (deep) {
      setPhase('understand')
      setShowAnswer(true)
      void runExplain(q)
      return
    }
    next()
  }

  function next(): void {
    if (index + 1 >= total) {
      setIndex(total) // 越界 = 收尾页
      void onSaved()
      return
    }
    setIndex(index + 1)
  }

  async function finishEarly(): Promise<void> {
    await onSaved()
    onExit()
  }

  /* ------------------------------ 收尾页 ------------------------------ */

  if (!total) {
    return (
      <div className="rf-root">
        {bar(onExit, '回去')}
        <div className="rf-done">
          <DoneMark />
          <h2 className="rf-done-title">没有要复盘的题</h2>
          <p className="rf-done-sub">
            新拍的题核对完会出现在这里。
            <br />
            每道题花 30 秒想清楚「当时为什么错」，比再做十道更有用。
          </p>
          <button type="button" className="rf-done-btn" onClick={onExit}>
            回首页
          </button>
        </div>
      </div>
    )
  }

  if (index >= total) {
    return (
      <div className="rf-root">
        {bar(() => void finishEarly(), '回去')}
        <div className="rf-done">
          <DoneMark />
          <h2 className="rf-done-title">
            {studentName}，今天 {done.length} 道题都复盘完了
          </h2>
          <p className="rf-done-sub">
            明天有 {done.length} 道要复习。
            <br />
            到时候不用看答案，自己在纸上重做一遍。
          </p>
          {done.length > 0 && (
            <div className="rf-done-list">
              {countBy(done.map((d) => d.situation)).map(([k, n]) => (
                <span key={k} className="rf-done-chip">
                  {k} · {n}
                </span>
              ))}
            </div>
          )}
          <button type="button" className="rf-done-btn" onClick={() => void finishEarly()}>
            回首页
          </button>
        </div>
      </div>
    )
  }

  /* ------------------------------ 答题页 ------------------------------ */

  const opts = BLOCKING[situation] ?? []
  const remainSec = (total - index) * 30

  let rightCount = 0
  let judgedCount = 0
  if (answers) {
    for (const p of answers) {
      const v = verdictOf(p.no).verdict
      if (v === 'correct') {
        rightCount++
        judgedCount++
      } else if (v === 'wrong') {
        judgedCount++
      }
    }
  }

  const hasAnswer = Boolean(answers && answers.some((p) => p.text.trim())) || Boolean(answerWhole.trim())

  return (
    <div className="rf-root">
      {bar(() => void finishEarly(), '先不做了')}

      <div className="rf-progress">
        <div className="rf-steps">
          {pool.map((_, i) => (
            <button
              key={i}
              type="button"
              className={`rf-step ${i === index ? 'is-cur' : ''}`}
              title={`跳到第 ${i + 1} 题`}
              onClick={() => setIndex(i)}
            >
              {i + 1}
            </button>
          ))}
        </div>
        <span className="rf-progress-total">共 {total} 题</span>

        <div className="rf-progress-right">
          <button
            type="button"
            className="rf-next-lite"
            disabled={saving}
            onClick={next}
          >
            {index + 1 >= total ? '做完这题' : '下一题'}
            <ArrowIcon />
          </button>
          <div className="rf-timeleft">还剩约 {Math.max(1, Math.round(remainSec / 60))} 分钟</div>
        </div>
      </div>

      <div className="rf-main">
        {/* 左：题目卡 */}
        <div className="rf-card">
          <div className="rf-qhead">
            <span className="rf-tag">
              {fm?.subject} · {fm?.chapter || '待确认'}
            </span>
            <span className="rf-tag-plain">{fm?.question_type}</span>
            <span className="rf-qnum">{fm?.source}</span>
          </div>

          <div className="rf-stem">
            {stemParsed.number && <div className="rf-qno">第 {stemParsed.number} 题</div>}
            {stemParsed.parts.map((p, i) =>
              p.no ? (
                <div className="rf-stem-sub" key={`sub-${i}`}>
                  <span className="rf-stem-subno">({p.no})</span>
                  <span className="rf-stem-subtext">
                    <RichWithBlanks text={p.text} />
                  </span>
                </div>
              ) : (
                <div className="rf-stem-intro" key={`intro-${i}`}>
                  <RichWithBlanks text={p.text} />
                </div>
              )
            )}
            {parsed.options.length > 0 && (
              <div className="rf-options">
                {parsed.options.map((o, i) => (
                  <div key={i} className="rf-option">
                    <Rich text={o} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 你当时写的 —— 可改、逐空判对错 */}
          <div className={`rf-answer-block ${hasAnswer ? '' : 'is-empty'}`}>
            <div className="rf-ab-head">
              <div className="rf-ab-label">
                <CrossIcon />
                你当时写的
              </div>
              {judgedCount > 0 && (
                <span className={`rf-ab-score ${rightCount === judgedCount ? 'is-good' : ''}`}>
                  {rightCount} / {judgedCount} 对
                </span>
              )}
              {saveState === 'saving' && <span className="rf-ab-save">存…</span>}
              {saveState === 'saved' && <span className="rf-ab-save is-ok">已存</span>}
              {saveState === 'error' && (
                <span className="rf-ab-save is-bad" title={saveMsg}>
                  {saveMsg}
                </span>
              )}
            </div>

            {answers ? (
              <div className="rf-ab-list">
                {answers.map((p, i) => {
                  const v = verdictOf(p.no)
                  return (
                    <div className="rf-ab-row" key={`${p.no}-${i}`}>
                      <span className="rf-ab-no">({p.no})</span>
                      <input
                        className="rf-ab-input"
                        value={p.text}
                        spellCheck={false}
                        placeholder="没写"
                        onChange={(e) => updatePart(i, e.target.value)}
                        onBlur={() => void persistAnswer(answers, answerWhole)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            ;(e.target as HTMLInputElement).blur()
                          }
                        }}
                      />
                      <VerdictMark verdict={v.verdict} note={v.note} />
                    </div>
                  )
                })}
              </div>
            ) : (
              <textarea
                className="rf-ab-input rf-ab-input--whole"
                rows={2}
                value={answerWhole}
                spellCheck={false}
                placeholder={hasAnswer ? '' : '没写的话，可以在这里补上'}
                onChange={(e) => updateWhole(e.target.value)}
                onBlur={() => void persistAnswer(null, answerWhole)}
              />
            )}
            {answers && (
              <div className="rf-ab-foot">
                可以直接改 —— 识别错了、或者当时没写，都补在这里
              </div>
            )}
          </div>

          {/* 标准答案区：先思路，再答案 */}
          <div className={`rf-correct ${showAnswer ? 'is-open' : ''}`}>
            <div className="rf-correct-head">
              <span className="rf-correct-badge">AI 解析</span>
              <span className="rf-correct-note">先想思路，答案在最后</span>
            </div>

            {hint.state === 'loading' && (
              <div className="rf-hint-loading">
                <span className="rf-explain-spin" />
                <span>AI 正在写这道题的思路，可能要 1-2 分钟…</span>
              </div>
            )}

            {hint.state === 'error' && (
              <div className="rf-hint-error">
                <div>解析没写出来：{hint.message}</div>
                <button
                  type="button"
                  className="rf-explain-retry"
                  onClick={() => void runHint(q)}
                >
                  再试一次
                </button>
              </div>
            )}

            {hint.state === 'ok' && (
              <>
                {hint.approach.length > 0 && (
                  <div className="rf-hint-block">
                    <div className="rf-hint-title">解题思路</div>
                    {hint.approach.map((s, i) => (
                      <div className="rf-hint-step" key={i}>
                        <span className="rf-hint-num">{i + 1}</span>
                        <div className="rf-hint-step-main">
                          <div className="rf-hint-text">
                            <Rich text={s.text} />
                          </div>
                          {s.why && (
                            <div className="rf-hint-why">
                              为什么：<Rich text={s.why} />
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {hint.knowledge.length > 0 && (
                  <div className="rf-hint-block">
                    <div className="rf-hint-title">考核知识点</div>
                    {hint.knowledge.map((k, i) => (
                      <div className="rf-hint-know" key={i}>
                        <span className="rf-hint-know-name">
                          <Rich text={k.name} />
                        </span>
                        {k.note && (
                          <span className="rf-hint-know-note">
                            <Rich text={k.note} />
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {hint.approach.length === 0 && hint.knowledge.length === 0 && (
                  <div className="rf-hint-empty">AI 这题没给出解析，先自己想想。</div>
                )}
              </>
            )}

            {hint.state === 'stored' && (
              <>
                {hint.insight.trim() && (
                  <div className="rf-hint-block">
                    <div className="rf-hint-title">解题思路</div>
                    <div className="rf-hint-pre">
                      {hint.insight.split('\n').map((line, i) => (
                        <div key={i}>{line.trim() ? <Rich text={line} /> : ' '}</div>
                      ))}
                    </div>
                  </div>
                )}
                {hint.extend.trim() && (
                  <div className="rf-hint-block">
                    <div className="rf-hint-title">考核知识点</div>
                    <div className="rf-hint-list">
                      {hint.extend
                        .split('\n')
                        .map((line) => line.replace(/^\s*[-•*]\s*/, '').trim())
                        .filter(Boolean)
                        .map((line, i) => (
                          <div className="rf-hint-list-item" key={i}>
                            <Rich text={line} />
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {hint.state === 'idle' && (
              <div className="rf-hint-loading">
                <span>这道题的解析还没生成。</span>
                <button
                  type="button"
                  className="rf-explain-retry"
                  onClick={() => void runHint(q)}
                >
                  让 AI 写一份
                </button>
              </div>
            )}

            <div className="rf-answer-door">
              {showAnswer ? (
                <>
                  <div className="rf-correct-label">标准答案</div>
                  <div className="rf-correct-text">
                    {correctText.trim() ? (
                      <AnswerLines text={correctText} />
                    ) : (
                      <span className="rf-blank">这道题还没有标准答案，可以问家长</span>
                    )}
                  </div>
                  {q.body.steps.trim() && (
                    <>
                      <div className="rf-correct-label rf-correct-label--gap">解题步骤</div>
                      <div className="rf-correct-text">
                        <Rich text={q.body.steps} />
                      </div>
                    </>
                  )}
                  <button
                    type="button"
                    className="rf-answer-toggle is-open"
                    onClick={() => setShowAnswer(false)}
                  >
                    收起答案
                    <CaretIcon up />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="rf-answer-toggle"
                  onClick={() => setShowAnswer(true)}
                >
                  <span className="rf-answer-toggle-title">
                    <KeyIcon />
                    看答案
                  </span>
                  <span className="rf-answer-toggle-sub">先自己想一想，点一下才给</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 右：问题面板 */}
        <div className="rf-ask">
          {phase === 'situation' && (
            <>
              <h1 className="rf-ask-title">这道题，你当时是什么情况？</h1>
              <p className="rf-ask-sub">挑一个最像的，选完自动进下一步</p>
              <div className="rf-opts">
                {SITUATIONS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className="rf-opt"
                    disabled={saving}
                    onClick={() => pickSituation(s.key)}
                  >
                    <span className="rf-radio" />
                    <span className="rf-opt-main">
                      <span className="rf-opt-key">{s.key}</span>
                      <span className="rf-opt-hint">{s.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="rf-auto-hint">选完这一步，还会问「具体卡在哪」</p>
            </>
          )}

          {phase === 'blocking' && (
            <>
              <h1 className="rf-ask-title">「{situation}」—— 具体是哪里？</h1>
              <p className="rf-ask-sub">说得越具体，下次越容易绕过去</p>
              <div className="rf-opts">
                {opts.map((text) => (
                  <button
                    key={text}
                    type="button"
                    className="rf-opt"
                    disabled={saving}
                    onClick={() => void pickBlocking(text)}
                  >
                    <span className="rf-radio" />
                    <span className="rf-opt-main">
                      <span className="rf-opt-key">{text}</span>
                    </span>
                  </button>
                ))}
              </div>

              <div className="rf-blocking-foot">
                <button
                  type="button"
                  className="rf-skip"
                  disabled={saving}
                  onClick={() => void pickBlocking(null)}
                >
                  {saving ? '正在存…' : '说不太清，先跳过'}
                </button>
              </div>

              {/* 用 button 而不是 label+checkbox —— 后者在 Electron 里点起来容易漏 */}
              <button
                type="button"
                className={`rf-deep ${deep ? 'is-on' : ''}`}
                onClick={() => setDeep((v) => !v)}
              >
                <span className="rf-deep-star">
                  <StarIcon />
                </span>
                <span className="rf-deep-main">
                  <span className="rf-deep-title">这题我想搞懂</span>
                  <span className="rf-deep-sub">多花 2 分钟，看完答案再走</span>
                </span>
                <span className="rf-deep-check">
                  {deep && (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </span>
              </button>
              {error && <div className="rf-error">{error}</div>}
            </>
          )}

          {phase === 'understand' && (
            <>
              <h1 className="rf-ask-title">慢慢看，看懂了再走</h1>
              <p className="rf-ask-sub">
                这题已经记下了，明天会再考你一次 —— 到时候别看答案
              </p>

              <div className="rf-understand-flow">
                <div className="rf-flow-row">
                  <span className="rf-flow-label">你当时</span>
                  <span className="rf-flow-val">{situation}</span>
                </div>
                <div className="rf-flow-row">
                  <span className="rf-flow-label">卡在</span>
                  <span className="rf-flow-val">
                    {done[done.length - 1]?.blocking || '说不太清，没关系'}
                  </span>
                </div>
              </div>

              {explain.state === 'loading' && (
                <div className="rf-explain-loading">
                  <span className="rf-explain-spin" />
                  <span>AI 正在写这道题的解析，可能要 1-2 分钟…</span>
                </div>
              )}

              {explain.state === 'ok' && (
                <div className="rf-explain">
                  <div className="rf-explain-title">这题该怎么想</div>
                  {explain.steps.map((s, i) => (
                    <div className="rf-explain-step" key={i}>
                      <span className="rf-explain-num">{i + 1}</span>
                      <div className="rf-explain-step-main">
                        <div className="rf-explain-text">
                          <Rich text={s.text} />
                        </div>
                        {s.why && (
                          <div className="rf-explain-why">
                            为什么：<Rich text={s.why} />
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                  {explain.insight && (
                    <div className="rf-explain-insight">
                      <span className="rf-explain-insight-label">突破口</span>
                      <Rich text={explain.insight} />
                    </div>
                  )}
                  {explain.fork && (
                    <div className="rf-explain-fork">
                      两条路岔在：<Rich text={explain.fork} />
                    </div>
                  )}
                  {explain.cardTitle && (
                    <div className="rf-explain-card">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#31668C" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="4" y="5" width="7" height="6" rx="1.5" />
                        <rect x="13" y="5" width="7" height="6" rx="1.5" />
                        <rect x="4" y="13" width="7" height="6" rx="1.5" />
                        <rect x="13" y="13" width="7" height="6" rx="1.5" />
                      </svg>
                      <span>
                        {explain.cardNote ? explain.cardNote : '顺手存了一张知识卡'}：
                        <b>{explain.cardTitle}</b>
                      </span>
                    </div>
                  )}
                </div>
              )}

              {explain.state === 'error' && (
                <div className="rf-explain-error">
                  <div>解析没写出来：{explain.message}</div>
                  <div className="rf-explain-error-sub">左边的标准答案还能看</div>
                  <button
                    type="button"
                    className="rf-explain-retry"
                    onClick={() => void runExplain(q)}
                  >
                    再试一次
                  </button>
                </div>
              )}

              <button
                type="button"
                className="rf-next-btn"
                onClick={next}
                disabled={saving}
              >
                看懂了，下一题
                <ArrowIcon />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---------------------------------- 零件 ---------------------------------- */

/** 填空题的下划线单独显示成一条线，长题也能一眼看出哪几处要填 */
function RichWithBlanks({ text }: { text: string }) {
  const parts = text.split(/(_{2,}|＿{2,})/g)
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null
        if (/^(_{2,}|＿{2,})$/.test(p)) {
          return <span className="rf-blank-line" key={i} aria-label="填空" />
        }
        return <Rich key={i} text={p} />
      })}
    </>
  )
}

/** 标准答案按小问分行，长答案不用在一行里硬找 */
function AnswerLines({ text }: { text: string }) {
  const parts = splitAnswerParts(text)
  if (!parts) return <Rich text={text} />
  return (
    <div className="rf-answer-lines">
      {parts.map((p, i) => (
        <div className="rf-answer-line" key={i}>
          <span className="rf-answer-line-no">({p.no})</span>
          <span className="rf-answer-line-text">
            <Rich text={p.text} />
          </span>
        </div>
      ))}
    </div>
  )
}

function VerdictMark({ verdict, note }: { verdict: AnswerVerdict; note: string }) {
  if (verdict === 'unknown') {
    return (
      <span className="rf-verdict is-unknown" title={note || '还没有判定'}>
        ?
      </span>
    )
  }
  return verdict === 'correct' ? (
    <span className="rf-verdict is-correct" title={note || '这个空对了'}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>
  ) : (
    <span className="rf-verdict is-wrong" title={note || '这个空错了'}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
        <path d="M6 6l12 12" />
        <path d="M18 6L6 18" />
      </svg>
    </span>
  )
}



function DoneMark() {
  return (
    <span className="rf-done-mark">
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </span>
  )
}

function CrossIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#B34A36" strokeWidth="2" strokeLinecap="round">
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  )
}

function CaretIcon({ up = false }: { up?: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={up ? { transform: 'rotate(180deg)' } : undefined}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

/** 钥匙 = 答案是锁着的 */
function KeyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="15" r="4" />
      <path d="M10.8 12.2L20 3" />
      <path d="M16.5 6.5l3 3" />
    </svg>
  )
}

function StarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#C08B22" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8L12 3.5z" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h13" />
      <path d="M12.5 6l6 6-6 6" />
    </svg>
  )
}

/** ['中途卡住','中途卡住','算错了'] → [['中途卡住',2],['算错了',1]] */
function countBy(list: string[]): [string, number][] {
  const m = new Map<string, number>()
  for (const k of list) m.set(k, (m.get(k) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}
