import { saveHermesConfig } from '@/hermes'
import { notifyError } from '@/store/notifications'

/** One switch of the display settings, saved beside whatever else is set. */
export async function saveDisplaySwitch(key: string, value: boolean): Promise<void> {
  try {
    await saveHermesConfig({ display: { [key]: value } })
  } catch (error) {
    notifyError(error, key)
  }
}
