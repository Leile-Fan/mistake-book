/**
 * 应用配置。持久化在 userData/config.json（不进 iCloud —— 每台机器可以有不同设置）。
 */
import Store from 'electron-store'
import { join } from 'path'
import { homedir } from 'os'
import {
  DEFAULT_HANDWRITING,
  DEFAULT_PRINT_PREFS,
  type AppSettings,
  type StudentProfile
} from '../shared/types'

const DEFAULT_DATA_DIR = join(
  homedir(),
  'Library/Mobile Documents/com~apple~CloudDocs/错题本'
)

/**
 * 默认模型映射（设置页里可以随时改，以账号实际可用模型为准）
 */
const DEFAULT_MODELS: AppSettings['models'] = {
  deepseek: { vision: 'deepseek-flash', text: 'deepseek-v4-pro' },
  // 百炼的模型名换得快，这里是 2026-11 时能用的；
  // 设置页的模型框可以直接手填，出新的不用等改代码
  dashscope: { vision: 'qwen4-max', text: 'qwen3.7-plus' }
}

/** 两个孩子都是男孩、浙教版（方案里定的） */
const DEFAULT_STUDENTS: StudentProfile[] = [
  { name: '哥哥', grade: '初一上', gender: '男', textbook: '浙教版' },
  { name: '弟弟', grade: '三年级', gender: '男', textbook: '浙教版' }
]

const store = new Store<AppSettings>({
  name: 'config',
  defaults: {
    dataDir: DEFAULT_DATA_DIR,
    density: 'compact',
    provider: 'deepseek',
    defaultSubject: '数学',
    students: DEFAULT_STUDENTS.map((s) => ({ ...s })),
    models: {
      deepseek: { ...DEFAULT_MODELS.deepseek },
      dashscope: { ...DEFAULT_MODELS.dashscope }
    },
    visionTask: { provider: 'deepseek', model: DEFAULT_MODELS.deepseek.vision },
    textTask: { provider: 'deepseek', model: DEFAULT_MODELS.deepseek.text },
    handwriting: { ...DEFAULT_HANDWRITING },
    print: { ...DEFAULT_PRINT_PREFS }
  }
})

export function getSettings(): AppSettings {
  const s = store.store as Partial<AppSettings>

  // 逐层兜底：整个 models 缺失、或某个服务商缺失，都能拿到默认值
  const models: AppSettings['models'] = {
    deepseek: { ...DEFAULT_MODELS.deepseek, ...s.models?.deepseek },
    dashscope: { ...DEFAULT_MODELS.dashscope, ...s.models?.dashscope }
  }
  const legacyProvider = s.provider ?? 'deepseek'

  return {
    dataDir: s.dataDir ?? DEFAULT_DATA_DIR,
    density: s.density ?? 'compact',
    provider: legacyProvider,
    defaultSubject: s.defaultSubject ?? '数学',
    // 旧配置里孩子只有 name/grade，补上性别和教材的默认值再交给界面
    students: (s.students ?? DEFAULT_STUDENTS).map((st) => ({
      gender: '男',
      textbook: '浙教版',
      ...st
    })),
    models,
    // 老配置没有这两个字段：按原来的「单服务商」映射过去，
    // 用户升级后行为不变；想拆开就在设置页里各选各的
    visionTask: s.visionTask ?? {
      provider: legacyProvider,
      model: models[legacyProvider].vision
    },
    textTask: s.textTask ?? {
      provider: legacyProvider,
      model: models[legacyProvider].text
    },
    handwriting: { ...DEFAULT_HANDWRITING, ...s.handwriting },
    print: { ...DEFAULT_PRINT_PREFS, ...s.print }
  }
}

export function setSettings(patch: Partial<AppSettings>): AppSettings {
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) store.set(k as keyof AppSettings, v)
  }
  return getSettings()
}

export { DEFAULT_DATA_DIR }
