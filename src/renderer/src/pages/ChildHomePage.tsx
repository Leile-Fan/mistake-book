/**
 * 孩子端首页 —— 「今天要干哪件事」。
 *
 * 一条主入口（交错题）+ 六张功能卡，按孩子实际用的顺序排：
 * 交题 → 复习 → 看收件箱 → 复盘 → 翻错题本 → 打错题集 → 问不会的。
 * 每张卡只放一个数字和一句话，不堆说明 —— 想用哪个一眼就够。
 */
import { useEffect, useRef, useState } from 'react'
import type { StudentProfile } from '../../../shared/types'
import { daysBetween, todayStr } from '../../../shared/review/schedule'
import { ChildTopBar } from '../components/ChildTopBar'
import './child-home.css'

export interface HomeStats {
  /** 还没复盘的（待复核） */
  newCount: number
  /** 今天到期要复习的 */
  dueToday: number
  /** 已掌握 */
  mastered: number
  /** 错题本里一共多少道 */
  total: number
  /** 今天/昨天新收的卷子张数，没有就传 0 */
  capturedSheets: number
  /** 待复盘题的科目分布 */
  subjects: { name: string; count: number }[]
  /** 接下来一周每天有几道（[YYYY-MM-DD, 数量]），孩子自己排的计划看这个 */
  upcoming: [string, number][]
  /** 三张卡的科目拆分：到期 / 待复盘 / 全部，各科几道、几道已掌握 */
  bySubject: {
    due: SubjectStat[]
    pending: SubjectStat[]
    all: SubjectStat[]
  }
}

export interface SubjectStat {
  name: string
  total: number
  done: number
}

/** 「明天 / 后天 / 周三」—— 卡片上一行小字，日期数字太生硬 */
function relDay(date: string): string {
  const n = daysBetween(todayStr(), date)
  if (n === 1) return '明天'
  if (n === 2) return '后天'
  const [y, m, d] = date.split('-').map(Number)
  const wd = new Date(y, (m ?? 1) - 1, d ?? 1).getDay()
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][wd]
}

/* ------------------------------ 卡片布局 ------------------------------ */

type TileKey = 'hero' | 'review' | 'think' | 'inbox' | 'book' | 'print' | 'ask'

interface Box {
  /** 从第几列开始（0 起） */
  x: number
  /** 从第几行开始（0 起） */
  y: number
  /** 占几列 */
  w: number
  /** 占几行 */
  h: number
}

/** 12 列网格；行高 + 间距要和 CSS 里的 .ch-canvas 对上 */
const COLS = 12
const ROW_H = 80
const GAP = 16

/** 默认还是 Bento 那套错落排布；hero 自己占满第一行 */
const DEFAULT_LAYOUT: Record<TileKey, Box> = {
  hero: { x: 0, y: 0, w: 12, h: 2 },
  inbox: { x: 0, y: 2, w: 4, h: 2 },
  review: { x: 4, y: 2, w: 8, h: 2 },
  print: { x: 0, y: 4, w: 4, h: 2 },
  book: { x: 4, y: 4, w: 8, h: 2 },
  ask: { x: 0, y: 6, w: 4, h: 2 },
  think: { x: 4, y: 6, w: 8, h: 2 }
}

const TILE_ORDER: TileKey[] = ['hero', 'inbox', 'review', 'print', 'book', 'ask', 'think']

const LAYOUT_KEY = 'mistakeHomeLayout'
/** 布局结构改了就抬版本号 —— 旧数据直接作废，别硬塞进新网格 */
const LAYOUT_VERSION = 2

/** 读本机存的布局；字段缺了或者坏了就退回默认 */
function loadLayout(): Record<TileKey, Box> {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY)
    if (!raw) return DEFAULT_LAYOUT
    const parsed = JSON.parse(raw) as Partial<Record<TileKey, Box>> & { __v?: number }
    if (parsed.__v !== LAYOUT_VERSION) return DEFAULT_LAYOUT
    const out = { ...DEFAULT_LAYOUT }
    for (const k of TILE_ORDER) {
      const b = parsed[k]
      if (b && [b.x, b.y, b.w, b.h].every((n) => typeof n === 'number')) out[k] = b
    }
    return out
  } catch {
    return DEFAULT_LAYOUT
  }
}

interface Props {
  students: StudentProfile[]
  activeIndex: number
  stats: HomeStats
  onSwitch: (index: number) => void
  onParentMode: () => void
  onCapture: () => void
  onVoice: () => void
  onType: () => void
  onImport: () => void
  /** 今日复习（做过的题到期了） */
  onReview: () => void
  /** 元认知复盘（新题还没复盘过） */
  onReflect: () => void
  /** 我的错题本 */
  onMine: () => void
  /** 挑题做一本错题集 */
  onWorkbook: () => void
  /** 不会的题，问一下 */
  onAsk: () => void
  /** 还没核对的卷子 */
  onInbox: () => void
  inboxCount: number
  /** 开发阶段：先看看摄像头通不通 */
  onTestCamera?: () => void
}

export function ChildHomePage({
  students,
  activeIndex,
  stats,
  onSwitch,
  onParentMode,
  onCapture,
  onVoice,
  onType,
  onImport,
  onReview,
  onReflect,
  onMine,
  onWorkbook,
  onAsk,
  onInbox,
  inboxCount,
  onTestCamera
}: Props) {
  /* ------------------------------ 卡片布局 ------------------------------ */

  const canvasRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<Record<TileKey, Box>>(loadLayout)
  const layoutRef = useRef(layout)
  useEffect(() => {
    layoutRef.current = layout
  }, [layout])

  /** 刚拖完的那一下不要触发卡片的点击跳转 */
  const draggedRef = useRef(false)
  /** 正被拖的卡：用来加个「拿起来」的样式 */
  const [draggingKey, setDraggingKey] = useState<TileKey | null>(null)

  const isCustom = TILE_ORDER.some(
    (k) =>
      layout[k].x !== DEFAULT_LAYOUT[k].x ||
      layout[k].y !== DEFAULT_LAYOUT[k].y ||
      layout[k].w !== DEFAULT_LAYOUT[k].w ||
      layout[k].h !== DEFAULT_LAYOUT[k].h
  )

  function resetLayout(): void {
    setLayout(DEFAULT_LAYOUT)
    localStorage.removeItem(LAYOUT_KEY)
  }

  /** 拖起来的时候一格有多宽多高 */
  function metrics(): { colW: number; rowH: number } {
    const el = canvasRef.current
    const width = el?.getBoundingClientRect().width ?? 0
    const colW = width ? (width - GAP * (COLS - 1)) / COLS : 60
    return { colW, rowH: ROW_H + GAP }
  }

  /**
   * 拖卡片本体 = 挪位置；拖右下角 = 改大小。
   * 移动不到 5px 就当点击，别影响孩子正常点卡片。
   */
  function startDrag(
    e: React.PointerEvent,
    key: TileKey,
    mode: 'move' | 'resize'
  ): void {
    if (e.button !== 0) return
    // hero 里那排按钮自己要用，别让它们起手就被当成拖动
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return
    // 手柄是叠在卡片上的，别把拖手柄当成拖卡片
    if (mode === 'resize') e.stopPropagation()

    const startX = e.clientX
    const startY = e.clientY
    const origin = layoutRef.current[key]
    const { colW, rowH } = metrics()
    let moved = false
    draggedRef.current = false
    /* 拖动过程中的实时位置 —— setState 是异步的，松手时不能指望 layoutRef 已经更新 */
    let live: Box = origin

    const move = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (!moved && Math.hypot(dx, dy) < 5) return
      moved = true
      draggedRef.current = true
      setDraggingKey(key)

      const dCol = Math.round(dx / (colW + GAP))
      const dRow = Math.round(dy / rowH)

      live =
        mode === 'move'
          ? {
              ...origin,
              x: Math.min(Math.max(0, origin.x + dCol), COLS - origin.w),
              y: Math.max(0, origin.y + dRow)
            }
          : {
              ...origin,
              w: Math.min(Math.max(2, origin.w + dCol), COLS - origin.x),
              h: Math.min(Math.max(2, origin.h + dRow), 8)
            }

      const box = live
      setLayout((prev) => ({ ...prev, [key]: box }))
    }

    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDraggingKey(null)
      if (!moved) return

      // 允许摆到别的卡身上 —— 想怎么排是自己的事，别硬塞回去
      localStorage.setItem(
        LAYOUT_KEY,
        JSON.stringify({ ...layoutRef.current, [key]: live, __v: LAYOUT_VERSION })
      )
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** 每张卡在网格里的位置和跨度 */
  const slotStyle = (b: Box): React.CSSProperties => ({
    gridColumn: `${b.x + 1} / span ${b.w}`,
    gridRow: `${b.y + 1} / span ${b.h}`
  })

  /** 刚拖完的那一下别让卡片跳走 */
  const blockAfterDrag = (e: React.MouseEvent): void => {
    if (!draggedRef.current) return
    e.stopPropagation()
    e.preventDefault()
    draggedRef.current = false
  }

  return (
    <div className="ch-root">
      <ChildTopBar
        students={students}
        activeIndex={activeIndex}
        onSwitch={onSwitch}
        onInbox={onInbox}
        inboxCount={inboxCount}
        onParentMode={onParentMode}
      />

      <div className="ch-main">
        <div className="ch-canvas" ref={canvasRef}>
          {/* 主入口：提交错题 —— 它也是一张卡，能拖能缩放 */}
          <div
            className={`ch-slot ch-slot--hero ${draggingKey === 'hero' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.hero)}
            onPointerDown={(e) => startDrag(e, 'hero', 'move')}
          >
            <section className="ch-hero">
              <div className="ch-hero-left">
                <h2 className="ch-hero-title">提交错题</h2>
                <p className="ch-hero-desc">
                  拍下来最快，也可以说一句、打出来
                  <br />
                  AI 会在后台认，认好了叫你
                </p>
              </div>

              <div className="ch-hero-acts" data-no-drag>
                <button type="button" className="ch-shoot" onClick={onCapture}>
                  <IconCamera />
                  <span>拍下来</span>
                </button>
                {onTestCamera && (
                  <button
                    type="button"
                    className="ch-mini"
                    onClick={onTestCamera}
                    title="测试摄像头能不能用"
                  >
                    <IconCamTest />
                    <span>调试</span>
                  </button>
                )}
                <button type="button" className="ch-mini" onClick={onVoice}>
                  <IconMic />
                  <span>说出来</span>
                </button>
                <button type="button" className="ch-mini" onClick={onType}>
                  <IconKeyboard />
                  <span>打出来</span>
                </button>
                <button
                  type="button"
                  className="ch-mini"
                  onClick={onImport}
                  title="导入照片、PDF、Word、txt，或者直接粘贴截图"
                >
                  <IconImport />
                  <span>导入</span>
                </button>
              </div>
            </section>
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'hero', 'resize')}
              title="拖我改大小"
            />
          </div>

          {/* 六张功能卡 —— 可以拖着换位置、拖右下角改大小，布局记在这台机器上 */}
          <div
            className={`ch-slot ${draggingKey === 'review' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.review)}
            onPointerDown={(e) => startDrag(e, 'review', 'move')}
            onClickCapture={blockAfterDrag}
          >
            <Tile
              variant="review"
              wide={layout.review.w >= 7}
              icon={<IconReview />}
              title="今日复习"
              value={`${stats.dueToday} 题`}
              sub={
                stats.upcoming.length
                  ? stats.upcoming
                      .slice(0, 2)
                      .map(([d, n]) => `${relDay(d)} ${n} 道`)
                      .join(' · ')
                  : stats.dueToday > 0
                    ? '到日子了，过一遍'
                    : '今天没有到期的，去休息一下吧'
              }
              subjects={stats.bySubject.due}
              doneText="已做过"
              undoneText="未做过"
              onClick={onReview}
            />
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'review', 'resize')}
              title="拖我改大小"
            />
          </div>
          <div
            className={`ch-slot ${draggingKey === 'think' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.think)}
            onPointerDown={(e) => startDrag(e, 'think', 'move')}
            onClickCapture={blockAfterDrag}
          >
            <Tile
              variant="think"
              wide={layout.think.w >= 7}
              icon={<IconThink />}
              title="认知复盘"
              value={`${stats.newCount} 道`}
              sub="新题都复盘过了"
              subjects={stats.bySubject.pending}
              doneText="已做过"
              undoneText="未做过"
              badge={stats.newCount}
              onClick={onReflect}
            />
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'think', 'resize')}
              title="拖我改大小"
            />
          </div>
          <div
            className={`ch-slot ${draggingKey === 'inbox' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.inbox)}
            onPointerDown={(e) => startDrag(e, 'inbox', 'move')}
            onClickCapture={blockAfterDrag}
          >
            <Tile
              variant="inbox"
              wide={layout.inbox.w >= 7}
              icon={<IconInbox />}
              title="收件箱"
              value={inboxCount ? `${inboxCount} 份` : '空了'}
              sub={inboxCount ? '没弄完的卷子等着' : '拍完先放这儿的卷子'}
              badge={inboxCount}
              onClick={onInbox}
            />
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'inbox', 'resize')}
              title="拖我改大小"
            />
          </div>
          <div
            className={`ch-slot ${draggingKey === 'book' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.book)}
            onPointerDown={(e) => startDrag(e, 'book', 'move')}
            onClickCapture={blockAfterDrag}
          >
            <Tile
              variant="book"
              wide={layout.book.w >= 7}
              icon={<IconBook />}
              title="我的错题本"
              value={`${stats.total} 道`}
              sub="还没有题"
              subjects={stats.bySubject.all}
              doneText="已掌握"
              undoneText="未掌握"
              onClick={onMine}
            />
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'book', 'resize')}
              title="拖我改大小"
            />
          </div>
          <div
            className={`ch-slot ${draggingKey === 'print' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.print)}
            onPointerDown={(e) => startDrag(e, 'print', 'move')}
            onClickCapture={blockAfterDrag}
          >
            <Tile
              variant="print"
              wide={layout.print.w >= 7}
              icon={<IconPrint />}
              title="做错题集"
              value="挑题打印"
              sub="选几道打一本小册子"
              onClick={onWorkbook}
            />
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'print', 'resize')}
              title="拖我改大小"
            />
          </div>
          <div
            className={`ch-slot ${draggingKey === 'ask' ? 'is-dragging' : ''}`}
            style={slotStyle(layout.ask)}
            onPointerDown={(e) => startDrag(e, 'ask', 'move')}
            onClickCapture={blockAfterDrag}
          >
            <Tile
              variant="ask"
              wide={layout.ask.w >= 7}
              icon={<IconAsk />}
              title="讲题"
              value="不会就问"
              sub="拍下来，让它讲讲怎么想"
              onClick={onAsk}
            />
            <span
              className="ch-resize"
              onPointerDown={(e) => startDrag(e, 'ask', 'resize')}
              title="拖我改大小"
            />
          </div>
        </div>

        {isCustom && (
          <button type="button" className="ch-reset-layout" onClick={resetLayout}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7" />
              <path d="M3 4.5V10h5.5" />
            </svg>
            恢复默认布局
          </button>
        )}
      </div>
    </div>
  )
}

/* ---------------------------------- 卡片 ---------------------------------- */

function Tile({
  icon,
  title,
  value,
  sub,
  badge,
  variant,
  wide,
  subjects,
  doneText = '已掌握',
  undoneText = '未掌握',
  onClick
}: {
  icon: React.ReactNode
  title: string
  value: string
  sub: string
  badge?: number
  /** 六张卡各自的色系：review / think / inbox / book / print / ask */
  variant: string
  /** 占两列 */
  wide?: boolean
  /** 按科目拆开的明细（有就替代 sub 那一行） */
  subjects?: SubjectStat[]
  /** 明细里两个状态词，比如「已掌握 / 未掌握」「已做过 / 未做过」 */
  doneText?: string
  undoneText?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`ch-tile ch-tile--${variant} ${wide ? 'ch-tile--wide' : ''}`}
      onClick={onClick}
    >
      <span className="ch-tile-icon">{icon}</span>
      {!!badge && <span className="ch-tile-badge">{badge > 99 ? '99+' : badge}</span>}
      <span className="ch-tile-title">{title}</span>
      <span className="ch-tile-row">
        <span className="ch-tile-value">{value}</span>
        {subjects && subjects.length > 0 && (
          <span className="ch-subjects">
            {subjects.map((x) => (
              <span className="ch-subj" key={x.name}>
                <span className="ch-subj-name">{x.name}</span>
                <span className="ch-subj-num">{x.total}</span>
                <span className="ch-chip is-done">
                  {doneText} {x.done}
                </span>
                <span className="ch-chip">
                  {undoneText} {x.total - x.done}
                </span>
              </span>
            ))}
          </span>
        )}
      </span>
      {(!subjects || subjects.length === 0) && <span className="ch-tile-sub">{sub}</span>}
      <span className="ch-tile-arrow">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12h13" />
          <path d="M12.5 6l6 6-6 6" />
        </svg>
      </span>
    </button>
  )
}

/* ---------------------------------- icons ---------------------------------- */

function IconCamera() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.6l1.3-2.2h6.2L15.9 6h2.6A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-9z" />
      <circle cx="12" cy="13" r="3.6" />
    </svg>
  )
}

function IconCamTest() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.6l1.3-2.2h6.2L15.9 6h2.6A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-9z" />
      <circle cx="12" cy="13" r="3.6" />
      <path d="M17.5 4.5l2.5 2" />
    </svg>
  )
}

function IconMic() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </svg>
  )
}

function IconKeyboard() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M7 10h.01" />
      <path d="M11 10h.01" />
      <path d="M15 10h.01" />
      <path d="M8 14h8" />
    </svg>
  )
}

function IconImport() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v11" />
      <path d="M7.5 10.5L12 15l4.5-4.5" />
      <path d="M4 19h16" />
    </svg>
  )
}

function IconReview() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  )
}

function IconInbox() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 13.5l2.6-6.2A2 2 0 0 1 7.9 6h8.2a2 2 0 0 1 1.8 1.3l2.6 6.2" />
      <path d="M3.5 13.5h5l1 2.2h5l1-2.2h5v4.2a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2v-4.2z" />
    </svg>
  )
}

function IconThink() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5a6.5 6.5 0 0 0-4 11.6c.5.4.9 1 1 1.7l.1 1.2h5.8l.1-1.2c.1-.7.5-1.3 1-1.7a6.5 6.5 0 0 0-4-11.6z" />
      <path d="M9.5 20.5h5" />
      <path d="M10.5 23h3" />
    </svg>
  )
}

function IconBook() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 6.5C10.5 5 8 4.2 5.5 4.2c-.8 0-1.5.1-2 .3v14.4c.5-.2 1.2-.3 2-.3 2.5 0 5 .8 6.5 2.3" />
      <path d="M12 6.5c1.5-1.5 4-2.3 6.5-2.3.8 0 1.5.1 2 .3v14.4c-.5-.2-1.2-.3-2-.3-2.5 0-5 .8-6.5 2.3" />
      <path d="M12 6.5v14.4" />
    </svg>
  )
}

function IconPrint() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 8.5V3.5h11v5" />
      <rect x="3.5" y="8.5" width="17" height="7.5" rx="2" />
      <path d="M6.5 16h11v4.5h-11z" />
    </svg>
  )
}

function IconAsk() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.6 2.6 0 1 1 3.4 2.5c-.6.2-.9.7-.9 1.4v.4" />
      <path d="M12 17h.01" />
    </svg>
  )
}
