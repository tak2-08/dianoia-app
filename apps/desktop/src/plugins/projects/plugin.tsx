/** Projects: chats about one thing, with the instructions, files and notes they share. */
import {
  type HermesPlugin,
  host,
  PALETTE_AREA,
  type PaletteContribution,
  type RouteContribution,
  ROUTES_AREA,
  SIDEBAR_NAV_AREA,
  type SidebarNavContribution
} from '@hermes/plugin-sdk'

import { PROJECTS_PATH } from '@/app/local-manage/project-actions'
import { projectsTitleFor } from '@/app/local-manage/projects-copy'
import { getRuntimeI18nLocale } from '@/i18n/runtime'

import { ProjectsPage } from './page'

const plugin: HermesPlugin = {
  id: 'projects',
  name: 'Projects',
  description: 'Chats about one thing, with the instructions, files and notes they share.',
  defaultEnabled: true,
  register(ctx) {
    ctx.register({
      id: 'page',
      area: ROUTES_AREA,
      data: { path: PROJECTS_PATH } satisfies RouteContribution,
      render: () => <ProjectsPage />
    })

    const labels = () => {
      const label = projectsTitleFor(getRuntimeI18nLocale())

      return ctx.registerMany([
        {
          id: 'nav',
          area: SIDEBAR_NAV_AREA,
          order: 58,
          data: { codicon: 'folder', label, path: PROJECTS_PATH } satisfies SidebarNavContribution
        },
        {
          id: 'open',
          area: PALETTE_AREA,
          data: {
            id: 'projects.open',
            keywords: ['project', 'projects', 'folder', '프로젝트', '폴더', '지침'],
            label,
            run: () => host.navigate(PROJECTS_PATH)
          } satisfies PaletteContribution
        }
      ])
    }

    let dispose = labels()
    ctx.i18n.onLocaleChange(() => {
      dispose()
      dispose = labels()
    })
  }
}

export default plugin
