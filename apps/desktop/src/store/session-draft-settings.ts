import { atom } from 'nanostores'

import { saveSessionSettings, type SessionChoice } from '@/api/agent-screen'

/** Settings picked with the chat-settings button before the chat exists. They are saved for the chat between its
 *  creation and its first message, so the agent never works a moment without them. */
export const $draftSessionSettings = atom<null | SessionChoice>(null)

export const isPlainChoice = (choice: null | SessionChoice | undefined) =>
  !choice || (choice.temp == null && choice.temp_hours == null && !choice.net && !choice.blocked?.length && !choice.ask)

/** Throws when they could not be saved: then the first message must not go out. */
export async function applyDraftSessionSettings(storedSessionId: null | string, profile: string): Promise<void> {
  const draft = $draftSessionSettings.get()

  if (!draft || isPlainChoice(draft)) {
    $draftSessionSettings.set(null)

    return
  }

  if (!storedSessionId) {
    throw new Error('The chat has no id yet.')
  }

  await saveSessionSettings(storedSessionId, draft, profile)
  $draftSessionSettings.set(null)
}
