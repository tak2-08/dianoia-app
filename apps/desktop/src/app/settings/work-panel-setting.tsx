import { useStore } from '@nanostores/react'

import { useScreenCopy } from '@/plugins/agent-center/screen-copy'
import { $panelKeepRatio } from '@/store/work-panel'

import { ToggleRow } from './primitives'
import { SettingsCard } from './settings-card'

/** Device-local: how the small live view of the agent's screen is shaped. */
export function WorkPanelSetting() {
  const copy = useScreenCopy()
  const keep = useStore($panelKeepRatio)

  return (
    <SettingsCard>
      <ToggleRow checked={keep} description={copy.keepRatioHint} label={copy.keepRatio} onChange={on => $panelKeepRatio.set(on)} />
    </SettingsCard>
  )
}
