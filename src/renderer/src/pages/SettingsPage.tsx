import { useEffect, useState } from 'react'
import { ParentSidebar, type NavKey } from '../components/ParentSidebar'
import { ParentBackButton } from '../parent/ParentBackButton'
import {
  BINDING_OPTIONS,
  DEFAULT_HANDWRITING,
  HANDWRITING_WEIGHTS,
  PRINT_COLOR_OPTIONS,
  PRINT_VERSION_OPTIONS,
  type AppSettings,
  type HandwritingPreferences,
  type PrintPreferences,
  type Provider,
  type StudentProfile,
  type TaskModel
} from '../../../shared/types'
import './settings.css'

interface Props {
  settings: AppSettings | null
  /** 嵌在家长工作台里时不渲染自带侧栏 */
  embedded?: boolean
  /** 当前选中的孩子，平板同步卡片要显示他的收件箱路径 */
  studentName?: string
  onSaved: () => Promise<void>
  onNavigate?: (key: NavKey) => void
  onExit?: () => void
}

type KeyStatus = Record<string, { set: boolean; tail: string }>

export function SettingsPage({ settings, embedded, studentName, onSaved, onNavigate, onExit }: Props) {
  const [keyInput, setKeyInput] = useState('')
  const [status, setStatus] = useState<KeyStatus | null>(null)
  const [msg, setMsg] = useState('')
  const [dataDir, setDataDir] = useState('')
  const [provider, setProvider] = useState<Provider>('deepseek')

  /** 系统里认到的打印机 —— null 表示还在读 */
  /** 顶部那条页面导航（调试用）显示与否，默认藏起来 */
  const [devNav, setDevNav] = useState(() => localStorage.getItem('mistakeDevNav') === '1')
  function toggleDevNav(): void {
    const next = !devNav
    setDevNav(next)
    localStorage.setItem('mistakeDevNav', next ? '1' : '0')
    // 叫 App 那边也跟着换
    window.dispatchEvent(new Event('mistake:devnav'))
  }

  const [printers, setPrinters] = useState<
    { name: string; displayName: string; isDefault: boolean }[] | null
  >(null)
  async function refreshPrinters(): Promise<void> {
    try {
      setPrinters(await window.api.p0.printers())
    } catch {
      setPrinters([])
    }
  }
  useEffect(() => {
    void refreshPrinters()
  }, [])

  const [diagnosing, setDiagnosing] = useState(false)
  /** 最近一次连接测试的结果，显示在卡片右上角 */
  const [conn, setConn] = useState<{ ok: boolean; text: string } | null>(null)

  /** 本地 OCR 引擎（PaddleOCR）的状态 */
  const [ocrStatus, setOcrStatus] = useState<{
    available: boolean
    running: boolean
    ready: boolean
    error: string
  } | null>(null)
  const [ocrBusy, setOcrBusy] = useState(false)
  const [ocrLog, setOcrLog] = useState('')

  /** 平板同步（盯着 iCloud 收件箱目录）是否开着 */
  const [inboxRunning, setInboxRunning] = useState(false)
  const [inboxBusy, setInboxBusy] = useState(false)

  const [editingStudent, setEditingStudent] = useState<number | null>(null)
  const [studentDraft, setStudentDraft] = useState<StudentProfile | null>(null)

  const [info, setInfo] = useState<{
    version: string
    electron: string
    node: string
    pid: number
    isDev: boolean
    userData: string
  } | null>(null)

  /** 手写字体：字体 / 字号 / 粗细 */
  const [handFont, setHandFont] = useState('')
  const [handSize, setHandSize] = useState(17)
  const [handWeight, setHandWeight] = useState(400)
  /** 本机字体家族，datalist 用；system_profiler 慢，异步到 */
  const [fontList, setFontList] = useState<string[]>([])

  useEffect(() => {
    void window.api.debug.info().then(setInfo)
    void window.api.secrets.status().then(setStatus)
    void window.api.inbox.status().then((r) => setInboxRunning(r.running))
    void window.api.localOcr.status().then(setOcrStatus)
    return window.api.localOcr.onLog((line) => setOcrLog(line))
  }, [])

  useEffect(() => {
    void window.api.fonts
      .list()
      .then(setFontList)
      .catch(() => setFontList([]))
  }, [])

  async function startOcr(): Promise<void> {
    setOcrBusy(true)
    setOcrLog('正在启动本地引擎…首次要下载模型，可能要几分钟')
    try {
      const r = (await window.api.localOcr.start()) as {
        ok: boolean
        available: boolean
        running: boolean
        ready: boolean
        error: string
      }
      setOcrStatus({ available: r.available, running: r.running, ready: r.ready, error: r.error })
    } finally {
      setOcrBusy(false)
    }
  }

  async function stopOcr(): Promise<void> {
    const r = await window.api.localOcr.stop()
    setOcrStatus(r)
    setOcrLog('已停止')
  }

  async function toggleInbox(): Promise<void> {
    setInboxBusy(true)
    try {
      if (inboxRunning) {
        await window.api.inbox.stop()
        setInboxRunning(false)
      } else {
        const r = (await window.api.inbox.start()) as { running: boolean }
        setInboxRunning(r.running)
      }
    } catch (err) {
      window.alert((err as Error).message)
    } finally {
      setInboxBusy(false)
    }
  }

  const current = status?.[provider]

  /** 两个任务各自的配置，直接读设置 —— 存在哪就显示哪 */
  const visionTask = settings?.visionTask ?? { provider: 'deepseek' as Provider, model: '' }
  const textTask = settings?.textTask ?? { provider: 'deepseek' as Provider, model: '' }

  /** 每个服务商拉过一次的可用模型 */
  const [modelLists, setModelLists] = useState<Record<Provider, string[] | null>>({
    deepseek: null,
    dashscope: null
  })
  /** 正在给哪个服务商换 Key（两个服务商的 Key 是分开存的） */
  const [keyEditingFor, setKeyEditingFor] = useState<Provider | null>(null)

  // 有 Key 的服务商各拉一次模型列表，两块都能用到
  useEffect(() => {
    if (!status) return
    let alive = true
    for (const p of ['deepseek', 'dashscope'] as Provider[]) {
      if (!status[p]?.set) continue
      void window.api.ai
        .models(p)
        .then((list) => {
          if (alive) setModelLists((m) => ({ ...m, [p]: list }))
        })
        .catch(() => {})
    }
    return () => {
      alive = false
    }
  }, [status])

  useEffect(() => {
    if (settings) {
      setDataDir(settings.dataDir)
      setProvider(settings.provider)
      setHandFont(settings.handwriting.fontFamily)
      setHandSize(settings.handwriting.fontSize)
      setHandWeight(settings.handwriting.fontWeight)
    }
  }, [settings])

  if (!settings) {
    return (
      <div className={embedded ? 'st-root st-root--emb' : 'st-root'}>
        {!embedded && <ParentSidebar active="settings" onNavigate={onNavigate} onExit={onExit} />}
        <div className="st-main">
          <div className="st-loading">正在读取设置…</div>
        </div>
      </div>
    )
  }

  const primary = settings.students[0]
  const printPrefs = settings.print

  /* -------------------------------- 动作 -------------------------------- */

  const PROVIDER_NAME: Record<Provider, string> = {
    deepseek: 'DeepSeek',
    dashscope: '阿里百炼'
  }

  async function saveKeyFor(p: Provider) {
    if (!keyInput.trim()) return
    try {
      const s = await window.api.secrets.set(p, keyInput.trim())
      setStatus(s as KeyStatus)
      setKeyInput('')
      setKeyEditingFor(null)
      setMsg(`${PROVIDER_NAME[p]} 的 Key 已加密保存在本机钥匙串`)
    } catch (err) {
      setMsg(`保存失败：${(err as Error).message}`)
    }
  }

  async function clearKeyFor(p: Provider) {
    const s = await window.api.secrets.clear(p)
    setStatus(s as KeyStatus)
    setKeyEditingFor(null)
    setConn(null)
    setMsg(`已清除 ${PROVIDER_NAME[p]} 的 Key`)
  }

  /** 改某个任务的模型配置（服务商或模型名） */
  async function saveTaskModel(kind: 'vision' | 'text', patch: Partial<TaskModel>) {
    const field = kind === 'vision' ? 'visionTask' : 'textTask'
    const cur = kind === 'vision' ? settings!.visionTask : settings!.textTask
    await window.api.settings.set({ [field]: { ...cur, ...patch } })
    await onSaved()
  }

  async function pingTask(p: Provider) {
    setDiagnosing(true)
    try {
      const r = await window.api.ai.ping(p)
      setConn({ ok: true, text: `已连通 · ${r.model} · ${r.ms}ms` })
    } catch (err) {
      setConn({ ok: false, text: `连接失败：${(err as Error).message}` })
    } finally {
      setDiagnosing(false)
    }
  }

  async function checkModelsFor(p: Provider) {
    setDiagnosing(true)
    try {
      const list = await window.api.ai.models(p)
      setModelLists((m) => ({ ...m, [p]: list }))
      setMsg(`${PROVIDER_NAME[p]} 账号可用 ${list.length} 个模型`)
    } catch (err) {
      setMsg(`获取失败：${(err as Error).message}`)
    } finally {
      setDiagnosing(false)
    }
  }

  async function saveDataDir() {
    await window.api.settings.set({ dataDir, provider })
    await onSaved()
    setMsg('设置已保存')
  }

  async function saveHandwriting() {
    const next: HandwritingPreferences = {
      fontFamily: handFont.trim() || DEFAULT_HANDWRITING.fontFamily,
      fontSize: handSize,
      fontWeight: handWeight
    }
    await window.api.settings.set({ handwriting: next })
    await onSaved()
    setMsg(
      `手写字体已更新：${next.fontFamily} · ${next.fontSize}px · ${
        next.fontWeight === 400 ? '常规' : next.fontWeight === 500 ? '中等' : '加粗'
      }`
    )
  }

  function startEditStudent(index: number) {
    setEditingStudent(index)
    setStudentDraft({ ...settings!.students[index] })
  }

  async function saveStudent() {
    if (editingStudent === null || !studentDraft) return
    if (!studentDraft.name.trim()) {
      setMsg('名字不能空着')
      return
    }
    const students = settings!.students.map((s, i) => (i === editingStudent ? studentDraft : s))
    await window.api.settings.set({ students })
    await onSaved()
    setEditingStudent(null)
    setStudentDraft(null)
    setMsg('孩子信息已更新')
  }

  async function addStudent() {
    const next: StudentProfile = {
      name: `孩子 ${settings!.students.length + 1}`,
      grade: '一年级',
      gender: '男',
      textbook: '人教版'
    }
    const students = [...settings!.students, next]
    await window.api.settings.set({ students })
    await onSaved()
    setEditingStudent(students.length - 1)
    setStudentDraft({ ...next })
  }

  async function setPrint<K extends keyof PrintPreferences>(key: K, value: PrintPreferences[K]) {
    const next = { ...settings!.print, [key]: value }
    await window.api.settings.set({ print: next })
    await onSaved()
  }

  return (
    <div className={embedded ? 'st-root st-root--emb' : 'st-root'}>
      {!embedded && (
        <ParentSidebar
          active="settings"
          student={primary ? { name: primary.name, grade: primary.grade } : undefined}
          onNavigate={onNavigate}
          onExit={onExit}
        />
      )}

      <div className="st-main">
        <header className="st-head">
          <span className="st-title">设置</span>
          <span className="st-sub">AI 服务、数据放在哪、两个孩子各自的信息</span>
          {embedded && onExit && (
            <div className="pg-acts">
              <ParentBackButton onExit={onExit} />
            </div>
          )}
        </header>

        <div className="st-body">
          {/* ------------------------------ AI 服务 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">AI 服务</span>
              <span className="st-card-desc">用来认出卷子上的字、生成解析</span>
              <div className="st-card-acts">
                <span
                  className={`st-badge ${
                    conn
                      ? conn.ok
                        ? 'is-ok'
                        : 'is-bad'
                      : status?.[textTask.provider]?.set
                        ? 'is-ok'
                        : 'is-warn'
                  }`}
                  title={conn?.text}
                >
                  {conn
                    ? conn.ok
                      ? '已连通'
                      : '连接失败'
                    : status?.[textTask.provider]?.set
                      ? '已配置 Key'
                      : '未配置 Key'}
                </span>
                <button
                  type="button"
                  className="st-btn"
                  onClick={() => void pingTask(textTask.provider)}
                  disabled={diagnosing || !status?.[textTask.provider]?.set}
                >
                  {diagnosing ? '测试中…' : '测试连接'}
                </button>
              </div>
            </div>

            {(['vision', 'text'] as const).map((kind) => {
              const task = kind === 'vision' ? visionTask : textTask
              const p = task.provider
              const st = status?.[p]
              const list = modelLists[p]
              const editing = keyEditingFor === p
              const label = kind === 'vision' ? '识别（看图）' : '解析（讲解）'

              return (
                <div className="st-kv" key={kind} style={{ marginTop: 14 }}>
                  <div className="st-kv-item">
                    <div className="st-kv-label">{label} · 服务商</div>
                    <select
                      className="st-select"
                      value={p}
                      onChange={(e) => {
                        const np = e.target.value as Provider
                        setConn(null)
                        // 换服务商时把模型一起换成它家的默认模型，
                        // 否则会拿着百炼的模型名去问 DeepSeek
                        void saveTaskModel(kind, {
                          provider: np,
                          model: settings.models[np]?.[kind] ?? ''
                        })
                      }}
                    >
                      <option value="deepseek">DeepSeek</option>
                      <option value="dashscope">阿里百炼</option>
                    </select>
                  </div>

                  <div className="st-kv-item">
                    <div className="st-kv-label">
                      {label} · 模型
                      <button
                        type="button"
                        className="st-link"
                        style={{ marginLeft: 8, fontSize: 11 }}
                        onClick={() => void checkModelsFor(p)}
                        disabled={diagnosing || !st?.set}
                        title="问一下这个账号能用哪些模型"
                      >
                        拉取列表
                      </button>
                    </div>
                    <input
                      key={`${kind}-${p}`}
                      className="st-select st-select--input"
                      list={`model-list-${kind}`}
                      defaultValue={task.model}
                      placeholder={kind === 'vision' ? '能看图的模型' : '纯文本模型'}
                      onBlur={(e) => {
                        const v = e.target.value.trim()
                        if (v && v !== task.model) void saveTaskModel(kind, { model: v })
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                      }}
                    />
                    <datalist id={`model-list-${kind}`}>
                      {(list ?? []).map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>

                  <div
                    className={`st-kv-item st-kv-item--key ${editing ? 'is-editing' : ''}`}
                  >
                    <div className="st-kv-label">{PROVIDER_NAME[p]} 的 Key</div>
                    {editing ? (
                      <div className="st-key-edit">
                        <input
                          type="password"
                          className="st-input st-input--sm"
                          autoFocus
                          placeholder="粘贴新的 Key"
                          value={keyInput}
                          onChange={(e) => setKeyInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void saveKeyFor(p)
                            if (e.key === 'Escape') setKeyEditingFor(null)
                          }}
                        />
                        <button
                          type="button"
                          className="st-mini st-mini--dark"
                          onClick={() => void saveKeyFor(p)}
                          disabled={!keyInput.trim()}
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          className="st-mini"
                          onClick={() => setKeyEditingFor(null)}
                        >
                          取消
                        </button>
                        {st?.set && (
                          <button
                            type="button"
                            className="st-mini st-mini--danger"
                            onClick={() => void clearKeyFor(p)}
                          >
                            清除
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="st-kv-val">
                        {st?.set ? (
                          <>
                            <span className="st-mask">••••••••</span>
                            <span className="st-tail">{st.tail}</span>
                            <button
                              type="button"
                              className="st-link"
                              onClick={() => setKeyEditingFor(p)}
                            >
                              更换
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="st-link"
                            onClick={() => setKeyEditingFor(p)}
                          >
                            去配置
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {list && list.length > 0 && !list.includes(task.model) && (
                    <div className="st-warn-row">
                      <span>
                        「{task.model}」不在 {PROVIDER_NAME[p]} 的可用列表里，
                        这一项会失败
                      </span>
                    </div>
                  )}
                </div>
              )
            })}

            <div className="st-foot-row">
              <span className="st-note">
                识别和解析可以用不同的服务商，Key 也各存各的。
                Key 用 macOS 钥匙串加密，不会同步到别的机器。照片会发给服务商做识别。
              </span>
            </div>
          </section>

          {/* ------------------------------ 本地识别引擎 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">本地识别引擎</span>
              <span className="st-card-desc">
                PaddleOCR：版面分析 + 公式转 LaTeX，跑在本机不上传
              </span>
              <div className="st-card-acts">
                <span
                  className={`st-badge ${
                    !ocrStatus?.available
                      ? 'is-warn'
                      : ocrStatus.ready
                        ? 'is-ok'
                        : ocrStatus.error
                          ? 'is-bad'
                          : 'is-warn'
                  }`}
                  title={ocrStatus?.error || undefined}
                >
                  {!ocrStatus
                    ? '检测中'
                    : !ocrStatus.available
                      ? '未安装'
                      : ocrStatus.ready
                        ? '就绪'
                        : ocrBusy
                          ? '启动中…'
                          : '未启动'}
                </span>
                {ocrStatus?.ready ? (
                  <button type="button" className="st-btn" onClick={() => void stopOcr()}>
                    停止
                  </button>
                ) : (
                  <button
                    type="button"
                    className="st-btn st-btn--dark"
                    onClick={() => void startOcr()}
                    disabled={ocrBusy || !ocrStatus?.available}
                  >
                    {ocrBusy ? '启动中…' : '启动'}
                  </button>
                )}
              </div>
            </div>
            <div className="st-note-row">
              <IconSync />
              {!ocrStatus?.available
                ? '没装 Python 依赖。在项目目录跑一次：python/.venv/bin/pip install paddlepaddle paddleocr'
                : ocrStatus.ready
                  ? '识别会先走本地 OCR（实测整页约 50 秒，比云端慢），公式会转成 LaTeX。嫌慢就点「停止」'
                  : ocrLog || '默认关闭。这台机器纯 CPU 推理，整页识别约 50 秒，比云端慢 —— 除非要离线跑，否则建议保持关闭'}
            </div>
          </section>

          {/* ------------------------------ 数据目录 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">数据目录</span>
              <span className="st-card-desc">所有错题、图片都存在这里</span>
            </div>
            <div className="st-path-row">
              <div className="st-path">
                <IconFolder />
                <input
                  className="st-path-input"
                  value={dataDir}
                  onChange={(e) => setDataDir(e.target.value)}
                  spellCheck={false}
                />
              </div>
              <button
                type="button"
                className="st-btn"
                onClick={() => void window.api.settings.openDataDir()}
              >
                打开文件夹
              </button>
              <button type="button" className="st-btn st-btn--dark" onClick={saveDataDir}>
                保存
              </button>
            </div>
            <div className="st-note-row">
              <IconSync />
              放在 iCloud 里，两台 Mac 自动同步 · 整个文件夹复制走就能搬家
            </div>
          </section>

          {/* ------------------------------ 手写字体 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">手写字体</span>
              <span className="st-card-desc">
                答案、解析、解题思路、考点都用它，和题目区分开
              </span>
              <div className="st-card-acts">
                <button
                  type="button"
                  className="st-btn st-btn--dark"
                  onClick={() => void saveHandwriting()}
                >
                  保存
                </button>
              </div>
            </div>

            <div className="st-hand-grid">
              <label className="st-hand-field">
                <span className="st-kv-label">字体</span>
                <input
                  className="st-input"
                  list="st-hand-fonts"
                  value={handFont}
                  spellCheck={false}
                  placeholder={DEFAULT_HANDWRITING.fontFamily}
                  onChange={(e) => setHandFont(e.target.value)}
                />
                <datalist id="st-hand-fonts">
                  {fontList.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </label>

              <label className="st-hand-field">
                <span className="st-kv-label">字号</span>
                <div className="st-hand-range">
                  <input
                    type="range"
                    min={13}
                    max={26}
                    step={1}
                    value={handSize}
                    onChange={(e) => setHandSize(Number(e.target.value))}
                  />
                  <span className="st-hand-val">{handSize}px</span>
                </div>
              </label>

              <div className="st-hand-field">
                <span className="st-kv-label">粗细</span>
                <div className="st-hand-seg">
                  {HANDWRITING_WEIGHTS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      className={`st-hand-seg-btn ${handWeight === w ? 'is-on' : ''}`}
                      style={{ fontWeight: w }}
                      onClick={() => setHandWeight(w)}
                    >
                      {w === 400 ? '常规' : w === 500 ? '中等' : '加粗'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="st-hand-preview">
              <div className="st-hand-preview-label">预览</div>
              <div
                className="st-hand-preview-text"
                style={{
                  fontFamily: `"${handFont.trim() || DEFAULT_HANDWRITING.fontFamily}", "PingFang SC", sans-serif`,
                  fontSize: `${handSize}px`,
                  fontWeight: handWeight
                }}
              >
                <div className="st-hand-preview-no">(1) 行星　(2) 公转　(3) 西升东落</div>
                <div>
                  先判断三个小问分别问什么，再用地球作参照，推出金星上看太阳的升落方向。
                </div>
              </div>
            </div>

            <div className="st-note-row">
              <IconSync />
              {fontList.length
                ? `本机已装 ${fontList.length} 个字体家族 —— 输入框里打几个字会过滤；装完新字体要重启应用`
                : '正在读本机字体…也可以直接填字体的 Family 名'}
            </div>
          </section>

          {/* ------------------------------ 平板同步 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">平板同步</span>
              <span className="st-card-desc">
                孩子用 iPad 拍的卷子，存进 iCloud 收件箱就自动认
              </span>
              <div className="st-card-acts">
                <span className={`st-badge ${inboxRunning ? 'is-ok' : 'is-warn'}`}>
                  {inboxRunning ? '正在监听' : '未开启'}
                </span>
                <button
                  type="button"
                  className={inboxRunning ? 'st-btn' : 'st-btn st-btn--dark'}
                  onClick={() => void toggleInbox()}
                  disabled={inboxBusy}
                >
                  {inboxBusy ? '切换中…' : inboxRunning ? '停止监听' : '开启监听'}
                </button>
              </div>
            </div>
            <div className="st-note-row">
              <IconSync />
              盯着 <code>{settings?.dataDir ?? '…'}/
              {studentName ?? settings?.students?.[0]?.name ?? '哥哥'}/收件箱/</code>
              ，照片进来就放进收件箱批次、后台认好，等孩子核对
            </div>
          </section>

          {/* ------------------------------ 孩子信息 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">孩子信息</span>
              <span className="st-card-desc">每个人的题库、年级、教材各自独立</span>
              <div className="st-card-acts">
                <button type="button" className="st-btn" onClick={addStudent}>
                  + 添加孩子
                </button>
              </div>
            </div>

            <div className="st-kids">
              {settings.students.map((s, i) =>
                editingStudent === i && studentDraft ? (
                  <div key={i} className="st-kid st-kid--editing">
                    <div className="st-kid-form">
                      <label className="st-field">
                        <span>名字</span>
                        <input
                          className="st-input st-input--sm"
                          value={studentDraft.name}
                          onChange={(e) =>
                            setStudentDraft({ ...studentDraft, name: e.target.value })
                          }
                        />
                      </label>
                      <label className="st-field">
                        <span>性别</span>
                        <select
                          className="st-select st-select--sm"
                          value={studentDraft.gender ?? '男'}
                          onChange={(e) =>
                            setStudentDraft({ ...studentDraft, gender: e.target.value })
                          }
                        >
                          <option value="男">男</option>
                          <option value="女">女</option>
                        </select>
                      </label>
                      <label className="st-field">
                        <span>年级</span>
                        <input
                          className="st-input st-input--sm"
                          value={studentDraft.grade}
                          onChange={(e) =>
                            setStudentDraft({ ...studentDraft, grade: e.target.value })
                          }
                        />
                      </label>
                      <label className="st-field">
                        <span>教材</span>
                        <input
                          className="st-input st-input--sm"
                          value={studentDraft.textbook ?? ''}
                          onChange={(e) =>
                            setStudentDraft({ ...studentDraft, textbook: e.target.value })
                          }
                        />
                      </label>
                    </div>
                    <div className="st-kid-acts">
                      <button type="button" className="st-mini st-mini--dark" onClick={saveStudent}>
                        保存
                      </button>
                      <button
                        type="button"
                        className="st-mini"
                        onClick={() => {
                          setEditingStudent(null)
                          setStudentDraft(null)
                        }}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div key={i} className="st-kid">
                    <div className={`st-kid-av ${i % 2 ? 'is-alt' : ''}`}>{s.name.slice(0, 1)}</div>
                    <div className="st-kid-main">
                      <div className="st-kid-name">{s.name}</div>
                      <div className="st-kid-meta">
                        {[s.gender, s.grade, s.textbook].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="st-btn st-btn--sm"
                      onClick={() => startEditStudent(i)}
                    >
                      编辑
                    </button>
                  </div>
                )
              )}
            </div>
          </section>

          {/* ------------------------------ 打印与装订 ------------------------------ */}
          <section className="st-card">
            <div className="st-card-head">
              <span className="st-card-title">打印与装订</span>
              <span className="st-card-desc">打印出来怎么装进夹子</span>
            </div>
            <div className="st-chips">
              <div className="st-chip-group">
                <span className="st-chip-label">装订方式</span>
                <div className="st-chipset">
                  {BINDING_OPTIONS.map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={`st-chip ${printPrefs.binding === o ? 'is-on' : ''}`}
                      onClick={() => void setPrint('binding', o)}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>
              <div className="st-chip-group">
                <span className="st-chip-label">默认版本</span>
                <div className="st-chipset">
                  {PRINT_VERSION_OPTIONS.map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={`st-chip ${printPrefs.version === o ? 'is-on' : ''}`}
                      onClick={() => void setPrint('version', o)}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>
              <div className="st-chip-group">
                <span className="st-chip-label">颜色</span>
                <div className="st-chipset">
                  {PRINT_COLOR_OPTIONS.map((o) => (
                    <button
                      key={o}
                      type="button"
                      className={`st-chip ${printPrefs.color === o ? 'is-on' : ''}`}
                      onClick={() => void setPrint('color', o)}
                    >
                      {o}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="st-note-row st-note-row--plain">
              左侧固定留 25mm 装订边，打孔不会压到字
            </div>

            {/* 打印机是外设，不在这儿配 —— 系统里装了什么，这儿就显示什么 */}
            <div className="st-printer-row">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6F7C78" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 9V4h12v5" />
                <rect x="4" y="9" width="16" height="7" rx="2" />
                <path d="M7 16h10v4H7z" />
              </svg>
              <span className="st-printer-text">
                {printers === null
                  ? '正在看系统里的打印机…'
                  : printers.length
                    ? `系统认到 ${printers.length} 台打印机${
                        printers.find((p) => p.isDefault)
                          ? `，默认是「${printers.find((p) => p.isDefault)?.displayName}」`
                          : ''
                      }。打印时在对话框里选机器和份数。`
                    : '系统里还没有打印机 —— 点「直接打印」时会先让你添加一台。'}
              </span>
              <button type="button" className="st-mini" onClick={() => void refreshPrinters()}>
                刷新
              </button>
            </div>
          </section>

          {/* ------------------------------ 调试 ------------------------------ */}
          <section className="st-card st-card--dev">
            <div className="st-card-head">
              <span className="st-card-title">调试</span>
              <span className="st-card-desc">改主进程后要重启，只改界面会自动热更新</span>
            </div>
            <div className="st-dev-row">
              <button
                type="button"
                className="st-btn st-btn--sm"
                onClick={() => void window.api.debug.restart()}
              >
                重启应用
              </button>
              <button
                type="button"
                className="st-btn st-btn--sm"
                onClick={() => void window.api.debug.devtools()}
              >
                开发者工具
              </button>
              <button
                type="button"
                className={`st-btn st-btn--sm ${devNav ? 'is-on' : ''}`}
                onClick={toggleDevNav}
                title="就是「我的错题本 / 首页 / 家长工作台 / 全部页面」那一条"
              >
                {devNav ? '顶部导航：开着' : '顶部导航：藏着'}
              </button>
              {info && (
                <span className="st-dev-info">
                  v{info.version} · Electron {info.electron} ·{' '}
                  {info.isDev ? '开发模式' : '正式构建'} · PID {info.pid}
                </span>
              )}
            </div>
          </section>
        </div>

        {msg && (
          <div className="st-toast" onClick={() => setMsg('')}>
            {msg}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------------------------- icons ---------------------------------- */

function IconFolder() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8A8378" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l1.8 2.2h9.2A1.5 1.5 0 0 1 21 9.7v8.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-11z" />
    </svg>
  )
}

function IconSync() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#2E7D5B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 11a8 8 0 1 0-2.3 6.3" />
      <path d="M20 5v6h-6" />
    </svg>
  )
}
