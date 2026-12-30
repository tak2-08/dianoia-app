import { isOwnBuild } from '@/lib/brand'
import { translateNow } from '@/i18n'
import { $requestedLocale, getRuntimeI18nLocale } from '@/i18n/runtime'
import { notify } from '@/store/notifications'

// Where a person gets help with a crash they cannot explain. Opening it sends nothing.
export const CRASH_HELP_URL = 'https://github.com/NousResearch/hermes-agent/issues'

type CrashRecoveryNotice = Awaited<
  ReturnType<NonNullable<NonNullable<Window['hermesDesktop']>['takeCrashRecoveryNotices']>>
>[number]

function showNotice(notice: CrashRecoveryNotice) {
  const desktop = window.hermesDesktop
  const renderer = notice.kind === 'renderer-recovered'

  const message = renderer
    ? [
        translateNow('boot.crashNotice.rendererMessage', notice.reason),
        notice.reason === 'killed' ? translateNow('boot.crashNotice.killedHint') : null
      ]
        .filter(Boolean)
        .join(' ')
    : translateNow('boot.crashNotice.uncleanMessage')

  notify({
    id: `crash-recovery-${notice.kind}`,
    kind: 'warning',
    title: translateNow(renderer ? 'boot.crashNotice.rendererTitle' : 'boot.crashNotice.uncleanTitle'),
    message,
    detail: translateNow('boot.crashNotice.nextSteps'),
    // Restoring the last chat clears transient notifications during startup.
    persistent: true,
    durationMs: 0,
    action: {
      label: translateNow('boot.crashNotice.openLogs'),
      onClick: () => void desktop?.revealLogs?.().catch(() => undefined)
    },
    secondaryAction: isOwnBuild()
      ? undefined
      : {
          label: translateNow('boot.crashNotice.getHelp'),
          onClick: () => void desktop?.openExternal?.(CRASH_HELP_URL)
        }
  })
}

/** A language pack (e.g. Korean) arrives after first paint; wait for it (at most ~15 s) so the notice is not stuck in English. */
async function waitForLocalePack(): Promise<void> {
  for (let i = 0; i < 60; i += 1) {
    const wanted = $requestedLocale.get()

    if (!wanted || getRuntimeI18nLocale() === wanted) {
      return
    }

    await new Promise(resolve => setTimeout(resolve, 250))
  }
}

/** Ask the main process once per renderer load what Hermes recovered from, and say so. */
export async function showCrashRecoveryNotices(): Promise<void> {
  const take = window.hermesDesktop?.takeCrashRecoveryNotices

  if (typeof take !== 'function') {
    return
  }

  try {
    // Switching the PC off or ending the app looks the same as a crash to the next start, and nothing was lost. It
    // stays in the log; only a window that broke down while it was used is worth a word.
    const notices = (await take()).filter(notice => !isOwnBuild() || notice.kind !== 'previous-run-unclean')

    if (notices.length) {
      await waitForLocalePack()
    }

    for (const notice of notices) {
      showNotice(notice)
    }
  } catch {
    // A missing handler (older main process) only costs the notice.
  }
}
