/**
 * 「返回学生界面」—— 家长端每个页面右上角都挂一个。
 *
 * 侧栏左下角本来有个「返回孩子模式」，但藏得太深，不熟的人得找半天。
 * 这个跟页面上已有的操作按钮排一排，风格也照 pbtn 来。
 */
export function ParentBackButton({ onExit }: { onExit: () => void }) {
  return (
    <button type="button" className="pbtn pbtn--back" onClick={onExit}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M19 12H6" />
        <path d="M11 6l-6 6 6 6" />
      </svg>
      <span>返回学生界面</span>
    </button>
  )
}
