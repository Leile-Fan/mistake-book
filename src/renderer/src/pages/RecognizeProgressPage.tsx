import { useEffect, useState } from 'react'
import './recognize-progress.css'

interface Props {
  /** 主进程推上来的当前状态 */
  step: string
  done: number
  total: number
}

/**
 * 等 AI 认题的那几十秒。
 *
 * 这期间什么都干不了，所以要明确告诉孩子「在干活、还要多久、干完给什么」，
 * 不然就是个让人想关掉的黑屏。
 */
export function RecognizeProgressPage({ step, done, total }: Props) {
  const pct = total ? Math.min(done / total, 1) : 0

  // 等的时候最怕「是不是卡住了」。把秒数摆出来，久了自己也会解释为什么
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    const started = Date.now()
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000))
    }, 500)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="rp-root">
      <div className="rp-card">
        <div className="rp-ring">
          <span className="rp-ring-spin" />
          <span className="rp-ring-num">{Math.min(done + 1, total)}</span>
        </div>

        <h1 className="rp-title">AI 正在看你的卷子</h1>
        <p className="rp-step">{step}</p>

        <div className="rp-bar">
          <span className="rp-bar-fill" style={{ width: `${Math.round(pct * 100)}%` }} />
        </div>
        <p className="rp-count">
          {done} / {total} 张 · 已经等了 {elapsed} 秒
        </p>

        <p className="rp-note">
          {elapsed >= 60 ? (
            <>
              这张拍得比较满，AI 要多花点时间
              <br />
              再等等，别关窗口
            </>
          ) : (
            <>
              认完会一题一题给你看，你觉得不对的可以重来
              <br />
              这期间别关窗口
            </>
          )}
        </p>
      </div>
    </div>
  )
}
