import { Rich } from '../components/Tex'
import type { PrintAnalysis } from './types'

/** 解析页：默认一页两题（上下分栏），内容超长时 Chromium 自动分页 */
export function AnalysisSheet({
  analyses,
  date
}: {
  analyses: PrintAnalysis[]
  date: string
}) {
  return (
    <div className="page">
      <div className="sheet-head">
        <span className="sheet-head__title">
          {analyses[0]?.question.subject ?? ''} · 错题解析
        </span>
        <span>
          {analyses.length} 题 · {date}
        </span>
      </div>

      {analyses.map((a) => (
        <AnalysisItem key={a.question.no} data={a} />
      ))}
    </div>
  )
}

function AnalysisItem({ data }: { data: PrintAnalysis }) {
  const q = data.question
  const hasPath = data.myPath.length > 0 || data.rightPath.length > 0

  return (
    <div className="a-item">
      <div className="a-item__head">
        <span className="a-item__no">{q.no}</span>
        <div className="a-item__tags">
          {q.chapter && <span className="tag">{q.chapter}</span>}
          {q.knowledge.map((k) => (
            <span className="tag" key={k}>
              {k}
            </span>
          ))}
          <span className={q.status === '已掌握' ? 'tag tag--ok' : 'tag tag--warn'}>
            {q.status}
          </span>
        </div>
      </div>

      {q.figures.length > 0 && (
        <div className="a-item__figures">
          {q.figures.map((src, i) => (
            <img key={i} src={src} alt="" />
          ))}
        </div>
      )}

      {hasPath && (
        <div className="path-compare">
          <div className="path-col path-col--wrong">
            <div className="path-col__title">📍 我的思路</div>
            {data.myPath.map((s, i) => (
              <div className="path-step path-step--fail" key={i}>
                → <Rich text={s} />
              </div>
            ))}
          </div>
          <div className="path-col path-col--right">
            <div className="path-col__title">✓ 正确思路</div>
            {data.rightPath.map((s, i) => (
              <div className="path-step path-step--ok" key={i}>
                → <Rich text={s} />
              </div>
            ))}
          </div>
        </div>
      )}

      {data.fork && (
        <div className="fork">
          <strong>⚡ 分叉点：</strong>
          <Rich text={data.fork} />
        </div>
      )}

      {data.steps.length > 0 && (
        <div className="block">
          <span className="block__label">解题</span>
          {data.steps.map((s, i) => (
            <div className="step-line" key={i}>
              <span className="step-line__no">{i + 1}</span>
              <div>
                <Rich text={s.text} />
                {s.why && (
                  <>
                    {' '}
                    <span className="step-line__why">
                      ▸ <Rich text={s.why} />
                    </span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {data.insight && (
        <div className="block">
          <span className="block__label">思路</span>
          <span className="block__body">
            <Rich text={data.insight} />
          </span>
        </div>
      )}

      {data.extend.length > 0 && (
        <div className="block">
          <span className="block__label">延伸</span>
          <span className="block__body">
            {data.extend.map((e, i) => (
              <span key={i}>
                {i > 0 && ' · '}
                <Rich text={e} />
              </span>
            ))}
          </span>
        </div>
      )}

      {data.reflect && (
        <div className="reflect">
          <span className="reflect__label">我的复盘</span>
          <Rich text={data.reflect} />
        </div>
      )}
    </div>
  )
}
