import { useStore } from '@nanostores/react'

import { useSessionView } from '@/app/chat/session-view'
import { CopyButton } from '@/components/ui/copy-button'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import type { ArtifactDetection } from '@/lib/artifact-detect'
import { sanitizeLanguageTag } from '@/lib/markdown-code'
import { openArtifact, upsertArtifact } from '@/store/artifacts'

const NAMES: Record<string, string> = {
  bash: 'Bash',
  bat: 'Batch',
  c: 'C',
  console: 'Console',
  cpp: 'C++',
  cs: 'C#',
  csharp: 'C#',
  css: 'CSS',
  csv: 'CSV',
  dockerfile: 'Dockerfile',
  go: 'Go',
  html: 'HTML',
  ini: 'INI',
  java: 'Java',
  javascript: 'JavaScript',
  js: 'JavaScript',
  json: 'JSON',
  jsx: 'JSX',
  kotlin: 'Kotlin',
  latex: 'LaTeX',
  markdown: 'Markdown',
  md: 'Markdown',
  php: 'PHP',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  py: 'Python',
  python: 'Python',
  r: 'R',
  rb: 'Ruby',
  rs: 'Rust',
  ruby: 'Ruby',
  rust: 'Rust',
  sh: 'Shell',
  shell: 'Shell',
  sql: 'SQL',
  svg: 'SVG',
  swift: 'Swift',
  toml: 'TOML',
  ts: 'TypeScript',
  tsx: 'TSX',
  typescript: 'TypeScript',
  xml: 'XML',
  yaml: 'YAML',
  yml: 'YAML'
}

const PLAIN = new Set(['', 'plain', 'plaintext', 'text', 'txt', 'unknown'])

/** A fence's language as people write it; '' for plain text. */
export function languageName(language: string | undefined): string {
  const tag = sanitizeLanguageTag(language || '')

  return PLAIN.has(tag) ? '' : (NAMES[tag] ?? tag)
}

/** What a block is called beside the chat: its own first line, so two blocks in one language stay two. */
export function blockTitle(code: string, fallback: string): string {
  const line = code
    .split('\n')
    .map(text => text.replace(/^\s*(?:<!--|\/\*+|\/\/+|#+!?|--+|;+)?\s*/, '').replace(/\s*(?:-->|\*\/)\s*$/, ''))
    .find(text => /[\p{L}\p{N}]/u.test(text))

  return line ? (line.length > 48 ? `${line.slice(0, 47)}…` : line) : fallback
}

const BUTTON =
  'grid size-7 shrink-0 cursor-pointer place-items-center rounded-md p-0 text-(--ui-text-tertiary) transition-colors hover:bg-(--chrome-action-hover) hover:text-foreground'

interface CodeBlockHeadProps {
  beside: boolean
  code: string
  copyText: () => string
  language?: string
}

/** The line over a code block: its language, and the buttons that open it beside the chat and copy it. */
export function CodeBlockHead({ beside, code, copyText, language }: CodeBlockHeadProps) {
  const { locale, t } = useI18n()
  const korean = locale.startsWith('ko')
  const name = languageName(language)

  return (
    <div className="flex h-8 items-center gap-0.5 ps-3 pe-1 text-xs text-(--ui-text-tertiary)" data-slot="code-block-head">
      <span className="min-w-0 flex-1 truncate">{name || (korean ? '텍스트' : 'Text')}</span>
      {beside && <OpenBeside code={code} label={korean ? '옆에서 보기' : 'Open beside the chat'} language={language} name={name} />}
      <CopyButton
        appearance="inline"
        className={BUTTON}
        iconClassName="size-3.5"
        label={t.assistant.tool.copyCode}
        showLabel={false}
        text={copyText}
      />
    </div>
  )
}

function OpenBeside({ code, label, language, name }: { code: string; label: string; language?: string; name: string }) {
  const view = useSessionView()
  const transcript = useStore(view.$transcriptStoredId)
  const runtime = useStore(view.$runtimeId)
  const stored = useStore(view.$storedId)
  const sessionId = transcript || runtime || stored

  if (!sessionId) {
    return null
  }

  const open = () => {
    const tag = sanitizeLanguageTag(language || '')

    const detection: ArtifactDetection = {
      kind: tag === 'html' || tag === 'svg' ? tag : 'code',
      language: tag,
      title: blockTitle(code, name || label)
    }

    const added = upsertArtifact(sessionId, detection, code)

    if (added) {
      const version = added.record.versions.findIndex(candidate => candidate.content === code.trim())

      openArtifact(added.artifactId, version < 0 ? undefined : version)
    }
  }

  return (
    <Tip label={label}>
      <button aria-label={label} className={BUTTON} onClick={open} type="button">
        <Codicon name="split-horizontal" size="0.875rem" />
      </button>
    </Tip>
  )
}
