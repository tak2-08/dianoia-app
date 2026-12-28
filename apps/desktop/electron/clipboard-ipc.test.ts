import type { ClipboardItem } from 'electron'
import { expect, it, vi } from 'vitest'

import { registerClipboardImageIpc } from './clipboard-ipc'

it('puts only a PNG data URL on the clipboard', async () => {
  let handler: (event: unknown, value: unknown) => Promise<boolean> = async () => false
  const write = vi.fn(async (_items: ClipboardItem[]) => undefined)
  const Item = vi.fn(function (this: { data: unknown }, data: unknown) {
    this.data = data
  }) as unknown as typeof ClipboardItem

  registerClipboardImageIpc({ handle: (_name, run) => void (handler = run as typeof handler) }, { write }, Item)

  expect(await handler(null, 'https://example.com/a.png')).toBe(false)
  expect(await handler(null, 'data:text/html;base64,AAAA')).toBe(false)
  expect(write).not.toHaveBeenCalled()
  expect(await handler(null, 'data:image/png;base64,iVBORw0KGgo=')).toBe(true)
  expect(write).toHaveBeenCalledTimes(1)
})
