import { useEffect, useState } from 'react'
import { TutorAnswer } from '../components/TutorAnswer'
import { SUBJECTS, type StudentProfile } from '../../../shared/types'
import { ChildTopBar } from '../components/ChildTopBar'
import './tutor.css'

interface Props {
  /** 当前孩子的年级，用来告诉模型讲多深 */
  grade?: string
  onExit: () => void
  /* 顶栏那排 —— 每个孩子端页面都长一样 */
  students: StudentProfile[]
  activeIndex: number
  onSwitch: (i: number) => void
  onInbox: () => void
  inboxCount: number
  onParentMode: () => void
}

/* ============================================================
   历史提问（存在本机 localStorage，不跨设备）
   ============================================================ */

interface TutorHistory {
  id: string
  at: number
  subject: string
  question: string
  answer: string
  model: string
}

const HISTORY_KEY = 'tutorHistory'
const HISTORY_MAX = 40

function loadHistory(): TutorHistory[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY)
    const list = raw ? (JSON.parse(raw) as TutorHistory[]) : []
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function saveHistory(list: TutorHistory[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list))
  } catch {
    // 存不下（多半是答案太长把配额撑爆）就只留最近几条
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 8)))
    } catch {
      /* 还是不行就算了，不影响主流程 */
    }
  }
}

function fmtTime(at: number): string {
  const d = new Date(at)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** 「初一上」「三年级」→ 接口要的那种数字 */
function gradeToNumber(grade?: string): number | undefined {
  if (!grade) return undefined
  if (grade.includes('高一')) return 10
  if (grade.includes('高二')) return 11
  if (grade.includes('高三')) return 12
  const m = /([一二三四五六七八九])年/.exec(grade)
  if (m) return { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }[m[1]]
  if (grade.includes('初')) return 7
  return undefined
}

export function TutorPage({
  grade,
  onExit,
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount,
  onParentMode
}: Props) {
  const [subject, setSubject] = useState<string>('数学')
  const [image, setImage] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState('')
  const [elapsed, setElapsed] = useState(0)
  /** 讲解是用什么模型讲的，显示在正文上方 */
  const [note, setNote] = useState('')

  /* ---------------- 历史提问 ---------------- */

  const [history, setHistory] = useState<TutorHistory[]>(() => loadHistory())
  const [historyOpen, setHistoryOpen] = useState(false)
  /** 历史里的关键词过滤 */
  const [historyQuery, setHistoryQuery] = useState('')

  const shownHistory = historyQuery.trim()
    ? history.filter((h) => (h.question + ' ' + h.answer).toLowerCase().includes(historyQuery.trim().toLowerCase()))
    : history

  // 等的时候给个秒数，不然像卡住
  useEffect(() => {
    if (!asking) return
    const started = Date.now()
    setElapsed(0)
    const timer = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      500
    )
    return () => window.clearInterval(timer)
  }, [asking])

  // 直接粘贴题目截图也能用
  useEffect(() => {
    function onPaste(e: ClipboardEvent): void {
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of Array.from(items)) {
        if (!item.type.startsWith('image/')) continue
        const file = item.getAsFile()
        if (!file) continue
        e.preventDefault()
        const reader = new FileReader()
        reader.onload = () => setImage(String(reader.result))
        reader.readAsDataURL(file)
        return
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  async function pickImage(): Promise<void> {
    const paths = await window.api.files.pick()
    if (!paths.length) return
    const b64 = await window.api.files.readBase64(paths[0])
    const ext = (paths[0].split('.').pop() ?? '').toLowerCase()
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
    setImage(`data:${mime};base64,${b64}`)
    setAnswer('')
    setError('')
  }

  const cleanErr = (err: unknown): string =>
    (err as Error).message.replace(
      /^Error invoking remote method '[^']+':\s*(Error:\s*)?/,
      ''
    )

  async function ask(): Promise<void> {
    if (asking) return
    if (!image && !question.trim()) return
    setAsking(true)
    setAnswer('')
    setError('')
    setNote('')

    try {
      const r = await window.api.tutor.solve({
        imageDataUrl: image ?? undefined,
        text: question.trim() || undefined,
        grade,
        subject
      })
      setAnswer(r.text)
      setNote(`由 ${r.model} 讲解`)

      // 只把纯文字提问存进历史：图片是 data URL，几十 KB 存不下也不方便回填
      if (question.trim()) {
        const entry: TutorHistory = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          at: Date.now(),
          subject,
          question: question.trim(),
          answer: r.text,
          model: r.model
        }
        setHistory((prev) => {
          const next = [entry, ...prev].slice(0, HISTORY_MAX)
          saveHistory(next)
          return next
        })
      }
    } catch (err) {
      // 以前这里只有 finally：请求一失败，界面就停在「什么都没发生」，
      // 用户看不出是报错了还是还在等
      setError(cleanErr(err))
    } finally {
      setAsking(false)
    }
  }

  function openHistoryItem(h: TutorHistory): void {
    setSubject(h.subject)
    setQuestion(h.question)
    setImage(null)
    setAnswer(h.answer)
    setNote(`由 ${h.model} 讲解`)
    setError('')
    setHistoryOpen(false)
  }

  function removeHistoryItem(id: string): void {
    setHistory((prev) => {
      const next = prev.filter((x) => x.id !== id)
      saveHistory(next)
      return next
    })
  }

  function reset(): void {
    setImage(null)
    setQuestion('')
    setAnswer('')
    setError('')
  }

  const hasQuestion = !!image || !!question.trim()

  return (
    <div className="tp-root">
      <ChildTopBar
      title="讲题"
        students={students}
        activeIndex={activeIndex}
        onSwitch={onSwitch}
        onInbox={onInbox}
        inboxCount={inboxCount}
        onParentMode={onParentMode}
        onBack={onExit}
        backLabel="回首页"
      />

      <div className="tp-heading">
        <span className="tp-sub">不会的题拍下来，讲讲怎么想、怎么做</span>
        <button
          type="button"
          className={`tp-history-btn ${historyOpen ? 'is-open' : ''}`}
          onClick={() => setHistoryOpen((v) => !v)}
        >
          历史{history.length ? ` · ${history.length}` : ''}
        </button>
      </div>

      {historyOpen && (
        <div className="tp-history">
          <div className="tp-history-head">
            <span>历史提问</span>
            <button type="button" className="tp-history-close" onClick={() => setHistoryOpen(false)}>
              收起
            </button>
          </div>

          <div className="tp-history-search">
            <input
              type="text"
              className="tp-history-input"
              placeholder="搜问题或答案里的关键词"
              value={historyQuery}
              onChange={(e) => setHistoryQuery(e.target.value)}
            />
            {historyQuery && (
              <button
                type="button"
                className="tp-history-clear"
                onClick={() => setHistoryQuery('')}
              >
                ×
              </button>
            )}
          </div>

          {shownHistory.length === 0 ? (
            <p className="tp-history-empty">
              {history.length === 0
                ? '还没有问过。问过的问题会存在这里。'
                : '没有匹配的历史'}
            </p>
          ) : (
            <div className="tp-history-list">
              {shownHistory.map((h) => (
                <div key={h.id} className="tp-history-item">
                  <button
                    type="button"
                    className="tp-history-open"
                    onClick={() => openHistoryItem(h)}
                    title="打开这一条"
                  >
                    <span className="tp-history-q">{h.question}</span>
                    <span className="tp-history-meta">
                      {fmtTime(h.at)} · {h.subject}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="tp-history-del"
                    onClick={() => removeHistoryItem(h.id)}
                    title="删除这一条"
                  >
                    删
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="tp-body">
        {/* 左：题目 */}
        <section className="tp-left">
          <div className="tp-left-head">
            <div className="tp-subjects">
              {SUBJECTS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={`tp-chip ${s === subject ? 'is-on' : ''}`}
                  onClick={() => setSubject(s)}
                >
                  {s}
                </button>
              ))}
            </div>
            {hasQuestion && (
              <button type="button" className="tp-clear" onClick={reset}>
                换一题
              </button>
            )}
          </div>

          {image ? (
            <div className="tp-photo">
              <img src={image} alt="题目" />
              <button type="button" className="tp-photo-del" onClick={() => setImage(null)}>
                去掉图
              </button>
            </div>
          ) : (
            <textarea
              className="tp-input"
              placeholder="把题目打出来，或者按 ⌘V 粘贴一张题目截图"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          )}

          <div className="tp-actions">
            <button type="button" className="tp-btn-ghost" onClick={() => void pickImage()}>
              选一张题目图
            </button>
            <button
              type="button"
              className="tp-btn-main"
              onClick={() => void ask()}
              disabled={asking || !hasQuestion}
            >
              {asking ? `正在想… ${elapsed}s` : '让它讲讲'}
            </button>
          </div>
        </section>

        {/* 右：讲解 */}
        <section className="tp-right">
          {asking ? (
            <div className="tp-wait">
              <span className="tp-spinner" />
              <p className="tp-wait-title">正在读题、想思路</p>
              <p className="tp-wait-sub">一般 15-40 秒，比认题慢一些</p>
            </div>
          ) : error ? (
            <div className="tp-error">
              <p className="tp-error-title">没讲成</p>
              <p className="tp-error-msg">{error}</p>
              <button type="button" className="tp-btn-main" onClick={() => void ask()}>
                再试一次
              </button>
            </div>
          ) : answer ? (
            <div className="tp-answer">
              {note && <div className="tp-note">{note}</div>}
              <TutorAnswer text={answer} />
            </div>
          ) : (
            <div className="tp-empty">
              <span className="tp-empty-mark">?</span>
              <p className="tp-empty-title">左边放一道题</p>
              <p className="tp-empty-sub">
                会用 K12 的方式讲：先说是考什么，再讲思路，最后一步步做出来
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
