import { pathToFileURL } from 'node:url'

import { BrowserWindow, ipcMain, screen } from 'electron'

import { fitPanelSize, type PanelLead, type PanelShape, validShape } from './work-panel-fit'

/**
 * hermes-local: the agent work panel (PiP).
 *
 * Inside the app the panel is a renderer element, kept within the window. When the main window is put
 * away (hidden to the tray or minimized, not quit) the panel steps out into its own small always-on-top
 * window at the same place on screen, free to move and resize anywhere. When the app comes back, that
 * window closes and the in-app panel reappears where it was before (the renderer never overwrote it).
 */

interface PanelRect {
  x: number
  y: number
  w: number
  h: number
}

interface Options {
  devServer?: string
  loadWindowUrl: (window: BrowserWindow, url: string, label: string) => void
  log: (message: string) => void
  preloadPath: string
  rendererIndex: () => string
  showMainWindow: () => void
  wireWindow: (window: BrowserWindow) => void
}

const MIN_W = 240
const MIN_H = 180

function sanitizeRect(value: unknown): null | PanelRect {
  if (!value || typeof value !== 'object') {
    return null
  }

  const { x, y, w, h } = value as Record<string, unknown>
  const nums = [x, y, w, h].map(Number)

  return nums.every(Number.isFinite) ? { x: nums[0], y: nums[1], w: nums[2], h: nums[3] } : null
}

export function createWorkPanelWindowController(options: Options) {
  let main: BrowserWindow | null = null
  let pip: BrowserWindow | null = null
  let visible = false
  let rect: null | PanelRect = null
  let content: Electron.Rectangle | null = null
  let zoom = 1
  let shape: null | PanelShape = null
  /** Asked for with the button: the window stays while the app is in front, until its X. */
  let forced = false

  /** `bounds` with the picture's proportions; the side opposite to the one being pulled stays put. */
  const shaped = (bounds: Electron.Rectangle, from: Electron.Rectangle, edge = 'right'): Electron.Rectangle => {
    if (!shape) {
      return bounds
    }

    const area = screen.getDisplayMatching(from).workArea
    const lead: PanelLead = edge.includes('-') ? 'both' : edge === 'top' || edge === 'bottom' ? 'height' : 'width'

    const { w, h } = fitPanelSize(
      { w: bounds.width, h: bounds.height },
      shape,
      { minW: MIN_W, maxW: area.width, maxH: area.height },
      lead,
      { w: from.width, h: from.height }
    )

    return {
      width: w,
      height: h,
      x: edge.includes('left') ? from.x + from.width - w : from.x,
      y: edge.includes('top') ? from.y + from.height - h : from.y
    }
  }

  const url = () => {
    const query = forced ? '?win=pip&forced=1#/' : '?win=pip#/'

    if (options.devServer) {
      return `${options.devServer.endsWith('/') ? options.devServer.slice(0, -1) : options.devServer}/${query}`
    }

    return `${pathToFileURL(options.rendererIndex()).toString()}${query}`
  }

  const mainShown = () => Boolean(main && !main.isDestroyed() && main.isVisible() && !main.isMinimized())

  const remember = () => {
    if (mainShown() && main) {
      content = main.getContentBounds()
      zoom = main.webContents.getZoomFactor() || 1
    }
  }

  const closePip = () => {
    const win = pip

    pip = null
    shape = null

    if (win && !win.isDestroyed()) {
      win.close()
    }
  }

  const detach = () => {
    if (pip || !visible || !rect || !content) {
      return
    }

    let bounds = {
      x: Math.round(content.x + rect.x * zoom),
      y: Math.round(content.y + rect.y * zoom),
      width: Math.max(MIN_W, Math.round(rect.w * zoom)),
      height: Math.max(MIN_H, Math.round(rect.h * zoom))
    }
    // Keep it on a real display (a window minimized from a monitor that was since unplugged, etc.).
    const area = screen.getDisplayMatching(bounds).workArea

    bounds = {
      ...bounds,
      x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - bounds.width),
      y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - bounds.height)
    }

    const win = new BrowserWindow({
      ...bounds,
      alwaysOnTop: true,
      backgroundColor: '#1c1c1e',
      frame: false,
      fullscreenable: false,
      maximizable: false,
      minimizable: false,
      minHeight: 120,
      minWidth: MIN_W,
      resizable: true,
      show: false,
      skipTaskbar: true,
      title: 'Dianoia',
      webPreferences: {
        backgroundThrottling: false,
        contextIsolation: true,
        nodeIntegration: false,
        preload: options.preloadPath,
        sandbox: true
      }
    })

    win.setAlwaysOnTop(true, 'floating')
    // Windows and macOS ask before each step of a resize: answer with the nearest size of the right shape.
    win.on('will-resize', (event, next, details) => {
      if (shape) {
        event.preventDefault()
        win.setBounds(shaped(next, win.getBounds(), details.edge))
      }
    })
    options.wireWindow(win)
    win.once('ready-to-show', () => {
      if (!win.isDestroyed() && pip === win && (forced || !mainShown())) {
        win.showInactive()
      }
    })
    win.on('closed', () => {
      if (pip === win) {
        pip = null
      }
    })
    pip = win
    options.loadWindowUrl(win, url(), 'Work panel')
    options.log('[work-panel] detached to its own window')
  }

  const attach = (window: BrowserWindow) => {
    main = window
    remember()

    for (const event of ['move', 'resize', 'show', 'restore', 'maximize', 'unmaximize'] as const) {
      window.on(event as 'move', remember)
    }

    // Coming back to the app closes the window that appeared on its own, not the one the user asked for.
    const back = () => {
      if (!forced) {
        closePip()
      }
    }

    window.on('hide', detach)
    window.on('minimize', detach)
    window.on('show', back)
    window.on('restore', back)
    window.on('closed', () => {
      closePip()
      main = null
    })
  }

  // Main renderer: where its panel is (CSS px inside the window) and whether it is showing.
  ipcMain.on('hermes:work-panel:report', (event, value: unknown) => {
    if (!main || main.isDestroyed() || event.sender !== main.webContents) {
      return
    }

    const report = (value ?? {}) as { visible?: unknown; rect?: unknown }

    visible = Boolean(report.visible)
    rect = sanitizeRect(report.rect)
    remember()

    // Work that starts while the app is already put away.
    if (visible && !mainShown()) {
      detach()
    }
  })

  ipcMain.on('hermes:work-panel:pop-out', (event, value: unknown) => {
    if (!main || main.isDestroyed() || event.sender !== main.webContents) {
      return
    }

    remember()
    closePip()
    forced = true
    visible = true
    rect = sanitizeRect(value) ?? rect ?? { x: 24, y: 56, w: 340, h: 300 }
    detach()
  })

  ipcMain.handle('hermes:work-panel:detached', event => Boolean(pip && event.sender === pip.webContents))

  // The detached panel hides itself while the agent is idle and shows again when it works.
  ipcMain.on('hermes:work-panel:visible', (event, show: unknown) => {
    if (!pip || pip.isDestroyed() || event.sender !== pip.webContents || (mainShown() && !forced)) {
      return
    }

    if (show) {
      if (!pip.isVisible()) {
        pip.showInactive()
      }
    } else if (pip.isVisible()) {
      pip.hide()
    }
  })

  // What the detached panel shows now: its window takes that shape, keeping its width and its place.
  ipcMain.on('hermes:work-panel:shape', (event, value: unknown) => {
    if (!pip || pip.isDestroyed() || event.sender !== pip.webContents) {
      return
    }

    const next = validShape(value)
    const scale = pip.webContents.getZoomFactor() || 1

    shape = next && { ratio: next.ratio, chromeW: next.chromeW * scale, chromeH: next.chromeH * scale }

    const now = pip.getBounds()
    const fitted = shaped(now, now)

    if (Math.abs(fitted.width - now.width) > 1 || Math.abs(fitted.height - now.height) > 1) {
      const area = screen.getDisplayMatching(now).workArea

      pip.setBounds({ ...fitted, y: Math.max(area.y, Math.min(fitted.y, area.y + area.height - fitted.height)) })
    }
  })

  ipcMain.on('hermes:work-panel:close', event => {
    if (pip && event.sender === pip.webContents) {
      forced = false
      closePip()

      if (main && !main.isDestroyed()) {
        main.webContents.send('hermes:work-panel:closed')
      }
    }
  })

  ipcMain.on('hermes:work-panel:open-main', (event, route: unknown) => {
    if (!pip || event.sender !== pip.webContents) {
      return
    }

    options.showMainWindow()

    if (typeof route === 'string' && route.startsWith('/') && main && !main.isDestroyed()) {
      main.webContents.send('hermes:work-panel:navigate', route)
    }
  })

  return { attach, close: closePip }
}
