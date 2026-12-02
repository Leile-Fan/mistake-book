/**
 * 就地改一道题。
 *
 * AI 认错了字、抄漏了选项、答案位置写反了 —— 与其点「认错了」重来一遍
 * 再等半分钟，不如直接改。重认是给「整道题都跑偏了」用的。
 */
import { useEffect, useRef, useState } from 'react'
import type { ReviewItem } from '../../../shared/recognize/state'
import './item-editor.css'

interface Props {
  item: ReviewItem
  /** 这张卷子的原图，右侧对照用 */
  imageUrl?: string
  onClose: () => void
  onSave: (patch: Partial<ReviewItem>) => void
}

export function ItemEditor({ item, imageUrl, onClose, onSave }: Props) {
  const [stem, setStem] = useState(item.payload?.rawStem ?? item.stem)
  const [myAnswer, setMyAnswer] = useState(item.payload?.myAnswer ?? '')
  const [correctAnswer, setCorrectAnswer] = useState(item.payload?.correctAnswer ?? '')
  const [options, setOptions] = useState((item.payload?.options ?? []).join('\n'))
  /** 题干配图：示意图、几何图这些 AI 抄不下来的东西，粘贴进来 */
  const [figures, setFigures] = useState<string[]>(item.payload?.figures ?? [])
  const stemRef = useRef<HTMLTextAreaElement>(null)

  /* 右侧原图：滚轮缩放 + 左键拖动，方便定位到具体那道题 */
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const panRef = useRef<{ sx: number; sy: number; bx: number; by: number } | null>(null)
  const imgBoxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = imgBoxRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      setZoom((z) => Math.min(4, Math.max(0.6, z - e.deltaY * 0.0018)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function startPan(e: React.PointerEvent): void {
    e.stopPropagation()
    panRef.current = { sx: e.clientX, sy: e.clientY, bx: pan.x, by: pan.y }
    const move = (ev: PointerEvent): void => {
      const d = panRef.current
      if (!d) return
      setPan({ x: d.bx + ev.clientX - d.sx, y: d.by + ev.clientY - d.sy })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      panRef.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  function resetView(): void {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  /* 弹窗能拖着走 —— 改题时经常要看被它盖住的那块卷子 */
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ sx: number; sy: number; bx: number; by: number } | null>(null)

  function startDrag(e: React.PointerEvent): void {
    // 标题栏上的按钮不算拖动
    if ((e.target as HTMLElement).closest('button')) return
    dragRef.current = { sx: e.clientX, sy: e.clientY, bx: pos.x, by: pos.y }

    const move = (ev: PointerEvent): void => {
      const d = dragRef.current
      if (!d) return
      setPos({ x: d.bx + ev.clientX - d.sx, y: d.by + ev.clientY - d.sy })
    }
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      dragRef.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  useEffect(() => {
    stemRef.current?.focus()
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent): void {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
      // ⌘Enter 保存 —— 编辑器里普通 Enter 要留来换行
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        save()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** 粘进来的截图先压一下，别把一两兆的图原样塞进 md */
  function shrink(dataUrl: string, maxSide = 1400): Promise<string> {
    return new Promise((resolve) => {
      const img = new Image()
      img.onload = () => {
        const { naturalWidth: w, naturalHeight: h } = img
        const scale = Math.min(1, maxSide / Math.max(w, h))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(w * scale))
        canvas.height = Math.max(1, Math.round(h * scale))
        const ctx = canvas.getContext('2d')
        if (!ctx) return resolve(dataUrl)
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', 0.9))
      }
      img.onerror = () => resolve(dataUrl)
      img.src = dataUrl
    })
  }

  function onStemPaste(e: React.ClipboardEvent): void {
    const items = e.clipboardData?.items
    if (!items) return
    for (const it of Array.from(items)) {
      if (!it.type.startsWith('image/')) continue
      const file = it.getAsFile()
      if (!file) continue
      e.preventDefault()
      const reader = new FileReader()
      reader.onload = () => {
        void shrink(String(reader.result)).then((url) => setFigures((prev) => [...prev, url]))
      }
      reader.readAsDataURL(file)
      return
    }
  }

  function save(): void {
    const optList = options
      .split('\n')
      .map((o) => o.trim())
      .filter(Boolean)

    onSave({
      stem: optList.length ? `${stem}\n\n${optList.join('\n')}` : stem,
      payload: {
        ...item.payload,
        rawStem: stem,
        options: optList,
        myAnswer,
        correctAnswer,
        figures
      }
    })
  }

  return (
    <div className="ie-mask" onClick={onClose}>
      <div
        className="ie-card"
        style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ie-head" onPointerDown={startDrag} style={{ cursor: 'move' }}>
          <span className="ie-title">改这道题</span>
          <span className="ie-sub">拖标题栏可移动 · ⌘Enter 保存 · Esc 关掉</span>
          <button type="button" className="ie-x" onClick={onClose}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12" />
              <path d="M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="ie-cols">
        <div className="ie-body">
          <label className="ie-field">
            <span className="ie-label">题干</span>
            <textarea
              ref={stemRef}
              className="ie-input"
              rows={8}
              value={stem}
              onChange={(e) => setStem(e.target.value)}
              onPaste={onStemPaste}
              placeholder="题目原文，公式用 $...$"
            />
            <span className="ie-hint">
              示意图、几何图 AI 抄不下来 —— 截个图按 ⌘V 粘到这里
            </span>
          </label>

          {figures.length > 0 && (
            <div className="ie-figures">
              {figures.map((f, i) => (
                <div className="ie-figure" key={i}>
                  <img src={f} alt={`配图 ${i + 1}`} draggable={false} />
                  <button
                    type="button"
                    className="ie-figure-x"
                    onClick={() => setFigures((prev) => prev.filter((_, k) => k !== i))}
                    title="删掉这张配图"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round">
                      <path d="M6 6l12 12" />
                      <path d="M18 6L6 18" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          )}

          <label className="ie-field">
            <span className="ie-label">
              选项
              <em>一行一个，没有就留空</em>
            </span>
            <textarea
              className="ie-input"
              rows={3}
              value={options}
              onChange={(e) => setOptions(e.target.value)}
              placeholder={'A. ...\nB. ...'}
            />
          </label>

          <div className="ie-row">
            <label className="ie-field">
              <span className="ie-label">我的答案</span>
              <textarea
                className="ie-input ie-input--hand"
                rows={2}
                value={myAnswer}
                onChange={(e) => setMyAnswer(e.target.value)}
              />
            </label>
            <label className="ie-field">
              <span className="ie-label">标准答案</span>
              <textarea
                className="ie-input ie-input--hand"
                rows={2}
                value={correctAnswer}
                onChange={(e) => setCorrectAnswer(e.target.value)}
              />
            </label>
          </div>

          <p className="ie-tip">
            这里是直接改结果，不会再等一次识别。整张都认歪了的话，
            关掉弹窗点右上角的「AI 重新识别」。
          </p>
        </div>

        {imageUrl && (
          <div className="ie-side">
            <div className="ie-side-head">
              <span className="ie-side-label">原图 · 拖动着看，滚轮缩放</span>
              <button type="button" className="ie-side-reset" onClick={resetView}>
                复位
              </button>
            </div>
            <div className="ie-side-img" ref={imgBoxRef} onPointerDown={startPan}>
              <img
                src={imageUrl}
                alt="试卷原图"
                draggable={false}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                  cursor: 'grab'
                }}
              />
            </div>
            <div className="ie-side-zoom">{Math.round(zoom * 100)}%</div>
          </div>
        )}
        </div>

        <div className="ie-foot">
          <button type="button" className="ie-btn" onClick={onClose}>
            取消
          </button>
          <button type="button" className="ie-btn ie-btn--dark" onClick={save}>
            保存
          </button>
        </div>
      </div>
    </div>
  )
}
