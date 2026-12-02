import type { KnowledgeCard } from '../../../shared/types'

/**
 * 知识卡页：一页 6 张，2 列 × 3 行，不裁剪。
 * 一张卡 = 标题 + 一句话 + 可选的公式/例句，永远整张留在页内。
 */
export function CardSheet({
  cards,
  pageNo,
  totalPages,
  date
}: {
  cards: KnowledgeCard[]
  pageNo: number
  totalPages: number
  date: string
}) {
  return (
    <div className="page">
      <div className="sheet-head">
        <span className="sheet-head__title">知识卡页</span>
        <span>
          第 {pageNo} 页 / 共 {totalPages} 页 · {date}
        </span>
      </div>

      <div className="card-grid">
        {cards.map((c) => (
          <div className="kcard" key={c.id}>
            <div className="kcard__head">
              <span className={`kcard__type kcard__type--${typeKey(c.type)}`}>{c.type}</span>
              <span className="kcard__subject">{c.subject}</span>
            </div>
            <div className="kcard__title">{c.title}</div>
            {c.body && <div className="kcard__text">{c.body}</div>}
            {c.formula && <div className="kcard__formula">{c.formula}</div>}
            {c.source && <div className="kcard__src">来自 {c.source}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

function typeKey(type: string): string {
  if (type === '课本定义') return 'green'
  if (type === '高级表达') return 'amber'
  return 'blue'
}
