/**
 * 孩子端统一顶栏。
 *
 * 每个孩子能自己去的页面都挂同一条：左边是「我在哪」，右边是三个人人用得着的东西 ——
 * 换孩子、看收件箱、去家长模式。以前这些散在各页各写一套，样式对不上，
 * 换个页面就找不到人切换了。
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { StudentProfile } from '../../../shared/types'
import './child-topbar.css'

interface Props {
  students: StudentProfile[]
  activeIndex: number
  onSwitch: (index: number) => void
  onInbox: () => void
  /** 收件箱里有几批等着核对，0 不显示角标 */
  inboxCount: number
  onParentMode: () => void
  /** 顶栏上写的这页叫什么，默认是产品名 */
  title?: string
  /** 有就显示返回按钮 */
  onBack?: () => void
  /** 返回按钮上的字，默认「回首页」 */
  backLabel?: string
  /** 页面自己的右侧操作，排在三个胶囊左边 */
  extra?: ReactNode
}

export function ChildTopBar({
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount,
  onParentMode,
  title = '我的错题本',
  onBack,
  backLabel = '回首页',
  extra
}: Props) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  /* 主题：动的是 <html data-theme>，CSS 变量自己跟着切 */
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === 'dark'
  )
  function toggleTheme(): void {
    const next = dark ? 'light' : 'dark'
    setDark(!dark)
    document.documentElement.dataset.theme = next
    localStorage.setItem('mistakeTheme', next)
  }

  // 点空白处收起切换菜单
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent): void {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const student = students[activeIndex] ?? students[0]
  const name = student?.name ?? '同学'
  const initial = name.slice(0, 1)

  return (
    <header className="ctb-top">
      <div className="ctb-logo">
        <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19a.5.5 0 0 1 .5.5V19a.5.5 0 0 1-.5.5H5.5A1.5 1.5 0 0 1 4 18V4.5z" />
          <path d="M4 17h15.5" />
          <path d="M9 7.5h6" />
        </svg>
      </div>
      <div className="ctb-brand">{title}</div>

      {onBack && (
        <button type="button" className="ctb-back" onClick={onBack}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H6" />
            <path d="M11 6l-6 6 6 6" />
          </svg>
          <span>{backLabel}</span>
        </button>
      )}

      <div className="ctb-right">
        {extra}

        <button
          type="button"
          className="ctb-pill ctb-theme"
          onClick={toggleTheme}
          title={dark ? '换成浅色' : '换成深色'}
        >
          {dark ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4.2" />
              <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.1 5.1l1.6 1.6M17.3 17.3l1.6 1.6M18.9 5.1l-1.6 1.6M6.7 17.3l-1.6 1.6" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
            </svg>
          )}
        </button>

        {/* 当前孩子：点了可以换人 */}
        <div className="ctb-who-wrap" ref={wrapRef}>
          <button
            type="button"
            className={`ctb-pill ctb-who ${open ? 'is-open' : ''}`}
            onClick={() => setOpen((v) => !v)}
            title={students.length > 1 ? '切换孩子' : name}
          >
            <span className={`ctb-av ${activeIndex % 2 ? 'is-alt' : ''}`}>{initial}</span>
            <span className="ctb-who-name">{name}</span>
            <svg className="ctb-caret" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          {open && (
            <div className="ctb-switch">
              <div className="ctb-switch-title">现在是谁在用</div>
              {students.map((s, i) => (
                <button
                  key={`${s.name}-${i}`}
                  type="button"
                  className={`ctb-switch-item ${i === activeIndex ? 'is-active' : ''}`}
                  onClick={() => {
                    onSwitch(i)
                    setOpen(false)
                  }}
                >
                  <span className={`ctb-switch-av ${i % 2 ? 'is-alt' : ''}`}>{s.name.slice(0, 1)}</span>
                  <span className="ctb-switch-main">
                    <span className="ctb-switch-name">{s.name}</span>
                    <span className="ctb-switch-meta">{s.grade}</span>
                  </span>
                  {i === activeIndex && (
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </button>
              ))}
              <div className="ctb-switch-foot">要加人或者改名，去「家长模式 → 设置」</div>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`ctb-pill ${inboxCount ? 'has-new' : ''}`}
          onClick={onInbox}
          title="收件箱：还没核对的卷子"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3.5 13.5l2.6-6.2A2 2 0 0 1 7.9 6h8.2a2 2 0 0 1 1.8 1.3l2.6 6.2" />
            <path d="M3.5 13.5h5l1 2.2h5l1-2.2h5v4.2a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2v-4.2z" />
          </svg>
          <span>收件箱</span>
          {inboxCount > 0 && <span className="ctb-badge">{inboxCount}</span>}
        </button>

        <button type="button" className="ctb-pill" onClick={onParentMode}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4.5" y="10.5" width="15" height="9.5" rx="2" />
            <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
          </svg>
          <span>家长模式</span>
        </button>
      </div>
    </header>
  )
}
