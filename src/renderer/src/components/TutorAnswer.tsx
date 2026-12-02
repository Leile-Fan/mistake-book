import type { ReactNode } from 'react'
import { Rich, TeX } from './Tex'
import './tutor-answer.css'

/**
 * 渲染 EduTutor 的讲解。
 *
 * 它的输出是 markdown 风格但不是标准 markdown：
 *   ### 【考点分析】  #### 第一步  **加粗**  1. 列表
 * 公式用 \(...\) 和 \[...\]，不是 $...$。
 * 所以这里先换公式定界符，再按行做轻量渲染 —— 引一个完整 markdown 库
 * 反倒要配一堆插件，不划算。
 */

function normalize(text: string): string {
  return (
    text
      // 块公式里的换行压平，KaTeX 不需要这些换行
      .replace(/\\\[([\s\S]+?)\\\]/g, (_, m: string) => `$$${m.replace(/\s*\n\s*/g, ' ')}$$`)
      .replace(/\\\(([\s\S]+?)\\\)/g, (_, m: string) => `$${m}$`)
      // $$ 包着多行的情况也压成一行，否则按行切会把定界符拆散
      .replace(/\$\$([\s\S]+?)\$\$/g, (_, m: string) => `$$${m.replace(/\s*\n\s*/g, ' ')}$$`)
  )
}

/** $$...$$ 去掉定界符，剩下的丢给 KaTeX */
function texBody(line: string): string {
  return line.trim().replace(/^\$\$/, '').replace(/\$\$$/, '').trim()
}

/**
 * 把跨行的 $$ ... $$ 合成一行。
 *
 * normalize 只能处理「开闭都在同一段」的公式；模型偶尔会把一个公式写成
 * 三行以上、中间还夹着空行，或者干脆少写一个收尾的 $$。
 * 那种残片喂给 KaTeX 会渲染成一坨红色错误文本（就是看到 `S_{` 的原因）。
 * 没闭合的直接丢掉 —— 显示半截公式比不显示更误导。
 */
function joinBlocks(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let buf: string | null = null

  for (const line of lines) {
    const pairs = (line.match(/\$\$/g) ?? []).length
    const odd = pairs % 2 === 1

    if (buf !== null) {
      buf = `${buf} ${line.trim()}`
      if (odd) {
        out.push(buf)
        buf = null
      }
      continue
    }
    if (odd) {
      buf = line.trim()
      continue
    }
    out.push(line)
  }
  // buf 还有值 = 到文末都没闭合，丢弃
  return out.join('\n')
}

/** 行内：**加粗** 交给 <strong>，公式交给 Rich */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.length > 4 && p.startsWith('**') && p.endsWith('**') ? (
          <strong key={i}>{p.slice(2, -2)}</strong>
        ) : (
          <Rich key={i} text={p} />
        )
      )}
    </>
  )
}

/**
 * 行首的「知识点：」「思路：」「例子：」这类词，做成彩色小标签。
 * 讲解里这些词反复出现，全用同一种正文样式的话，一屏看下来是一整块灰的，
 * 找不到重点。
 */
const TAG_RULES: { re: RegExp; cls: string }[] = [
  { re: /^(知识点|考点|考查点)[:：]\s*/, cls: 'ta-tag--know' },
  { re: /^(思路|怎么想|突破口|想法)[:：]\s*/, cls: 'ta-tag--think' },
  { re: /^(例子|例题|例|比如|例如)[:：]\s*/, cls: 'ta-tag--eg' },
  { re: /^(答案|答|结论|结果)[:：]\s*/, cls: 'ta-tag--ans' },
  { re: /^(注意|易错|坑|陷阱|提醒)[:：]\s*/, cls: 'ta-tag--warn' },
  { re: /^(方法|做法|步骤|怎么记|关键)[:：]\s*/, cls: 'ta-tag--method' }
]

/** 「类型 1：」「第一步」「例 2」这类也当小标题，模型很爱这么写 */
const SUBHEAD_RE =
  /^(类型\s*[0-9一二三四五六七八九十]+|第[一二三四五六七八九十]+[步问种]|例\s*[0-9]+)\s*[:：.、]?\s*(.*)$/

export function TutorAnswer({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []

  const flushList = (): void => {
    if (!list.length) return
    blocks.push(
      <ul className="ta-list" key={`ul-${blocks.length}`}>
        {list.map((li, i) => (
          <li key={i}>
            <Inline text={li} />
          </li>
        ))}
      </ul>
    )
    list = []
  }

  for (const raw of joinBlocks(normalize(text)).split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) {
      flushList()
      continue
    }

    const t = line.trim()

    // 小标题
    const h = /^#{2,6}\s*(.+)$/.exec(t)
    if (h) {
      flushList()
      blocks.push(
        <h4 className="ta-h" key={blocks.length}>
          <Inline text={h[1]} />
        </h4>
      )
      continue
    }

    // 【先说结论】这种整行括起来的，也当一级标题
    const bracket = /^【(.+?)】\s*$/.exec(t)
    if (bracket) {
      flushList()
      blocks.push(
        <h4 className="ta-h" key={blocks.length}>
          <Inline text={bracket[1]} />
        </h4>
      )
      continue
    }

    // 「类型 1：…」「第一步 …」当二级标题，别和正文混成一片
    const sub = SUBHEAD_RE.exec(t)
    if (sub) {
      flushList()
      blocks.push(
        <h5 className="ta-h2" key={blocks.length}>
          <span className="ta-h2-no">{sub[1]}</span>
          <Inline text={sub[2]} />
        </h5>
      )
      continue
    }

    // 独立公式
    if (line.trim().startsWith('$$')) {
      flushList()
      const tex = texBody(line)
      if (tex) {
        blocks.push(
          <div className="ta-formula" key={blocks.length}>
            <TeX tex={tex} display />
          </div>
        )
      }
      continue
    }

    // 列表项
    const li = /^\s*(?:\d+[.、)]|[-*])\s+(.+)$/.exec(line)
    if (li) {
      list.push(li[1])
      continue
    }

    flushList()

    // 「知识点：…」「思路：…」这类，行首做成彩色标签
    const tag = TAG_RULES.find((r) => r.re.test(t))
    if (tag) {
      const m = tag.re.exec(t) as RegExpExecArray
      // 答案、注意这类关键行整行加淡底，扫的时候一眼能停住
      const kind = tag.cls.replace('ta-tag--', '')
      blocks.push(
        <p className={`ta-p ta-p--tag ta-p--${kind}`} key={blocks.length}>
          <span className={`ta-tag ${tag.cls}`}>{m[1]}</span>
          <Inline text={t.slice(m[0].length)} />
        </p>
      )
      continue
    }

    blocks.push(
      <p className="ta-p" key={blocks.length}>
        <Inline text={t} />
      </p>
    )
  }
  flushList()

  return <div className="ta-root">{blocks}</div>
}
