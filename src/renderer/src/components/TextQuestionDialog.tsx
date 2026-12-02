import { useEffect, useRef, useState } from 'react'
import { SUBJECTS } from '../../../shared/types'
import './text-question.css'

export interface TextDraftInput {
  method: 'voice' | 'type'
  subject: string
  stem: string
  answer: string
}

interface Props {
  /** 说出来 / 打出来，只影响文案与提示 */
  method: 'voice' | 'type'
  defaultSubject?: string
  onClose: () => void
  onSubmit: (draft: TextDraftInput) => void
}

export function TextQuestionDialog({ method, defaultSubject, onClose, onSubmit }: Props) {
  const [subject, setSubject] = useState(defaultSubject ?? '数学')
  const [stem, setStem] = useState('')
  const [answer, setAnswer] = useState('')
  const stemRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    stemRef.current?.focus()
  }, [])

  const canSubmit = stem.trim().length > 0

  function submit(): void {
    if (!canSubmit) return
    onSubmit({ method, subject, stem: stem.trim(), answer: answer.trim() })
  }

  // Esc 关，⌘Enter / Ctrl+Enter 交
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        submit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const voice = method === 'voice'

  return (
    <div className="tq-mask" onClick={onClose}>
      <div className="tq-card" onClick={(e) => e.stopPropagation()}>
        <header className="tq-head">
          <div className={`tq-icon ${voice ? 'is-voice' : ''}`}>
            {voice ? <IconMic /> : <IconKeyboard />}
          </div>
          <div className="tq-titles">
            <h2 className="tq-title">{voice ? '把这道题说出来' : '把这道题打出来'}</h2>
            <p className="tq-sub">
              {voice ? '说完它会留在这一批里，和照片一起核对' : '打完它会留在这一批里，和照片一起核对'}
            </p>
          </div>
          <button type="button" className="tq-close" onClick={onClose} title="关闭">
            <IconX />
          </button>
        </header>

        {voice && (
          <div className="tq-tip">
            <span className="tq-tip-key">按两下 Fn</span>
            <span>Mac 自带听写，把光标放在下面的框里，直接说就行</span>
          </div>
        )}

        <div className="tq-subjects">
          {SUBJECTS.map((s) => (
            <button
              key={s}
              type="button"
              className={`tq-chip ${s === subject ? 'is-on' : ''}`}
              onClick={() => setSubject(s)}
            >
              {s}
            </button>
          ))}
        </div>

        <label className="tq-field">
          <span className="tq-label">
            题目
            <em>必填</em>
          </span>
          <textarea
            ref={stemRef}
            className="tq-area"
            rows={5}
            value={stem}
            placeholder={voice ? '点这里，然后按两下 Fn 说题' : '把题目抄一遍，或者只写几个关键词'}
            onChange={(e) => setStem(e.target.value)}
          />
        </label>

        <label className="tq-field">
          <span className="tq-label">
            我写的答案
            <em>可以不填</em>
          </span>
          <textarea
            className="tq-area tq-area--short"
            rows={2}
            value={answer}
            placeholder="当时写的是什么，错了也好对照"
            onChange={(e) => setAnswer(e.target.value)}
          />
        </label>

        <footer className="tq-foot">
          <span className="tq-foot-hint">⌘ + 回车 直接加进来</span>
          <button type="button" className="tq-btn-ghost" onClick={onClose}>
            算了
          </button>
          <button type="button" className="tq-btn-main" disabled={!canSubmit} onClick={submit}>
            加进这一批
          </button>
        </footer>
      </div>
    </div>
  )
}

function IconMic() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
    </svg>
  )
}

function IconKeyboard() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M7 10h.01M10.5 10h.01M14 10h.01M17.5 10h.01M7 13h.01M17.5 13h.01" />
      <path d="M10 15.5h4" />
    </svg>
  )
}

function IconX() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  )
}
