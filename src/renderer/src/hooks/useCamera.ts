import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraStatus = 'idle' | 'requesting' | 'live' | 'error'

export interface CameraDevice {
  deviceId: string
  label: string
}

interface Options {
  /** 打开时开流，关掉时自动释放 */
  active: boolean
  /** 指定设备；不传走系统默认 */
  deviceId?: string
  width?: number
  height?: number
}

export const DEFAULT_CAMERA_KEY = 'defaultCameraId'

export function readDefaultCamera(): string | undefined {
  try {
    return localStorage.getItem(DEFAULT_CAMERA_KEY) ?? undefined
  } catch {
    return undefined
  }
}

export function saveDefaultCamera(deviceId: string | undefined): void {
  try {
    if (deviceId) localStorage.setItem(DEFAULT_CAMERA_KEY, deviceId)
    else localStorage.removeItem(DEFAULT_CAMERA_KEY)
  } catch {
    /* localStorage 不可用时忽略 */
  }
}

/**
 * 取摄像头。video 元素必须常驻渲染（不能用条件渲染），
 * 否则 getUserMedia 回来时拿不到 ref。
 */
export function useCamera({ active, deviceId, width = 1920, height = 1080 }: Options) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [error, setError] = useState('')
  const [deviceLabel, setDeviceLabel] = useState('')
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  /** 授权后才拿得到 label，所以开流成功再枚举 */
  const [devices, setDevices] = useState<CameraDevice[]>([])

  useEffect(() => {
    if (!active) {
      setStatus('idle')
      return
    }

    let cancelled = false
    setStatus('requesting')
    setError('')

    const video: MediaTrackConstraints = {
      width: { ideal: width },
      height: { ideal: height }
    }
    if (deviceId) video.deviceId = { exact: deviceId }

    navigator.mediaDevices
      .getUserMedia({ video, audio: false })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const track = stream.getVideoTracks()[0]
        setDeviceLabel(track?.label ?? '摄像头')
        const el = videoRef.current
        if (el) {
          el.srcObject = stream
          void el.play().catch(() => {
            /* 自动播放被拦时用户点一下即可，不算错误 */
          })
        }
        setStatus('live')

        try {
          const list = await navigator.mediaDevices.enumerateDevices()
          if (cancelled) return
          setDevices(
            list
              .filter((d) => d.kind === 'videoinput')
              .map((d, i) => ({
                deviceId: d.deviceId,
                label: d.label || `摄像头 ${i + 1}`
              }))
          )
        } catch {
          /* 枚举失败不影响出画面 */
        }
      })
      .catch((err: Error) => {
        if (cancelled) return
        setError(err.message || '无法打开摄像头')
        setStatus('error')
      })

    return () => {
      cancelled = true
      const s = streamRef.current
      if (s) s.getTracks().forEach((t) => t.stop())
      streamRef.current = null
      if (videoRef.current) videoRef.current.srcObject = null
    }
  }, [active, deviceId, width, height])

  /** 视频真正开始出画面后回调真实分辨率 */
  const handlePlaying = useCallback(() => {
    const v = videoRef.current
    if (v && v.videoWidth) setSize({ w: v.videoWidth, h: v.videoHeight })
  }, [])

  /** 抓一帧成 JPEG data URL */
  const capture = useCallback((): string | null => {
    const video = videoRef.current
    if (!video || !video.videoWidth) return null
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(video, 0, 0)
    return canvas.toDataURL('image/jpeg', 0.92)
  }, [])

  return { videoRef, status, error, deviceLabel, size, devices, handlePlaying, capture }
}
