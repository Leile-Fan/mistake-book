import { useState } from 'react'
import { readDefaultCamera, useCamera } from '../hooks/useCamera'
import './camera-capture.css'

interface Props {
  onCaptured: (dataUrl: string) => void
  onCancel: () => void
}

export function CameraCapturePage({ onCaptured, onCancel }: Props) {
  // 读一次上次设的默认摄像头，期间不随渲染变化
  const [deviceId] = useState(() => readDefaultCamera())
  const { videoRef, status, error, deviceLabel, size, handlePlaying, capture } = useCamera({
    active: true,
    deviceId
  })
  const [flash, setFlash] = useState(false)
  const [count, setCount] = useState(0)

  function shoot(): void {
    const url = capture()
    if (!url) return
    setFlash(true)
    setCount((c) => c + 1)
    window.setTimeout(() => setFlash(false), 160)
    onCaptured(url)
  }

  return (
    <div className="cc-root">
      <header className="cc-top">
        <div className="cc-title">拍卷子</div>
        <div className="cc-sub">
          {status === 'live'
            ? `${deviceLabel}${size ? ` · ${size.w}×${size.h}` : ''}`
            : status === 'requesting'
              ? '正在打开摄像头…'
              : status === 'error'
                ? '摄像头打不开'
                : ''}
        </div>
        <button type="button" className="cc-close" onClick={onCancel} title="取消">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12" />
            <path d="M18 6L6 18" />
          </svg>
        </button>
      </header>

      <div className="cc-stage">
        <video ref={videoRef} autoPlay playsInline muted onPlaying={handlePlaying} className="cc-video" />

        {/* A4 取景框，帮孩子把卷子摆正 */}
        {status === 'live' && (
          <div className="cc-frame">
            <span className="cc-corner cc-corner--tl" />
            <span className="cc-corner cc-corner--tr" />
            <span className="cc-corner cc-corner--bl" />
            <span className="cc-corner cc-corner--br" />
            <div className="cc-frame-hint">把卷子摊平，四角对准框</div>
          </div>
        )}

        {status === 'requesting' && (
          <div className="cc-overlay">
            <span className="cc-spinner" />
            正在打开摄像头，第一次会弹系统授权
          </div>
        )}

        {status === 'error' && (
          <div className="cc-overlay cc-overlay--error">
            <div className="cc-err-title">摄像头打不开</div>
            <div className="cc-err-msg">{error}</div>
            <div className="cc-err-hint">去「系统设置 → 隐私与安全性 → 摄像头」里允许本应用</div>
            <button type="button" className="cc-err-back" onClick={onCancel}>
              先回去
            </button>
          </div>
        )}

        {flash && <div className="cc-flash" />}
      </div>

      <footer className="cc-foot">
        <div className="cc-count">{count > 0 ? `这一批已拍 ${count} 张` : '还没拍'}</div>

        <button
          type="button"
          className="cc-shutter"
          onClick={shoot}
          disabled={status !== 'live'}
          title="按空格也能拍"
        >
          <span className="cc-shutter-inner" />
        </button>

        <div className="cc-hint">拍完会自动进「这张拍得怎么样」</div>
      </footer>
    </div>
  )
}
