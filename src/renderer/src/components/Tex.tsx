import katex from 'katex'

/** 单个公式。解析失败时显示原文，不让整页崩。 */
export function TeX({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = katex.renderToString(tex, {
    throwOnError: false,
    strict: false,
    displayMode: display,
    output: 'html'
  })
  return <span dangerouslySetInnerHTML={{ __html: html }} />
}

/**
 * 中英混排 + 行内公式：按 $...$ 切分，公式走 KaTeX，其余原样。
 * 中文不塞进 \text{} —— KaTeX 对 CJK 支持差。
 */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(\$[^$]+\$)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.length > 2 && part.startsWith('$') && part.endsWith('$') ? (
          <TeX key={i} tex={part.slice(1, -1)} />
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  )
}
