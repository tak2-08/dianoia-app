// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { PreviewPageBar } from './preview-browser-bar'

afterEach(cleanup)

it('names the page by its file, never by an address, and leads to its source', () => {
  const onShowSource = vi.fn()
  const nothing = () => {}

  render(
    <PreviewPageBar
      canGoBack={false}
      canGoForward={false}
      consoleOpen={false}
      devToolsOpen={false}
      loading={false}
      nativeControls
      onBack={nothing}
      onForward={nothing}
      onReload={nothing}
      onShowSource={onShowSource}
      onToggleAnnotate={nothing}
      onToggleConsole={nothing}
      onToggleDevTools={nothing}
      path="C:\\work\\todo.html"
    />
  )

  expect(screen.getByText('todo.html')).toBeTruthy()
  expect(screen.queryByText(/file:/)).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByText('Source'))
  expect(onShowSource).toHaveBeenCalledOnce()
})
