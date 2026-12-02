/**
 * 家长工作台外壳。
 *
 * 左边一条深绿侧栏，右边一块内容区。六个页签各自独立，
 * 数据都从题库现算 —— 没有第二份真值。
 */
import { useEffect, useState } from 'react'
import type { AppSettings, KnowledgeCard, PrintVersion, QuestionRecord } from '../../../shared/types'
import { ParentSidebar, type NavKey } from '../components/ParentSidebar'
import { ReviewPage } from './ReviewPage'
import { LibraryPage } from './LibraryPage'
import { LibraryDetail } from './LibraryDetail'
import { AnalyticsPage } from './AnalyticsPage'
import { PlansPage } from './PlansPage'
import { PrintCenterPage } from './PrintCenterPage'
import { CardsPage } from './CardsPage'
import { SettingsPage } from '../pages/SettingsPage'
import './parent.css'

export type ParentTab = NavKey

interface Props {
  /** 当前在家长工作台的哪一页（由 App 管，顶部调试导航也要能跳） */
  tab: ParentTab
  onTabChange: (key: ParentTab) => void
  questions: QuestionRecord[]
  cards: KnowledgeCard[]
  settings: AppSettings | null
  student: { name: string; grade: string }
  activeStudent: number
  onSwitchStudent: (i: number) => void
  onReload: () => Promise<void>
  onReloadCards: () => Promise<void>
  /** 设置页改了应用级配置（手写字体等）后要让 App 重读 settings */
  onReloadSettings: () => Promise<void> | void
  /** 回孩子模式 */
  onExit: () => void
  /** 去打印预览（复用渲染层的 A4 排版） */
  onPrint: (ids: string[], version: PrintVersion) => void
  /** 打印知识卡片（走另一套 A4 模板） */
  onPrintCards: (cardIds: string[]) => void
  onImport: () => void
}

export function ParentWorkspace({
  tab,
  onTabChange,
  questions,
  cards,
  settings,
  student,
  activeStudent,
  onSwitchStudent,
  onReload,
  onReloadCards,
  onReloadSettings,
  onExit,
  onPrint,
  onPrintCards,
  onImport
}: Props) {
  /** 题库里点开的那道题；null 表示在看列表 */
  const [detailId, setDetailId] = useState<string | null>(null)
  /** 错因分析点「定个计划」带过来的问题描述 */
  const [planSeed, setPlanSeed] = useState('')

  // 孩子那边刚复盘完 / 刚生成卡片时这边还拿着旧数据，进来先刷一次
  useEffect(() => {
    void onReload()
    void onReloadCards()
  }, [onReload, onReloadCards])

  const pending = questions.filter((q) => q.frontmatter.status === '待复核')

  function navigate(key: ParentTab): void {
    onTabChange(key)
    setDetailId(null)
  }

  const detail = detailId
    ? (questions.find((q) => q.frontmatter.id === detailId) ?? null)
    : null

  return (
    <div className="pw-root">
      <ParentSidebar
        active={tab}
        reviewCount={pending.length}
        student={student}
        onNavigate={navigate}
        onExit={onExit}
      />

      <div className="pw-content">
        {tab === 'review' && (
          <ReviewPage
            onExit={onExit}
            questions={questions}
            student={student}
            onReload={onReload}
            onOpenLibrary={() => navigate('library')}
          />
        )}

        {tab === 'library' &&
          (detail ? (
            <LibraryDetail
              q={detail}
              studentName={student.name}
              onBack={() => setDetailId(null)}
              onReload={onReload}
              onPrint={() => onPrint([detail.frontmatter.id], '只打详解')}
            />
          ) : (
            <LibraryPage
            onExit={onExit}
              questions={questions}
              onOpen={(id) => setDetailId(id)}
              onPrint={(ids, version) => onPrint(ids, version)}
              onImport={onImport}
            />
          ))}

        {tab === 'analytics' && (
          <AnalyticsPage
            onExit={onExit}
            questions={questions}
            onMakePlan={(topic) => {
              setPlanSeed(topic)
              navigate('plans')
            }}
          />
        )}

        {tab === 'plans' && (
          <PlansPage
            onExit={onExit}
            studentName={student.name}
            seed={planSeed}
            onSeedUsed={() => setPlanSeed('')}
          />
        )}

        {tab === 'print' && (
          <PrintCenterPage
            questions={questions}
            onPrint={(ids, version) => onPrint(ids, version)}
            onExit={onExit}
          />
        )}

        {tab === 'cards' && (
          <CardsPage
            onExit={onExit}
            cards={cards}
            student={student}
            onReload={onReloadCards}
            onPrint={onPrintCards}
          />
        )}

        {tab === 'settings' && (
          <SettingsPage
            settings={settings}
            embedded
            studentName={student.name}
            onSaved={async () => {
              await onReload()
              await onReloadSettings()
            }}
            onNavigate={navigate}
            onExit={onExit}
          />
        )}
      </div>
    </div>
  )
}
