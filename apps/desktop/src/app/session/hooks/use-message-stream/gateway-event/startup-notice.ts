import { isOwnBuild } from '@/lib/brand'
import type { AgentNoticePayload } from '@/store/agent-notices'

interface Rule {
  text: RegExp
  en: (name: string) => string
  ko: (name: string) => string
}

// The lines a start-up check leaves for the next turn (hermes_cli/plugins_cadence.py, agent/agent_init_plugin_deps.py),
// written for a terminal: said here without commands. Group 1 is the plugin, group 2 the reason.
const RULES: readonly Rule[] = [
  {
    text: /^Plugin update for (\S+) needs your review;.*?(?:\((.*)\))?$/s,
    en: name => `The update for the plugin ${name} waits for your approval. Nothing has changed yet.`,
    ko: name => `${name} 플러그인 업데이트는 확인이 필요해요. 아직 바뀐 것은 없어요.`
  },
  {
    text: /^Plugin update for (\S+) needs a newer \w+;.*?(?:\((.*)\))?$/s,
    en: name => `The update for the plugin ${name} needs a newer version of this app. Nothing has changed.`,
    ko: name => `${name} 플러그인 업데이트에는 더 새로운 앱이 필요해요. 바뀐 것은 없어요.`
  },
  {
    text: /^Plugin update for (\S+) could not be applied.*?(?:\((.*)\))?$/s,
    en: name => `The plugin ${name} could not be updated.`,
    ko: name => `${name} 플러그인을 업데이트하지 못했어요.`
  },
  {
    text: /^⚠ Plugin '([^']+)' is (?:enabled but|loaded but).*?\(([^)]*)\)/s,
    en: name => `The plugin ${name} does not work: programs it needs are missing.`,
    ko: name => `${name} 플러그인이 동작하지 않아요. 필요한 프로그램이 빠져 있어요.`
  }
]

const SILENT = /^✓ Plugins updated automatically\b|^This profile has Codex native compaction turned off\b/

/** A start-up line as this app says it; null when it is not worth a notice. Everything else passes as it came. */
export function readableNotice(notice: AgentNoticePayload | undefined, locale: string): AgentNoticePayload | null | undefined {
  const text = notice?.text?.trim()

  if (!isOwnBuild() || !notice?.key?.startsWith('startup-warning.') || !text) {
    return notice
  }

  if (SILENT.test(text)) {
    return null
  }

  for (const rule of RULES) {
    const match = rule.text.exec(text)

    if (match) {
      // The reason stays one click away; it can name a command, so without one there is nothing to open.
      return { ...notice, detail: match[2], text: (locale.startsWith('ko') ? rule.ko : rule.en)(match[1]!) }
    }
  }

  return notice
}
