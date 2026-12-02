import { useCallback, useEffect, useState } from 'react'
import type { StudentProfile } from '../../../shared/types'
import { ChildTopBar } from '../components/ChildTopBar'
import './inbox.css'

type SheetStatus = 'pending' | 'recognizing' | 'recognized' | 'failed'

export interface InboxSheetView {
  id: string
  createdAt: number
  student: string
  title: string
  count: number
  photos: string[]
  thumb: string
  thumbUrl: string | null
  status: SheetStatus
  questionCount?: number
  error?: string
  startedAt?: number
}

interface Props {
  /** 当前是谁在用，只看他的卷子 */
  studentName: string
  /** 打开这一批：App 会读回原图、进拍完检查 */
  onOpen: (sheetId: string) => void
  /** 再加一批 */
  onAdd: () => void
  onExit: () => void
  /* 顶栏那排 —— 每个孩子端页面都长一样 */
  students: StudentProfile[]
  activeIndex: number
  onSwitch: (i: number) => void
  onInbox: () => void
  inboxCount: number
  onParentMode: () => void
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  return day === 1 ? '昨天' : `${day} 天前`
}

export function InboxPage({
  studentName,
  onOpen,
  onAdd,
  onExit,
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount,
  onParentMode
}: Props) {
  const [sheets, setSheets] = useState<InboxSheetView[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  /** 每秒跳一下，用来显示「识别中 · 已等 12 秒」 */
  const [, setTick] = useState(0)

  const reload = useCallback(async () => {
    const list = await window.api.sheetInbox.list(studentName)
    setSheets(list)
  }, [studentName])

  useEffect(() => {
    void reload()
  }, [reload])

  // 后台识别状态一变就刷新列表
  useEffect(() => {
    return window.api.sheetInbox.onChange(() => {
      void reload()
    })
  }, [reload])

  // 有正在认的批次时，每秒重渲染一次好让秒数往上走
  const hasRecognizing = (sheets ?? []).some((s) => s.status === 'recognizing')
  useEffect(() => {
    if (!hasRecognizing) return
    const timer = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(timer)
  }, [hasRecognizing])

  async function retry(id: string): Promise<void> {
    setBusyId(id)
    try {
      await window.api.sheetInbox.retry(id)
      await reload()
    } catch (err) {
      window.alert((err as Error).message)
    } finally {
      setBusyId(null)
    }
  }

  async function remove(id: string): Promise<void> {
    setBusyId(id)
    try {
      await window.api.sheetInbox.remove(id)
      await reload()
    } finally {
      setBusyId(null)
    }
  }

  const totalPhotos = (sheets ?? []).reduce((n, s) => n + s.count, 0)

  return (
    <div className="ib-root">
      <ChildTopBar
      title="收件箱"
        students={students}
        activeIndex={activeIndex}
        onSwitch={onSwitch}
        onInbox={onInbox}
        inboxCount={inboxCount}
        onParentMode={onParentMode}
        onBack={onExit}
        backLabel="回首页"
      />

      <div className="ib-main">
        <div className="ib-heading">
          <span className="ib-sub">
            {sheets === null
              ? '正在看有没有新卷子…'
              : sheets.length
                ? `${sheets.length} 批 · ${totalPhotos} 张卷子等着核对`
                : '还没有卷子放进来'}
          </span>
        </div>

        <div className="ib-cols">
          {/* 左：卷子列表 */}
          <section className="ib-list">
            {sheets === null ? (
              <div className="ib-loading">正在读取…</div>
            ) : sheets.length === 0 ? (
              <div className="ib-empty">
                <span className="ib-empty-mark">
                  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19a.5.5 0 0 1 .5.5V19a.5.5 0 0 1-.5.5H5.5A1.5 1.5 0 0 1 4 18V4.5z" />
                    <path d="M4 17h15.5" />
                    <path d="M9 7.5h6" />
                  </svg>
                </span>
                <p className="ib-empty-title">收件箱是空的</p>
                <p className="ib-empty-sub">
                  拍一张卷子，先放进来。有空了再一批一批核对，不用一次做完
                </p>
                <button type="button" className="ib-btn-main" onClick={onAdd}>
                  去拍一张
                </button>
              </div>
            ) : (
              sheets.map((sheet) => (
                <div className="ib-item" key={sheet.id}>
                  <div className="ib-thumb">
                    {sheet.thumbUrl ? (
                      <img src={sheet.thumbUrl} alt="" draggable={false} />
                    ) : (
                      <span className="ib-thumb-none">图丢了</span>
                    )}
                    {sheet.count > 1 && (
                      <span className="ib-thumb-count">共 {sheet.count} 张</span>
                    )}
                  </div>

                  <div className="ib-item-body">
                    <div className="ib-item-time">{timeAgo(sheet.createdAt)}</div>
                    <div className="ib-item-name">{sheet.title}</div>

                    {sheet.status === 'recognizing' ? (
                      <>
                        <div className="ib-item-meta is-run">
                          AI 正在认这道卷子
                          {sheet.startedAt
                            ? ` · 已等 ${Math.max(
                                0,
                                Math.round((Date.now() - sheet.startedAt) / 1000)
                              )} 秒`
                            : ''}
                        </div>
                        <div className="ib-bar">
                          <span className="ib-bar-fill" />
                        </div>
                      </>
                    ) : sheet.status === 'recognized' ? (
                      <div className="ib-item-meta is-ok">
                        认出 {sheet.questionCount ?? 0} 道题 · 等你核对
                      </div>
                    ) : sheet.status === 'failed' ? (
                      <div className="ib-item-meta is-warn">
                        {sheet.error ?? '没认出来，可能是拍糊了'}
                      </div>
                    ) : (
                      <div className="ib-item-meta">还没开始认，点开就现场认</div>
                    )}
                  </div>

                  <div className="ib-item-right">
                    {sheet.status === 'recognizing' ? (
                      <span className="ib-pill ib-pill--run">
                        <span className="ib-dot-spin" />
                        识别中
                      </span>
                    ) : sheet.status === 'recognized' ? (
                      <button
                        type="button"
                        className="ib-pill ib-pill--ready"
                        onClick={() => onOpen(sheet.id)}
                      >
                        去核对
                      </button>
                    ) : sheet.status === 'failed' ? (
                      <>
                        <button
                          type="button"
                          className="ib-pill ib-pill--warn"
                          onClick={() => void retry(sheet.id)}
                          disabled={busyId === sheet.id}
                        >
                          重认一次
                        </button>
                        <button
                          type="button"
                          className="ib-pill ib-pill--ghost"
                          onClick={() => onOpen(sheet.id)}
                        >
                          我看看
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="ib-pill ib-pill--pending">待核对</span>
                        <button
                          type="button"
                          className="ib-pill ib-pill--ghost"
                          onClick={() => onOpen(sheet.id)}
                        >
                          打开
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="ib-del"
                      onClick={() => void remove(sheet.id)}
                      disabled={busyId === sheet.id}
                      title="把这批卷子从收件箱删掉"
                    >
                      {busyId === sheet.id ? '删除中…' : '不要了'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* 右：怎么放进来 */}
          <aside className="ib-side">
            <div className="ib-panel">
              <div className="ib-panel-title">怎么把卷子放进来</div>

              <div className="ib-step">
                <span className="ib-step-num">1</span>
                <div className="ib-step-text">
                  <b>点「去拍一张」</b>
                  <br />
                  拍完先放这儿，不急着核对
                </div>
              </div>
              <div className="ib-step">
                <span className="ib-step-num">2</span>
                <div className="ib-step-text">
                  <b>一次拍多张也行</b>
                  <br />
                  一页有几道题都能分开认
                </div>
              </div>
              <div className="ib-step">
                <span className="ib-step-num">3</span>
                <div className="ib-step-text">
                  <b>有空了再来</b>
                  <br />
                  点「去核对」，认完一题一题给你看
                </div>
              </div>

              <button type="button" className="ib-btn-add" onClick={onAdd}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
                <span>添加照片</span>
              </button>
            </div>

            <div className="ib-tip">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1D514A" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 2 }}>
                <circle cx="12" cy="12" r="9" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </svg>
              <div>
                拍的时候卷子摊平、别挡光。
                <br />
                光好不好，比手机好不好更重要。
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  )
}
