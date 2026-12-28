import { atom } from 'nanostores'

/**
 * True while the left column holds everything: New chat, the few main pages and the chat list, as one
 * sidebar. The navigation surface owns it (simplified-navigation-surface.tsx); compact widths keep the
 * rail-and-sheet pair, so a phone's drawer works as before. A leaf, so any store can read it.
 */
export const $singleColumnNav = atom(false)

/** True while one chat is shown at a time and no tab strip lists the others (one column, Simple mode). */
export const $oneChatAtATime = atom(false)
