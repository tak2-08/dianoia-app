import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useMemo, useState } from 'react'

import { CompactMarkdown } from '@/components/chat/compact-markdown'
import { PageLoader } from '@/components/page-loader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { getSkillContent, type ProfileScope, profileScopeKey, setSkillLocked } from '@/hermes'
import { useI18n } from '@/i18n'
import { Lock, LockOpen } from '@/lib/icons'
import { queryClient } from '@/lib/query-client'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'
import { usePortalShell } from '@/store/shell-variant'
import type { SkillInfo } from '@/types/hermes'

import { parseFrontmatter } from './frontmatter'
import { isEditableProvenance } from './skill-provenance'
import { skillsQueryKey } from './skills-data'
import { DeleteSkillButton, SkillFiles } from '@/app/local-manage/skill-files'
import { TranslateLink, useTranslatedMarkdown } from '@/app/local-manage/translate'

export function SkillDetail({
  editing = false,
  editLoading = false,
  editor,
  onArchive,
  onEdit,
  profile,
  skill
}: {
  editing?: boolean
  editLoading?: boolean
  /** Inline editor surface (dialog views): replaces the read-only SKILL.md body right below the action row. */
  editor?: ReactNode
  onArchive: () => void
  onEdit: () => void
  profile?: ProfileScope
  skill: SkillInfo
}) {
  const { t } = useI18n()
  const redesign = usePortalShell()
  // Origin only, never mutability: external mounts stay editable in place —
  // see ./skill-provenance (commit 8c8fc6c1ec).
  const editable = isEditableProvenance(skill.provenance)

  // The FULL skill — frontmatter metadata + complete SKILL.md body — for any
  // provenance, scoped to the Capabilities profile selector. The row list only
  // carries name/description; the pane shows the whole thing.
  const contentQuery = useQuery({
    queryKey: ['skill-content', skill.name, profileScopeKey(profile)],
    queryFn: () => getSkillContent(skill.name, profile),
    staleTime: 60_000
  })

  // Lock is a user declaration against AGENT edits — offered for every provenance
  // (bundled/hub/external can be locked too) and never blocks the user's own edits.
  const locked = Boolean(skill.locked)
  const [lockPending, setLockPending] = useState(false)

  const setLocked = (name: string, next: boolean) =>
    queryClient.setQueryData<SkillInfo[]>(skillsQueryKey(profile), current =>
      current?.map(row => (row.name === name ? { ...row, locked: next } : row))
    )

  const toggleLock = async () => {
    if (lockPending) {
      return
    }

    const { name } = skill
    const next = !locked
    setLockPending(true)
    await queryClient.cancelQueries({ queryKey: skillsQueryKey(profile), exact: true })
    setLocked(name, next)

    try {
      await setSkillLocked(name, next, profile)
    } catch (err) {
      setLocked(name, !next)
      notifyError(err, t.skills.failedToUpdate(name))
    } finally {
      setLockPending(false)
      void queryClient.invalidateQueries({ queryKey: skillsQueryKey(profile), exact: true })
    }
  }

  const parsed = useMemo(
    () => (contentQuery.data ? parseFrontmatter(contentQuery.data.content) : null),
    [contentQuery.data]
  )

  const body = useTranslatedMarkdown(parsed?.body.trim() ?? '')

  return (
    <>
      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          {editable && (
            <>
              <Button
                aria-pressed={editing}
                className={cn(editing && 'text-foreground')}
                disabled={editLoading}
                onClick={onEdit}
                size="xs"
                variant="outline"
              >
                {t.skills.edit}
              </Button>
              <Button className="text-destructive hover:text-destructive" onClick={onArchive} size="xs" variant="outline">
                {t.skills.archive}
              </Button>
            </>
          )}
          {skill.provenance !== 'hub' && skill.provenance !== 'external' && (
            <DeleteSkillButton
              name={skill.name}
              onDeleted={() => void queryClient.invalidateQueries({ queryKey: skillsQueryKey(profile), exact: true })}
              profile={profile}
            />
          )}
          <Button
            aria-pressed={locked}
            className={cn(locked && 'text-foreground')}
            data-slot="skill-lock-toggle"
            disabled={lockPending}
            onClick={() => void toggleLock()}
            size="xs"
            variant="outline"
          >
            {locked ? <Lock /> : <LockOpen />}
            {locked ? t.skills.locked : t.skills.lock}
          </Button>
        </div>
        <p className="text-xs text-(--ui-text-tertiary)">{locked ? t.skills.lockHint : t.skills.unlockedHint}</p>
      </div>
      <SkillFiles editable={skill.provenance !== 'hub'} name={skill.name} profile={profile} />
      {!editor && parsed?.body.trim() ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TranslateLink state={body} />
        </div>
      ) : null}
      {editor ??
        (contentQuery.isLoading ? (
          redesign ? (
            <SkillBodySkeleton />
          ) : (
            <PageLoader className="h-40" label={t.skills.loading} />
          )
        ) : parsed && redesign ? (
          // SKILL.md is markdown: the redesign reads it as a document, in the dialog's own type scale.
          <div data-selectable-text="true">
            <CompactMarkdown className="capability-markdown" text={body.text || t.skills.noDescription} />
          </div>
        ) : parsed ? (
          <pre
            className="overflow-auto whitespace-pre-wrap wrap-break-word font-mono text-[0.68rem] leading-relaxed text-(--ui-text-secondary)"
            data-selectable-text="true"
          >
            {body.text || t.skills.noDescription}
          </pre>
        ) : null)}
    </>
  )
}

/** Lines a skill body reserves while it loads. */
const BODY_LINES = [90, 100, 96, 70, 100, 84]

function SkillBodySkeleton() {
  return (
    <div aria-busy="true" className="grid gap-2">
      {BODY_LINES.map((width, index) => (
        <Skeleton className="h-3.5" key={index} style={{ width: `${width}%` }} />
      ))}
    </div>
  )
}
