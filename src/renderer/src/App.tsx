import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AppSettings, KnowledgeCard, QuestionRecord } from '../../shared/types'
import { RecognizeReviewPage } from './pages/RecognizeReviewPage'
import { RecognizeProgressPage } from './pages/RecognizeProgressPage'
import { CommitDonePage } from './pages/CommitDonePage'
import { TutorPage } from './pages/TutorPage'
import { InboxPage } from './pages/InboxPage'
import { FLAG_REASONS, type ReviewItem, type ReviewSheet } from '../../shared/recognize/state'
import type { ExtractedQuestion } from '../../shared/types'
import { ParentWorkspace, type ParentTab } from './parent/ParentWorkspace'
import { ChildHomePage } from './pages/ChildHomePage'
import { PhotoCheckPage } from './pages/PhotoCheckPage'
import { CameraCapturePage } from './pages/CameraCapturePage'
import { ReflectPage } from './pages/ReflectPage'
import { TodayReviewPage } from './pages/TodayReviewPage'
import { MyLibraryPage } from './pages/MyLibraryPage'
import { WorkbookPage, type PrintVersion } from './pages/WorkbookPage'
import { daysBetween, todayStr } from '../../shared/review/schedule'
import { pdfToImages } from './lib/pdfToImages'
import { enhanceDocument } from './lib/enhanceDoc'
import { CameraTestPopover } from './components/CameraTestPopover'
import { TextQuestionDialog } from './components/TextQuestionDialog'
import type { BatchPhoto, TextDraft } from './pages/PhotoCheckPage'
import type { TextDraftInput } from './components/TextQuestionDialog'
import { PrintPreview } from './print/PrintPreview'
import './theme.css'
import './theme-dark.css'
import './app.css'

type Tab =
  | 'home'
  | 'camera'
  | 'photo'
  | 'tutor'
  | 'inbox'
  | 'recognizing'
  | 'review'
  // 核对提交完的结果页
  | 'done'
  | 'parent'
  | 'print'
  // 孩子端四屏
  | 'reflect'
  | 'today'
  | 'mine'
  | 'workbook'

/* ------------------------------ 识别结果 → 核对页数据 ------------------------------ */

/** 从批次 id 的命名前缀反推这张图是怎么来的 */
function sourceOf(photoId: string): string {
  if (photoId.startsWith('shot-')) return '拍的照片'
  if (photoId.startsWith('paste-')) return '粘贴的截图'
  if (photoId.startsWith('pdf-')) return '导入的 PDF'
  if (photoId.startsWith('img-')) return '导入的图片'
  return '导入的图片'
}

function toReviewItem(
  id: string,
  q: ExtractedQuestion,
  sheetDataUrl: string,
  sourceLabel: string
): ReviewItem {
  const options = q.options ?? []
  return {
    id,
    bbox: q.bbox,
    // 核对页要把选项一起显示出来，否则孩子看不出认没认全
    stem: options.length ? `${q.stem}\n${options.join('\n')}` : q.stem,
    subject: q.subject,
    questionType: q.question_type,
    confidence: q.confidence,
    status: 'pending',
    reasons: [],
    payload: {
      rawStem: q.stem,
      options,
      myAnswer: q.my_answer,
      correctAnswer: q.correct_answer,
      knowledge: q.knowledge,
      chapter: q.chapter,
      difficulty: q.difficulty,
      branch: q.branch,
      branchConfidence: q.branch_confidence,
      sheetDataUrl,
      sourceLabel
    }
  }
}

export default function App() {
  const [tab, setTab] = useState<Tab>('home')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [questions, setQuestions] = useState<QuestionRecord[]>([])
  const [printIds, setPrintIds] = useState<string[]>([])
  const [density, setDensity] = useState<'compact' | 'comfort'>('compact')
  /** 打哪几个版本：空白 / 详解 / 两样都要 */
  const [printVersion, setPrintVersion] = useState<PrintVersion>('空白 + 详解')
  /** 打印页是从哪进来的，决定返回按钮回哪儿 */
  const [printFrom, setPrintFrom] = useState<'library' | 'workbook'>('library')
  /** 「做错题集」从错题本带过来的题 */
  const [workbookPicked, setWorkbookPicked] = useState<string[]>([])
  /** 家长工作台停在哪个页签 —— 顶部调试导航要能直接跳过去 */
  const [parentTab, setParentTab] = useState<ParentTab>('review')
  /** 识别前是否增强图片（去阴影、压黄底、拉对比度） */
  const [enhance, setEnhance] = useState<boolean>(() => {
    return localStorage.getItem('enhanceDoc') !== '0'
  })
  useEffect(() => {
    localStorage.setItem('enhanceDoc', enhance ? '1' : '0')
  }, [enhance])

  /** 顶部「全部页面」面板开着没有 */
  const [pagesOpen, setPagesOpen] = useState(false)
  /**
   * 顶部那条调试导航 —— 给开发和排障用的，默认藏着。
   * 设置页里可以打开，开关记在本机。
   */
  const [showNav, setShowNav] = useState(() => localStorage.getItem('mistakeDevNav') === '1')
  useEffect(() => {
    const sync = (): void => setShowNav(localStorage.getItem('mistakeDevNav') === '1')
    window.addEventListener('mistake:devnav', sync)
    return () => window.removeEventListener('mistake:devnav', sync)
  }, [])
  /** 首页点「说出来 / 打出来」时开的对话框 */
  const [textDialog, setTextDialog] = useState<'voice' | 'type' | null>(null)
  /** 知识卡片（家长端用） */
  const [cards, setCards] = useState<KnowledgeCard[]>([])
  /** 打印卡页时带过去的那几张 */
  const [printCards, setPrintCards] = useState<KnowledgeCard[]>([])
  /** 这一批拍的照片，起手是空的 —— 拍一张或导一个才会有 */
  const [photos, setPhotos] = useState<BatchPhoto[]>([])
  /** 拍完检查里当前看的是哪一张 */
  const [photoIndex, setPhotoIndex] = useState(0)
  /** 摄像头测试浮层 */
  const [cameraTestOpen, setCameraTestOpen] = useState(false)
  /** 这一批里用嘴说 / 手打进来的题 */
  const [textDrafts, setTextDrafts] = useState<TextDraft[]>([])
  /** 导入 PDF 转图中，按钮要挡住重复点 */
  const [importing, setImporting] = useState(false)
  /** AI 认出来的卷子，等孩子核对 */
  const [sheets, setSheets] = useState<ReviewSheet[]>([])
  /** 识别中；null 表示没在认 */
  const [recognizing, setRecognizing] = useState<{
    step: string
    done: number
    total: number
  } | null>(null)
  /** 这一批是从收件箱打开的，核对完要把那一批删掉 */
  const [fromInbox, setFromInbox] = useState<string | null>(null)
  /** 刚提交完的结果，给「收了 X 道」那一页看 */
  const [commitResult, setCommitResult] = useState<{
    total: number
    saved: number
    escalated: number
    failed: number
    discarded: boolean
  } | null>(null)
  /** 收件箱里有几批，首页入口上显示 */
  const [inboxCount, setInboxCount] = useState(0)
  /** 当前在用哪个孩子，记住上次选的 */
  const [activeStudent, setActiveStudent] = useState<number>(() => {
    const saved = Number(localStorage.getItem('activeStudent'))
    return Number.isInteger(saved) && saved >= 0 ? saved : 0
  })

  useEffect(() => {
    localStorage.setItem('activeStudent', String(activeStudent))
  }, [activeStudent])

  // 存的下标可能指向已经被删掉的孩子，回落到第一个
  useEffect(() => {
    const n = settings?.students.length ?? 0
    if (n > 0 && activeStudent >= n) setActiveStudent(0)
  }, [settings, activeStudent])

  /**
   * 换孩子。
   * 手上这批照片 / 文字题 / 识别结果都属于上一个孩子，不清掉会错记到他头上。
   */
  const switchStudent = useCallback((index: number) => {
    setActiveStudent(index)
    setPhotos([])
    setTextDrafts([])
    setSheets([])
    setFromInbox(null)
  }, [])

  // 批次空了就不该停在检查页
  useEffect(() => {
    if (tab === 'photo' && !photos.length) setTab('home')
  }, [tab, photos.length])

  /** paste 监听是空依赖的，靠 ref 拿最新的照片数 */
  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])

  /** ⌘V 粘贴截图 → 直接进拍完检查 */
  useEffect(() => {
    function onPaste(e: ClipboardEvent): void {
      // 在输入框里粘贴是「往题里插图」，交给那个组件自己处理，别跳页
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return

      const items = e.clipboardData?.items
      if (!items) return
      for (const item of Array.from(items)) {
        if (!item.type.startsWith('image/')) continue
        const file = item.getAsFile()
        if (!file) continue
        e.preventDefault()
        const reader = new FileReader()
        reader.onload = () => {
          const url = String(reader.result)
          const shot = { id: `paste-${Date.now()}`, url }
          const index = photosRef.current.length
          setPhotos((prev) => [...prev, shot])
          setPhotoIndex(index)
          setTab('photo')
        }
        reader.readAsDataURL(file)
        return
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  /** 弹选择框 → PDF 转成图、图片直接当 data URL。返回这一批新加进来的项 */
  const convertPicked = useCallback(async (): Promise<BatchPhoto[]> => {
    const paths = await window.api.files.pick()
    if (!paths.length) return []

    const added: BatchPhoto[] = []
    const skipped: string[] = []
    const stamp = Date.now()

    for (const p of paths) {
      const name = p.split('/').pop() ?? p
      const ext = (p.split('.').pop() ?? '').toLowerCase()

      if (ext === 'pdf') {
        const b64 = await window.api.files.readBase64(p)
        const { pages, truncated } = await pdfToImages(b64)
        if (!pages.length) {
          skipped.push(`${name}：没有渲染出页面`)
          continue
        }
        pages.forEach((url, i) => added.push({ id: `pdf-${stamp}-${i}`, url }))
        if (truncated) skipped.push(`${name}：页数较多，只导入了前 ${pages.length} 页`)
        continue
      }

      if (ext === 'heic' || ext === 'tif' || ext === 'tiff' || ext === 'bmp') {
        skipped.push(`${name}：${ext.toUpperCase()} 浏览器显示不了，先转成 JPG`)
        continue
      }

      const b64 = await window.api.files.readBase64(p)
      const mime =
        ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'
      added.push({ id: `img-${stamp}-${added.length}`, url: `data:${mime};base64,${b64}` })
    }

    if (skipped.length) {
      window.alert(`有文件没导入：\n${skipped.slice(0, 5).join('\n')}`)
    }
    return added
  }, [])

  /** 把新加的接进这一批，并选中第一张新照片 */
  const appendPhotos = useCallback((added: BatchPhoto[]) => {
    if (!added.length) return
    const start = photosRef.current.length
    setPhotos((prev) => [...prev, ...added])
    setPhotoIndex(start)
  }, [])

  /** 删掉一张。删光了就回首页，删的是当前这张就顺位选一张 */
  const deletePhoto = useCallback(
    (id: string) => {
      const idx = photos.findIndex((p) => p.id === id)
      if (idx < 0) return

      const next = photos.filter((p) => p.id !== id)
      setPhotos(next)

      if (!next.length) {
        setPhotoIndex(0)
        setTab('home')
        return
      }

      if (photos[photoIndex]?.id === id) {
        setPhotoIndex(Math.min(idx, next.length - 1))
      } else if (idx < photoIndex) {
        setPhotoIndex(photoIndex - 1)
      }
    },
    [photos, photoIndex]
  )

  const addText = useCallback((draft: TextDraftInput) => {
    setTextDrafts((prev) => [...prev, { ...draft, id: `text-${Date.now()}-${prev.length}` }])
  }, [])

  const removeDraft = useCallback((id: string) => {
    setTextDrafts((prev) => prev.filter((d) => d.id !== id))
  }, [])

  /** 首页 / 拍完检查两处共用：选完文件、转完图，由调用方决定跳不跳页 */
  const runImport = useCallback(async (): Promise<boolean> => {
    setImporting(true)
    try {
      const added = await convertPicked()
      if (!added.length) return false
      appendPhotos(added)
      return true
    } catch (err) {
      window.alert(`导入失败：${(err as Error).message}`)
      return false
    } finally {
      setImporting(false)
    }
  }, [convertPicked, appendPhotos])

  const reloadSettings = useCallback(async () => {
    setSettings(await window.api.settings.get())
  }, [])

  /**
   * 手写字体由设置页控制，做成 CSS 变量全局生效 ——
   * 所有「答案 / 解析 / 思路 / 考点」都读这三个变量，改一处全变。
   */
  useEffect(() => {
    const h = settings?.handwriting
    if (!h) return
    const root = document.documentElement
    root.style.setProperty(
      '--hand-font',
      `"HandFallback", "${h.fontFamily}", "小张笔记体（原创店铺：做笔记的小张）", "PingFang SC", sans-serif`
    )
    root.style.setProperty('--hand-size', `${h.fontSize}px`)
    root.style.setProperty('--hand-weight', String(h.fontWeight))
  }, [settings])

  /**
   * 题库按「当前选中的孩子」加载。
   * 不传名字的话主进程会退回第一个孩子 —— 切到天天还显示开心的题。
   */
  const currentStudentName = settings?.students[activeStudent]?.name
  const studentName = currentStudentName ?? '哥哥'
  const studentGrade = settings?.students[activeStudent]?.grade ?? '初一上'

  const reloadQuestions = useCallback(async () => {
    setQuestions(await window.api.questions.list(currentStudentName))
  }, [currentStudentName])

  const reloadCards = useCallback(async () => {
    setCards(await window.api.cards.list(currentStudentName))
  }, [currentStudentName])

  const refreshInbox = useCallback(async () => {
    try {
      const list = await window.api.sheetInbox.list(currentStudentName)
      setInboxCount(list.length)
    } catch {
      setInboxCount(0)
    }
  }, [])

  /**
   * 打开收件箱里的一批。
   * 后台已经认好了就直接进核对页（不再重认一遍）；
   * 没认好就走拍完检查，现场认。
   */
  const openInboxSheet = useCallback(
    async (sheetId: string) => {
    const [urls, result, all] = await Promise.all([
      window.api.sheetInbox.photos(sheetId),
      window.api.sheetInbox.result(sheetId).catch(() => null),
      window.api.sheetInbox.list().catch(() => [])
    ])

    // 这批是别的孩子拍的？先把人切过去，不然会记到他头上
    const owner = all.find((x) => x.id === sheetId)?.student
    if (owner && owner !== studentName) {
      const idx = settings?.students.findIndex((x) => x.name === owner) ?? -1
      if (idx >= 0) setActiveStudent(idx)
    }
    if (!urls.length) {
      window.alert('这批图读不出来了，可能已经被删掉')
      return
    }

    const photosOfSheet: BatchPhoto[] = urls.map((url, i) => ({
      id: `${sheetId}-${i}`,
      url
    }))
    setPhotos(photosOfSheet)
    setPhotoIndex(0)
    setFromInbox(sheetId)

    // 后台认好的结果直接拿去核对
    if (result?.length) {
      const built: ReviewSheet[] = []
      for (const r of result) {
        const url = urls[r.photoIndex]
        const items = r.items as ExtractedQuestion[]
        if (!url || !items?.length) continue
        built.push({
          id: `${sheetId}-${r.photoIndex}`,
          imageUrl: url,
          source: 'photo',
          columns: 1,
          label: `第 ${r.photoIndex + 1} 张卷子`,
          items: items.map((q, i) =>
            toReviewItem(`${sheetId}-${r.photoIndex}-${i}`, q, url, '收件箱')
          )
        })
      }
      if (built.length) {
        setSheets(built)
        setTab('review')
        return
      }
    }

    setTab('photo')
  }, [settings, studentName])

  /** 主进程推上来的识别进度 */
  useEffect(() => {
    return window.api.recognize.onProgress((p) => {
      setRecognizing({ step: p.step, done: p.done, total: p.total })
    })
  }, [])


  /**
   * 交给 AI 认。认完不写盘 —— 孩子在核对页点头之后才入库。
   * 照片走识别，说 / 打进来的题直接拼成一份没有图的卷子，一起核对。
   */
  const startRecognize = useCallback(async () => {
    const photosNow = photos
    const draftsNow = textDrafts
    const student = settings?.students[activeStudent]?.name ?? '哥哥'
    if (!photosNow.length && !draftsNow.length) return

    const built: ReviewSheet[] = []
    const errors: string[] = []

    if (photosNow.length) {
      setTab('recognizing')
      setRecognizing({
        step:
          photosNow.length > 1
            ? `AI 同时在看这 ${photosNow.length} 张，每张通常 10-30 秒`
            : 'AI 正在看这张卷子，通常 10-30 秒',
        done: 0,
        total: photosNow.length
      })

      // 趁 AI 认图的几十秒，先把这批照片落一份进收件箱。
      // 以前这批只在内存里，识别到一半关窗口就全没了；落盘之后回来还能从收件箱找着。
      // 这不是存档 —— 核对提交时会整批删掉（见 commitReview），只是保险。
      // 已经是从收件箱打开的那一批就不重复存了。
      const ownedByInbox =
        !!fromInbox && photosNow.every((p) => p.id.startsWith(fromInbox))
      if (!ownedByInbox) {
        try {
          const saved = await window.api.sheetInbox.save(
            photosNow.map((p) => p.url),
            student,
            // 这批转眼就在前台认了，别让后台队列再认一遍 —— 双份账单
            { background: false }
          )
          if (saved) {
            setFromInbox(saved.id)
            await refreshInbox()
          }
        } catch {
          // 存不进去也不挡着识别，丢的只是这层保险
        }
      }

      try {
        // 先把卷子收拾干净再发给模型：去阴影、压黄底、拉对比度
        const prepared = enhance
          ? await Promise.all(
              photosNow.map(async (p) => ({ ...p, url: await enhanceDocument(p.url) }))
            )
          : photosNow

        const { results } = await window.api.recognize.batch({
          sheets: prepared.map((p) => ({
            id: p.id,
            dataUrl: p.url,
            columns: p.columns ?? 1,
            frames: p.frames
          })),
          student
        })

        for (const r of results.filter(Boolean)) {
          const photo = photosNow.find((p) => p.id === r.sheetId)
          if (!photo) continue
          if (r.error) {
            errors.push(`${r.sheetId}：${r.error}`)
            continue
          }
          if (!r.items.length) {
            errors.push(`${r.sheetId}：这张里没认出题目`)
            continue
          }
          const label = sourceOf(r.sheetId)
          built.push({
            id: r.sheetId,
            imageUrl: photo.url,
            source: 'photo',
            columns: photo.columns ?? 1,
            items: r.items.map((q, i) =>
              toReviewItem(`${r.sheetId}-${i}`, q, photo.url, label)
            )
          })
        }
      } catch (err) {
        errors.push(`识别失败：${(err as Error).message}`)
      }
    }

    if (draftsNow.length) {
      built.push({
        id: 'text-batch',
        source: draftsNow.every((d) => d.method === 'type') ? 'type' : 'voice',
        label: '说和打的题',
        items: draftsNow.map((d, i) => ({
          id: `text-${i}`,
          stem: d.stem + (d.answer ? `\n（我写的：${d.answer}）` : ''),
          subject: d.subject,
          questionType: d.method === 'voice' ? '口述' : '打字',
          confidence: 1,
          status: 'pending' as const,
          reasons: [],
          payload: {
            rawStem: d.stem,
            myAnswer: d.answer,
            sourceLabel: d.method === 'voice' ? '说出来的题' : '打出来的题'
          }
        }))
      })
    }

    setRecognizing(null)

    if (!built.length) {
      window.alert(
        errors.length ? `没认出题来：\n${errors.slice(0, 4).join('\n')}` : '这批里没有能认的题'
      )
      setTab('photo')
      return
    }

    if (errors.length) {
      window.alert(`有 ${errors.length} 张没认出来：\n${errors.slice(0, 4).join('\n')}`)
    }

    setSheets(built)
    setTab('review')
  }, [photos, textDrafts, settings, activeStudent, enhance, fromInbox, refreshInbox])

  /**
   * 首页「说出来 / 打出来」交上来的题。
   * 文字题没有照片可检查，也不用 AI 认 —— 直接进核对页让它自己扫一眼。
   */
  const openTextReview = useCallback((d: TextDraftInput) => {
    const item: ReviewItem = {
      id: 'text-0',
      stem: d.stem + (d.answer ? `\n（我写的：${d.answer}）` : ''),
      subject: d.subject,
      questionType: d.method === 'voice' ? '口述' : '打字',
      confidence: 1,
      status: 'pending',
      reasons: [],
      payload: {
        rawStem: d.stem,
        myAnswer: d.answer,
        sourceLabel: d.method === 'voice' ? '说出来的题' : '打出来的题'
      }
    }
    setSheets([
      {
        id: 'text-batch',
        source: d.method,
        label: d.method === 'voice' ? '说出来的题' : '打出来的题',
        items: [item]
      }
    ])
    setTab('review')
  }, [])

  /** 核对完了，把点头的写进题库 */
  const commitReview = useCallback(
    async (accepted: ReviewItem[], escalated: ReviewItem[]) => {
      const toCommit = (item: ReviewItem, isEscalated: boolean) => {
        const p = item.payload ?? {}
        return {
          subject: item.subject,
          stem: p.rawStem ?? item.stem,
          options: p.options,
          myAnswer: p.myAnswer,
          correctAnswer: p.correctAnswer,
          questionType: item.questionType,
          knowledge: p.knowledge,
          chapter: p.chapter,
          difficulty: p.difficulty,
          branch: p.branch,
          branchConfidence: p.branchConfidence,
          bbox: item.bbox,
          sheetDataUrl: p.sheetDataUrl,
          figures: p.figures,
          escalated: isEscalated,
          sourceLabel: p.sourceLabel
        }
      }

      // 全取消 = 这批都不要，一道也没留 —— 不用调存盘，直接清场
      const willSave = accepted.length + escalated.length > 0
      const result = willSave
        ? await window.api.questions.commit({
            student: settings?.students[activeStudent]?.name ?? '哥哥',
            grade: settings?.students[activeStudent]?.grade ?? '初一上',
            items: [
              ...accepted.map((i) => toCommit(i, false)),
              ...escalated.map((i) => toCommit(i, true))
            ]
          })
        : { saved: 0, failed: 0, errors: [] as string[] }

      if (result.failed) {
        window.alert(
          `存了 ${result.saved} 道，${result.failed} 道没存上：\n${result.errors.slice(0, 3).join('\n')}`
        )
      }

      // 这批已经处理完，清干净
      setPhotos([])
      setTextDrafts([])
      setSheets([])

      // 从收件箱来的，核对完就把那一批连同图片删掉
      if (fromInbox) {
        await window.api.sheetInbox.remove(fromInbox).catch(() => {})
        setFromInbox(null)
        await refreshInbox()
      }

      await reloadQuestions()

      // 别一声不响蹦回首页 —— 先把结果摆出来，让他知道这次存了几道
      setCommitResult({
        total: accepted.length + escalated.length,
        saved: result.saved,
        escalated: escalated.length,
        failed: result.failed,
        // 一道都不留，是他自己按「都不要」的，不是出错
        discarded: !willSave
      })
      setTab('done')
    },
    [settings, activeStudent, reloadQuestions, fromInbox, refreshInbox]
  )

  /**
   * 整张卷子重新认一遍 —— 框调完了 AI 还是认歪时用。
   * 走的是和第一次识别完全相同的管线（含栏数和增强设置）。
   */
  const recognizeSheetAgain = useCallback(
    async (sheetId: string): Promise<ReviewItem[] | null> => {
      const sheet = sheets.find((sh) => sh.id === sheetId)
      if (!sheet?.imageUrl) return null

      try {
        const prepared = enhance ? await enhanceDocument(sheet.imageUrl) : sheet.imageUrl
        const { results } = await window.api.recognize.batch({
          sheets: [{ id: sheet.id, dataUrl: prepared, columns: sheet.columns ?? 1 }],
          student: studentName
        })
        const r = results.filter(Boolean)[0]
        if (!r || r.error || !r.items?.length) return null

        return r.items.map((q, i) =>
          toReviewItem(`${sheet.id}-${Date.now()}-${i}`, q, sheet.imageUrl!, '重新识别')
        )
      } catch {
        return null
      }
    },
    [sheets, enhance, studentName]
  )

  /** 孩子说某道认错了，带着他的反馈重认一道 */
  const retryReviewItem = useCallback(
    async (sheetId: string, itemId: string, reasons: string[]) => {
      const sheet = sheets.find((s) => s.id === sheetId)
      const item = sheet?.items.find((i) => i.id === itemId)
      if (!sheet?.imageUrl || !item) return null

      const q = await window.api.recognize.retry({
        dataUrl: sheet.imageUrl,
        reasons: reasons.map(
          (r) => FLAG_REASONS.find((f) => f.key === r)?.label ?? r
        ),
        previousStem: item.payload?.rawStem ?? item.stem,
        subjectHint: item.subject
      })
      if (!q) return null

      const options = q.options ?? []
      return {
        stem: options.length ? `${q.stem}\n${options.join('\n')}` : q.stem,
        subject: q.subject,
        questionType: q.question_type,
        bbox: q.bbox,
        confidence: q.confidence,
        payload: {
          ...item.payload,
          rawStem: q.stem,
          options,
          myAnswer: q.my_answer,
          correctAnswer: q.correct_answer,
          knowledge: q.knowledge,
          chapter: q.chapter,
          difficulty: q.difficulty
        }
      }
    },
    [sheets]
  )

  useEffect(() => {
    void reloadSettings()
    void refreshInbox()
  }, [reloadSettings, refreshInbox])

  // 换孩子 / 设置刚读出来 → 重新拉这个孩子的题库和卡片
  useEffect(() => {
    void reloadQuestions()
    void reloadCards()
  }, [reloadQuestions, reloadCards])

  useEffect(() => {
    document.body.className = `density-${density}`
  }, [density])

  function startPrint(
    ids: string[],
    version: PrintVersion = '空白 + 详解',
    from: 'library' | 'workbook' = 'library'
  ) {
    setPrintCards([])
    setPrintIds(ids)
    setPrintVersion(version)
    setPrintFrom(from)
    setTab('print')
  }

  /** 打印知识卡页 —— 走另一套 A4 模板 */
  function startPrintCards(list: KnowledgeCard[]) {
    if (!list.length) return
    setPrintCards(list)
    setPrintIds([])
    setTab('print')
  }

  /** 还没复盘过的新题 */
  const pendingQuestions = useMemo(
    () => questions.filter((q) => q.frontmatter.status === '待复核'),
    [questions]
  )

  /** 今天到期要复习的（掌握的不再复习） */
  const dueQuestions = useMemo(() => {
    const today = todayStr()
    return questions.filter((q) => {
      const fm = q.frontmatter
      if (fm.status === '已掌握') return false
      return !!fm.next_review && fm.next_review <= today
    })
  }, [questions])

  /** 孩子首页要的数字，全部从题库现算 */
  const homeStats = useMemo(() => {
    const fresh = pendingQuestions
    const mastered = questions.filter((q) => q.frontmatter.status === '已掌握')

    const bySubject = new Map<string, number>()
    for (const q of fresh) {
      const s = q.frontmatter.subject
      bySubject.set(s, (bySubject.get(s) ?? 0) + 1)
    }

    /** 按科目数一遍：这一组题里每科几道、其中几道已经掌握 */
    const bySubjectOf = (list: QuestionRecord[]): { name: string; total: number; done: number }[] => {
      const m = new Map<string, { total: number; done: number }>()
      for (const q of list) {
        const name = q.frontmatter.subject
        const cur = m.get(name) ?? { total: 0, done: 0 }
        cur.total += 1
        if (q.frontmatter.status === '已掌握') cur.done += 1
        m.set(name, cur)
      }
      return [...m.entries()]
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.total - a.total)
    }

    /*
     * 接下来一周每天有几道。
     * 孩子自己排的复习计划就在这儿看得见 —— 不然「明天 / 一周后」
     * 点完就忘了自己排过什么。
     */
    const today = todayStr()
    const dayCount = new Map<string, number>()
    for (const q of questions) {
      const fm = q.frontmatter
      if (fm.status === '已掌握') continue
      if (!fm.next_review || fm.next_review <= today) continue
      if (daysBetween(today, fm.next_review) > 7) continue
      dayCount.set(fm.next_review, (dayCount.get(fm.next_review) ?? 0) + 1)
    }

    return {
      newCount: fresh.length,
      dueToday: dueQuestions.length,
      mastered: mastered.length,
      total: questions.length,
      capturedSheets: 0,
      subjects: [...bySubject.entries()]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      upcoming: [...dayCount.entries()].sort((a, b) => a[0].localeCompare(b[0])) as [
        string,
        number
      ][],
      /* 三张卡各自的科目拆分 */
      bySubject: {
        due: bySubjectOf(dueQuestions),
        pending: bySubjectOf(pendingQuestions),
        all: bySubjectOf(questions)
      }
    }
  }, [questions, pendingQuestions, dueQuestions])

  const tabs: { key: Tab; label: string }[] = [
    { key: 'home', label: '首页' },
    { key: 'parent', label: '家长工作台' }
  ]

  /* 调试导航的页面清单。note 标出这页需要什么数据才看得到东西 */
  const PAGE_GROUPS: {
    title: string
    items: { id: string; label: string; note?: string; current: boolean; go: () => void }[]
  }[] = [
    {
      title: '孩子端',
      items: [
        { id: 'home', label: '首页', current: tab === 'home', go: () => setTab('home') },
        { id: 'camera', label: '拍照', current: tab === 'camera', go: () => setTab('camera') },
        {
          id: 'photo',
          label: '拍完检查',
          note: '需先拍照/导入',
          current: tab === 'photo',
          go: () => setTab('photo')
        },
        { id: 'inbox', label: '收件箱', current: tab === 'inbox', go: () => setTab('inbox') },
        { id: 'reflect', label: '元认知复盘', current: tab === 'reflect', go: () => setTab('reflect') },
        { id: 'today', label: '今日复习', current: tab === 'today', go: () => setTab('today') },
        { id: 'mine', label: '我的错题本', current: tab === 'mine', go: () => setTab('mine') },
        {
          id: 'workbook',
          label: '做错题集',
          note: '需先挑题',
          current: tab === 'workbook',
          go: () => setTab('workbook')
        },
        { id: 'tutor', label: '讲题', current: tab === 'tutor', go: () => setTab('tutor') }
      ]
    },
    {
      title: '家长端',
      items: [
        {
          id: 'p-review',
          label: '今日复核',
          current: tab === 'parent' && parentTab === 'review',
          go: () => {
            setParentTab('review')
            setTab('parent')
          }
        },
        {
          id: 'p-library',
          label: '错题题库',
          current: tab === 'parent' && parentTab === 'library',
          go: () => {
            setParentTab('library')
            setTab('parent')
          }
        },
        {
          id: 'p-analytics',
          label: '错因分析',
          current: tab === 'parent' && parentTab === 'analytics',
          go: () => {
            setParentTab('analytics')
            setTab('parent')
          }
        },
        {
          id: 'p-plans',
          label: '改进计划',
          current: tab === 'parent' && parentTab === 'plans',
          go: () => {
            setParentTab('plans')
            setTab('parent')
          }
        },
        {
          id: 'p-print',
          label: '打印中心',
          current: tab === 'parent' && parentTab === 'print',
          go: () => {
            setParentTab('print')
            setTab('parent')
          }
        },
        {
          id: 'p-cards',
          label: '知识卡片',
          current: tab === 'parent' && parentTab === 'cards',
          go: () => {
            setParentTab('cards')
            setTab('parent')
          }
        },
        {
          id: 'p-settings',
          label: '设置',
          current: tab === 'parent' && parentTab === 'settings',
          go: () => {
            setParentTab('settings')
            setTab('parent')
          }
        }
      ]
    },
    {
      title: '流程页',
      items: [
        {
          id: 'review',
          label: '识别核对',
          note: '需先识别',
          current: tab === 'review',
          go: () => setTab('review')
        },
        {
          id: 'recognizing',
          label: '识别进度',
          current: tab === 'recognizing',
          go: () => setTab('recognizing')
        },
        {
          id: 'print',
          label: '打印预览',
          note: '需先选题',
          current: tab === 'print',
          go: () => setTab('print')
        }
      ]
    }
  ]

  return (
    <div className="app">
      {showNav && (
      <nav className="app-nav" data-noprint>
        <span className="app-nav__brand">我的错题本</span>
        {tabs.map((t) => (
          <button
            key={t.key}
            className={`app-nav__tab ${tab === t.key ? 'app-nav__tab--active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}

        {/* 调试用：所有屏都能直接跳，省得为了看一页走一遍完整流程 */}
        <div className="app-pages-wrap">
          <button
            type="button"
            className={`app-nav__tab app-pages-btn ${pagesOpen ? 'is-open' : ''}`}
            onClick={() => setPagesOpen((v) => !v)}
          >
            全部页面
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          {pagesOpen && (
            <div className="app-pages" onMouseLeave={() => setPagesOpen(false)}>
              {PAGE_GROUPS.map((group) => (
                <div className="app-pages__group" key={group.title}>
                  <div className="app-pages__title">{group.title}</div>
                  <div className="app-pages__grid">
                    {group.items.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={`app-pages__item ${
                          item.current ? 'is-current' : ''
                        }`}
                        onClick={() => {
                          item.go()
                          setPagesOpen(false)
                        }}
                      >
                        <span>{item.label}</span>
                        {item.note && <em>{item.note}</em>}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <span className="app-nav__spacer" />
        <span style={{ fontSize: 12, color: '#999' }}>
          {settings ? `${studentName} · ${questions.length} 题` : ''}
        </span>
      </nav>
      )}

      {tab === 'home' ? (
        <div className="app-full">
          <ChildHomePage
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            stats={homeStats}
            onSwitch={switchStudent}
            onParentMode={() => setTab('parent')}
            onCapture={() => setTab('camera')}
            onTestCamera={() => setCameraTestOpen(true)}
            onVoice={() => setTextDialog('voice')}
            onType={() => setTextDialog('type')}
            // PDF 先在渲染层转成图，图片直接当 data URL，统一进「拍完检查」
            onImport={() => {
              void (async () => {
                if (await runImport()) setTab('photo')
              })()
            }}
            onReview={() => setTab('today')}
            onReflect={() => setTab('reflect')}
            onMine={() => setTab('mine')}
            onWorkbook={() => {
              setWorkbookPicked([])
              setTab('workbook')
            }}
            onAsk={() => setTab('tutor')}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
          />
        </div>
      ) : tab === 'camera' ? (
        <CameraCapturePage
          onCaptured={(url) => {
            const next = [...photos, { id: `shot-${Date.now()}`, url }]
            setPhotos(next)
            setPhotoIndex(next.length - 1)
            setTab('photo')
          }}
          onCancel={() => setTab('home')}
        />
      ) : tab === 'inbox' ? (
        <div className="app-full">
          <InboxPage
            studentName={studentName}
            onOpen={(id) => void openInboxSheet(id)}
            onAdd={() => setTab('camera')}
            onExit={() => setTab('home')}
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            onSwitch={switchStudent}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
            onParentMode={() => setTab('parent')}
          />
        </div>
      ) : tab === 'tutor' ? (
        <div className="app-full">
          <TutorPage
            grade={studentGrade}
            onExit={() => setTab('home')}
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            onSwitch={switchStudent}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
            onParentMode={() => setTab('parent')}
          />
        </div>
      ) : tab === 'photo' && photos.length ? (
        <div className="app-full">
          <PhotoCheckPage
            photo={photos[photoIndex] ?? photos[0]}
            batch={photos}
            drafts={textDrafts}
            importing={importing}
            onSelect={(id) => setPhotoIndex(Math.max(photos.findIndex((p) => p.id === id), 0))}
            onDelete={deletePhoto}
            onReplacePhoto={(id, url) =>
              setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, url } : p)))
            }
            onFramesChange={(id, frames) =>
              setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, frames } : p)))
            }
            onColumnsChange={(id, columns) =>
              setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, columns } : p)))
            }
            enhance={enhance}
            onEnhanceChange={setEnhance}
            onRetake={() => setTab('camera')}
            onImport={() => void runImport()}
            onAddText={addText}
            onRemoveDraft={removeDraft}
            onContinue={() => void startRecognize()}
            onExit={() => setTab('home')}
            // 有文字题时不让放回收件箱 —— 收件箱只存图片，
            // 文字题留在这儿，等会儿核对时一起处理
            onShelve={
              // 已经在收件箱里的批次不用再放一次；有文字题时也不适合（收件箱只存图）
              fromInbox || textDrafts.length
                ? undefined
                : () => {
                    void (async () => {
                      const saved = await window.api.sheetInbox.save(
                        photos.map((p) => p.url),
                        studentName
                      )
                      if (!saved) {
                        window.alert('这批图存不进收件箱')
                        return
                      }
                      setPhotos([])
                      await refreshInbox()
                      setTab('inbox')
                    })()
                  }
            }
          />
        </div>
      ) : tab === 'reflect' ? (
        <div className="app-full">
          <ReflectPage
            questions={pendingQuestions}
            studentName={studentName}
            onSaved={reloadQuestions}
            onExit={() => setTab('home')}
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            onSwitch={switchStudent}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
            onParentMode={() => setTab('parent')}
          />
        </div>
      ) : tab === 'today' ? (
        <div className="app-full">
          <TodayReviewPage
            questions={dueQuestions}
            onSaved={reloadQuestions}
            onExit={() => setTab('home')}
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            onSwitch={switchStudent}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
            onParentMode={() => setTab('parent')}
          />
        </div>
      ) : tab === 'mine' ? (
        <div className="app-full">
          <MyLibraryPage
            questions={questions}
            studentName={studentName}
            onExit={() => setTab('home')}
            onMakeWorkbook={(ids) => {
              setWorkbookPicked(ids)
              setTab('workbook')
            }}
            onParentMode={() => setTab('parent')}
            onReload={reloadQuestions}
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            onSwitch={switchStudent}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
          />
        </div>
      ) : tab === 'workbook' ? (
        <div className="app-full">
          <WorkbookPage
            questions={questions}
            pickedIds={workbookPicked}
            onPrint={(ids, version) => startPrint(ids, version, 'workbook')}
            onBack={() => setTab('mine')}
            students={settings?.students ?? []}
            activeIndex={activeStudent}
            onSwitch={switchStudent}
            onInbox={() => setTab('inbox')}
            inboxCount={inboxCount}
            onParentMode={() => setTab('parent')}
          />
        </div>
      ) : tab === 'print' ? (
        <PrintPreview
          questions={questions.filter((q) => printIds.includes(q.frontmatter.id))}
          cards={printCards}
          density={density}
          version={printVersion}
          backLabel={printFrom === 'workbook' ? '回错题集' : '返回家长工作台'}
          onDensityChange={setDensity}
          onPrinted={reloadQuestions}
          onBack={() =>
            setTab(printFrom === 'workbook' ? 'workbook' : printFrom === 'library' ? 'parent' : 'parent')
          }
        />
      ) : tab === 'parent' ? (
        <div className="app-full">
          <ParentWorkspace
            tab={parentTab}
            onTabChange={setParentTab}
            questions={questions}
            cards={cards}
            settings={settings}
            student={{ name: studentName, grade: studentGrade }}
            activeStudent={activeStudent}
            onSwitchStudent={setActiveStudent}
            onReload={reloadQuestions}
            onReloadCards={reloadCards}
            onReloadSettings={reloadSettings}
            onExit={() => setTab('home')}
            onPrint={(ids, version) => startPrint(ids, version, 'library')}
            onPrintCards={(ids) => startPrintCards(cards.filter((c) => ids.includes(c.id)))}
            onImport={() => {
              void (async () => {
                if (await runImport()) setTab('photo')
              })()
            }}
          />
        </div>
      ) : tab === 'recognizing' ? (
        <div className="app-full">
          <RecognizeProgressPage
            step={recognizing?.step ?? '正在准备…'}
            done={recognizing?.done ?? 0}
            total={recognizing?.total ?? photos.length}
          />
        </div>
      ) : tab === 'review' ? (
        <div className="app-review">
          <RecognizeReviewPage
            sheets={sheets}
            onRetry={retryReviewItem}
            onCommit={commitReview}
            onRecognizeAgain={recognizeSheetAgain}
            onExit={() => setTab(photos.length ? 'photo' : 'home')}
          />
        </div>
      ) : tab === 'done' ? (
        commitResult ? (
          <div className="app-full">
            <CommitDonePage
              total={commitResult.total}
              saved={commitResult.saved}
              escalated={commitResult.escalated}
              failed={commitResult.failed}
              discarded={commitResult.discarded}
              onLibrary={() => setTab('mine')}
              onCapture={() => setTab('camera')}
              onHome={() => setTab('home')}
            />
          </div>
        ) : null
      ) : null}

      <CameraTestPopover open={cameraTestOpen} onClose={() => setCameraTestOpen(false)} />

      {textDialog && (
        <TextQuestionDialog
          method={textDialog}
          defaultSubject={settings?.defaultSubject}
          onClose={() => setTextDialog(null)}
          onSubmit={(d) => {
            setTextDialog(null)
            openTextReview(d)
          }}
        />
      )}
    </div>
  )
}
