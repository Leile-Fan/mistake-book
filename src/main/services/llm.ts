/**
 * LLM 调用层：OpenAI 兼容协议，DeepSeek 与阿里百炼共用。
 *
 * 两个必须处理的坑（官方文档明确写了）：
 *   1. JSON mode 下 prompt 里必须出现 "json" 字样，否则模型可能不按 JSON 输出
 *   2. 模型输出无法解析时，API 会把 content 换成空格 —— content 为空但 finish_reason 正常，
 *      必须判空并重试
 */
import type { Provider } from '../../shared/types'

interface Endpoint {
  base: string
  visionModel: string
  textModel: string
}

const ENDPOINTS: Record<Provider, Endpoint> = {
  deepseek: {
    base: 'https://api.deepseek.com',
    visionModel: 'deepseek-flash',
    textModel: 'deepseek-v4-pro'
  },
  dashscope: {
    base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    visionModel: 'qwen4-max',
    textModel: 'qwen3.7-plus'
  }
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'original' | 'auto' } }

export interface ChatJsonOptions {
  provider: Provider
  apiKey: string
  /** 具体模型名，由设置页配置（见 AppSettings.models） */
  model: string
  content: string | ContentPart[]
  maxTokens?: number
  temperature?: number
  /** JSON 解析失败时的重试次数 */
  retries?: number
  /**
   * 整段 JSON 解析不出来时的兜底：自己从半截文本里捞数据。
   * 返回 null 就当没救回来，照常重试。
   */
  fallbackParse?: (raw: string) => unknown | null
  signal?: AbortSignal
}

export interface ChatJsonResult<T = unknown> {
  data: T
  model: string
  usage?: { prompt_tokens?: number; completion_tokens?: number }
  /** 是从半截 JSON 里救回来的，数据可能不全 */
  salvaged?: boolean
}

/**
 * fetch 的包装。
 *
 * Node 的 fetch 在网络层出错时只抛一句 "fetch failed"，真正的原因藏在
 * err.cause 里（ECONNRESET / UND_ERR_HEADERS_TIMEOUT / ENOTFOUND …）。
 * 不把它翻出来，用户只会看到三个词的报错，没法判断是断网、超时还是请求太大。
 */
async function safeFetch(url: string, init: RequestInit, label: string): Promise<Response> {
  try {
    return await fetch(url, init)
  } catch (err) {
    const e = err as Error & { cause?: { code?: string; message?: string } }
    if (e.name === 'AbortError') throw new Error(`${label}：请求被取消`)

    const code = e.cause?.code ?? e.cause?.message ?? ''
    const hint =
      /TIMEOUT|ETIMEDOUT/i.test(code)
        ? '连接超时（网络慢，或这次发的内容太大）'
        : /ENOTFOUND|EAI_AGAIN/i.test(code)
          ? '域名解析失败（网络断了？）'
          : /ECONNRESET|EPIPE/i.test(code)
            ? '连接被对方断开（请求体积过大时常这样）'
            : e.message

    throw new Error(`${label}：${hint}${code ? `（${code}）` : ''}`)
  }
}

export async function chatJson<T = unknown>(opts: ChatJsonOptions): Promise<ChatJsonResult<T>> {
  const ep = ENDPOINTS[opts.provider]
  const model = opts.model
  const retries = opts.retries ?? 2

  let lastErr: Error | null = null

  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await safeFetch(
      `${ep.base}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${opts.apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: opts.content }],
          response_format: { type: 'json_object' },
          max_tokens: opts.maxTokens ?? 8000,
          temperature: opts.temperature ?? 0.2
        }),
        signal: opts.signal
      },
      'AI 请求'
    )

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      // 4xx 里除了限流，重试也没用
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        throw new Error(`AI 接口返回 ${res.status}：${body.slice(0, 300)}`)
      }
      lastErr = new Error(`AI 接口返回 ${res.status}：${body.slice(0, 300)}`)
      await sleep(600 * (attempt + 1))
      continue
    }

    const json = (await res.json()) as {
      choices?: { message?: { content?: string }; finish_reason?: string }[]
      usage?: { prompt_tokens?: number; completion_tokens?: number }
    }

    const content = json.choices?.[0]?.message?.content ?? ''
    if (!content.trim()) {
      // 空内容有很多种原因：内容审核拦了、模型不支持 JSON mode、
      // 参数不对…… 把原始响应记下来才查得动
      console.error(
        '[llm] 空内容响应：',
        JSON.stringify({
          model,
          finish: json.choices?.[0]?.finish_reason,
          raw: json
        }).slice(0, 1200)
      )
      lastErr = new Error('模型返回了空内容（JSON 解析失败），已重试')
      await sleep(400 * (attempt + 1))
      continue
    }

    const cleaned = stripCodeFence(content)
    try {
      const data = JSON.parse(cleaned) as T
      return { data, model, usage: json.usage }
    } catch (err) {
      // 模型输出被截断、或某个字符串里逃逸坏了，整段就废了。
      // 让调用方先试着捞 —— 一页十道题，能救回八道也比全丢强。
      if (opts.fallbackParse) {
        const salvaged = opts.fallbackParse(cleaned)
        if (salvaged !== null) {
          return { data: salvaged as T, model, usage: json.usage, salvaged: true }
        }
      }
      console.error(
        '[llm] JSON 解析失败：',
        JSON.stringify({
          model,
          finish: json.choices?.[0]?.finish_reason,
          err: (err as Error).message,
          tail: cleaned.slice(-200)
        }).slice(0, 900)
      )
      lastErr = new Error(
        json.choices?.[0]?.finish_reason === 'length'
          ? '模型输出被截断了（这页题太多），把卷子分成两半再认试试'
          : `返回内容不是合法 JSON：${(err as Error).message}`
      )
      await sleep(400 * (attempt + 1))
    }
  }

  throw lastErr ?? new Error('AI 调用失败')
}

/**
 * 普通对话：不要 JSON，直接返回文本。
 * 讲题这种要写一大段带公式的 markdown，塞进 JSON 里又转义又难读写，
 * 单独走一条。
 */
export async function chatText(opts: {
  provider: Provider
  apiKey: string
  model: string
  content: string | ContentPart[]
  maxTokens?: number
  temperature?: number
  signal?: AbortSignal
}): Promise<{ text: string; model: string }> {
  const ep = ENDPOINTS[opts.provider]

  const res = await safeFetch(
    `${ep.base}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey}`
      },
      body: JSON.stringify({
        model: opts.model,
        messages: [{ role: 'user', content: opts.content }],
        max_tokens: opts.maxTokens ?? 4000,
        temperature: opts.temperature ?? 0.3
      }),
      signal: opts.signal
    },
    'AI 请求'
  )

  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`AI 接口返回 ${res.status}：${body.slice(0, 300)}`)
  }

  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
  }
  const text = json.choices?.[0]?.message?.content ?? ''
  if (!text.trim()) throw new Error('模型返回了空内容')
  return { text, model: opts.model }
}

/** 模型偶尔会把 JSON 包在 ```json ... ``` 里 */
function stripCodeFence(text: string): string {
  const t = text.trim()
  const m = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(t)
  return m ? m[1] : t
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** 服务商的默认模型（新装/重置时用，之后以设置页配置为准） */
export function defaultModels(provider: Provider): { vision: string; text: string } {
  const ep = ENDPOINTS[provider]
  return { vision: ep.visionModel, text: ep.textModel }
}

export function providerBase(provider: Provider): string {
  return ENDPOINTS[provider].base
}

/**
 * 拉取账号真实可用的模型列表。
 * 这是唯一能确认「我配的模型名对不对」的办法 —— 直接问服务商。
 */
export async function listModels(provider: Provider, apiKey: string): Promise<string[]> {
  const res = await fetch(`${ENDPOINTS[provider].base}/models`, {
    headers: { Authorization: `Bearer ${apiKey}` }
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`获取模型列表失败 ${res.status}：${body.slice(0, 200)}`)
  }
  const json = (await res.json()) as { data?: { id?: string }[] }
  return (json.data ?? []).map((m) => m.id ?? '').filter(Boolean).sort()
}

/** 连通性测试：用文本模型发一句最省 token 的话，返回实际模型名与耗时 */
export async function pingModel(
  provider: Provider,
  apiKey: string,
  model: string
): Promise<{ ok: boolean; model: string; ms: number; reply: string }> {
  const started = Date.now()
  const { data } = await chatJson<{ reply?: string }>({
    provider,
    apiKey,
    model,
    content: '请只输出一个 json：{"reply":"pong"}',
    maxTokens: 50,
    retries: 0
  })
  return { ok: true, model, ms: Date.now() - started, reply: String(data.reply ?? '') }
}

/** 把本地图片转成 data URL */
export function imageToDataUrl(buffer: Buffer, mime = 'image/jpeg'): string {
  return `data:${mime};base64,${buffer.toString('base64')}`
}
