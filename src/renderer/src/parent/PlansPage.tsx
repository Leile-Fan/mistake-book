/**
 * 学习改进计划 —— 家长端。
 *
 * 错因分析告诉他「哪块弱」，这一页记「那接下来怎么练」。
 * 一条一条定下来，到日子回看有没有做到 —— 比看完分析拍个脑袋就忘强。
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { SUBJECTS, type ImprovementPlan, type PlanStatus } from '../../../shared/types'
import { addDays, dueLabel, todayStr } from '../../../shared/review/schedule'
import { ParentBackButton } from './ParentBackButton'
import './plans.css'

interface Props {
  studentName: string
  /** 从错因分析带过来的问题描述，非空就自动展开表单 */
  seed?: string
  onSeedUsed?: () => void
  /** 回孩子端 */
  onExit: () => void
}

const STATUS_GROUP: { status: PlanStatus; label: string; hint: string }[] = [
  { status: '进行中', label: '正在练', hint: '到日子回看，做到了就标完成' },
  { status: '已完成', label: '已经做到', hint: '' },
  { status: '已放弃', label: '先不练了', hint: '' }
]

export function PlansPage({ studentName, seed, onSeedUsed , onExit }: Props) {
  const [plans, setPlans] = useState<ImprovementPlan[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  /** 哪一条正在写进展 */
  const [logFor, setLogFor] = useState<string | null>(null)
  const [error, setError] = useState('')

  // 从错因分析带过来的问题，直接摆到表单里
  useEffect(() => {
    if (seed) setCreating(true)
  }, [seed])

  const load = useCallback(async () => {
    try {
      setPlans(await window.api.plans.list(studentName))
    } catch {
      setPlans([])
    }
  }, [studentName])

  useEffect(() => {
    void load()
  }, [load])

  const groups = useMemo(() => {
    const list = plans ?? []
    return STATUS_GROUP.map((g) => ({
      ...g,
      items: list.filter((p) => p.status === g.status)
    }))
  }, [plans])

  async function create(input: {
    topic: string
    action: string
    subject: string
    dueDate: string
  }): Promise<void> {
    setError('')
    try {
      const r = await window.api.plans.save({ ...input, student: studentName })
      if (!r) {
        setError('存不进去')
        return
      }
      setCreating(false)
      await load()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  async function patch(plan: ImprovementPlan, patch: Partial<{ status: PlanStatus }>): Promise<void> {
    setBusyId(plan.id)
    setError('')
    try {
      await window.api.plans.save({
        id: plan.id,
        student: studentName,
        topic: plan.topic,
        action: plan.action,
        subject: plan.subject,
        dueDate: plan.dueDate,
        status: patch.status ?? plan.status
      })
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  async function addLog(plan: ImprovementPlan, text: string): Promise<void> {
    if (!text.trim()) {
      setLogFor(null)
      return
    }
    setBusyId(plan.id)
    try {
      await window.api.plans.save({
        id: plan.id,
        student: studentName,
        topic: plan.topic,
        action: plan.action,
        subject: plan.subject,
        dueDate: plan.dueDate,
        status: plan.status,
        appendLog: text
      })
      setLogFor(null)
      await load()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  async function remove(plan: ImprovementPlan): Promise<void> {
    if (!window.confirm(`删掉「${plan.topic}」这条？进展记录也会一起没。`)) return
    setBusyId(plan.id)
    try {
      await window.api.plans.remove(plan.filePath)
      await load()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="ip-root">
      <header className="pg-head">
        <h1 className="pg-title">学习改进计划</h1>
        <span className="pg-sub">看完错因分析，跟孩子商量定下来；到日子回看有没有做到</span>
        <div className="pg-acts">
          <button type="button" className="pbtn pbtn--dark" onClick={() => setCreating(true)}>
            ＋ 定一条新计划
          </button>
                  <ParentBackButton onExit={onExit} />
        </div>
      </header>

      {error && <div className="ip-error">{error}</div>}

      {creating && (
        <PlanForm
          key={seed || 'new'}
          initialTopic={seed ?? ''}
          defaultSubject={SUBJECTS[1]}
          onCancel={() => {
            setCreating(false)
            onSeedUsed?.()
          }}
          onSubmit={(v) => void create(v)}
        />
      )}

      <div className="ip-body">
        {plans === null ? (
          <div className="ip-loading">正在读…</div>
        ) : plans.length === 0 && !creating ? (
          <div className="ip-empty">
            <span className="ip-empty-mark">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 6.5h9" />
                <path d="M9 12h9" />
                <path d="M9 17.5h6" />
                <path d="M4.5 6.5l1 1 1.6-1.8" />
                <path d="M4.5 12l1 1 1.6-1.8" />
                <path d="M4.5 17.5l1 1 1.6-1.8" />
              </svg>
            </span>
            <p className="ip-empty-title">还没有改进计划</p>
            <p className="ip-empty-sub">
              去「错因分析」看看孩子哪块弱，
              <br />
              想好了怎么练，回来定一条 —— 到日子它自己回来提醒你。
            </p>
            <button type="button" className="ip-empty-btn" onClick={() => setCreating(true)}>
              定第一条
            </button>
          </div>
        ) : (
          groups.map((g) =>
            g.items.length ? (
              <section className="ip-group" key={g.status}>
                <div className="ip-group-head">
                  <span className={`ip-group-title is-${g.status}`}>{g.label}</span>
                  <span className="ip-group-count">{g.items.length}</span>
                  {g.hint && <span className="ip-group-hint">{g.hint}</span>}
                </div>

                {g.items.map((p) => (
                  <div className={`ip-card is-${p.status}`} key={p.id}>
                    <div className="ip-card-top">
                      <span className="ip-topic">{p.topic}</span>
                      {p.subject && <span className="ip-tag">{p.subject}</span>}
                      {p.dueDate && (
                        <span
                          className={`ip-due ${
                            p.status === '进行中' && p.dueDate < todayStr() ? 'is-late' : ''
                          }`}
                        >
                          {p.status === '进行中' ? dueLabel(p.dueDate) : ''}
                        </span>
                      )}

                      <div className="ip-acts">
                        {p.status === '进行中' && (
                          <button
                            type="button"
                            className="ip-mini is-ok"
                            disabled={busyId === p.id}
                            onClick={() => void patch(p, { status: '已完成' })}
                          >
                            做到了
                          </button>
                        )}
                        {p.status !== '进行中' && (
                          <button
                            type="button"
                            className="ip-mini"
                            disabled={busyId === p.id}
                            onClick={() => void patch(p, { status: '进行中' })}
                          >
                            再练起来
                          </button>
                        )}
                        {p.status === '进行中' && (
                          <button
                            type="button"
                            className="ip-mini"
                            disabled={busyId === p.id}
                            onClick={() => void patch(p, { status: '已放弃' })}
                          >
                            先不练
                          </button>
                        )}
                        <button
                          type="button"
                          className="ip-del"
                          title="删掉这条"
                          disabled={busyId === p.id}
                          onClick={() => void remove(p)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M5 7h14" />
                            <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
                            <path d="M7 7l.8 11.2A1.8 1.8 0 0 0 9.6 20h4.8a1.8 1.8 0 0 0 1.8-1.8L17 7" />
                          </svg>
                        </button>
                      </div>
                    </div>

                    {p.action && <div className="ip-action">{p.action}</div>}

                    {p.log && <pre className="ip-log">{p.log}</pre>}

                    {logFor === p.id ? (
                      <LogInput
                        busy={busyId === p.id}
                        onCancel={() => setLogFor(null)}
                        onSend={(t) => void addLog(p, t)}
                      />
                    ) : (
                      <button
                        type="button"
                        className="ip-addlog"
                        onClick={() => setLogFor(p.id)}
                      >
                        ＋ 记一笔进展
                      </button>
                    )}
                  </div>
                ))}
              </section>
            ) : null
          )
        )}
      </div>
    </div>
  )
}

/* ---------------------------------- 新建 ---------------------------------- */

function PlanForm({
  initialTopic = '',
  defaultSubject,
  onCancel,
  onSubmit
}: {
  initialTopic?: string
  defaultSubject: string
  onCancel: () => void
  onSubmit: (v: { topic: string; action: string; subject: string; dueDate: string }) => void
}) {
  const [topic, setTopic] = useState(initialTopic)
  const [action, setAction] = useState('')
  const [subject, setSubject] = useState(defaultSubject)
  const [dueDate, setDueDate] = useState(addDays(todayStr(), 7))

  const ready = topic.trim().length > 0

  return (
    <div className="ip-form">
      <div className="ip-form-title">定一条新计划</div>

      <label className="ip-field">
        <span className="ip-field-label">针对什么问题</span>
        <input
          className="ip-input"
          value={topic}
          autoFocus
          placeholder="比如：计算失误偏多，会做的题算错"
          onChange={(e) => setTopic(e.target.value)}
        />
      </label>

      <label className="ip-field">
        <span className="ip-field-label">打算怎么练</span>
        <textarea
          className="ip-input ip-textarea"
          rows={2}
          value={action}
          placeholder="比如：每天 10 分钟口算；做完题留 2 分钟检查"
          onChange={(e) => setAction(e.target.value)}
        />
      </label>

      <div className="ip-form-row">
        <label className="ip-field ip-field--subj">
          <span className="ip-field-label">科目</span>
          <select className="ip-input" value={subject} onChange={(e) => setSubject(e.target.value)}>
            {SUBJECTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>

        <label className="ip-field ip-field--due">
          <span className="ip-field-label">什么时候回看</span>
          <input
            type="date"
            className="ip-input"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </label>
      </div>

      <div className="ip-form-acts">
        <button type="button" className="pbtn" onClick={onCancel}>
          取消
        </button>
        <button
          type="button"
          className="pbtn pbtn--dark"
          disabled={!ready}
          onClick={() => onSubmit({ topic: topic.trim(), action: action.trim(), subject, dueDate })}
        >
          定下来
        </button>
      </div>
    </div>
  )
}

/* ---------------------------------- 记进展 ---------------------------------- */

function LogInput({
  busy,
  onCancel,
  onSend
}: {
  busy: boolean
  onCancel: () => void
  onSend: (text: string) => void
}) {
  const [text, setText] = useState('')
  return (
    <div className="ip-loginput">
      <input
        className="ip-input"
        autoFocus
        value={text}
        placeholder="今天做到哪了，或者碰到什么"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSend(text)
          if (e.key === 'Escape') onCancel()
        }}
      />
      <button type="button" className="ip-mini is-ok" disabled={busy} onClick={() => onSend(text)}>
        记下
      </button>
    </div>
  )
}
