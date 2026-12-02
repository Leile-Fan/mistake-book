import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  FLAG_REASONS,
  canCommit,
  createInitialState,
  reviewReducer,
  sheetStats,
  splitForCommit,
  statusHint,
  type FlagReason,
  type BBox,
  type ReviewItem,
  type ReviewSheet
} from '../../../shared/recognize/state'
import { Rich } from '../components/Tex'
import { tidyStem } from '../../../shared/stem'
import { ItemEditor } from '../components/ItemEditor'
import './recognize-review.css'

interface Props {
  sheets: ReviewSheet[]
  /** 让 AI 对某道题重认一次；返回 null 表示没得到更好的结果 */
  onRetry: (
    sheetId: string,
    itemId: string,
    reasons: FlagReason[]
  ) => Promise<Partial<ReviewItem> | null>
  onCommit: (accepted: ReviewItem[], escalated: ReviewItem[]) => Promise<void>
  /** 整张卷子重新认一遍（框调完了还是不对时用） */
  onRecognizeAgain?: (sheetId: string) => Promise<ReviewItem[] | null>
  onExit?: () => void
}

export function RecognizeReviewPage({ sheets, onRetry, onCommit, onRecognizeAgain, onExit }: Props) {
  const [state, dispatch] = useReducer(reviewReducer, sheets, createInitialState)
  const [committing, setCommitting] = useState(false)
  /** 正在展开编辑的那道题 */
  const [editing, setEditing] = useState<string | null>(null)
  /** 图片放大看（放大后照样能拖框） */
  const [zoomed, setZoomed] = useState(false)
  /** 整张重认中 */
  const [reReading, setReReading] = useState(false)

  /* 拖框：拖的过程中先在本地预览，松手才落到 state 里 */
  const svgRef = useRef<SVGSVGElement | null>(null)
  const dragRef = useRef<{
    itemId: string
    corner: number
    startX: number
    startY: number
    box: { x: number; y: number; w: number; h: number }
    rect: DOMRect
    minW: number
    minH: number
  } | null>(null)
  const [dragBox, setDragBox] = useState<{ itemId: string; box: BBox } | null>(null)



  // 原图和 bbox 画在同一个 SVG viewBox 里，缩放交给 preserveAspectRatio 统一处理，
  // 这样框和题目在任何窗口尺寸下都不会错位（百分比定位做不到这点）。
  // <image> 拿不到 naturalWidth，所以用 Image 预加载取真实尺寸。
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null)

  /**
   * 图片卡片的宽度跟着卷子的宽高比走 —— 让照片撑满左边这一栏，
   * 而不是固定 46% 留下两条空白。body 的尺寸变了（窗口缩放）跟着重算。
   */
  const bodyRef = useRef<HTMLDivElement>(null)
  const [bodyH, setBodyH] = useState(0)
  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height
      if (h) setBodyH(h)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const sheet = state.sheets[state.activeSheet]
  /** 没拿到真实尺寸前先按 A4 比例画，只是临时占位 */
  const vb = natural ?? { w: 800, h: 1050 }

  /** 拖动中最新的一版框，松手时用它落库 —— 别放在 setState 的 updater 里做副作用 */
  const dragBoxRef = useRef<{ itemId: string; box: BBox } | null>(null)

  const onHandleDown = useCallback(
    (e: React.PointerEvent, item: ReviewItem, corner: number) => {
      const svg = svgRef.current
      if (!item.bbox || !svg) return
      e.stopPropagation()
      e.preventDefault()

      const ctm = svg.getScreenCTM()
      if (!ctm) return
      const inverse = ctm.inverse()

      /** 屏幕坐标 → viewBox 坐标。用 CTM 而不是容器尺寸 ——
          preserveAspectRatio 居中后会留白，按容器算会差出两三倍 */
      const toLocal = (clientX: number, clientY: number): { x: number; y: number } => {
        const pt = svg.createSVGPoint()
        pt.x = clientX
        pt.y = clientY
        const p = pt.matrixTransform(inverse)
        return { x: p.x, y: p.y }
      }

      const start = toLocal(e.clientX, e.clientY)
      dragRef.current = {
        itemId: item.id,
        corner,
        startX: start.x,
        startY: start.y,
        box: { ...item.bbox },
        rect: svg.getBoundingClientRect(),
        minW: 0.05,
        minH: 0.01
      }
      dragBoxRef.current = { itemId: item.id, box: { ...item.bbox } }
      setDragBox({ itemId: item.id, box: { ...item.bbox } })

      const move = (ev: PointerEvent): void => {
        const d = dragRef.current
        if (!d) return
        const now = toLocal(ev.clientX, ev.clientY)
        const dx = (now.x - d.startX) / vb.w
        const dy = (now.y - d.startY) / vb.h
        const box =
          d.corner < 0
            ? moveBox(d.box, dx, dy)
            : resizeBox(d.box, d.corner, dx, dy, d.minW, d.minH)
        dragBoxRef.current = { itemId: d.itemId, box }
        setDragBox({ itemId: d.itemId, box })
      }

      const up = (): void => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        const d = dragRef.current
        const cur = dragBoxRef.current
        dragRef.current = null
        dragBoxRef.current = null
        setDragBox(null)
        if (d && cur && cur.itemId === d.itemId) {
          dispatch({ type: 'UPDATE_ITEM', itemId: d.itemId, patch: { bbox: cur.box } })
        }
      }

      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    },
    [dispatch, vb.w, vb.h]
  )

  useEffect(() => {
    const url = sheet?.imageUrl
    if (!url) return
    setNatural(null)
    const probe = new Image()
    probe.onload = () => {
      if (probe.naturalWidth && probe.naturalHeight) {
        setNatural({ w: probe.naturalWidth, h: probe.naturalHeight })
      }
    }
    probe.src = url
    return () => {
      probe.onload = null
    }
  }, [sheet?.imageUrl])
  /**
   * 顺序由识别那一步定好了。
   *
   * 主进程会先扫一遍题号、按「左栏从上到下、再右栏从上到下」排好，
   * 再把题目按这个顺序吐出来。这里不再自己按 y 排 ——
   * 分栏卷的 y 是交错的，前端重排反而会把顺序打乱。
   */
  const orderedItems = useMemo(() => sheet?.items ?? [], [sheet])

  /**
   * 图上的框和编号。
   *
   * 除了按顺序排，还要把编号错开：模型给的两道题 y 差 0.02 时，
   * 两个标签会叠在一起，看起来像丢了一个编号。这里逐个往下顺延。
   */
  const marks = useMemo(() => {
    const out: {
      item: ReviewItem
      index: number
      x: number
      y: number
      w: number
      h: number
      tagY: number
      tagH: number
    }[] = []
    orderedItems.forEach((item, index) => {
      if (!item.bbox) return
      const bbox = dragBox?.itemId === item.id ? dragBox.box : item.bbox
      // 识别那边已经按栏给好了 x / w，这里照用
      const x = vb.w * (bbox.x ?? 0.04)
      const w = vb.w * (bbox.w ?? 0.92)
      const y = bbox.y * vb.h
      // 太扁撑到能看见，但**不设上限** —— AI 给的框有上限（识别那步 0.65），
      // 手动拖的时候得让人想拖多长拖多长
      const h = Math.max(bbox.h * vb.h, vb.h * 0.035)

      const tagH = vb.w * 0.032
      // 标签贴在框内左上角 —— 不搞防重叠。
      // 之前把挤在一起的标签往下推，结果标签和框脱节，看着像「框没动但标签跑了」。
      const tagY = y + vb.h * 0.004

      out.push({ item, index, x, y, w, h, tagY, tagH })
    })
    return out
  }, [orderedItems, vb.w, vb.h, dragBox])

  /** 标了「不收」的题收起来，不占列表 */
  const visibleItems = useMemo(
    () => orderedItems.filter((it) => !(it.status !== 'escalated' && it.collect === false)),
    [orderedItems]
  )
  const discardedCount = useMemo(
    () => orderedItems.filter((it) => it.status !== 'escalated' && it.collect === false).length,
    [orderedItems]
  )

  const stats = useMemo(() => (sheet ? sheetStats(sheet) : null), [sheet])

  /** 提交时会收下的题数：去掉取消的、复审的、还在重认的 */
  const willCollect = useMemo(() => {
    if (!sheet) return 0
    return sheet.items.filter(
      (it) =>
        it.status !== 'escalated' &&
        it.status !== 'retrying' &&
        it.status !== 'failed' &&
        it.collect !== false
    ).length
  }, [sheet])
  const ready = canCommit(state)
  const isLastSheet = state.activeSheet === state.sheets.length - 1
  const sheetCount = state.sheets.length

  /**
   * 左边图片栏的宽度 = 可用高度 × 图片宽高比 + 卡片内边距。
   * 这样竖版卷子也能顶满上下，横版不会撑破右边界。
   */
  const imageCardWidth = useMemo(() => {
    if (!bodyH) return undefined
    // 卡片：padding 14×2 + 标题行约 26 + stage 内边距 12×2 + 边框 2
    const stageH = bodyH - 26 - 28 - 24 - 2
    if (stageH <= 40) return undefined
    const ratio = natural ? natural.w / natural.h : 800 / 1050
    return Math.round(stageH * ratio + 54)
  }, [bodyH, natural])

  const focus = useCallback((id: string | null) => {
    dispatch({ type: 'FOCUS_ITEM', id })
    if (id) {
      document.getElementById(`rr-item-${id}`)?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth'
      })
    }
  }, [])

  async function retry(item: ReviewItem) {
    if (!sheet) return
    dispatch({ type: 'RETRY_START', itemId: item.id })
    try {
      const patch = await onRetry(sheet.id, item.id, item.reasons)
      if (patch) {
        dispatch({ type: 'RETRY_OK', itemId: item.id, patch })
      } else {
        dispatch({
          type: 'RETRY_FAIL',
          itemId: item.id,
          message: 'AI 也没认出更好的结果，可能这张拍得不清楚'
        })
      }
    } catch (err) {
      dispatch({
        type: 'RETRY_FAIL',
        itemId: item.id,
        message: (err as Error).message || '重认失败'
      })
    }
  }

  async function commit() {
    const { accepted, escalated } = splitForCommit(state)
    // 全取消也放行 —— 那就等于「这批都不要」，总得让人有条出路。
    // 以前这里直接 return，孩子点半天没反应，只能自己猜。
    setCommitting(true)
    try {
      await onCommit(accepted, escalated)
    } finally {
      setCommitting(false)
    }
  }

  function nextSheet() {
    dispatch({ type: 'SELECT_SHEET', index: state.activeSheet + 1 })
  }

  if (!sheet || !stats) {
    return (
      <div className="rr-root">
        <div className="rr-empty">
          <p>没有待核对的卷子</p>
          {onExit && (
            <button type="button" className="rr-primary" onClick={onExit}>
              回去交一道错题
            </button>
          )}
        </div>
      </div>
    )
  }

  const unsettled = stats.pending + stats.flagged + stats.retrying + stats.failed

  return (
    <div className="rr-root">
      <header className="rr-top">
        <div className="rr-top-left">
          <div className="rr-brand">题目识别</div>
          <span className="rr-progress-text">
            {sheet.label ?? (
              <>
                第 <b>{state.activeSheet + 1}</b> 张卷子
              </>
            )}{' '}
            / 共 <b>{sheetCount}</b> 份
          </span>
          {sheet.imageUrl && (
            <span className="rr-columns" title="回去把「版面」改掉，再点 AI 重新识别">
              {sheet.columns === 2 ? '双栏' : sheet.columns === 3 ? '三栏' : '单栏'}
            </span>
          )}
          <div className="rr-dots">
            {state.sheets.map((s, i) => {
              const done = sheetStats(s).settled
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`第 ${i + 1} 张`}
                  className={`rr-dot ${i === state.activeSheet ? 'is-current' : ''} ${
                    done ? 'is-done' : ''
                  }`}
                  onClick={() => dispatch({ type: 'SELECT_SHEET', index: i })}
                />
              )
            })}
          </div>
        </div>
        {onRecognizeAgain && sheet.imageUrl && (
          <button
            className="rr-reread"
            type="button"
            disabled={reReading}
            onClick={() => {
              if (!sheet || reReading) return
              setReReading(true)
              void onRecognizeAgain(sheet.id)
                .then((items) => {
                  if (items?.length) {
                    dispatch({ type: 'REPLACE_SHEET_ITEMS', sheetId: sheet.id, items })
                  } else {
                    window.alert('这次也没认出更好的结果，可能这张拍得不清楚')
                  }
                })
                .finally(() => setReReading(false))
            }}
            title="框调好了但 AI 还是认歪，让它整张重认一遍"
          >
            <IconRetry /> {reReading ? '重新识别中…' : 'AI 重新识别'}
          </button>
        )}
        {onExit && (
          <button className="rr-exit" type="button" onClick={onExit}>
            <IconClose /> 先放一放
          </button>
        )}
      </header>

      <div className="rr-body" ref={bodyRef}>
        <section className="rr-image-card" style={{ width: imageCardWidth }}>
          <div className="rr-image-head">
            <span>
              {sheet.imageUrl ? '你拍的卷子 · 点框可以定位题目' : '没有照片的题'}
            </span>
            <span className="rr-image-hint">
              {sheet.imageUrl ? `AI 找到 ${stats.total} 道题` : `你说出来 ${stats.total} 道题`}
            </span>
          </div>
          {!sheet.imageUrl ? (
            <div className="rr-noimg">
              <span className="rr-noimg-mark">{sheet.source === 'voice' ? '说' : '打'}</span>
              <p className="rr-noimg-title">
                {sheet.source === 'voice' ? '这些题是你自己说出来的' : '这些题是你自己打出来的'}
              </p>
              <p className="rr-noimg-sub">没有照片可对照 —— 正因为这样，字不会认错</p>
            </div>
          ) : !natural ? (
            // 量到真实尺寸之前不画：横拍的卷子套 A4 竖版 viewBox 会被拉变形
            <div className="rr-stage">
              <span className="rr-loading">正在打开这张照片…</span>
            </div>
          ) : (
          <div
            className={`rr-stage ${zoomed ? 'is-zoomed' : ''}`}
            onClick={(e) => {
              // 点空白处（不是框）就退出放大
              if (zoomed && e.target === e.currentTarget) setZoomed(false)
            }}
          >
            <svg
              ref={svgRef}
              className="rr-canvas"
              viewBox={`0 0 ${vb.w} ${vb.h}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="待核对的原图"
            >
              <image
                href={sheet.imageUrl}
                x={0}
                y={0}
                width={vb.w}
                height={vb.h}
                preserveAspectRatio="none"
                onClick={() => setZoomed((z) => !z)}
                style={{ cursor: zoomed ? 'zoom-out' : 'zoom-in' }}
              />
              {marks.map(({ item, index, x, y, w, h, tagY, tagH }) => {
                // 模型给 x / w 极不准（经常只框住半行），而试卷题目本来就是整行铺满，
                // 所以横向一律按整行画，只信它给的纵向位置 y 和高度 h。
                const tagW = vb.w * 0.044
                return (
                  <g
                    key={item.id}
                    className={[
                      'rr-mark',
                      `rr-mark--${item.status}`,
                      state.focusedItemId === item.id ? 'is-focused' : ''
                    ].join(' ')}
                    onClick={() => focus(item.id)}
                  >
                    <rect className="rr-box-rect" x={x} y={y} width={w} height={h} rx={vb.w * 0.008} />
                    <g
                      className="rr-tag"
                      onPointerDown={(e) => onHandleDown(e, item, -1)}
                      style={{ cursor: 'move' }}
                    >
                      <rect
                        className="rr-tag-bg"
                        x={x}
                        y={tagY}
                        width={tagW}
                        height={tagH}
                        rx={vb.w * 0.005}
                      />
                      <text
                        className="rr-tag-text"
                        x={x + tagW / 2}
                        y={tagY + tagH / 2}
                        style={{ fontSize: vb.w * 0.022 }}
                        textAnchor="middle"
                        dominantBaseline="central"
                      >
                        {index + 1}
                      </text>
                    </g>

                    {/* 四个角可以拖 —— 框画歪了自己拉一下 */}
                    {[
                      [x, y],
                      [x + w, y],
                      [x + w, y + h],
                      [x, y + h]
                    ].map(([cx, cy], ci) => (
                      <circle
                        key={ci}
                        className="rr-handle"
                        cx={cx}
                        cy={cy}
                        r={vb.w * 0.011}
                        onPointerDown={(e) => onHandleDown(e, item, ci)}
                      />
                    ))}
                  </g>
                )
              })}
            </svg>

            {zoomed && (
              <button
                type="button"
                className="rr-zoom-close"
                onClick={() => setZoomed(false)}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12" />
                  <path d="M18 6L6 18" />
                </svg>
                退出放大
              </button>
            )}
          </div>
          )}
        </section>

        <section className="rr-list">
          {visibleItems.map((item, index) => (
            <div className="rr-block" key={item.id}>
              <div
                id={`rr-item-${item.id}`}
                className={[
                  'rr-item',
                  `rr-item--${item.status}`,
                  state.focusedItemId === item.id ? 'is-focused' : ''
                ].join(' ')}
                onClick={() => setEditing(item.id)}
                onMouseEnter={() => focus(item.id)}
                title="点一下改这道题"
              >
                <span className="rr-num">{index + 1}</span>

                <div className="rr-item-main">
                  <div className="rr-item-stem">
                    {isEmptyStem(item) ? (
                      <span className="rr-item-empty">
                        AI 只抄到了题号，题干没认出来 —— 点开改，或者重新识别
                      </span>
                    ) : (
                      <Rich text={tidyStem(item.stem)} />
                    )}
                  </div>
                  {!!item.payload?.figures?.length && (
                    <div className="rr-item-figures">
                      {item.payload.figures.map((f, i) => (
                        <img key={i} src={f} alt={`配图 ${i + 1}`} draggable={false} />
                      ))}
                    </div>
                  )}
                  <div className="rr-item-meta">
                    {item.confidence < 0.7 && <span className="rr-low">认不太准</span>}
                    <span>{statusHint(item)}</span>
                    {item.status !== 'escalated' && (
                      <button
                        type="button"
                        className="rr-ask-parent"
                        onClick={(e) => {
                          e.stopPropagation()
                          dispatch({ type: 'ESCALATE', itemId: item.id })
                        }}
                        title="这题拿不准，交给家长复审"
                      >
                        家长复审
                      </button>
                    )}
                    {item.status === 'escalated' && (
                      <button
                        type="button"
                        className="rr-ask-parent is-on"
                        onClick={(e) => {
                          e.stopPropagation()
                          dispatch({ type: 'MARK_COLLECT', itemId: item.id })
                        }}
                        title="撤回复审"
                      >
                        已交家长 · 撤回
                      </button>
                    )}
                  </div>
                </div>

                {/* 右上角 ×：这题不收 */}
                <button
                  type="button"
                  className="rr-drop"
                  onClick={(e) => {
                    e.stopPropagation()
                    dispatch({ type: 'MARK_DISCARD', itemId: item.id })
                  }}
                  title="不收集这道题"
                  aria-label="不收集"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                    <path d="M6 6l12 12" />
                    <path d="M18 6L6 18" />
                  </svg>
                </button>
              </div>
            </div>
          ))}

          {!visibleItems.length && (
            <div className="rr-all-dropped">这批都标了不收 —— 底部可以恢复</div>
          )}
        </section>
      </div>

      {editing && sheet && (() => {
        const target = sheet.items.find((it) => it.id === editing)
        if (!target) return null
        return (
          <ItemEditor
            item={target}
            imageUrl={sheet.imageUrl}
            onClose={() => setEditing(null)}
            onSave={(patch) => {
              dispatch({ type: 'UPDATE_ITEM', itemId: target.id, patch })
              setEditing(null)
            }}
          />
        )
      })()}

      <footer className="rr-foot">
        <div className="rr-summary">
          <span>
            会收下 <b>{willCollect}</b> 道
          </span>
          {discardedCount > 0 && (
            <button
              type="button"
              className="rr-restore"
              onClick={() => {
                if (!sheet) return
                for (const it of sheet.items) {
                  if (it.status !== 'escalated' && it.collect === false) {
                    dispatch({ type: 'MARK_COLLECT', itemId: it.id })
                  }
                }
              }}
            >
              已取消 {discardedCount} 道 · 恢复
            </button>
          )}
          {stats.escalated > 0 && (
            <span>
              · <b>{stats.escalated}</b> 道交给爸爸妈妈
            </span>
          )}
          {unsettled > 0 && (
            <span className="rr-summary-warn">
              · <b>{unsettled}</b> 道没看过，提交时默认收下
            </span>
          )}
        </div>

        <div className="rr-foot-acts">
          {state.activeSheet > 0 && (
            <button
              type="button"
              className="rr-ghost"
              onClick={() => dispatch({ type: 'SELECT_SHEET', index: state.activeSheet - 1 })}
            >
              <IconLeft /> 上一张
            </button>
          )}

          {!ready ? (
            <button type="button" className="rr-primary" disabled>
              正在重认，等一下…
            </button>
          ) : !isLastSheet ? (
            <button type="button" className="rr-primary" onClick={nextSheet}>
              这张没问题，下一张 <IconRight />
            </button>
          ) : (
            <button
              type="button"
              className={`rr-primary ${!willCollect && !stats.escalated ? 'is-discard' : ''}`}
              onClick={commit}
              disabled={committing}
            >
              {committing
                ? '正在保存…'
                : !willCollect && !stats.escalated
                  ? '这些题都不要'
                  : stats.escalated > 0
                    ? `收 ${willCollect} 道，${stats.escalated} 道交家长`
                    : `收这 ${willCollect} 道，存进错题本`}
              {!committing && <IconRight />}
            </button>
          )}
        </div>
      </footer>
    </div>
  )
}

/** 拖整框：只平移，不改大小 */
function moveBox(start: BBox, dx: number, dy: number): BBox {
  const x = Math.min(Math.max(0, start.x + dx), 1 - start.w)
  const y = Math.min(Math.max(0, start.y + dy), 1 - start.h)
  return { ...start, x, y }
}

/**
 * 拖某个角时重算框。
 * corner：0 左上、1 右上、2 右下、3 左下。对角固定不动。
 */
function resizeBox(
  start: BBox,
  corner: number,
  dx: number,
  dy: number,
  minW: number,
  minH: number
): BBox {
  let { x, y, w, h } = start
  const right = x + w
  const bottom = y + h

  if (corner === 0) {
    const nx = Math.min(Math.max(0, x + dx), right - minW)
    const ny = Math.min(Math.max(0, y + dy), bottom - minH)
    x = nx
    y = ny
    w = right - nx
    h = bottom - ny
  } else if (corner === 1) {
    const nr = Math.max(Math.min(1, right + dx), x + minW)
    const ny = Math.min(Math.max(0, y + dy), bottom - minH)
    y = ny
    w = nr - x
    h = bottom - ny
  } else if (corner === 2) {
    const nr = Math.max(Math.min(1, right + dx), x + minW)
    const nb = Math.max(Math.min(1, bottom + dy), y + minH)
    w = nr - x
    h = nb - y
  } else {
    const nx = Math.min(Math.max(0, x + dx), right - minW)
    const nb = Math.max(Math.min(1, bottom + dy), y + minH)
    x = nx
    w = right - nx
    h = nb - y
  }

  return { x, y, w, h }
}

/** 题干只剩个题号（"8."）或几乎为空 —— 这种要明确告诉孩子，别让他以为认对了 */
function isEmptyStem(item: ReviewItem): boolean {
  const raw = item.payload?.rawStem ?? item.stem
  const body = raw.trim().replace(/^[(（]?\d+[.)）、．\s]*/, '')
  return body.length < 3
}

/* ---------------------------------- icons ---------------------------------- */

function IconCheck() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}

function IconAlert() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M12 7v6" />
      <path d="M12 17h.01" />
    </svg>
  )
}

function IconSkip() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h13" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  )
}

function IconEdit() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5z" />
    </svg>
  )
}

function IconRetry() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 5v6h-6" />
    </svg>
  )
}

function IconParent() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" />
    </svg>
  )
}

function IconRight() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12h13" />
      <path d="M12.5 6l6 6-6 6" />
    </svg>
  )
}

function IconLeft() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H6" />
      <path d="M11 6l-6 6 6 6" />
    </svg>
  )
}

function IconClose() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  )
}
