# 我的错题本

给初中/小学孩子用的错题复盘系统。macOS 桌面应用。

> 完整方案见 `~/.claude/plans/eager-soaring-cosmos.md`

---

## 当前进度

**P0 排版原型 · 已完成（2026-11-19）**

用假数据渲染两页 A4，验证打印链路。**不含任何业务逻辑**。

## 运行

```bash
# ⚠️ 必须先 unset，否则 Electron 会以 Node 模式启动并报
#    "does not provide an export named 'BrowserWindow'"
unset ELECTRON_RUN_AS_NODE

npm run dev          # 开发（热更新）
npm run build        # 构建

# 自动化冒烟：启动 → 导出两种密度的 PDF → 退出
P0_AUTO_EXPORT=1 npx electron-vite preview
```

PDF 输出到 `~/Desktop/我的错题本-P0-<密度>-<日期>.pdf`。

## P0 验证结论

| 项 | 结果 |
|---|---|
| A4 尺寸 | ✅ 595×842pt |
| 左侧 25mm 装订边 | ✅ 内容起点对齐 |
| 中文字体 | ✅ PingFang SC |
| KaTeX 公式（分式 / 方程组 cases / 上下标） | ✅ 全部正确 |
| 页眉页脚 + 页码 | ✅ 「第 X 页 / 共 Y 页」自动算 |
| 背景 | ✅ 纯白（见下方坑 1、2） |
| **一页两题（10pt）** | ✅ **可行**，两题含完整解析后底部仍有约 60mm 余量 |
| 一页一题（11pt） | ✅ 可行，但每题只用上半页，浪费纸 |

**结论：默认一页两题 10pt；某题内容超长时由 Chromium 自动分页降级为一页一题。**

## P0 踩过的四个坑（都已修）

1. **`BrowserWindow` 的 `backgroundColor` 会被打进 PDF** —— 窗口设成 `#e8e8ea`，导出的 PDF 整页都是灰的。必须用 `#ffffff`。
2. **`body` 的背景色会涂满整张纸**，连 `printToPDF` 的页边距区都染上。灰色预览底要挂在 `.page-wrap` 上，不能挂 `body`。
3. **`headerTemplate` 渲染在内容区内**，不需要自己再补 25mm 的 `padding-left`，否则页眉比正文右移 25mm。
4. `preferCSSPageSize` 必须保持 `false`，且 CSS 里不能写 `@page { margin }` —— 否则会覆盖 API 的 margins（这条方案里已预警，实现时避开了）。

## 结构

```
src/
├── main/index.ts          主进程：窗口 + printToPDF
├── preload/index.ts       contextBridge 白名单
└── renderer/src/
    ├── App.tsx            工具栏 + 两页纸张 + 密度切换
    ├── styles.css         全部版式
    ├── components/Tex.tsx KaTeX 渲染（含字号容错）
    └── print/
        ├── p0-data.ts     P0 假数据（两道初一题）
        ├── QuestionSheet.tsx  纯题卷
        └── AnalysisSheet.tsx  解析页
```

## 打印参数（printToPDF）

```ts
{
  pageSize: 'A4',
  printBackground: true,     // 不开会丢背景色和边框
  margins: { top: 0.591, bottom: 0.591, left: 0.984, right: 0.591 },  // 英寸
  preferCSSPageSize: false,
  displayHeaderFooter: true
}
```

25mm = 0.984in，15mm = 0.591in。
