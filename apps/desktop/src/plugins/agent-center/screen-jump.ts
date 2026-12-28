import { atom } from 'nanostores'

/** Where the computer page should open next: set by the chat-settings button, taken once by the page. */
export const $screenJump = atom<null | { view: 'files' | 'terminal'; room: string }>(null)
