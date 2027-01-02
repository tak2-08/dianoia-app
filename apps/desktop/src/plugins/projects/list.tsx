import { useStore } from '@nanostores/react'
import { useMemo, useState } from 'react'

import { openNewProject } from '@/app/local-manage/new-project-dialog'
import { openProjectPage, toMillis } from '@/app/local-manage/project-actions'
import { useProjectsCopy } from '@/app/local-manage/projects-copy'
import { PageHeader } from '@/app/redesign/page-header'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { DisclosureCaret } from '@/components/ui/disclosure-caret'
import { EmptyState } from '@/components/ui/empty-state'
import { SearchField } from '@/components/ui/search-field'
import { useI18n } from '@/i18n'
import { relativeTime } from '@/lib/time'
import type { AgentSidebarOwner } from '@/store/agent-sidebar-preferences'
import { $portalProjectTrees } from '@/store/portal-project-trees'
import {
  $portalProjectSessions,
  type PortalProject,
  type PortalProjectBackendSessions,
  portalProjectCacheKey
} from '@/store/portal-projects'
import { setPortalProjectArchivedSynced } from '@/store/portal-projects-sync'
import { agentSidebarKey } from '@/store/agent-sidebar-preferences'

import { ProjectMenu, RenameField } from './parts'

const SEARCH_FROM = 7

export interface ProjectRow {
  chats: number
  project: PortalProject
  used: number
}

/** Cards, last used first. */
export function projectRows(
  projects: readonly PortalProject[],
  input: {
    cache: (project: PortalProject) => PortalProjectBackendSessions | undefined
    lastActive: (project: PortalProject) => number | undefined
    query: string
  }
): ProjectRow[] {
  const needle = input.query.trim().toLowerCase()

  return projects
    .filter(project => `${project.name}\n${project.description ?? ''}`.toLowerCase().includes(needle))
    .map(project => {
      const listed = input.cache(project)
      const newest = listed?.sessions?.reduce((time, row) => Math.max(time, row.last_active || row.started_at || 0), 0)

      return {
        chats: listed?.sessionCount ?? 0,
        project,
        used: Math.max(toMillis(newest), toMillis(input.lastActive(project)), toMillis(project.createdAt))
      }
    })
    .sort((a, b) => b.used - a.used)
}

export function ProjectList({ owner, projects }: { owner: AgentSidebarOwner; projects: readonly PortalProject[] }) {
  const copy = useProjectsCopy()
  const cache = useStore($portalProjectSessions)
  const trees = useStore($portalProjectTrees)[agentSidebarKey(owner)]
  const [query, setQuery] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const active = projects.filter(project => !project.archived)
  const archived = projects.filter(project => project.archived)
  const searchable = active.length >= SEARCH_FROM

  const rows = useMemo(
    () =>
      projectRows(
        projects.filter(project => !project.archived),
        {
          cache: project => cache[portalProjectCacheKey(owner, project.id)],
          lastActive: project => trees?.[project.id]?.node.lastActive,
          query: searchable ? query : ''
        }
      ),
    [cache, owner, projects, query, searchable, trees]
  )

  const create = (
    <Button onClick={() => openNewProject({ owner })}>
      <Codicon aria-hidden name="add" />
      {copy.newProject}
    </Button>
  )

  return (
    <>
      <PageHeader actions={active.length > 0 ? create : undefined} description={copy.subtitle} title={copy.title} />
      {searchable && (
        <div className="mb-4">
          <SearchField
            aria-label={copy.search}
            containerClassName="w-full max-w-80"
            onChange={setQuery}
            placeholder={copy.search}
            value={query}
            variant="box"
          />
        </div>
      )}
      {active.length === 0 ? (
        <EmptyState action={create} description={copy.emptyLine} title={copy.emptyTitle} />
      ) : rows.length === 0 ? (
        <EmptyState
          action={
            <Button onClick={() => setQuery('')} variant="outline">
              {copy.clearSearch}
            </Button>
          }
          title={copy.noMatch}
        />
      ) : (
        <ul className="project-grid">
          {rows.map(row => (
            <ProjectCard key={row.project.id} owner={owner} {...row} />
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <div className="mt-6 grid justify-items-start gap-1">
          <Button aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)} size="sm" variant="ghost">
            <DisclosureCaret open={showArchived} />
            {copy.archived(archived.length)}
          </Button>
          {showArchived && (
            <ul className="grid w-full">
              {archived.map(project => (
                <li className="flex min-h-9 items-center gap-2 ps-2.5" key={project.id}>
                  <span className="min-w-0 flex-1 truncate text-sm text-(--ui-text-secondary)">{project.name}</span>
                  <Button onClick={() => void setPortalProjectArchivedSynced(owner, project, false)} size="sm" variant="ghost">
                    {copy.restore}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  )
}

function ProjectCard({ chats, owner, project, used }: ProjectRow & { owner: AgentSidebarOwner }) {
  const copy = useProjectsCopy()
  const { locale } = useI18n()
  const [renaming, setRenaming] = useState(false)

  return (
    <li className="project-card p-4">
      {!renaming && (
        <button
          aria-label={project.name}
          className="project-card-open"
          onClick={() => openProjectPage(project.id)}
          type="button"
        />
      )}
      <div className="flex items-start gap-2">
        {renaming ? (
          <RenameField className="min-w-0 flex-1" onDone={() => setRenaming(false)} owner={owner} project={project} />
        ) : (
          <>
            <h2 className="min-w-0 flex-1 truncate text-sm leading-7 font-medium">{project.name}</h2>
            <div className="project-card-menu">
              <ProjectMenu onRename={() => setRenaming(true)} owner={owner} project={project} />
            </div>
          </>
        )}
      </div>
      {project.description && (
        <p className="mt-0.5 line-clamp-2 text-sm break-words text-(--ui-text-secondary)">{project.description}</p>
      )}
      <p className="mt-auto pt-3 text-xs text-(--ui-text-tertiary)">
        {chats > 0 ? copy.chats(chats) : copy.noChats} · {relativeTime(used, Date.now(), String(locale))}
      </p>
    </li>
  )
}
