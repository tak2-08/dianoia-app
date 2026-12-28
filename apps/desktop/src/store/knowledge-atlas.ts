import { atom, onMount } from 'nanostores'

/** Whether this PC has the Dianoia model and its knowledge base, so the knowledge map has something to show. Asked
 *  again when the window gets focus: the model's drive can come and go, and either part can be installed meanwhile. */
export const $knowledgeAtlasAvailable = atom(false)

onMount($knowledgeAtlasAvailable, () => {
  const ask = () => {
    void window.hermesDesktop?.knowledgeAtlasAvailable?.().then(
      available => $knowledgeAtlasAvailable.set(available),
      () => $knowledgeAtlasAvailable.set(false)
    )
  }

  ask()
  window.addEventListener('focus', ask)

  return () => window.removeEventListener('focus', ask)
})
