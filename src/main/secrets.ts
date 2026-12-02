/**
 * API Key 存储。
 *
 * 用 macOS safeStorage（钥匙串）加密后落盘，明文 key 不出主进程、不写日志。
 * 渲染层只能拿到「有没有配」和「掩码后的尾号」。
 */
import { safeStorage, app } from 'electron'
import { promises as fs } from 'fs'
import { join } from 'path'
import type { Provider } from '../shared/types'

interface SecretFile {
  [provider: string]: string // base64(safeStorage 加密后的 buffer)
}

const file = (): string => join(app.getPath('userData'), 'secrets.json')

async function readFile(): Promise<SecretFile> {
  try {
    return JSON.parse(await fs.readFile(file(), 'utf8'))
  } catch {
    return {}
  }
}

async function writeFile(data: SecretFile): Promise<void> {
  await fs.writeFile(file(), JSON.stringify(data), { mode: 0o600 })
}

export type SecretName = Provider

export async function setSecret(name: SecretName, value: string): Promise<void> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('系统钥匙串不可用，无法加密保存密钥')
  }
  const data = await readFile()
  data[name] = safeStorage.encryptString(value.trim()).toString('base64')
  await writeFile(data)
}

export async function getSecret(name: SecretName): Promise<string | null> {
  const data = await readFile()
  const enc = data[name]
  if (!enc) return null
  try {
    return safeStorage.decryptString(Buffer.from(enc, 'base64'))
  } catch {
    return null
  }
}

export async function clearSecret(name: SecretName): Promise<void> {
  const data = await readFile()
  delete data[name]
  await writeFile(data)
}

/* 老名字保留，别的地方还在用 */
export const setApiKey = setSecret
export const getApiKey = getSecret
export const clearApiKey = clearSecret

export interface SecretView {
  set: boolean
  tail: string
}

/** 给界面用的安全视图：只回「有没有」和「尾号」 */
export async function keyStatus(): Promise<Record<SecretName, SecretView>> {
  const out = {} as Record<SecretName, SecretView>
  const names: SecretName[] = ['deepseek', 'dashscope']
  for (const n of names) {
    const k = await getSecret(n)
    out[n] = { set: !!k, tail: k ? k.slice(-4) : '' }
  }
  return out
}
