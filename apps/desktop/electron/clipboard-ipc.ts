// Clipboard text IPC for the renderer. Electron 44's clipboard calls follow the async W3C
// clipboard API, so each handler settles only after the OS clipboard call does.

import type { Clipboard, ClipboardItem, IpcMain, IpcMainInvokeEvent } from 'electron'

export function registerClipboardTextIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  clipboard: Pick<Clipboard, 'readText' | 'writeText'>
): void {
  ipcMain.handle('hermes:writeClipboard', async (_event: IpcMainInvokeEvent, text: unknown): Promise<boolean> => {
    await clipboard.writeText(String(text || ''))

    return true
  })

  // Paired reader for the GUI terminal's paste chord: the renderer's
  // navigator.clipboard.readText() throws "Document is not focused" whenever a
  // portaled overlay has focus, and there's no way to route a read through the
  // canvas. The main process has no such gate.
  ipcMain.handle('hermes:readClipboard', (): Promise<string> => clipboard.readText())
}

const PNG_DATA_URL = /^data:image\/png;base64,([a-z0-9+/]+=*)$/i
const MAX_IMAGE_CHARS = 8 * 1024 * 1024

/** A picture the app drew itself (a QR code), as a PNG data URL. The renderer's own clipboard refuses images. */
export function registerClipboardImageIpc(
  ipcMain: Pick<IpcMain, 'handle'>,
  clipboard: Pick<Clipboard, 'write'>,
  Item: typeof ClipboardItem
): void {
  ipcMain.handle('hermes:writeClipboardImage', async (_event: IpcMainInvokeEvent, dataUrl: unknown): Promise<boolean> => {
    const png = typeof dataUrl === 'string' && dataUrl.length <= MAX_IMAGE_CHARS ? PNG_DATA_URL.exec(dataUrl)?.[1] : undefined

    if (!png) {
      return false
    }

    await clipboard.write([new Item({ 'image/png': new Blob([Buffer.from(png, 'base64')], { type: 'image/png' }) })])

    return true
  })
}
