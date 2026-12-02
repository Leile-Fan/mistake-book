/**
 * 第二步：解析生成。
 * 输入是「第一步已确认的题干」，不碰图片 —— OCR 错误不会污染解题。
 */
import { chatJson, type ContentPart } from './llm'
import {
  AnalysisSchema,
  HintSchema,
  type Analysis,
  type Hint,
  type Provider
} from '../../shared/types'

/** 年级档位决定讲解语言 */
const VOICE: Record<string, string> = {
  三年级:
    '用小学三年级孩子能听懂的话。多用打比方，一句话不超过 20 个字。不要用"设未知数""函数"这类词，直接说"先算...再算..."。',
  初一上:
    '用初一学生能读懂的话。不跳步，不用"显然""易得""同理可得"。每一步都要说清"这一步在干什么、为什么这么干"。',
  初一下:
    '用初一学生能读懂的话。不跳步，不用"显然""易得"。每一步都要说清"这一步在干什么、为什么这么干"。',
  初二: '用初二学生能读懂的话。不跳步，可以用本年级学过的术语。',
  初三: '用初三学生能读懂的话。不跳步，可以开始讲多解法对比。'
}

export interface ExplainOptions {
  provider: Provider
  apiKey: string
  /** 文本模型名，从设置页配置读 */
  model: string
  grade: string
  subject: string
  stem: string
  myAnswer?: string
  correctAnswer?: string
  /** 孩子的元认知自述，用来生成「错误路径」 */
  situation?: string
  rootCause?: string
  /**
   * 题干配图（data URL）。几何图、示意图这些 AI 抄不下来的东西，
   * 只给文字它就读不懂题 —— 有图必须一起发过去。
   */
  imageDataUrls?: string[]
  signal?: AbortSignal
}

/** 有图就发多模态内容，没图就是一段纯文本 */
function withImages(prompt: string, imageDataUrls?: string[]): string | ContentPart[] {
  if (!imageDataUrls?.length) return prompt
  const note =
    '\n\n【题目配了图】上面附了这张题的图形/示意图，解题必须依据图上的条件（标注的角度、边长、位置关系等），不要凭空假设图形。'
  return [
    { type: 'text', text: prompt + note },
    ...imageDataUrls.map(
      (url): ContentPart => ({
        type: 'image_url',
        image_url: { url, detail: 'high' }
      })
    )
  ]
}

export async function explainQuestion(opts: ExplainOptions): Promise<Analysis> {
  const voice = VOICE[opts.grade] ?? VOICE['初一上']

  const prompt = `你是一位经验丰富的${opts.subject}老师，正在给一个${opts.grade}的学生讲一道错题。输出 json。

【题目】
${opts.stem}

【学生写的答案】
${opts.myAnswer || '（没写或看不清）'}

【标准答案】
${opts.correctAnswer || '（题库里没有，请你算出来）'}

【学生自己说的情况】
${opts.situation || '（还没复盘）'}
${opts.rootCause ? `卡点：${opts.rootCause}` : ''}

【语言要求】
${voice}

【公式格式 —— 硬性要求，违反即作废】
所有数学式子都必须写成 LaTeX，用 $...$ 包起来：每一步的算式、字母表达式、代数式，全都算。
禁止写纯文本上标，禁止出现 a^2、x^3、ab^2 这种写法。

错误示范：-a^2b-3(3ab^2-a^2b)+2(2ab^2-a^2b+3)
正确示范：$-a^{2}b-3(3ab^{2}-a^{2}b)+2(2ab^{2}-a^{2}b+3)$

单独一个字母（如 x、a）可以不加 $，但只要带幂次、分数、根号、括号算式，一律要加。
中文和公式混排时，中文留在 $ 外面，不要把中文塞进 \\text{}。

【要产出的内容】
1. steps：分步解题，每步一条。每步有 text（这一步做什么）和 why（为什么这么做）。步骤要与题目难度匹配，简单题 2-4 步，难题可以有 6-8 步。
2. insight：这道题的突破口在哪、为什么会想到这么走。不要重复步骤，讲"怎么想到的"。
3. path_compare：
   - my_path：学生大概率是怎么走的（基于上面的"学生写的答案"和"学生自己说的情况"推断，2-4 步）
   - right_path：正确路径（2-4 步）
   - fork：两条路径在哪一步岔开，一句话说清
4. extend：1-3 条延伸。可以是二级结论、易错点、同类题的通用套路。
5. breakthrough：这道题真正的关键点，一句话，用来做"突破口选择题"的正确答案。
6. decoys：3 个干扰项。看起来像关键但不是，要足够有迷惑性。
7. card：把这道题里最值得记住的那**一个**知识点做成卡片，不是题目总结。
   - title：一句话结论，能直接背下来。不要出现「本题」「这道题」「如上」这类词。
     好例子：「角平分线 + 平行 → 等腰三角形」「售价每降 1 元、销量增 20 件时设降价 x 元」
     坏例子：「这道题的解法」「利润问题」
   - body：两三句话说清它是什么、什么时候用得上。
   - formula：有公式或典型句式就写这里，没有就给空字符串。
   - 如果这题纯粹是算错、看错、抄错，没有可迁移的知识点，
     就给 {"title": "", "body": "", "formula": ""}，不要硬凑。
8. answer：这道题的完整标准答案，写在最后。
   - 填空题：每个空都填出来，按顺序写「①… ②…」
   - 选择题：写「B. xxx」
   - 解答题：给最终结论和关键中间结果（过程放 steps 里）
   - 题库里已经有标准答案的，原样照抄一遍，不要改写

json 结构：
{
  "answer": "...",
  "steps": [{"text": "...", "why": "..."}],
  "insight": "...",
  "path_compare": {"my_path": ["..."], "right_path": ["..."], "fork": "..."},
  "extend": ["..."],
  "breakthrough": "...",
  "decoys": ["...", "...", "..."],
  "card": {"title": "...", "body": "...", "formula": "..."}
}`

  const { data } = await chatJson({
    provider: opts.provider,
    apiKey: opts.apiKey,
    model: opts.model,
    content: withImages(prompt, opts.imageDataUrls),
    maxTokens: 8000,
    temperature: 0.3,
    signal: opts.signal
  })

  return AnalysisSchema.parse(data)
}

/* ------------------------------------------------------------------
   引导解析：先讲思路和考点，答案攥在手里等孩子自己点开
   ------------------------------------------------------------------ */

export async function hintQuestion(opts: ExplainOptions): Promise<Hint> {
  const voice = VOICE[opts.grade] ?? VOICE['初一上']

  const prompt = `你是一位经验丰富的${opts.subject}老师。一个${opts.grade}的学生做错了下面这道题，现在他要把这道题想明白，然后自己重做一遍。

【题目】
${opts.stem}

【学生写的答案】
${opts.myAnswer || '（没写或看不清）'}

【标准答案（题库里可能没有）】
${opts.correctAnswer || '（题库里没有，请你算出来）'}

【这道题怎么用】
学生先看到思路，看不到答案。想清楚之后他再点一次「看答案」。
所以第一部分的思路里**绝对不能写出答案**。

【独立作答 —— 最重要】
answers 和 full_answer 必须是你自己根据题干解出来的标准答案。
**不能把「学生写的答案」抄过来** —— 学生错了你也跟着错，这道题就白做了。
如果题干里已经有部分文字（例如「同属于 ___ 星」），答案只写要填进空里的部分。

【要产出的内容】
1. approach：解题思路，2-4 步。每步说清「先看什么、用什么方法、往哪个方向想」。
   - 不要算出结果，不要填出空里的内容，不要把答案写出来；
   - 可以点关键条件、该联想的知识点、最容易走错的地方；
   - why 说明为什么这么想，一句话。
2. knowledge：这道题考的是哪 1-3 个知识点。
   - name：知识点名称，短，能当标签用；
   - note：它在这道题里怎么用、最常见的错法是什么。
3. answers：把题目里的每个空列出来。
   - no：小问编号（'1' '2' '3'，没有编号就用 '1'）；
   - value：这个空的正确答案。
4. verdicts：对照「学生写的答案」，逐个空判对错。
   - no 与 answers 对齐；
   - correct：true / false；
   - note：错了就一句话说清错在哪，对了留空字符串。
5. full_answer：完整、读得通的标准答案，格式跟学生答案一致，例如 "(1)行星 (2)公转 (3)西升东落"。
   answers 里的 value 只填进空里的部分（题干写着「同属于 ___ 星」时 value 可以是「行」），
   但 full_answer 要把题干已有的字补上，写成「行星」这种完整说法。
   题目没有分空的话，写成一句话答案。

【语言】
${voice}

【公式格式 —— 硬性要求】
所有数学式子都必须写成 LaTeX，用 $...$ 包起来。
禁止 a^2、x^3、ab^2 这种纯文本上标。
错误：-a^2b-3(3ab^2-a^2b)
正确：$-a^{2}b-3(3ab^{2}-a^{2}b)$
中文留在 $ 外面，不要塞进 \\text{}。

【不确定时】
题目或学生答案看不清、无法确定，就交白卷：answers 和 verdicts 都给空数组，
full_answer 给空字符串，不要编。

json 结构：
{
  "approach": [{"text": "...", "why": "..."}],
  "knowledge": [{"name": "...", "note": "..."}],
  "answers": [{"no": "1", "value": "..."}],
  "verdicts": [{"no": "1", "correct": false, "note": "..."}],
  "full_answer": "..."
}`

  const { data } = await chatJson({
    provider: opts.provider,
    apiKey: opts.apiKey,
    model: opts.model,
    content: withImages(prompt, opts.imageDataUrls),
    maxTokens: 3000,
    temperature: 0.2,
    signal: opts.signal
  })

  return HintSchema.parse(data)
}
