/**
 * 核对完成后的入库。
 *
 * 和 ingest 的区别：ingest 是「认完立刻进库」，这条路要等孩子在核对页
 * 逐题点头之后才写。所以识别和入库拆成两步，中间隔着孩子的判断。
 *
 * 没有图的题（说出来的、打出来的）也能进，images 留空。
 */
import { newQuestionId, stemWithOptions } from '../store/schema'
import {
  ensureStudentDirs,
  imagePath,
  questionPath,
  relativeImage,
  saveImageFile,
  writeQuestion
} from '../store/files'
import { compressImage, cropByBbox } from './image'
import { SUBJECTS, type ExtractedQuestion } from '../../shared/types'

export interface CommitItem {
  subject: string
  stem: string
  options?: string[]
  myAnswer?: string
  correctAnswer?: string
  questionType?: string
  knowledge?: string[]
  chapter?: string
  difficulty?: number
  branch?: string
  branchConfidence?: number
  bbox?: ExtractedQuestion['bbox']
  /** 题目来源图（data URL）。文字题没有 */
  sheetDataUrl?: string
  /** 题干配图（data URL），孩子自己粘进来的示意图 */
  figures?: string[]
  /** 孩子把这道交给家长了 */
  escalated?: boolean
  /** 来源说明，写进 frontmatter 的 source */
  sourceLabel?: string
}

export interface CommitOptions {
  dataDir: string
  student: string
  grade: string
}

export interface CommitResult {
  saved: number
  failed: number
  errors: string[]
}

/** data URL → Buffer。渲染层传过来的图都是 data:image/xxx;base64,... */
function dataUrlToBuffer(dataUrl: string): Buffer | null {
  const comma = dataUrl.indexOf(',')
  if (comma < 0 || !dataUrl.startsWith('data:')) return null
  return Buffer.from(dataUrl.slice(comma + 1), 'base64')
}

export async function commitItems(
  items: CommitItem[],
  opts: CommitOptions
): Promise<CommitResult> {
  await ensureStudentDirs(opts.dataDir, opts.student)

  const result: CommitResult = { saved: 0, failed: 0, errors: [] }
  const now = new Date()

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    // 渲染层传上来的科目是字符串，落到 frontmatter 前得先过一遍白名单
    const subject = (SUBJECTS as readonly string[]).includes(item.subject)
      ? (item.subject as (typeof SUBJECTS)[number])
      : '数学'
    const at = new Date(now.getTime() + i * 1000)
    const id = newQuestionId(at)

    try {
      let images: string[] = []

      // 有图就按 bbox 裁一张单题图存下来；文字题没有图，跳过
      if (item.sheetDataUrl) {
        const raw = dataUrlToBuffer(item.sheetDataUrl)
        if (raw) {
          const { jpeg, width, height } = compressImage(raw)
          const cropped = cropByBbox(jpeg, width, height, item.bbox)
          const imgAbs = imagePath(opts.dataDir, opts.student, subject, id, '.jpg', at)
          await saveImageFile(imgAbs, cropped)
          images = [relativeImage(opts.dataDir, opts.student, imgAbs)]
        }
      }

      // 题干配图：一张一张存下来，md 里只留相对路径
      const figurePaths: string[] = []
      if (item.figures?.length) {
        for (let k = 0; k < item.figures.length; k += 1) {
          const buf = dataUrlToBuffer(item.figures[k])
          if (!buf) continue
          try {
            const { jpeg } = compressImage(buf)
            const p = imagePath(opts.dataDir, opts.student, subject, `${id}-fig-${k + 1}`, '.jpg', at)
            await saveImageFile(p, jpeg)
            figurePaths.push(relativeImage(opts.dataDir, opts.student, p))
          } catch {
            // 某张图存不下就跳过，别让整道题入库失败
          }
        }
      }

      const source = item.escalated
        ? `${item.sourceLabel ?? '孩子录入'}（待家长确认）`
        : (item.sourceLabel ?? '孩子录入')

      const fmPath = questionPath(opts.dataDir, opts.student, subject, id, at)

      await writeQuestion(fmPath, {
        frontmatter: {
          schema_version: 1,
          id,
          student: opts.student,
          grade: opts.grade,
          source,
          subject,
          branch: item.branch || '',
          branch_confidence: item.branchConfidence ?? 1,
          chapter: item.chapter || '待确认',
          knowledge: item.knowledge ?? [],
          question_type: item.questionType || '未知题型',
          difficulty: item.difficulty ?? 3,
          status: '待复核' as const,
          situation: '',
          blocking_step: '',
          root_cause: '',
          thinking_trap: '',
          breakthrough: '',
          deep_reviewed: false,
          by_parent: false,
          next_review: '',
          review_count: 0,
          variant_of: '',
          ai_generated: false,
          images,
          figures: figurePaths,
          source_page: i + 1,
          printed_at: '',
          print_count: 0,
          created_at: at.toISOString(),
          updated_at: at.toISOString()
        },
        body: {
          stem: stemWithOptions(item.stem, item.options ?? []),
          myAnswer: item.myAnswer ?? '',
          correctAnswer: item.correctAnswer ?? '',
          steps: '',
          insight: '',
          pathCompare: '',
          extend: '',
          reviewLog: ''
        }
      })

      result.saved += 1
    } catch (err) {
      result.failed += 1
      result.errors.push(`第 ${i + 1} 题：${(err as Error).message}`)
    }
  }

  return result
}
