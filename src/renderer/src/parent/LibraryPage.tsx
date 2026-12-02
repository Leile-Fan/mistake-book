/**
 * 错题题库 —— 家长端。
 *
 * 左边一棵知识点树，右边一条条列出来。
 * 家长在这里干两件事：翻账（谁、什么错因、什么时候复习）和打包（挑几道打印）。
 */
import { useMemo, useState } from 'react'
import type { PrintVersion, QuestionRecord } from '../../../shared/types'
import { ERROR_TYPES } from '../../../shared/types'
import { dueLabel, todayStr } from '../../../shared/review/schedule'
import { splitOptions } from '../../../shared/stem'
import { Rich } from '../components/Tex'
import { ParentBackButton } from './ParentBackButton'
import './library.css'

interface Props {
  questions: QuestionRecord[]
  onOpen: (id: string) => void
  onPrint: (ids: string[], version: PrintVersion) => void
  onImport: () => void
  /** 回孩子端 */
  onExit: () => void
}

const STATUS_STYLE: Record<string, { text: string; cls: string }> = {
  待复核: { text: '待复核', cls: 'ptag--warm' },
  已复核: { text: '已复核', cls: 'ptag--blue' },
  需再练: { text: '需再练', cls: 'ptag--bad' },
  已掌握: { text: '已掌握', cls: 'ptag--green' }
}

export function LibraryPage({ questions, onOpen, onPrint, onImport , onExit }: Props) {
  const [subject, setSubject] = useState('')
  const [status, setStatus] = useState('')
  const [errorType, setErrorType] = useState('')
  const [keyword, setKeyword] = useState('')
  const [tree, setTree] = useState<{ chapter: string; knowledge: string } | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const today = todayStr()

  const subjects = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions) m.set(q.frontmatter.subject, (m.get(q.frontmatter.subject) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [questions])

  const unmastered = questions.filter((q) => q.frontmatter.status !== '已掌握').length

  /**
   * 科目 → 章节 → 知识点。
   * 计数按「题」算，不是按知识点条数 —— 一道题带三个知识点仍然只算一道。
   */
  const treeData = useMemo(() => {
    interface ChapterNode {
      count: number
      knowledge: Map<string, number>
    }
    const out = new Map<string, Map<string, ChapterNode>>()
    for (const q of questions) {
      const fm = q.frontmatter
      const chapter = fm.chapter && fm.chapter !== '待确认' ? fm.chapter : '未分类'
      if (!out.has(fm.subject)) out.set(fm.subject, new Map())
      const byChapter = out.get(fm.subject)!
      if (!byChapter.has(chapter)) byChapter.set(chapter, { count: 0, knowledge: new Map() })
      const node = byChapter.get(chapter)!
      node.count += 1
      for (const k of fm.knowledge.length ? fm.knowledge : ['（没标知识点）']) {
        node.knowledge.set(k, (node.knowledge.get(k) ?? 0) + 1)
      }
    }
    return out
  }, [questions])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return questions.filter((q) => {
      const fm = q.frontmatter
      if (subject && fm.subject !== subject) return false
      if (status && fm.status !== status) return false
      if (errorType && fm.error_type !== errorType) return false
      if (tree) {
        const chapter = fm.chapter && fm.chapter !== '待确认' ? fm.chapter : '未分类'
        if (chapter !== tree.chapter) return false
        if (tree.knowledge && !fm.knowledge.includes(tree.knowledge)) return false
      }
      if (kw) {
        const hay = [
          q.body.stem,
          q.body.myAnswer,
          q.body.correctAnswer,
          fm.error_type ?? '',
          fm.knowledge.join(' '),
          fm.source
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })
  }, [questions, subject, status, errorType, tree, keyword])

  const pickedIds = useMemo(
    () => filtered.filter((q) => picked.has(q.frontmatter.id)).map((q) => q.frontmatter.id),
    [filtered, picked]
  )

  function toggle(id: string): void {
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="plb-root">
      <header className="pg-head">
        <h1 className="pg-title">错题题库</h1>
        <span className="pg-sub">
          共 {questions.length} 道 · 待掌握 {unmastered} 道
        </span>
        <div className="pg-acts">
          <button type="button" className="pbtn" onClick={onImport}>
            <IconPlus /> 导入
          </button>
          <button
            type="button"
            className="pbtn pbtn--dark"
            disabled={!pickedIds.length}
            onClick={() => onPrint(pickedIds, '空白 + 详解')}
          >
            <IconPrint /> 打印选中 {pickedIds.length || ''}
          </button>
                  <ParentBackButton onExit={onExit} />
        </div>
      </header>

      <div className="pg-body plb-body">
        {/* 筛选条 */}
        <div className="plb-filterbar">
          <label className="psearch">
            <IconSearch />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜题目、答案、错因或知识点…"
            />
          </label>

          <div className="plb-subjbar">
            <button
              type="button"
              className={`plb-sbtn ${subject === '' ? 'is-on' : ''}`}
              onClick={() => {
                setSubject('')
                setTree(null)
              }}
            >
              全部
            </button>
            {subjects.map(([name, n]) => (
              <button
                key={name}
                type="button"
                className={`plb-sbtn ${subject === name ? 'is-on' : ''}`}
                onClick={() => {
                  setSubject(subject === name ? '' : name)
                  setTree(null)
                }}
              >
                {name} {n}
              </button>
            ))}
          </div>

          <select
            className="pselect"
            value={errorType}
            onChange={(e) => setErrorType(e.target.value)}
          >
            <option value="">全部错因</option>
            {ERROR_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select className="pselect" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">全部状态</option>
            <option value="待复核">待复核</option>
            <option value="已复核">已复核</option>
            <option value="需再练">需再练</option>
            <option value="已掌握">已掌握</option>
          </select>
        </div>

        <div className="plb-cols">
          {/* 知识点树 */}
          <aside className="plb-tree">
            <div className="plb-tree-title">知识点</div>
            {subjects.length === 0 && <div className="plb-tree-empty">还没有题</div>}
            {[...treeData.entries()].map(([subj, chapters]) => {
              const subjCount = [...chapters.values()].reduce((n, c) => n + c.count, 0)
              const open = !subject || subject === subj
              return (
                <div key={subj}>
                  <button
                    type="button"
                    className={`plb-tnode ${subject === subj && !tree ? 'is-on' : ''}`}
                    onClick={() => {
                      setSubject(subject === subj ? '' : subj)
                      setTree(null)
                    }}
                  >
                    <svg
                      className="plb-caret"
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#3A4A46"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ transform: open ? 'none' : 'rotate(-90deg)' }}
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                    <span>{subj}</span>
                    <span className="plb-count">{subjCount}</span>
                  </button>

                  {open &&
                    [...chapters.entries()].map(([chapter, node]) => {
                      const cCount = node.count
                      const chapterOn = tree?.chapter === chapter && !tree.knowledge
                      return (
                        <div key={chapter}>
                          <button
                            type="button"
                            className={`plb-tnode is-sub ${chapterOn ? 'is-on' : ''}`}
                            onClick={() => setTree({ chapter, knowledge: '' })}
                          >
                            <span>{chapter}</span>
                            <span className="plb-count">{cCount}</span>
                          </button>

                          {chapterOn &&
                            [...node.knowledge.entries()].map(([k, n]) => (
                              <button
                                key={k}
                                type="button"
                                className="plb-tnode is-sub2"
                                onClick={() => setTree({ chapter, knowledge: k })}
                              >
                                <span>{k}</span>
                                <span className="plb-count">{n}</span>
                              </button>
                            ))}
                        </div>
                      )
                    })}
                </div>
              )
            })}
          </aside>

          {/* 列表 */}
          <div className="plb-listwrap">
            <div className="plb-bulk">
              <span>
                共 {filtered.length} 道 · 按最近错的时间排序
              </span>
              {(subject || status || errorType || tree || keyword) && (
                <button
                  type="button"
                  className="plb-clear"
                  onClick={() => {
                    setSubject('')
                    setStatus('')
                    setErrorType('')
                    setTree(null)
                    setKeyword('')
                  }}
                >
                  清空筛选
                </button>
              )}
            </div>

            <div className="plb-list">
              {filtered.map((q) => {
                const fm = q.frontmatter
                const { stem } = splitOptions(q.body.stem)
                const st = STATUS_STYLE[fm.status] ?? STATUS_STYLE.待复核
                const late = !!fm.next_review && fm.next_review <= today
                return (
                  <div key={fm.id} className="plb-row">
                    <button
                      type="button"
                      className={`plb-check ${picked.has(fm.id) ? 'is-on' : ''}`}
                      onClick={() => toggle(fm.id)}
                      title="挑进打印"
                    >
                      {picked.has(fm.id) && (
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                    </button>

                    <div className="plb-thumb">
                      <span>{fm.subject.slice(0, 1)}</span>
                    </div>

                    <button type="button" className="plb-main" onClick={() => onOpen(fm.id)}>
                      <span className="plb-stem">
                        <Rich text={stem.replace(/\n/g, ' ')} />
                      </span>
                      <span className="plb-path">
                        {fm.subject} / {fm.chapter || '待确认'}
                        {fm.knowledge.length ? ` / ${fm.knowledge.slice(0, 2).join('、')}` : ''}
                        {fm.source ? ` · ${fm.source}` : ''}
                      </span>
                      <span className="plb-tags">
                        {fm.knowledge.slice(0, 1).map((k) => (
                          <span key={k} className="ptag ptag--blue">
                            {k}
                          </span>
                        ))}
                        {fm.error_type && <span className="ptag ptag--warm">{fm.error_type}</span>}
                        <span className="ptag ptag--gray">{fm.question_type}</span>
                      </span>
                    </button>

                    <div className="plb-right">
                      <span className={`ptag ${st.cls}`}>{st.text}</span>
                      <span className={`plb-next ${late ? 'is-late' : ''}`}>
                        {dueLabel(fm.next_review)}
                      </span>
                    </div>

                    <button type="button" className="plb-arrow" onClick={() => onOpen(fm.id)} title="打开">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 5l7 7-7 7" />
                      </svg>
                    </button>
                  </div>
                )
              })}

              {!filtered.length && (
                <div className="plb-empty">
                  {questions.length ? '这个筛选条件下没有题' : '还没有错题，让孩子先交一道上来'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------------------------------- icons ---------------------------------- */

function IconSearch() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#A8A196" strokeWidth="2" strokeLinecap="round">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  )
}

function IconPlus() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

function IconPrint() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9V4h12v5" />
      <rect x="4" y="9" width="16" height="7" rx="2" />
      <path d="M7 16h10v4H7z" />
    </svg>
  )
}
