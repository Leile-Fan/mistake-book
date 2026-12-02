import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import './photo-lightbox.css'

interface Props {
  src: string
  alt?: string
  /** 左上角一句话，如「第 3 张卷子 · 很清楚」 */
  caption?: string
  hint?: string
  onClose: () => void
  /** 叠在图片上的编辑层（四角、框题）—— 和图片同一个缩放变换，坐标天然对齐 */
  overlay?: ReactNode
  /** 底部工具栏里额外加的几个按钮 */
  tools?: ReactNode
  /** 正在拖四角 / 框题时锁住缩放，免得手一抖图就跑了 */
  lockZoom?: boolean
}

interface View {
  scale: number
  x: number
  y: number
}

const MIN_SCALE = 1
const MAX_SCALE = 6

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

export function PhotoLightbox({
  src,
  alt,
  caption,
  hint,
  onClose,
  overlay,
  tools,
  lockZoom = false
}: Props) {
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null)

  /** 图片真实尺寸 —— overlay 要用它撑出同比例的容器才能精确对齐 */
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)

  useEffect(() => {
    let alive = true
    setNatural(null)
    const probe = new Image()
    probe.onload = () => {
      if (alive && probe.naturalWidth) {
        setNatural({ w: probe.naturalWidth, h: probe.naturalHeight })
      }
    }
    probe.src = src
    return () => {
      alive = false
      probe.onload = null
    }
  }, [src])

  // 图换了（旋转 / 校正之后）就回到适合窗口，别停在原来的缩放位置
  useEffect(() => {
    setView({ scale: 1, x: 0, y: 0 })
  }, [src])

  /* Esc 关闭 */
  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  /** 以某个屏幕坐标为锚点缩放，保证指针下面的那一点不动 */
  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const el = stageRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cx = clientX - rect.left - rect.width / 2
    const cy = clientY - rect.top - rect.height / 2

    setView((v) => {
      const next = clamp(v.scale * factor, MIN_SCALE, MAX_SCALE)
      if (next === v.scale) return v
      const ratio = next / v.scale
      const x = cx - (cx - v.x) * ratio
      const y = cy - (cy - v.y) * ratio
      // 缩回 1 倍时归位，免得图停在奇怪的位置
      return next === MIN_SCALE ? { scale: 1, x: 0, y: 0 } : { scale: next, x, y }
    })
  }, [])

  /** 滚轮缩放。React 的 onWheel 是 passive 的，preventDefault 会失效，这里用原生监听 */
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    function onWheel(e: WheelEvent): void {
      e.preventDefault()
      // 正在拖四角 / 框题时滚轮不缩放，不然一滚图就跑了
      if (lockZoom) return
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12
      zoomAt(e.clientX, e.clientY, factor)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt, lockZoom])

  function zoomCenter(factor: number): void {
    const el = stageRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, factor)
  }

  function reset(): void {
    setView({ scale: 1, x: 0, y: 0 })
  }

  /* 拖拽平移，只在放大后生效 */
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    if (lockZoom || view.scale <= 1) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y }
    setDragging(true)
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    const d = dragRef.current
    if (!d) return
    setView((v) => ({ ...v, x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) }))
  }

  function onPointerUp(): void {
    dragRef.current = null
    setDragging(false)
  }

  /** 双击：没放大就放到 2.5 倍（以双击点为心），已放大就还原 */
  function onDoubleClick(e: React.MouseEvent<HTMLDivElement>): void {
    if (lockZoom) return
    if (view.scale > 1) reset()
    else zoomAt(e.clientX, e.clientY, 2.5)
  }

  const pct = Math.round(view.scale * 100)

  return (
    <div className="pl-root" role="dialog" aria-modal="true" aria-label="放大看图">
      <div className="pl-top">
        {caption && (
          <div className="pl-caption">
            {caption}
            <span className="pl-tip">放大看看边角和老师批改的字</span>
          </div>
        )}
        <button type="button" className="pl-close" onClick={onClose} title="关掉（Esc）">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12" />
            <path d="M18 6L6 18" />
          </svg>
        </button>
      </div>

      <div
        ref={stageRef}
        className={`pl-stage ${dragging ? 'is-dragging' : ''} ${view.scale > 1 ? 'is-zoomed' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        {/* 图片和编辑层在同一个变换里，缩放平移之后坐标依然对得上 */}
        <div
          className="pl-frame"
          style={{
            aspectRatio: natural ? `${natural.w} / ${natural.h}` : undefined,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`
          }}
        >
          <img
            className="pl-image"
            src={src}
            alt={alt ?? '放大的照片'}
            draggable={false}
          />
          {natural && overlay}
        </div>
      </div>

      <div className="pl-bottom">
        <div className="pl-toolbar">
          <button
            type="button"
            className="pl-tbtn"
            onClick={() => zoomCenter(1 / 1.25)}
            disabled={view.scale <= MIN_SCALE}
            title="缩小"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M5 12h14" />
            </svg>
          </button>
          <span className="pl-zoom">{pct}%</span>
          <button
            type="button"
            className="pl-tbtn"
            onClick={() => zoomCenter(1.25)}
            disabled={view.scale >= MAX_SCALE}
            title="放大"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M5 12h14" />
              <path d="M12 5v14" />
            </svg>
          </button>
          <span className="pl-sep" />
          <button type="button" className="pl-tbtn-text" onClick={reset} title="回到适合窗口">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 9V4h5" />
              <path d="M20 15v5h-5" />
              <path d="M15 4h5v5" />
              <path d="M9 20H4v-5" />
            </svg>
            <span>适合窗口</span>
          </button>

          {tools && (
            <>
              <span className="pl-sep" />
              {tools}
            </>
          )}
        </div>
        <div className="pl-hint">
          {hint ??
            (lockZoom ? (
              <>正在编辑：缩放已锁住，做完再放大看细节</>
            ) : (
              <>
                按住拖动看细节 · <b>滚轮</b>缩放 · <b>双击</b>快速放大 · <b>Esc</b> 关掉
              </>
            ))}
        </div>
      </div>
    </div>
  )
}
