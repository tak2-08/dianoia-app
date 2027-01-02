import { atom } from 'nanostores'

/** True while a page (projects, activity, settings ...) is on screen instead of a chat; the navigation column keeps
 *  it. Then the page's own row is the selected one, and no chat row is. */
export const $pageOpen = atom(false)
