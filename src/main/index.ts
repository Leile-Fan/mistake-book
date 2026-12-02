/**
 * P0 排版原型 · 主进程
 *
 * 这一版只做一件事：把两页 A4（纯题卷 + 解析页）用真实参数渲染出来，
 * 调 printToPDF 导出，验证排版、字体、公式、装订边是否成立。
 * 不接数据库、不接 AI、不接业务逻辑。
 */
import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { existsSync } from 'fs'
import { writeFile, rm } from 'fs/promises'
import { registerIpc } from './ipc'

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1040,
    height: 1240,
    show: false,
    title: '我的错题本 · P0 排版原型',
    // ⚠️ 必须是白色：Chromium 打印会用窗口背景色填充整张 PDF 页面
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  // 自动化冒烟：P0_AUTO_EXPORT=1 时，加载完直接出 PDF 然后退出
  if (process.env.P0_AUTO_EXPORT) {
    mainWindow.webContents.once('did-finish-load', async () => {
      await new Promise((r) => setTimeout(r, 1200))
      try {
        const a = await exportPdf('数学', 'compact')
        console.log('[p0] compact:', a)

        await mainWindow!.webContents.executeJavaScript(
          "document.body.className='density-comfort'"
        )
        await new Promise((r) => setTimeout(r, 500))
        const b = await exportPdf('数学', 'comfort')
        console.log('[p0] comfort:', b)
      } catch (err) {
        console.error('[p0] export failed:', err)
      } finally {
        app.quit()
      }
    })
  }

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/**
 * 打印成 PDF。
 *
 * 参数全部按方案定稿：
 *   - A4 / 单面 / 左侧 25mm 装订边，上右下各 15mm
 *   - margins 单位是英寸（25mm = 0.984in，15mm = 0.591in）
 *   - printBackground 必须开，否则背景色和边框全丢
 *   - preferCSSPageSize 保持 false：CSS @page 会覆盖上面的 margins
 *   - 页眉页脚交给 Chromium，pageNumber / totalPages 自动填
 */
async function exportPdf(subjectLabel = '数学', density = 'compact'): Promise<string> {
  const win = mainWindow ?? BrowserWindow.getAllWindows()[0]
  if (!win) throw new Error('没有可用窗口')

  const pdf = await win.webContents.printToPDF({
    pageSize: 'A4',
    landscape: false,
    printBackground: true,
    scale: 1,
    margins: {
      top: 0.591,
      bottom: 0.591,
      left: 0.984,
      right: 0.591
    },
    preferCSSPageSize: false,
    displayHeaderFooter: true,
    headerTemplate: `<div style="font-size:9px;width:100%;color:#888;font-family:PingFang SC">${subjectLabel} · 我的错题本</div>`,
    footerTemplate:
      '<div style="font-size:9px;width:100%;text-align:center;color:#888;font-family:PingFang SC">第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</div>'
  })

  const stamp = new Date().toISOString().slice(0, 10)
  const tag = density === 'comfort' ? '一页一题' : '一页两题'
  const out = join(app.getPath('desktop'), `我的错题本-P0-${tag}-${stamp}.pdf`)
  await writeFile(out, pdf)
  return out
}

app.whenReady().then(() => {
  // 开发模式下 dock 显示的是 Electron 默认图标，手动换成自己的
  if (process.platform === 'darwin' && app.dock) {
    const iconPath = join(__dirname, '../../build/icon.png')
    if (existsSync(iconPath)) app.dock.setIcon(iconPath)
  }

  registerIpc()

  ipcMain.handle('p0:export', async (_e, density?: string) => {
    const path = await exportPdf('数学', density)
    shell.openPath(path)
    return path
  })

  /**
   * 直接打印 —— 弹系统打印对话框，让家长自己选打印机、份数、单双面。
   *
   * ⚠️ 不能直接 print 主窗口的 DOM：macOS 上会把整篇算成 1 页，
   * 打出来只有第一张（实测，预览 5 页、面板却显示「所有 1 页」）。
   * 所以先用已经验证过分页的 printToPDF 出一份纸样，
   * 再拿这份 PDF 去弹对话框 —— 页数一定跟预览对得上。
   */
  ipcMain.handle('p0:print', async (_e, density?: string) => {
    const win = mainWindow ?? BrowserWindow.getAllWindows()[0]
    if (!win) return { ok: false, reason: '没有可用窗口' }

    const pdf = await win.webContents.printToPDF({
      pageSize: 'A4',
      landscape: false,
      printBackground: true,
      scale: 1,
      margins: { top: 0.591, bottom: 0.591, left: 0.984, right: 0.591 },
      preferCSSPageSize: false,
      displayHeaderFooter: true,
      headerTemplate: `<div style="font-size:9px;width:100%;color:#888;font-family:PingFang SC">数学 · 我的错题本</div>`,
      footerTemplate:
        '<div style="font-size:9px;width:100%;text-align:center;color:#888;font-family:PingFang SC">第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</div>'
    })

    const tmp = join(app.getPath('temp'), `mistake-book-print-${Date.now()}.pdf`)
    await writeFile(tmp, pdf)

    // 单独的窗口装这份 PDF：用户能先看一眼，Chromium 的 PDF 查看器分页也准
    const printWin = new BrowserWindow({
      width: 880,
      height: 1000,
      title: '打印',
      show: false,
      autoHideMenuBar: true
    })
    await printWin.loadURL(`file://${tmp}`)
    printWin.show()
    // 等 PDF 插件把第一页画出来，太早调 print 会打出空白
    await new Promise((r) => setTimeout(r, 1500))

    return await new Promise<{ ok: boolean; reason?: string }>((resolve) => {
      printWin.webContents.print(
        { silent: false, printBackground: true, color: true, pageSize: 'A4' },
        (success, failureReason) => {
          resolve({ ok: success, reason: failureReason })
          setTimeout(() => {
            if (!printWin.isDestroyed()) printWin.close()
            void rm(tmp, { force: true }).catch(() => {})
          }, 400)
        }
      )
    })
  })

  ipcMain.handle('p0:printers', async () => {
    const win = mainWindow ?? BrowserWindow.getAllWindows()[0]
    if (!win) return []
    return await win.webContents.getPrintersAsync()
  })

  ipcMain.handle('p0:reveal', async (_e, path: string) => {
    shell.showItemInFolder(path)
  })

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  app.quit()
})
