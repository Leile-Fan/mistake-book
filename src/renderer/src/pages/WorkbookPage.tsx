/**
 * 做错题集 —— 孩子端。
 *
 * 挑好科目、挑好范围、挑好版本，右边立刻能看到打出来是什么样。
 * 这一页的终点不是「导出成功」，是印出来装进错题夹，过几天翻出来重做。
 */
import { useMemo, useState } from 'react'
import type { QuestionRecord, PrintVersion, StudentProfile } from '../../../shared/types'
import { todayStr, addDays } from '../../../shared/review/schedule'
import { splitOptions } from '../../../shared/stem'
import { ChildTopBar } from '../components/ChildTopBar'
import './workbook.css'

export type { PrintVersion }

interface Props {
  questions: QuestionRecord[]
  /** 从「我的错题本」勾过来的题 */
  pickedIds: string[]
  onPrint: (ids: string[], version: PrintVersion) => void
  onBack: () => void
  /* 顶栏那排 —— 每个孩子端页面都长一样 */
  students: StudentProfile[]
  activeIndex: number
  onSwitch: (i: number) => void
  onInbox: () => void
  inboxCount: number
  onParentMode: () => void
}

type Scope = 'due' | 'learning' | 'picked'

/**
 * 每页放几道。宁可少放也别超页 ——
 * 一张 A4 扣掉页边距只有 267mm，三道带图的应用题就撑破了，
 * 打印时会被硬切掉半道题。超页会在预览里标红提示。
 */
const PAGE_CAP = { plain: 2, analysis: 2 }

export function WorkbookPage({
  questions,
  pickedIds,
  onPrint,
  onBack,
  students,
  activeIndex,
  onSwitch,
  onInbox,
  inboxCount,
  onParentMode
}: Props) {
  const [subject, setSubject] = useState('')
  const [scope, setScope] = useState<Scope>(pickedIds.length ? 'picked' : 'learning')
  const [version, setVersion] = useState<PrintVersion>('空白 + 详解')

  const today = todayStr()

  const subjectCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const q of questions) {
      const s = q.frontmatter.subject
      m.set(s, (m.get(s) ?? 0) + 1)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [questions])

  /* 三种范围，各自先算「不按科目筛」的计数，再按科目筛出实际要打的 */
  const pools = useMemo(() => {
    const weekEnd = addDays(today, 7)
    return {
      due: questions.filter(
        (q) =>
          q.frontmatter.status !== '已掌握' &&
          !!q.frontmatter.next_review &&
          q.frontmatter.next_review <= weekEnd
      ),
      learning: questions.filter((q) => q.frontmatter.status !== '已掌握'),
      picked: questions.filter((q) => pickedIds.includes(q.frontmatter.id))
    }
  }, [questions, pickedIds, today])

  const inSubject = (list: QuestionRecord[]): QuestionRecord[] =>
    subject ? list.filter((q) => q.frontmatter.subject === subject) : list

  const chosen = inSubject(pools[scope])

  /* ------------------------------ 页数 ------------------------------ */

  const plainPages =
    version === '只打详解' ? 0 : Math.ceil(chosen.length / PAGE_CAP.plain)

  // 详解页只对有解析的题有效 —— 跟 PrintPreview 的过滤保持一致，
  // 不然这里说 2 页、点进去只有 0 页
  const analysisQs = chosen.filter((q) => q.body.steps.trim() || q.body.insight.trim())
  const analysisPages =
    version === '只打空白' ? 0 : Math.ceil(analysisQs.length / PAGE_CAP.analysis)

  const totalPages = plainPages + analysisPages

  const SCOPES: { key: Scope; label: string; hint: string; n: number }[] = [
    {
      key: 'due',
      label: '这周该复习的',
      hint: '按复习排程，7 天内到期的',
      n: inSubject(pools.due).length
    },
    {
      key: 'learning',
      label: '还没学会的',
      hint: '待复盘 / 复查中 / 需再练的',
      n: inSubject(pools.learning).length
    },
    {
      key: 'picked',
      label: '刚才自己挑的',
      hint: pickedIds.length ? '在错题本里勾的题' : '还没挑过，去错题本勾几道',
      n: inSubject(pools.picked).length
    }
  ]

  const VERSIONS: { key: PrintVersion; name: string; desc: string; icon: 'plain' | 'analysis' | 'both' }[] = [
    { key: '只打空白', name: '空白题卷', desc: '只有题目，留出地方自己写', icon: 'plain' },
    { key: '只打详解', name: '详解版', desc: '带对比图、解题步骤和你的复盘', icon: 'analysis' },
    { key: '空白 + 详解', name: '两样都要', desc: '先做空白的，做完翻到后面对答案', icon: 'both' }
  ]

  return (
    <div className="wb-root">
      <ChildTopBar
      title="做错题集"
        students={students}
        activeIndex={activeIndex}
        onSwitch={onSwitch}
        onInbox={onInbox}
        inboxCount={inboxCount}
        onParentMode={onParentMode}
        onBack={onBack}
        backLabel="回错题本"
      />

      <div className="wb-main">
        <h1 className="wb-title">做一本错题集</h1>
        <p className="wb-sub">挑好题、选好版本，打出来装进你的错题夹 —— 下次翻开就能重做</p>

        <div className="wb-cols">
          {/* 左：三步 */}
          <div className="wb-steps">
            <section>
              <div className="wb-step-label">
                <span className="wb-sn">1</span>
                <span className="wb-st">要打哪一科</span>
              </div>
              <div className="wb-subj-row">
                <button
                  type="button"
                  className={`wb-subj ${subject === '' ? 'is-on' : ''}`}
                  onClick={() => setSubject('')}
                >
                  全部
                </button>
                {subjectCounts.map(([name, n]) => (
                  <button
                    key={name}
                    type="button"
                    className={`wb-subj ${subject === name ? 'is-on' : ''}`}
                    onClick={() => setSubject(subject === name ? '' : name)}
                  >
                    {name}
                    <em>{n}</em>
                  </button>
                ))}
              </div>
            </section>

            <section>
              <div className="wb-step-label">
                <span className="wb-sn">2</span>
                <span className="wb-st">要打哪些题</span>
              </div>
              <div className="wb-opts">
                {SCOPES.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    className={`wb-opt ${scope === s.key ? 'is-on' : ''}`}
                    disabled={s.key === 'picked' && s.n === 0}
                    onClick={() => setScope(s.key)}
                  >
                    <span className="wb-radio" />
                    <span className="wb-opt-main">
                      <span className="wb-opt-text">{s.label}</span>
                      <span className="wb-opt-hint">{s.hint}</span>
                    </span>
                    <span className="wb-opt-num">{s.n} 道</span>
                  </button>
                ))}
              </div>
            </section>

            <section>
              <div className="wb-step-label">
                <span className="wb-sn">3</span>
                <span className="wb-st">要哪个版本</span>
              </div>
              <div className="wb-vers">
                {VERSIONS.map((v) => (
                  <button
                    key={v.key}
                    type="button"
                    className={`wb-ver ${version === v.key ? 'is-on' : ''}`}
                    onClick={() => setVersion(v.key)}
                  >
                    <span className="wb-ver-ic">
                      <VersionIcon kind={v.icon} on={version === v.key} />
                    </span>
                    <span className="wb-ver-main">
                      <span className="wb-ver-name">{v.name}</span>
                      <span className="wb-ver-desc">{v.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </div>

          {/* 右：预览 */}
          <div className="wb-preview">
            <div className="wb-pv-label">
              会打出来这样 · 左边 25mm 是装订边
              {chosen.length === 0 && ' · 现在还没选题'}
            </div>

            {chosen.length === 0 ? (
              <div className="wb-pv-empty">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#C9C3B6" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="3" width="16" height="18" rx="2" />
                  <path d="M8 8h8" />
                  <path d="M8 12h8" />
                  <path d="M8 16h5" />
                </svg>
                <p>这个范围里没有题</p>
                <span>换一个范围，或者先去错题本里勾几道</span>
              </div>
            ) : (
              <div className="wb-sheets">
                {plainPages > 0 && (
                  <SheetPreview
                    kind="plain"
                    questions={chosen}
                    pages={plainPages}
                    caption={`空白题卷 · ${plainPages} 页`}
                  />
                )}
                {analysisPages > 0 ? (
                  <SheetPreview
                    kind="analysis"
                    questions={analysisQs}
                    pages={analysisPages}
                    caption={`详解版 · ${analysisPages} 页`}
                  />
                ) : version !== '只打空白' ? (
                  <div className="wb-no-analysis">
                    这批题还没有解析
                    <br />
                    <span>
                      回错题本勾选它们 → 点「生成解析」→ 再回来就有详解版了
                    </span>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>

        {/* 底栏 */}
        <div className="wb-bar">
          <div className="wb-bar-text">
            {chosen.length === 0 ? (
              '选好范围和科目，页数会算出来'
            ) : (
              <>
                一共 <b>{totalPages} 页</b>
                {version === '空白 + 详解' &&
                  (analysisPages > 0
                    ? ` · 空白 ${plainPages} 页 + 详解 ${analysisPages} 页`
                    : ` · 空白 ${plainPages} 页（这些题还没有解析）`)}
                {version === '只打空白' && ' · 只有题目'}
                {version === '只打详解' && ' · 只有答案和解析'}
                {` · 大概用掉 ${totalPages} 张纸`}
              </>
            )}
          </div>
          <button
            type="button"
            className="wb-bar-btn wb-bar-btn--preview"
            disabled={chosen.length === 0}
            onClick={() => onPrint(chosen.map((q) => q.frontmatter.id), version)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
              <circle cx="12" cy="12" r="2.8" />
            </svg>
            <span>打印预览</span>
          </button>

          <button
            type="button"
            className="wb-bar-btn"
            disabled={chosen.length === 0}
            onClick={() => onPrint(chosen.map((q) => q.frontmatter.id), version)}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#16403C" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9V4h12v5" />
              <rect x="4" y="9" width="16" height="7" rx="2" />
              <path d="M7 16h10v4H7z" />
            </svg>
            <span>打印出来</span>
          </button>
        </div>
      </div>
    </div>
  )
}

/* ---------------------------------- 预览页 ---------------------------------- */

function SheetPreview({
  kind,
  questions,
  pages,
  caption
}: {
  kind: 'plain' | 'analysis'
  questions: QuestionRecord[]
  pages: number
  caption: string
}) {
  const shown = questions.slice(0, kind === 'plain' ? 3 : 2)
  return (
    <div className="wb-sheet-wrap">
      <div className="wb-sheet">
        <div className="wb-bind">
          <span className="wb-hole" />
          <span className="wb-hole" />
          <span className="wb-hole" />
        </div>
        <div className="wb-pg">
          <div className="wb-pg-h">
            <span>
              {questions[0]?.frontmatter.subject} · {kind === 'plain' ? '错题练习' : '错题详解'}
            </span>
            <b>1 / {pages}</b>
          </div>

          {shown.map((q, i) => {
            const { stem } = splitOptions(q.body.stem)
            return (
              <div className="wb-q" key={q.frontmatter.id}>
                <div className="wb-q-t">
                  {i + 1}. {q.frontmatter.knowledge[0] ?? q.frontmatter.chapter}
                </div>
                {/* 缩略图只有 6px 高，公式渲染了也看不清 —— 去掉定界符按纯文本排 */}
                <div className="wb-q-s">{plainStem(stem)}</div>

                {kind === 'plain' ? (
                  <div className={`wb-ans ${i === 1 ? 'is-small' : ''}`} />
                ) : (
                  <div className="wb-cmp">
                    <div className="wb-c2 wb-c2b">
                      <span className="wb-c2l">你的思路</span>
                      <span className="wb-c2line" style={{ width: '100%' }} />
                      <span className="wb-c2line" style={{ width: '70%' }} />
                    </div>
                    <div className="wb-c2 wb-c2g">
                      <span className="wb-c2l">正确思路</span>
                      <span className="wb-c2line" style={{ width: '100%' }} />
                      <span className="wb-c2line" style={{ width: '82%' }} />
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className="wb-sheet-cap">
        {caption} · 共 {questions.length} 道
      </div>
    </div>
  )
}

/** 缩略预览用：去掉公式定界符，按纯文本排（6px 的字号渲染公式看不见） */
function plainStem(s: string): string {
  return s.replace(/\$+/g, '').replace(/\\[()[\]]/g, '')
}

function VersionIcon({ kind, on }: { kind: 'plain' | 'analysis' | 'both'; on: boolean }) {
  const color = on ? '#1D514A' : '#7B7469'
  if (kind === 'plain') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 3h10v18l-5-3.5L7 21V3z" />
      </svg>
    )
  }
  if (kind === 'analysis') {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="4" y="3" width="16" height="18" rx="2" />
        <path d="M8 8h8" />
        <path d="M8 12h8" />
        <path d="M8 16h5" />
      </svg>
    )
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="8" height="16" rx="1.5" />
      <rect x="13" y="4" width="8" height="16" rx="1.5" />
      <path d="M6 9h2" />
      <path d="M16 9h2" />
    </svg>
  )
}
