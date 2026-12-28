import { Codecs, persistentAtom } from '@/lib/persisted'

/** The agent work panel keeps the proportions of the screen it shows (its size stays free). */
export const $panelKeepRatio = persistentAtom('hermes.workPanel.keepRatio', true, Codecs.bool)
