import { useEffect, useRef, useState } from 'react'
import { PhotoLightbox } from '../components/PhotoLightbox'
import { TextQuestionDialog } from '../components/TextQuestionDialog'
import type { TextDraftInput } from '../components/TextQuestionDialog'
import { analyzePhoto } from '../lib/imageQuality'
import { detectPaperCorners, warpPaper, type Corners } from '../lib/paperScan'
import { rotateImage } from '../lib/rotateImage'
import { enhanceDocument } from '../lib/enhanceDoc'
import './photo-check.css'

export interface QualityCheck {
  label: string
  ok: boolean
  note: string
}

export interface PhotoQuality {
  verdict: 'good' | 'warn'
  /** 很清楚 / 有点糊 */
  title: string
  hint: string
  checks: QualityCheck[]
}

/** 孩子在图上自己框的「这张要认的区域」，归一化坐标 */
export interface Frame {
  x: number
  y: number
  w: number
  h: number
}

export interface BatchPhoto {
  id: string
  url: string
  /** 这套卷子分几栏。单栏最常见；双栏三栏要让模型按栏扫题，否则题号位置会串 */
  columns?: 1 | 2 | 3
  /** 手动框选的题目区域，有的话会让 AI 重点看这几块 */
  frames?: Frame[]
}

/** 用嘴说 / 手打 进来的一道题，跟照片一起等核对 */
export interface TextDraft {
  id: string
  method: 'voice' | 'type'
  subject: string
  stem: string
  answer: string
}

/** 没检测到纸张边界时，从画面四角稍微内缩一点开始，让用户自己拖 */
const DEFAULT_CORNERS: Corners = [
  { x: 0.03, y: 0.03 },
  { x: 0.97, y: 0.03 },
  { x: 0.97, y: 0.97 },
  { x: 0.03, y: 0.97 }
]

/** 质量检测没跑起来时的兜底：别把流程卡死 */
const FALLBACK_QUALITY: PhotoQuality = {
  verdict: 'good',
  title: '已拍下',
  hint: '质量检测没跑起来，先按好的处理',
  checks: [
    { label: '字看得清', ok: true, note: '未检测' },
    { label: '光线够', ok: true, note: '未检测' },
    { label: '黑白分明', ok: true, note: '未检测' }
  ]
}

interface Props {
  photo: BatchPhoto
  /** 这一批拍的所有照片，底部缩略图用 */
  batch: BatchPhoto[]
  /** 这一批里的文字题 */
  drafts: TextDraft[]
  /** 导入 PDF 转图中 */
  importing?: boolean
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  /** 透视校正之后换掉这一张的图 */
  onReplacePhoto: (id: string, url: string) => void
  /** 手动框题 */
  onFramesChange: (id: string, frames: Frame[]) => void
  /** 改这套卷子的栏数 */
  onColumnsChange?: (id: string, columns: 1 | 2 | 3) => void
  /** 识别前是否增强图片 */
  enhance?: boolean
  onEnhanceChange?: (on: boolean) => void
  onRetake: () => void
  onImport: () => void
  onAddText: (draft: TextDraftInput) => void
  onRemoveDraft: (id: string) => void
  onContinue: () => void
  onExit: () => void
  /** 先不核对，把这一批放回收件箱 */
  onShelve?: () => void
}

export function PhotoCheckPage({
  photo,
  batch,
  drafts,
  importing = false,
  onSelect,
  onDelete,
  onReplacePhoto,
  onFramesChange,
  onColumnsChange,
  enhance = true,
  onEnhanceChange,
  onRetake,
  onImport,
  onAddText,
  onRemoveDraft,
  onContinue,
  onExit,
  onShelve
}: Props) {
  const [lightbox, setLightbox] = useState(false)
  const [dialog, setDialog] = useState<'voice' | 'type' | null>(null)

  /* 增强后的图。缓存记着「是从哪张原图算出来的」，
     拉正 / 旋转之后 url 变了，旧缓存自动失效，否则主图会一直显示老图 */
  const [enhanced, setEnhanced] = useState<Record<string, { from: string; to: string }>>({})
  const [enhancing, setEnhancing] = useState(false)
  /** 按住图片时看原图，用来对比 */
  const [peeking, setPeeking] = useState(false)
  /** 这次点击是不是「按住对比」触发的，是的话别弹灯箱 */
  const peekedRef = useRef(false)

  useEffect(() => {
    if (!enhance) return
    if (enhanced[photo.id]?.from === photo.url) return

    let alive = true
    setEnhancing(true)
    void enhanceDocument(photo.url)
      .then((out) => {
        if (!alive) return
        setEnhanced((prev) => ({ ...prev, [photo.id]: { from: photo.url, to: out } }))
      })
      .finally(() => {
        if (alive) setEnhancing(false)
      })

    return () => {
      alive = false
    }
  }, [enhance, photo.id, photo.url, enhanced])

  const enhancedUrl =
    enhanced[photo.id]?.from === photo.url ? enhanced[photo.id].to : null
  const showEnhanced = enhance && !peeking && !!enhancedUrl
  const displayUrl = showEnhanced ? enhancedUrl : photo.url
  /** 删除要按两下，防止孩子手滑 */
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const confirmTimer = useRef(0)
  /** 当前这张的实测结果，换图自动重算 */
  const [quality, setQuality] = useState<PhotoQuality | null>(null)

  /** 图片原始尺寸，用来把 overlay 和图片精确对齐 */
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)
  /** 自动检测到的纸张四角；null = 没找到可靠的边界 */
  const [autoCorners, setAutoCorners] = useState<Corners | null>(null)
  /** 正在编辑的四角 */
  const [corners, setCorners] = useState<Corners | null>(null)
  /** 校正前的原图，允许反悔 */
  const [originals, setOriginals] = useState<Record<string, string>>({})
  /** 手动框题：正在框的那一块 + 已画好的 */
  const [framing, setFraming] = useState(false)
  const [pending, setPending] = useState<Frame | null>(null)

  const frames = photo.frames ?? []

  function setFrames(next: Frame[]): void {
    onFramesChange(photo.id, next)
  }

  /** 在图上按下拖动 = 框一道题 */
  function startFraming(e: React.PointerEvent<HTMLDivElement>): void {
    if (!framing || adjusting) return
    const box = e.currentTarget
    const rect = box.getBoundingClientRect()
    const x0 = (e.clientX - rect.left) / rect.width
    const y0 = (e.clientY - rect.top) / rect.height

    const move = (ev: PointerEvent): void => {
      const x1 = Math.min(Math.max((ev.clientX - rect.left) / rect.width, 0), 1)
      const y1 = Math.min(Math.max((ev.clientY - rect.top) / rect.height, 0), 1)
      setPending({
        x: Math.min(x0, x1),
        y: Math.min(y0, y1),
        w: Math.abs(x1 - x0),
        h: Math.abs(y1 - y0)
      })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setPending((cur) => {
        // 太小的一划当误触，丢掉
        if (cur && cur.w > 0.04 && cur.h > 0.01) {
          onFramesChange(photo.id, [...(photo.frames ?? []), cur])
        }
        return null
      })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  /** 是否正在拖动四角 */
  const [adjusting, setAdjusting] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [rotating, setRotating] = useState(false)

  useEffect(() => () => window.clearTimeout(confirmTimer.current), [])

  // 拿图片真实尺寸
  useEffect(() => {
    let alive = true
    setNatural(null)
    const probe = new Image()
    probe.onload = () => {
      if (alive && probe.naturalWidth) {
        setNatural({ w: probe.naturalWidth, h: probe.naturalHeight })
      }
    }
    probe.src = photo.url
    return () => {
      alive = false
      probe.onload = null
    }
  }, [photo.url])

  // 换图就自动找一次纸张边界
  useEffect(() => {
    let alive = true
    setAutoCorners(null)
    setCorners(null)
    setAdjusting(false)
    detectPaperCorners(photo.url).then((c) => {
      if (alive) setAutoCorners(c)
    })
    return () => {
      alive = false
    }
  }, [photo.url])

  /** 点「校正取景」：有自动结果就用，没有就从画面四角开始手动拖 */
  function startAdjust(): void {
    setCorners(autoCorners ?? DEFAULT_CORNERS)
    setAdjusting(true)
  }

  /** 拖四角 */
  function startDrag(e: React.PointerEvent<HTMLElement>, idx: number): void {
    const box = e.currentTarget.parentElement
    if (!box) return
    e.preventDefault()
    e.stopPropagation()

    const rect = box.getBoundingClientRect()

    const move = (ev: PointerEvent): void => {
      const x = Math.min(Math.max((ev.clientX - rect.left) / rect.width, 0), 1)
      const y = Math.min(Math.max((ev.clientY - rect.top) / rect.height, 0), 1)
      setCorners((prev) => {
        if (!prev) return prev
        const next = [...prev] as Corners
        next[idx] = { x, y }
        return next
      })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  /** 按四角把梯形拉成矩形 */
  async function applyScan(): Promise<void> {
    if (!corners) return
    setScanning(true)
    try {
      const url = await warpPaper(photo.url, corners)
      if (url) {
        // 记一份校正前的，校正完觉得更糊了可以还原
        setOriginals((prev) => ({ ...prev, [photo.id]: prev[photo.id] ?? photo.url }))
        // 图变了，原来的框坐标没意义了
        setFrames([])
        onReplacePhoto(photo.id, url)
        setAdjusting(false)
      } else {
        window.alert('这张校正不了，四角可能没围出正经的四边形，重拖一下')
      }
    } finally {
      setScanning(false)
    }
  }

  function restoreOriginal(): void {
    const original = originals[photo.id]
    if (!original) return
    onReplacePhoto(photo.id, original)
    setOriginals((prev) => {
      const next = { ...prev }
      delete next[photo.id]
      return next
    })
  }

  /** 转 90 度把卷面调正；任意角度也走这里 */
  async function rotate(deg: number): Promise<void> {
    if (rotating) return
    setRotating(true)
    try {
      const url = await rotateImage(photo.url, deg)
      if (!url) return
      setOriginals((prev) => ({ ...prev, [photo.id]: prev[photo.id] ?? photo.url }))
      // 转过之后原来的框和四角都失效了
      setFrames([])
      setCorners(null)
      setAdjusting(false)
      onReplacePhoto(photo.id, url)
    } finally {
      setRotating(false)
    }
  }

  /**
   * 图上的编辑层：校正四角 + 手动框题。
   * 检查页和放大视图共用同一份，坐标都用百分比，放大缩小时自动对齐。
   */
  const overlay = (
    <>
      {framing && !adjusting && (
        <div className="pc-frame-layer" onPointerDown={startFraming} />
      )}

      {frames.map((f, i) => (
        <div
          key={i}
          className="pc-frame"
          style={{
            left: `${f.x * 100}%`,
            top: `${f.y * 100}%`,
            width: `${f.w * 100}%`,
            height: `${f.h * 100}%`
          }}
        >
          <span className="pc-frame-no">{i + 1}</span>
          {framing && (
            <button
              type="button"
              className="pc-frame-del"
              onClick={(e) => {
                e.stopPropagation()
                setFrames(frames.filter((_, j) => j !== i))
              }}
              title="删掉这个框"
            >
              <IconX />
            </button>
          )}
        </div>
      ))}

      {pending && (
        <div
          className="pc-frame pc-frame--pending"
          style={{
            left: `${pending.x * 100}%`,
            top: `${pending.y * 100}%`,
            width: `${pending.w * 100}%`,
            height: `${pending.h * 100}%`
          }}
        />
      )}

      {adjusting && corners && (
        <>
          <svg
            className="pc-corners"
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <polygon
              className="pc-corner-poly"
              points={corners.map((p) => `${p.x},${p.y}`).join(' ')}
            />
          </svg>
          {corners.map((p, i) => (
            <span
              key={i}
              className="pc-corner-dot"
              style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
              onPointerDown={(e) => startDrag(e, i)}
            />
          ))}
        </>
      )}
    </>
  )

  useEffect(() => {
    let alive = true
    setQuality(null)
    analyzePhoto(photo.url)
      .then((q) => {
        if (alive) setQuality(q)
      })
      .catch(() => {
        if (alive) setQuality(FALLBACK_QUALITY)
      })
    return () => {
      alive = false
    }
  }, [photo.url])

  const good = quality?.verdict === 'good'
  const index = Math.max(batch.findIndex((b) => b.id === photo.id) + 1, 1)
  const total = batch.length + drafts.length

  function askDelete(id: string): void {
    window.clearTimeout(confirmTimer.current)
    if (confirmId === id) {
      setConfirmId(null)
      onDelete(id)
      return
    }
    setConfirmId(id)
    confirmTimer.current = window.setTimeout(() => setConfirmId(null), 3200)
  }

  function removeDraft(id: string): void {
    window.clearTimeout(confirmTimer.current)
    if (confirmId === id) {
      setConfirmId(null)
      onRemoveDraft(id)
      return
    }
    setConfirmId(id)
    confirmTimer.current = window.setTimeout(() => setConfirmId(null), 3200)
  }

  return (
    <div className="pc-root">
      <header className="pc-top">
        <div className="pc-logo">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H19a.5.5 0 0 1 .5.5V19a.5.5 0 0 1-.5.5H5.5A1.5 1.5 0 0 1 4 18V4.5z" />
            <path d="M4 17h15.5" />
            <path d="M9 7.5h6" />
          </svg>
        </div>
        <div className="pc-brand">图片检查</div>

        <button type="button" className="pc-exit" onClick={onExit}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6F7C78" strokeWidth="1.8" strokeLinecap="round">
            <path d="M6 6l12 12" />
            <path d="M18 6L6 18" />
          </svg>
          先不拍了
        </button>
      </header>

      <div className="pc-main">
        <div className="pc-cols">
          {/* 左：缩略图竖排在左，大图占剩下的 */}
          <section className="pc-photo-card">
            <div className="pc-photo-body">
            <div className="pc-thumbs">
              {batch.map((p, i) => (
                <div key={p.id} className={`pc-thumb ${p.id === photo.id ? 'is-current' : ''}`}>
                  <button
                    type="button"
                    className="pc-thumb-btn"
                    onClick={() => onSelect(p.id)}
                    title={`第 ${i + 1} 张`}
                  >
                    <img src={p.url} alt="" draggable={false} />
                  </button>
                  <button
                    type="button"
                    className={`pc-thumb-del ${confirmId === p.id ? 'is-arming' : ''}`}
                    onClick={() => askDelete(p.id)}
                    title={confirmId === p.id ? '再点一下真删掉' : '删掉这张'}
                  >
                    <IconX />
                  </button>
                  <span className="pc-thumb-no">{i + 1}</span>
                </div>
              ))}

              {drafts.map((d) => (
                <div key={d.id} className="pc-thumb pc-thumb--text">
                  <button
                    type="button"
                    className="pc-thumb-btn pc-thumb-text"
                    title={d.stem}
                    onClick={() => setDialog(d.method)}
                  >
                    <span className="pc-thumb-mark">{d.method === 'voice' ? '说' : '打'}</span>
                    <span className="pc-thumb-subj">{d.subject}</span>
                  </button>
                  <button
                    type="button"
                    className={`pc-thumb-del ${confirmId === d.id ? 'is-arming' : ''}`}
                    onClick={() => removeDraft(d.id)}
                    title={confirmId === d.id ? '再点一下真删掉' : '删掉这道题'}
                  >
                    <IconX />
                  </button>
                </div>
              ))}

              <button
                type="button"
                className="pc-thumb-add"
                onClick={onRetake}
                title="再拍一张"
                disabled={importing}
              >
                <IconPlus />
              </button>
              <span className="pc-thumb-label">
                {importing ? '导入中' : `${total} 张`}
              </span>
            </div>

            <div className="pc-shot">
              <div
                className="pc-shot-inner"
                style={natural ? { aspectRatio: `${natural.w} / ${natural.h}` } : undefined}
              >
                <img
                  src={displayUrl}
                  alt={`第 ${index} 张照片`}
                  draggable={false}
                  onPointerDown={() => {
                    if (!showEnhanced) return
                    peekedRef.current = true
                    setPeeking(true)
                  }}
                  onPointerUp={() => {
                    setPeeking(false)
                    // 让 click 先跑完再清标记
                    window.setTimeout(() => {
                      peekedRef.current = false
                    }, 0)
                  }}
                  onPointerLeave={() => setPeeking(false)}
                  onClick={() => {
                    if (!framing && !peekedRef.current) setLightbox(true)
                  }}
                />

                {/* 增强中 / 已增强的角标 —— 按住图片能看原图 */}
                {enhance && (
                  <span className="pc-enhance-badge">
                    {enhancing
                      ? '增强中…'
                      : enhancedUrl
                        ? peeking
                          ? '原图'
                          : '按住看原图'
                        : ''}
                  </span>
                )}

                {overlay}
              </div>

              {/* 悬浮工具条 */}
              <div className={`pc-shot-tools ${adjusting ? 'is-pinned' : ''}`}>
                {adjusting ? (
                  <>
                    <span className="pc-tool-hint">拖四角对准卷子</span>
                    <button
                      type="button"
                      className="pc-tool"
                      onClick={() => setAdjusting(false)}
                      disabled={scanning}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="pc-tool pc-tool--primary"
                      onClick={() => void applyScan()}
                      disabled={scanning}
                    >
                      {scanning ? '校正中…' : '拉正'}
                    </button>
                  </>
                ) : (
                  <>
                    {framing && <span className="pc-tool-hint">在图上拖出题目</span>}
                    {originals[photo.id] && (
                      <button type="button" className="pc-tool" onClick={restoreOriginal}>
                        还原原图
                      </button>
                    )}
                    <button
                      type="button"
                      className="pc-tool"
                      onClick={() => void rotate(-90)}
                      disabled={rotating}
                      title="逆时针转 90°"
                    >
                      <IconRotate ccw />
                    </button>
                    <button
                      type="button"
                      className="pc-tool"
                      onClick={() => void rotate(90)}
                      disabled={rotating}
                      title="顺时针转 90°"
                    >
                      <IconRotate />
                    </button>
                    <button
                      type="button"
                      className={`pc-tool ${framing ? 'is-on' : ''}`}
                      onClick={() => setFraming(!framing)}
                      title="在图上框出要认的题，AI 就只认这些地方"
                    >
                      <IconFrame />
                      {framing ? `框题 ${frames.length || ''}`.trim() : '框题'}
                    </button>
                    <button
                      type="button"
                      className="pc-tool"
                      onClick={startAdjust}
                      title="把拍歪的卷子拉正，AI 更好认"
                    >
                      <IconCrop />
                      校正
                    </button>
                    <button
                      type="button"
                      className={`pc-tool ${enhance ? 'is-on' : ''}`}
                      onClick={() => onEnhanceChange?.(!enhance)}
                      title={enhance ? '当前是增强画面，点了看原图' : '当前是原图，点了增强'}
                    >
                      <IconContrast />
                      增强
                    </button>
                    <button
                      type="button"
                      className="pc-tool"
                      onClick={() => setLightbox(true)}
                    >
                      <IconZoom />
                      放大看
                    </button>
                  </>
                )}
              </div>
            </div>
            </div>
          </section>

          {/* 右：判定 */}
          <section className={`pc-verdict ${quality && !good ? 'is-warn' : ''}`}>
            {!quality ? (
              <div className="pc-checking">
                <span className="pc-spinner" />
                <span>正在看这张拍清楚没有…</span>
              </div>
            ) : (
              <>
            <div className="pc-badge">
              {good ? (
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              ) : (
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#B06E22" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 8v6" />
                  <path d="M12 17.5h.01" />
                  <circle cx="12" cy="12" r="9" />
                </svg>
              )}
            </div>

            <h2 className="pc-v-title">{quality.title}</h2>
            <p className="pc-v-sub">{quality.hint}</p>

            <div className="pc-checks">
              {quality.checks.map((c) => (
                <div className="pc-check" key={c.label}>
                  <span className={`pc-check-ic ${c.ok ? '' : 'is-warn'}`}>
                    {c.ok ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    ) : (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#B06E22" strokeWidth="2.6" strokeLinecap="round">
                        <path d="M12 7v6" />
                        <path d="M12 16.5h.01" />
                      </svg>
                    )}
                  </span>
                  <span className="pc-check-label">{c.label}</span>
                  <span className={`pc-check-note ${c.ok ? '' : 'is-warn'}`}>{c.note}</span>
                </div>
              ))}
            </div>
              </>
            )}

            {/* 这套卷子怎么排版的 —— 告诉 AI 一声，题号位置才不会串栏 */}
            <div className="pc-columns">
              <span className="pc-columns-label">版面</span>
              <div className="pc-columns-opts">
                {([1, 2, 3] as const).map((n) => {
                  const on = (photo.columns ?? 1) === n
                  return (
                    <button
                      key={n}
                      type="button"
                      className={`pc-columns-btn ${on ? 'is-on' : ''}`}
                      onClick={() => onColumnsChange?.(photo.id, n)}
                    >
                      {n === 1 ? '单栏' : n === 2 ? '双栏' : '三栏'}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pc-btns">
              <button type="button" className="pc-btn-main" onClick={onRetake}>
                <IconCamera />
                <span>{!quality || good ? '再拍一张' : '重拍这张'}</span>
              </button>

              {/* 除了拍，还能说、能打、能导入 —— 都进这一批 */}
              <div className="pc-add-row">
                <button type="button" className="pc-add" onClick={() => setDialog('voice')}>
                  <IconMic />
                  <span>说出来</span>
                </button>
                <button type="button" className="pc-add" onClick={() => setDialog('type')}>
                  <IconKeyboard />
                  <span>打出来</span>
                </button>
                <button type="button" className="pc-add" onClick={onImport} disabled={importing}>
                  {importing ? <IconSpinner /> : <IconFile />}
                  <span>{importing ? '导入中' : '导入'}</span>
                </button>
              </div>

              <button type="button" className="pc-btn-sub" onClick={onContinue}>
                <span>就这几张，去核对</span>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#4A5A55" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h13" />
                  <path d="M12.5 6l6 6-6 6" />
                </svg>
              </button>

              {onShelve && (
                <button type="button" className="pc-btn-shelve" onClick={onShelve}>
                  先放回收件箱，等会儿再核对
                </button>
              )}
            </div>

            <p className="pc-hint">
              拿不准就点图放大看看
              <br />
              模糊的照片 AI 认不准，白等一场
            </p>
          </section>
        </div>
      </div>

      {lightbox && (
        <PhotoLightbox
          src={enhance && enhancedUrl ? enhancedUrl : photo.url}
          alt={`第 ${index} 张照片`}
          caption={`第 ${index} 张卷子${quality ? ` · ${quality.title}` : ''}`}
          onClose={() => setLightbox(false)}
          overlay={overlay}
          lockZoom={adjusting || framing}
          tools={
            adjusting ? (
              <>
                <span className="pl-tool-hint">拖四角对准卷子</span>
                <button
                  type="button"
                  className="pl-tbtn-text"
                  onClick={() => setAdjusting(false)}
                  disabled={scanning}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="pl-tbtn-text pl-tbtn-text--primary"
                  onClick={() => void applyScan()}
                  disabled={scanning}
                >
                  {scanning ? '校正中…' : '拉正'}
                </button>
              </>
            ) : (
              <>
                {framing && <span className="pl-tool-hint">在图上拖出题目</span>}
                {originals[photo.id] && (
                  <button type="button" className="pl-tbtn-text" onClick={restoreOriginal}>
                    还原
                  </button>
                )}
                <button
                  type="button"
                  className="pl-tbtn"
                  onClick={() => void rotate(-90)}
                  disabled={rotating}
                  title="逆时针转 90°"
                >
                  <IconRotate ccw />
                </button>
                <button
                  type="button"
                  className="pl-tbtn"
                  onClick={() => void rotate(90)}
                  disabled={rotating}
                  title="顺时针转 90°"
                >
                  <IconRotate />
                </button>
                <button
                  type="button"
                  className={`pl-tbtn-text ${framing ? 'is-on' : ''}`}
                  onClick={() => setFraming(!framing)}
                >
                  <IconFrame />
                  <span>框题{frames.length ? ` ${frames.length}` : ''}</span>
                </button>
                <button type="button" className="pl-tbtn-text" onClick={startAdjust}>
                  <IconCrop />
                  <span>校正</span>
                </button>
                <button
                  type="button"
                  className={`pl-tbtn-text ${enhance ? 'is-on' : ''}`}
                  onClick={() => onEnhanceChange?.(!enhance)}
                  title={enhance ? '当前是增强画面，点了看原图' : '当前是原图，点了增强'}
                >
                  <IconContrast />
                  <span>增强</span>
                </button>
              </>
            )
          }
        />
      )}

      {dialog && (
        <TextQuestionDialog
          method={dialog}
          onClose={() => setDialog(null)}
          onSubmit={(draft) => {
            onAddText(draft)
            setDialog(null)
          }}
        />
      )}
    </div>
  )
}

function IconContrast() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5v17" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function IconZoom() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M11 8v5" />
      <path d="M8.5 10.5h5" />
      <path d="M15.5 15.5l4.5 4.5" />
    </svg>
  )
}

function IconCamera() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.6l1.3-2.2h6.2L15.9 6h2.6A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-9z" />
      <circle cx="12" cy="13" r="3.6" />
    </svg>
  )
}

function IconRotate({ ccw = false }: { ccw?: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={ccw ? { transform: 'scaleX(-1)' } : undefined}
    >
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 5v6h-6" />
    </svg>
  )
}

function IconFrame() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="5" width="17" height="6" rx="1.5" />
      <rect x="3.5" y="14" width="17" height="6" rx="1.5" />
    </svg>
  )
}

function IconCrop() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 3v14.5H21" />
      <path d="M3 6.5h14.5V21" />
    </svg>
  )
}

function IconX() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round">
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

function IconMic() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" />
      <path d="M12 18v3" />
    </svg>
  )
}

function IconKeyboard() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M7 10h.01M10.5 10h.01M14 10h.01M17.5 10h.01M7 13h.01M17.5 13h.01" />
      <path d="M10 15.5h4" />
    </svg>
  )
}

function IconFile() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6.5 3H14l4.5 4.5V19a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6" />
      <path d="M9 16.5h4" />
    </svg>
  )
}

function IconSpinner() {
  return (
    <svg className="pc-spin" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <path d="M12 3a9 9 0 0 1 9 9" />
    </svg>
  )
}
