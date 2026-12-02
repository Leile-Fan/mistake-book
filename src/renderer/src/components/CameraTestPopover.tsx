import { useState } from 'react'
import {
  readDefaultCamera,
  saveDefaultCamera,
  useCamera
} from '../hooks/useCamera'
import './camera-test.css'

interface Props {
  open: boolean
  onClose: () => void
}

/**
 * 摄像头测试 + 选默认设备。
 * video 元素常驻渲染，靠 CSS 控制显隐 —— useCamera 回来时要能拿到 ref。
 */
export function CameraTestPopover({ open, onClose }: Props) {
  const [deviceId, setDeviceId] = useState<string | undefined>(() => readDefaultCamera())
  const [defaultId, setDefaultId] = useState<string | undefined>(() => readDefaultCamera())

  const { videoRef, status, error, deviceLabel, size, devices, handlePlaying } = useCamera({
    active: open,
    deviceId
  })

  function makeDefault(): void {
    if (!deviceId) return
    saveDefaultCamera(deviceId)
    setDefaultId(deviceId)
  }

  const isDefault = !!deviceId && deviceId === defaultId

  return (
    <div
      className={`ct-backdrop ${open ? 'is-open' : ''}`}
      onClick={onClose}
      aria-hidden={!open}
    >
      <div className="ct-card" onClick={(e) => e.stopPropagation()}>
        <header className="ct-head">
          <span className="ct-title">摄像头</span>
          <span className={`ct-status ct-status--${status}`}>
            {status === 'requesting' && '正在请求'}
            {status === 'live' && '画面正常'}
            {status === 'error' && '打不开'}
            {status === 'idle' && '未启动'}
          </span>
          <button type="button" className="ct-close" onClick={onClose} title="关闭">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5A5240" strokeWidth="2" strokeLinecap="round">
              <path d="M6 6l12 12" />
              <path d="M18 6L6 18" />
            </svg>
          </button>
        </header>

        {/* 多摄像头时切换 + 设默认 */}
        <div className="ct-devbar">
          <span className="ct-devlabel">用哪个</span>
          <select
            className="ct-devselect"
            value={deviceId ?? ''}
            onChange={(e) => setDeviceId(e.target.value || undefined)}
            disabled={status === 'requesting'}
          >
            <option value="">系统默认</option>
            {devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={`ct-setdefault ${isDefault ? 'is-done' : ''}`}
            onClick={makeDefault}
            disabled={!deviceId || isDefault}
            title={deviceId ? '以后打开拍摄页默认用这个' : '先选一个具体设备'}
          >
            {isDefault ? '默认已选它' : '设为默认'}
          </button>
        </div>

        <div className="ct-stage">
          <video ref={videoRef} autoPlay playsInline muted onPlaying={handlePlaying} />

          {status === 'requesting' && (
            <div className="ct-overlay">
              <span className="ct-spinner" />
              正在打开摄像头，第一次会弹系统授权
            </div>
          )}

          {status === 'error' && (
            <div className="ct-overlay ct-overlay--error">
              <div className="ct-err-title">摄像头打不开</div>
              <div className="ct-err-msg">{error}</div>
              <div className="ct-err-hint">
                去「系统设置 → 隐私与安全性 → 摄像头」里允许本应用
              </div>
            </div>
          )}
        </div>

        <footer className="ct-foot">
          <span className="ct-device">{deviceLabel || '—'}</span>
          {size && (
            <span className="ct-res">
              {size.w} × {size.h}
            </span>
          )}
          <span className="ct-note">
            {devices.length > 1 ? `检测到 ${devices.length} 个摄像头 · ` : ''}
            画面只在本机显示，不会上传
          </span>
        </footer>
      </div>
    </div>
  )
}
