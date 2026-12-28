/**
 * Agent Center — one page for the things you do *around* the agent: watch and take over its browser,
 * set what it may do without asking, see what runs in the background, approve a plan before it
 * builds, and start a deep-research run. Everything is plain files and existing Hermes features;
 * nothing here adds to the system prompt.
 */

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

import { COMPOSER_AREAS } from '@/app/chat/composer/contrib'

import { agentCenterTitleFor } from './copy'
import { getRuntimeI18nLocale } from '@/i18n/runtime'

import { BrowserPage } from './browser-page'
import { AgentCenterPage } from './page'
import { SessionSettingsButton } from './session-settings'

const PATH = '/agent-center'
const BROWSER_PATH = '/browser-space'

const plugin: HermesPlugin = {
  id: 'agent-center',
  name: 'Agent Center',
  description: 'Watch and take over the agent browser, approval rules, background activity, plans and deep research.',
  defaultEnabled: true,
  register(ctx) {
    ctx.registerMany([
      { id: 'page', area: ROUTES_AREA, data: { path: PATH } satisfies RouteContribution, render: () => <AgentCenterPage /> },
      { id: 'browser-page', area: ROUTES_AREA, data: { path: BROWSER_PATH } satisfies RouteContribution, render: () => <BrowserPage /> },
      { id: 'chat-settings', area: COMPOSER_AREAS.leading, render: () => <SessionSettingsButton /> }
    ])

    const labels = () =>
      ctx.registerMany([
        {
          id: 'nav',
          area: SIDEBAR_NAV_AREA,
          order: 60,
          data: { codicon: 'tools', label: agentCenterTitleFor(getRuntimeI18nLocale()), path: PATH } satisfies SidebarNavContribution
        },
        {
          id: 'browser-nav',
          area: SIDEBAR_NAV_AREA,
          order: 59,
          data: {
            codicon: 'globe',
            label: getRuntimeI18nLocale().startsWith('ko') ? '내 브라우저' : 'My browser',
            path: BROWSER_PATH
          } satisfies SidebarNavContribution
        },
        {
          id: 'open',
          area: PALETTE_AREA,
          data: {
            id: 'agent-center.open',
            label: agentCenterTitleFor(getRuntimeI18nLocale()),
            keywords: ['agent-center', 'browser', 'memory', 'permissions', 'research', '에이전트 센터', '브라우저', '기억', '권한'],
            run: () => host.navigate(PATH)
          } satisfies PaletteContribution
        }
      ])

    let dispose = labels()
    ctx.i18n.onLocaleChange(() => {
      dispose()
      dispose = labels()
    })
  }
}

export default plugin
