/**
 * 知识卡片 —— 家长端。
 *
 * 错题本记的是「我错在哪」，知识卡片记的是「以后不能再错的那个点」。
 * 一张卡一句话，攒够一页就能打成卡页夹进错题夹。
 */
import { useMemo, useState } from 'react'
import type { KnowledgeCard } from '../../../shared/types'
import { CARD_TYPES, SUBJECTS } from '../../../shared/types'
import { ParentBackButton } from './ParentBackButton'
import './cards.css'

interface Props {
  cards: KnowledgeCard[]
  student: { name: string; grade: string }
  onReload: () => Promise<void>
  onPrint: (cardIds: string[]) => void
  /** 回孩子端 */
  onExit: () => void
}

const TYPE_CLASS: Record<string, string> = {
  二级结论: 'is-blue',
  课本定义: 'is-green',
  高级表达: 'is-amber'
}

export function CardsPage({ cards, student, onReload, onPrint, onExit }: Props) {
  const [type, setType] = useState('')
  const [keyword, setKeyword] = useState('')
  const [editing, setEditing] = useState<Partial<KnowledgeCard> | null>(null)
  const [saving, setSaving] = useState(false)

  const thisMonth = useMemo(() => {
    const prefix = new Date().toISOString().slice(0, 7)
    return cards.filter((c) => c.createdAt.slice(0, 7) === prefix).length
  }, [cards])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of cards) m.set(c.type, (m.get(c.type) ?? 0) + 1)
    return m
  }, [cards])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return cards.filter((c) => {
      if (type && c.type !== type) return false
      if (kw) {
        const hay = `${c.title} ${c.body} ${c.formula} ${c.source} ${c.subject}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [cards, type, keyword])

  async function save(): Promise<void> {
    if (!editing?.title?.trim()) {
      window.alert('给卡片起个标题')
      return
    }
    setSaving(true)
    try {
      await window.api.cards.save({
        id: editing.id,
        student: student.name,
        type: editing.type ?? '二级结论',
        subject: editing.subject ?? '数学',
        title: editing.title.trim(),
        formula: editing.formula ?? '',
        source: editing.source ?? '',
        body: editing.body ?? ''
      })
      setEditing(null)
      await onReload()
    } finally {
      setSaving(false)
    }
  }

  async function remove(card: KnowledgeCard): Promise<void> {
    if (!window.confirm(`删掉「${card.title}」这张卡？`)) return
    await window.api.cards.delete(card.filePath)
    await onReload()
  }

  return (
    <div className="pcd-root">
      <header className="pg-head">
        <h1 className="pg-title">知识卡片</h1>
        <span className="pg-sub">
          共 {cards.length} 张{thisMonth > 0 ? ` · 这个月新增 ${thisMonth} 张` : ''}
        </span>
        <div className="pg-acts">
          <button
            type="button"
            className="pbtn"
            disabled={!filtered.length}
            onClick={() => onPrint(filtered.map((c) => c.id))}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9V4h12v5" />
              <rect x="4" y="9" width="16" height="7" rx="2" />
              <path d="M7 16h10v4H7z" />
            </svg>
            打印卡页
          </button>
          <button
            type="button"
            className="pbtn pbtn--dark"
            onClick={() =>
              setEditing({ type: '二级结论', subject: '数学', title: '', formula: '', source: '', body: '' })
            }
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 5v14" />
              <path d="M5 12h14" />
            </svg>
            新增
          </button>
                  <ParentBackButton onExit={onExit} />
        </div>
      </header>

      <div className="pg-body pcd-body">
        {/* 筛选 */}
        <div className="pcd-filters">
          <button
            type="button"
            className={`pcd-fpill ${type === '' ? 'is-on' : ''}`}
            onClick={() => setType('')}
          >
            全部 <span className="pcd-fcount">{cards.length}</span>
          </button>
          {CARD_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              className={`pcd-fpill ${type === t ? 'is-on' : ''}`}
              onClick={() => setType(type === t ? '' : t)}
            >
              {t} <span className="pcd-fcount">{counts.get(t) ?? 0}</span>
            </button>
          ))}
          <label className="psearch pcd-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#A8A196" strokeWidth="2" strokeLinecap="round">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜卡片内容…"
            />
          </label>
        </div>

        {/* 网格 */}
        {cards.length === 0 ? (
          <div className="pempty">
            <span className="pempty-mark">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#C2C8C3" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <rect x="4" y="5" width="7" height="6" rx="1.5" />
                <rect x="13" y="5" width="7" height="6" rx="1.5" />
                <rect x="4" y="13" width="7" height="6" rx="1.5" />
                <rect x="13" y="13" width="7" height="6" rx="1.5" />
              </svg>
            </span>
            <p className="pempty-title">还没有知识卡片</p>
            <p className="pempty-sub">
              一个能记住的结论、一条定义、一句高级表达。
              <br />
              攒够一页就能打成卡页夹进错题夹。
            </p>
            <button type="button" className="pbtn pbtn--dark" onClick={() => setEditing({ type: '二级结论', subject: '数学', title: '', formula: '', source: '', body: '' })}>
              做第一张
            </button>
          </div>
        ) : (
          <div className="pcd-grid">
            {filtered.map((c) => (
              <div className="pcd-card" key={c.id}>
                <div className="pcd-head">
                  <span className={`pcd-type ${TYPE_CLASS[c.type] ?? 'is-blue'}`}>{c.type}</span>
                  <span className="pcd-subject">{c.subject}</span>
                  <div className="pcd-acts">
                    <button
                      type="button"
                      className="pcd-act"
                      onClick={() => setEditing(c)}
                      title="编辑"
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4L16.5 3.5z" />
                      </svg>
                    </button>
                    <button type="button" className="pcd-act" onClick={() => void remove(c)} title="删除">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="1.9" strokeLinecap="round">
                        <path d="M6 6l12 12" />
                        <path d="M18 6L6 18" />
                      </svg>
                    </button>
                  </div>
                </div>

                <div className="pcd-title">{c.title}</div>
                {c.body && <div className="pcd-text">{c.body}</div>}
                {c.formula && <div className="pcd-formula">{c.formula}</div>}

                {c.source && (
                  <div className="pcd-foot">
                    来自 <b>{c.source}</b>
                  </div>
                )}
              </div>
            ))}
            {!filtered.length && <div className="pcd-nomatch">这个筛选条件下没有卡片</div>}
          </div>
        )}
      </div>

      {/* 新增 / 编辑 */}
      {editing && (
        <div className="pcd-modal-mask" onClick={() => !saving && setEditing(null)}>
          <div className="pcd-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pcd-modal-head">
              <span>{editing.id ? '编辑卡片' : '新建卡片'}</span>
              <button type="button" className="pcd-modal-x" onClick={() => setEditing(null)}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="2" strokeLinecap="round">
                  <path d="M6 6l12 12" />
                  <path d="M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div className="pcd-form">
              <div className="pcd-form-row">
                <span className="pcd-form-label">类型</span>
                <div className="pcd-chips">
                  {CARD_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`pcd-chip ${editing.type === t ? 'is-on' : ''}`}
                      onClick={() => setEditing({ ...editing, type: t })}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pcd-form-row">
                <span className="pcd-form-label">科目</span>
                <div className="pcd-chips">
                  {SUBJECTS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className={`pcd-chip ${editing.subject === s ? 'is-on' : ''}`}
                      onClick={() => setEditing({ ...editing, subject: s })}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <label className="pcd-form-field">
                <span className="pcd-form-label">标题</span>
                <input
                  className="pcd-input"
                  value={editing.title ?? ''}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="一句话说清这个点，例如「角平分线 + 平行 → 等腰三角形」"
                  autoFocus
                />
              </label>

              <label className="pcd-form-field">
                <span className="pcd-form-label">正文</span>
                <textarea
                  className="pcd-input"
                  rows={3}
                  value={editing.body ?? ''}
                  onChange={(e) => setEditing({ ...editing, body: e.target.value })}
                  placeholder="讲清楚它是什么、什么时候用"
                />
              </label>

              <div className="pcd-form-field">
                <span className="pcd-form-label">公式 / 例句（可空）</span>
                <input
                  className="pcd-input"
                  value={editing.formula ?? ''}
                  onChange={(e) => setEditing({ ...editing, formula: e.target.value })}
                  placeholder="例如 ax + b = 0（a ≠ 0）"
                />
              </div>

              <label className="pcd-form-field">
                <span className="pcd-form-label">来自哪里（可空）</span>
                <input
                  className="pcd-input"
                  value={editing.source ?? ''}
                  onChange={(e) => setEditing({ ...editing, source: e.target.value })}
                  placeholder="例如「第三次月考 · 第 18 题」"
                />
              </label>
            </div>

            <div className="pcd-modal-foot">
              <button type="button" className="pbtn" onClick={() => setEditing(null)} disabled={saving}>
                取消
              </button>
              <button type="button" className="pbtn pbtn--dark" onClick={() => void save()} disabled={saving}>
                {saving ? '保存中…' : '保存'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
