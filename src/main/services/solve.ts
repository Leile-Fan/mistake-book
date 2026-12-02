/**
 * 拍照解题（本地模型版）
 *
 * 不依赖阿里云 EduTutor —— 直接把手里的视觉模型当讲题老师用：
 * 题图或题干 → 考点 / 思路 / 分步 / 答案。
 *
 * 好处是账号现成（DeepSeek 或百炼哪个配了就用哪个），
 * 代价是讲解质量取决于模型本身，没有专门的解题模型那么稳。
 */
import { chatText, imageToDataUrl, type ContentPart } from './llm'
import type { Provider } from '../../shared/types'

export interface SolveOptions {
  provider: Provider
  apiKey: string
  /** 有图时用视觉模型 */
  visionModel: string
  /** 没图时用文本模型 */
  textModel: string
  /** 题图（data URL） */
  imageDataUrl?: string
  /** 题干文字 */
  text?: string
  /** 几年级，越具体讲得越贴合 */
  grade?: string
  subject?: string
}

const PROMPT = `你是一位耐心的一线老师，正在给学生答疑。用中文。

{{GRADE}}
{{SUBJECT}}

【先判断学生在问什么】

情况 A —— 给的是**一道具体的题**（有题号、条件、要求）：
1. 【考点】一两句话说清这题到底在考什么，不要堆术语。
2. 【怎么想】讲思路：从哪里入手、为什么这么想、容易掉进什么坑。这一段最重要，别省。
3. 【一步步做】分步骤写，每一步先说"做什么"，再说"为什么这样做"。计算过程写全。
4. 【答案】给出最终结果，说清是哪个问题对应哪个答案。

情况 B —— 给的是**一个概念 / 方法 / 总结类的问题**（例如"总结一下求最值的题型"）：
不要硬套上面四段，改成：
1. 【先说结论】一两句话把这个问题回答清楚。
2. 按条讲清楚，每条给一个小标题。
3. 每条尽量配一个简短的具体例子，别只讲抽象方法。
4. 最后【怎么记】给一两句能直接背下来的话。

【通用要求】
- 数学公式一律用 LaTeX：行内用 $...$，独立公式用 $$...$$。禁止写 a^2 这种纯文本上标。
- 语气像一个真人老师在旁边讲，不要"作为AI""希望这对你有帮助"这类话。
- 如果图里的字看不清、题目条件不全，直接说缺什么、哪里看不清，不要自己编条件。
- 学生要的数量（如"10 种类型"）必须给够，不要偷懒少写。

输出用 markdown，小标题就用上面提示的【】格式。`

/** 单次讲题最多等这么久 —— 长输出慢，但也不能无限等 */
const TIMEOUT_MS = 180_000

export async function solveQuestion(
  opts: SolveOptions
): Promise<{ text: string; model: string }> {
  if (!opts.imageDataUrl && !opts.text?.trim()) {
    throw new Error('没给题目内容')
  }

  const prompt = PROMPT.replace(
    '{{GRADE}}',
    opts.grade ? `学生年级：${opts.grade}。` : ''
  ).replace('{{SUBJECT}}', opts.subject ? `科目：${opts.subject}。` : '')

  // 没有超时的话，模型卡住时界面会一直停在「正在想…」，孩子只能干等
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)

  try {
    if (opts.imageDataUrl) {
      const base64 = opts.imageDataUrl.slice(opts.imageDataUrl.indexOf(',') + 1)
      const mime = opts.imageDataUrl.slice(5, opts.imageDataUrl.indexOf(';')) || 'image/jpeg'
      const content: ContentPart[] = [
        { type: 'text', text: prompt },
        {
          type: 'image_url',
          image_url: {
            url: imageToDataUrl(Buffer.from(base64, 'base64'), mime)
          }
        }
      ]
      if (opts.text?.trim()) {
        content.unshift({
          type: 'text',
          text: `题目文字（如果和图片不一致，以图片为准）：${opts.text.trim()}`
        })
      }
      return await chatText({
        provider: opts.provider,
        apiKey: opts.apiKey,
        model: opts.visionModel,
        content,
        maxTokens: 8000,
        temperature: 0.3,
        signal: ctrl.signal
      })
    }

    return await chatText({
      provider: opts.provider,
      apiKey: opts.apiKey,
      model: opts.textModel,
      content: `${prompt}\n\n学生的问题：\n${opts.text ?? ''}`,
      maxTokens: 8000,
      temperature: 0.3,
      signal: ctrl.signal
    })
  } catch (err) {
    if (/请求被取消|aborted/i.test((err as Error).message)) {
      throw new Error(
        '等了 3 分钟还没回，可能是模型太慢或网络卡住了。换个模型试试，或者把问题拆小一点'
      )
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
