/**
 * 核对提交完的这一页。
 *
 * 以前提交完直接跳回首页，孩子不知道自己刚才存了几道、题去哪儿了。
 * 现在把结果摆出来，再让他自己选下一步：去看、接着拍、还是收工。
 */
import './commit-done.css'

interface Props {
  /** 这次一共核了几道（收下的 + 交给家长的 + 取消的不算） */
  total: number
  /** 真正存进错题本的 */
  saved: number
  /** 标了「家长复审」的 */
  escalated: number
  /** 没存上的 */
  failed: number
  /** 是他自己按「这些题都不要」的 —— 不是出错，别吓着他 */
  discarded: boolean
  onLibrary: () => void
  onCapture: () => void
  onHome: () => void
}

export function CommitDonePage({
  total,
  saved,
  escalated,
  failed,
  discarded,
  onLibrary,
  onCapture,
  onHome
}: Props) {
  const ok = saved > 0
  const dropped = !ok && discarded

  return (
    <div className="cd-root">
      <div className="cd-card">
        <span className={`cd-mark ${ok ? 'is-ok' : dropped ? 'is-neutral' : 'is-warn'}`}>
          {ok ? (
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          ) : dropped ? (
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 7h14" />
              <path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" />
              <path d="M7 7l.8 11.2A1.8 1.8 0 0 0 9.6 20h4.8a1.8 1.8 0 0 0 1.8-1.8L17 7" />
            </svg>
          ) : (
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round">
              <path d="M12 7v6" />
              <path d="M12 16.5v.5" />
            </svg>
          )}
        </span>

        <h1 className="cd-title">
          {ok ? `收了 ${saved} 道题` : dropped ? '这批都没留' : '这次没存下题'}
        </h1>

        <p className="cd-sub">
          {ok ? (
            <>
              已经放进你的错题本
              <br />
              复盘之后会排进复习计划
            </>
          ) : dropped ? (
            <>
              觉得不对的题都去掉了
              <br />
              下次碰到再练一遍
            </>
          ) : (
            <>
              可能是 AI 没认出这几张
              <br />
              可以重拍或换个角度再试
            </>
          )}
        </p>

        {(escalated > 0 || failed > 0) && (
          <div className="cd-notes">
            {escalated > 0 && (
              <div className="cd-note is-warm">
                {escalated} 道标了「家长复审」，等爸爸妈妈再看一眼
              </div>
            )}
            {failed > 0 && (
              <div className="cd-note is-bad">{failed} 道没存上，回头再试一次</div>
            )}
          </div>
        )}

        <div className="cd-actions">
          {ok && (
            <button type="button" className="cd-btn is-main" onClick={onLibrary}>
              <span>去错题本看看</span>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#16403C" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h13" />
                <path d="M12.5 6l6 6-6 6" />
              </svg>
            </button>
          )}

          <div className="cd-row">
            <button type="button" className="cd-btn" onClick={onCapture}>
              再拍一张
            </button>
            <button type="button" className="cd-btn" onClick={onHome}>
              回首页
            </button>
          </div>
        </div>

        {total > 0 && ok && (
          <p className="cd-foot">这一批核了 {total} 道，收下 {saved} 道</p>
        )}
      </div>
    </div>
  )
}
