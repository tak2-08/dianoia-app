import './projects.css'

import { useStore } from '@nanostores/react'
import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router'

import { useProjectOwner } from '@/app/local-manage/project-actions'
import { useProjectsCopy } from '@/app/local-manage/projects-copy'
import { $portalAgentProjects, agentPortalProjectsFor } from '@/store/portal-projects'
import { syncPortalAgentProjects } from '@/store/portal-projects-sync'
import { $gatewayState } from '@/store/session'

import { ProjectDetail } from './detail'
import { ProjectList } from './list'

export function ProjectsPage() {
  const copy = useProjectsCopy()
  const owner = useProjectOwner()
  const connected = useStore($gatewayState) === 'open'
  const entry = agentPortalProjectsFor(useStore($portalAgentProjects), owner)
  const [params] = useSearchParams()
  const id = params.get('id')
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (connected) {
      void syncPortalAgentProjects(owner)
    }
  }, [connected, owner])

  useEffect(() => {
    // scrollTo may hand back a promise, which React would take for a clean-up
    void stage.current?.scrollTo?.({ top: 0 })
  }, [id])

  return (
    <section aria-label={copy.title} className="projects-page" data-page-surface="">
      <div className="projects-stage page-stage" data-scrolls="" ref={stage}>
        {id ? (
          <ProjectDetail key={id} owner={owner} project={entry.projects.find(project => project.id === id)} />
        ) : (
          <ProjectList owner={owner} projects={entry.projects} />
        )}
      </div>
    </section>
  )
}
