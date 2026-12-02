import { Rich } from '../components/Tex'
import type { PrintQuestion } from './types'

/** 纯题卷：只有题干和作答区，无答案、无解析 */
export function QuestionSheet({
  questions,
  date
}: {
  questions: PrintQuestion[]
  date: string
}) {
  return (
    <div className="page">
      <div className="sheet-head">
        <span className="sheet-head__title">
          {questions[0]?.subject ?? ''} · 纯题重做
        </span>
        <span>
          {questions.length} 题 · {date}
        </span>
      </div>

      {questions.map((q) => (
        <div className="q-item" key={q.no}>
          <div className="q-item__stem">
            <span className="q-item__no">{q.no}.</span>
            <Rich text={q.stem} />
          </div>

          {q.options && q.options.length > 0 && (
            <div className="q-item__options">
              {q.options.map((opt, i) => (
                <span key={i}>
                  <Rich text={opt} />
                </span>
              ))}
            </div>
          )}

          {q.figures.length > 0 && (
            <div className="q-item__figures">
              {q.figures.map((src, i) => (
                <img key={i} src={src} alt="" />
              ))}
            </div>
          )}

          <div className="q-item__meta">
            {q.type} · 难度 {q.difficulty}/5
            {q.knowledge.length ? ` · ${q.knowledge.join(' / ')}` : ''}
          </div>

          {q.answerSpaceMm > 0 && (
            <div className="answer-space" style={{ height: `${q.answerSpaceMm}mm` }}>
              <span>作答区 {q.answerSpaceMm}mm</span>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
