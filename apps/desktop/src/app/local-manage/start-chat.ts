import { requestComposerFocus, requestComposerInsert, requestComposerSubmit } from '@/app/chat/composer/focus'
import { requestStartWorkSession } from '@/store/projects'
import { requestSimplifiedNewSession } from '@/store/simplified-new-session'

/** Open a new chat (in a project folder when given) and send `text` as soon as its composer can take it;
 *  with `submit: false`, or when the composer never becomes ready, the text is left typed for the user.
 *  `opened`: the caller already opened the new chat. */
export function startChatWith(
  text: string,
  options: { path?: null | string; opened?: boolean; submit?: boolean; model?: { provider: string; model: string } } = {}
): void {
  if (options.opened) {
    // Nothing to open.
  } else if (options.path) {
    requestStartWorkSession(options.path, undefined, { openTab: false })
  } else if (!requestSimplifiedNewSession()) {
    // Always a fresh chat (the sidebar's New chat), never the last one you had open.
    window.location.hash = '#/'
  }

  if (!text.trim()) {
    requestComposerFocus('main')

    return
  }

  let tries = 0

  const timer = window.setInterval(() => {
    tries += 1

    // The model for this chat is picked once the new chat is there, before anything is sent.
    if (options.model && tries === 1) {
      window.dispatchEvent(new CustomEvent('hermes:pick-model', { detail: options.model }))

      return
    }

    if (options.submit !== false && requestComposerSubmit(text, { target: 'main' })) {
      window.clearInterval(timer)
    } else if (options.submit === false ? tries >= 4 : tries >= 24) {
      window.clearInterval(timer)
      requestComposerInsert(text, { target: 'main' })
    }
  }, 500)
}
