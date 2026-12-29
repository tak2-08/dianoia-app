import { atom } from 'nanostores'

/** Pictures in answers, as switched in Settings > Chat: those the app draws, and pages the model writes itself. */
export const $drawings = atom<{ drawings: boolean; pages: boolean }>({ drawings: true, pages: true })

export function setDrawingsFromConfig(display?: { drawings?: boolean; drawn_pages?: boolean }): void {
  const next = { drawings: display?.drawings !== false, pages: display?.drawn_pages !== false }
  const now = $drawings.get()

  if (now.drawings !== next.drawings || now.pages !== next.pages) {
    $drawings.set(next)
  }
}
