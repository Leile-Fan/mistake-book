import type { ReactNode } from 'react'
import './parent-sidebar.css'

export type NavKey = 'review' | 'library' | 'analytics' | 'plans' | 'print' | 'cards' | 'settings'

interface Props {
  active: NavKey
  /** 今日复核的待办数，0 时不显示角标 */
  reviewCount?: number
  student?: { name: string; grade: string }
  onNavigate?: (key: NavKey) => void
  onExit?: () => void
}

const NAV: { key: NavKey; label: string; icon: ReactNode }[] = [
  {
    key: 'review',
    label: '今日复核',
    icon: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M8 10h8" />
        <path d="M8 14h5" />
      </>
    )
  },
  {
    key: 'library',
    label: '错题题库',
    icon: (
      <>
        <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
        <path d="M12 12l8-4.5" />
        <path d="M12 12L4 7.5" />
        <path d="M12 12v9" />
      </>
    )
  },
  {
    key: 'analytics',
    label: '错因分析',
    icon: (
      <>
        <path d="M5 20V10" />
        <path d="M12 20V4" />
        <path d="M19 20v-7" />
      </>
    )
  },
  {
    key: 'plans',
    label: '改进计划',
    icon: (
      <>
        <path d="M9 6.5h10" />
        <path d="M9 12h10" />
        <path d="M9 17.5h7" />
        <path d="M4 6.5l1.2 1.2L7.6 5" />
        <path d="M4 12l1.2 1.2L7.6 10.5" />
        <path d="M4 17.5l1.2 1.2 2.4-2.7" />
      </>
    )
  },
  {
    key: 'print',
    label: '打印中心',
    icon: (
      <>
        <path d="M6 9V4h12v5" />
        <rect x="4" y="9" width="16" height="7" rx="2" />
        <path d="M7 16h10v4H7z" />
      </>
    )
  },
  {
    key: 'cards',
    label: '知识卡片',
    icon: (
      <>
        <rect x="4" y="5" width="7" height="6" rx="1.5" />
        <rect x="13" y="5" width="7" height="6" rx="1.5" />
        <rect x="4" y="13" width="7" height="6" rx="1.5" />
        <rect x="13" y="13" width="7" height="6" rx="1.5" />
      </>
    )
  },
  {
    key: 'settings',
    label: '设置',
    icon: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </>
    )
  }
]

export function ParentSidebar({ active, reviewCount = 0, student, onNavigate, onExit }: Props) {
  const initial = student?.name?.slice(0, 1) ?? '学'

  return (
    <aside className="ps-root">
      <div className="ps-brand">
        <div className="ps-logo">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19a0.5 0.5 0 0 1 .5.5V19a0.5 0.5 0 0 1-.5.5H5.5A1.5 1.5 0 0 1 4 18V4.5z" />
            <path d="M4 17h15.5" />
            <path d="M9 7.5h6" />
          </svg>
        </div>
        <div>
          <div className="ps-name">我的错题本</div>
          <div className="ps-sub">家长工作台</div>
        </div>
      </div>

      <nav className="ps-nav">
        {NAV.map((item) => {
          const on = item.key === active
          return (
            <button
              key={item.key}
              type="button"
              className={`ps-item ${on ? 'is-active' : ''}`}
              onClick={() => onNavigate?.(item.key)}
            >
              <svg
                className="ps-icon"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke={on ? '#FFFFFF' : 'rgba(255,255,255,0.62)'}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {item.icon}
              </svg>
              <span className="ps-label">{item.label}</span>
              {item.key === 'review' && reviewCount > 0 && (
                <span className="ps-badge">{reviewCount}</span>
              )}
            </button>
          )
        })}
      </nav>

      <div className="ps-foot">
        <div className="ps-student">
          <div className="ps-avatar">{initial}</div>
          <div>
            <div className="ps-student-name">{student?.name ?? '未选择'}</div>
            <div className="ps-student-grade">{student?.grade ?? ''}</div>
          </div>
          <svg
            className="ps-caret"
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </div>
        <button type="button" className="ps-exit" onClick={onExit}>
          ← 返回学生界面
        </button>
      </div>
    </aside>
  )
}
