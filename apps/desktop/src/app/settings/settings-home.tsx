import { useStore } from '@nanostores/react'
import { type ReactNode } from 'react'
import { useNavigate } from 'react-router'

import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { isOwnBuild } from '@/lib/brand'
import { DOCS_URL } from '@/lib/docs'
import { openExternalLink } from '@/lib/external-link'
import { servedByHermesCloud } from '@/lib/hermes-cloud-host'
import {
  Activity,
  Archive,
  BarChart3,
  Bell,
  Book,
  CloudUpload,
  Cpu,
  ExternalLink,
  FileText,
  Gateway,
  Info,
  Keyboard,
  Link,
  Package,
  Palette,
  Settings2,
  Users,
  Zap
} from '@/lib/icons'
import type { IconComponent } from '@/lib/icons'
import { IS_MAC } from '@/lib/keybinds/combo'
import { Codecs, persistentAtom } from '@/lib/persisted'
import { openCommandPalettePage } from '@/store/command-palette'
import { $activeConnectionId } from '@/store/connections'
import { $knowledgeAtlasAvailable } from '@/store/knowledge-atlas'
import { $activeGatewayProfile } from '@/store/profile'

import { useAgentSettingsEditorCopy } from '../agent-settings/settings-copy'
import { agentSettingsHref } from '../agent-settings/settings-routes'
import { PageHeader } from '../redesign/page-header'
import { PageCard } from '../redesign/page-section'
import { ARTIFACTS_ROUTE, CAPABILITIES_ROUTE, CONNECTIONS_ROUTE, PROFILES_ROUTE, SETTINGS_ROUTE } from '../routes'

import { PLUGINS_NAV_ICON, usePluginSettingsEntries } from './plugin-settings'
import { SettingsContent } from './primitives'
import { redesignSettingsLabels } from './redesign-navigation'
import { redesignNavigationCopy } from './redesign-navigation-copy'
import { SettingsGroup } from './settings-card'
import { type SettingsHomeRowId, useSettingsHomeCopy } from './settings-home-copy'
import { useWebAccessAvailable } from './web-access-share'

/** The one-time "these settings apply to every agent" note stays dismissed across launches. */
export const $settingsHomeBannerDismissed = persistentAtom(
  'hermes.desktop.settingsHomeBannerDismissed',
  false,
  Codecs.bool
)

type Edge = 'first' | 'last' | 'only'

interface HomeRow {
  id: 'atlas' | 'connections' | 'library' | 'market' | 'profiles' | 'web' | SettingsHomeRowId
  label: string
  description: string
  icon: IconComponent
  onSelect: () => void
  external?: boolean
}

interface HomeSection {
  id: string
  title: string
  description?: string
  rows: HomeRow[]
}

/** The pages that gave up their sidebar row, and this build's own tools. */
const KOREAN = {
  apps: '앱과 지식',
  connections: ['연결', 'Gmail, 드라이브 같은 앱과 MCP 서버'],
  market: ['마켓', '플러그인과 스킬 찾기, 번역해서 보기'],
  library: ['라이브러리', '모든 대화에서 만든 파일'],
  profiles: ['프로필', '에이전트별 모델, 말투, 도구'],
  atlas: ['지식 지도', 'Dianoia가 아는 문서를 그림으로 보기'],
  web: ['웹 접속', '휴대폰이나 다른 PC에서 열기'],
  data: '사용량과 데이터',
  about: '버전과 라이선스'
}

const ENGLISH: typeof KOREAN = {
  apps: 'Apps and knowledge',
  connections: ['Connections', 'Apps such as Gmail and Drive, and MCP servers'],
  market: ['Market', 'Find plugins and skills, with translation'],
  library: ['Library', 'Files made in all your chats'],
  profiles: ['Profiles', 'Model, tone and tools of each agent'],
  atlas: ['Knowledge map', 'See the documents Dianoia knows'],
  web: ['Web access', 'Open it from a phone or another PC'],
  data: 'Usage and data',
  about: 'Version and licence'
}

function edgeFor(index: number, count: number): Edge | undefined {
  if (count === 1) {
    return 'only'
  }

  if (index === 0) {
    return 'first'
  }

  return index === count - 1 ? 'last' : undefined
}

function SettingsHomeRow({ description, edge, external, icon: Icon, label, onSelect }: HomeRow & { edge?: Edge }) {
  return (
    <button
      className="global-settings-link-row portal-row-bleed-hover settings-home-row"
      data-edge={edge}
      onClick={onSelect}
      type="button"
    >
      <Icon aria-hidden className="settings-home-row-icon" />
      <span className="global-settings-link-row-text">
        <span className="global-settings-link-row-title">{label}</span>
        <span className="global-settings-link-row-description">{description}</span>
      </span>
      {external ? (
        <ExternalLink aria-hidden className="settings-home-row-trailing" />
      ) : (
        <Codicon aria-hidden name="chevron-right" />
      )}
    </button>
  )
}

function SettingsHomeSearch() {
  const { t } = useI18n()

  return (
    <button
      aria-label={t.settings.search.menuLabel}
      className="settings-home-search"
      onClick={() => openCommandPalettePage('settings')}
      type="button"
    >
      <Codicon aria-hidden name="search" />
      <span className="settings-home-search-label">{t.settings.search.menuPlaceholder}</span>
      <span aria-hidden className="settings-home-search-hint">
        {IS_MAC ? '⌘K' : 'Ctrl K'}
      </span>
    </button>
  )
}

/**
 * The full-page Settings home (HADESK-440): every destination the rail's Settings popover used to
 * list, grouped by what the user is changing, each with one accurate line about where it goes.
 * Detail pages keep their existing routes, layouts and controls; this page is only the entrance.
 */
export function SettingsHome() {
  const { t, locale } = useI18n()
  const copy = useSettingsHomeCopy()
  const labels = redesignSettingsLabels(t, redesignNavigationCopy(locale))
  const editorCopy = useAgentSettingsEditorCopy()
  const dismissed = useStore($settingsHomeBannerDismissed)
  const activeConnectionId = useStore($activeConnectionId)
  const activeProfile = useStore($activeGatewayProfile)
  const pluginEntries = usePluginSettingsEntries()
  const navigate = useNavigate()
  // A Webapp Hermes Cloud serves is backup only: that tab IS a cloud agent (settings/index.tsx).
  const cloudServed = servedByHermesCloud()
  const backupLabel = cloudServed ? t.settings.nav.backupOnly : t.settings.nav.backup

  const openTab = (tab: string) => void navigate(`${SETTINGS_ROUTE}?tab=${tab}`)
  const openProviders = () =>
    void navigate(
      agentSettingsHref(
        {
          connectionId: activeConnectionId,
          profile: activeProfile || 'default'
        },
        'providers'
      )
    )

  const sections: HomeSection[] = [
    {
      id: 'account',
      title: copy.sections.account.title,
      description: copy.sections.account.description,
      rows: [
        {
          id: 'billing',
          label: labels.billing,
          description: copy.rows.billing,
          icon: Users,
          onSelect: () => openTab('billing')
        },
        {
          id: 'usage',
          label: labels.usage,
          description: copy.rows.usage,
          icon: BarChart3,
          onSelect: () => openTab('usage')
        },
        {
          id: 'sessions',
          label: labels.sessions,
          description: copy.rows.sessions,
          icon: Archive,
          onSelect: () => openTab('sessions')
        },
        {
          id: 'backup',
          label: backupLabel,
          description: copy.rows.backup,
          icon: cloudServed ? Archive : CloudUpload,
          onSelect: () => openTab('backup')
        }
      ]
    },
    {
      id: 'models',
      title: copy.sections.models.title,
      description: copy.sections.models.description,
      rows: [
        {
          id: 'models',
          label: copy.modelsRowLabel,
          description: copy.rows.models,
          icon: Cpu,
          onSelect: () => openTab('config:model')
        },
        {
          id: 'providers',
          label: editorCopy.providers,
          description: copy.rows.providers,
          icon: Zap,
          onSelect: openProviders
        }
      ]
    },
    {
      id: 'look',
      title: copy.sections.look.title,
      description: copy.sections.look.description,
      rows: [
        {
          id: 'appearance',
          label: labels['config:appearance'],
          description: copy.rows.appearance,
          icon: Palette,
          onSelect: () => openTab('config:appearance')
        },
        {
          id: 'notifications',
          label: labels.notifications,
          description: copy.rows.notifications,
          icon: Bell,
          onSelect: () => openTab('notifications')
        },
        {
          id: 'keybinds',
          label: labels.keybinds,
          description: copy.rows.keybinds,
          icon: Keyboard,
          onSelect: () => openTab('keybinds')
        }
      ]
    },
    {
      id: 'computers',
      title: copy.sections.computers.title,
      description: copy.sections.computers.description,
      rows: [
        {
          id: 'gateway',
          label: labels.gateway,
          description: copy.rows.gateway,
          icon: Gateway,
          onSelect: () => openTab('gateway')
        },
        {
          id: 'system',
          label: labels.system,
          description: copy.rows.system,
          icon: Activity,
          onSelect: () => openTab('system')
        }
      ]
    },
    {
      id: 'help',
      title: copy.sections.help.title,
      description: copy.sections.help.description,
      rows: [
        {
          id: 'about',
          label: labels.about,
          description: copy.rows.about,
          icon: Info,
          onSelect: () => openTab('about')
        },
        {
          id: 'documentation',
          label: t.catalog.documentation,
          description: copy.rows.documentation,
          icon: Book,
          onSelect: () => void openExternalLink(DOCS_URL),
          external: true
        },
        ...(pluginEntries.length > 0
          ? [
              {
                id: 'plugins' as const,
                label: t.settings.nav.plugins,
                description: copy.rows.plugins,
                icon: PLUGINS_NAV_ICON,
                onSelect: () => openTab('plugins')
              }
            ]
          : []),
        {
          id: 'advanced',
          label: labels['config:advanced'],
          description: copy.rows.advanced,
          icon: Settings2,
          onSelect: () => openTab('config:advanced')
        }
      ]
    }
  ]

  // Dianoia: what left the sidebar comes first, in one place; no account and no website of the original's maker.
  const own = locale.startsWith('ko') ? KOREAN : ENGLISH
  const page = (id: HomeRow['id'], [label, line]: string[], icon: IconComponent, onSelect: () => void): HomeRow => ({
    description: line,
    icon,
    id,
    label,
    onSelect
  })
  const atlasAvailable = useStore($knowledgeAtlasAvailable)
  const webAccess = useWebAccessAvailable()
  const openAtlas = atlasAvailable ? window.hermesDesktop?.openKnowledgeAtlas : undefined

  const shownSections: HomeSection[] = isOwnBuild()
    ? [
        {
          id: 'apps',
          title: own.apps,
          rows: [
            page('connections', own.connections, Link, () => void navigate(CONNECTIONS_ROUTE)),
            page('market', own.market, Package, () => void navigate(CAPABILITIES_ROUTE)),
            page('library', own.library, FileText, () => void navigate(ARTIFACTS_ROUTE)),
            page('profiles', own.profiles, Users, () => void navigate(PROFILES_ROUTE)),
            ...(openAtlas ? [page('atlas', own.atlas, Book, () => void openAtlas())] : []),
            ...(webAccess ? [page('web', own.web, ExternalLink, () => openTab('web-access'))] : [])
          ]
        },
        ...sections.map(({ id, rows, title }) => ({
          id,
          rows: rows
            .filter(row => row.id !== 'billing' && row.id !== 'documentation')
            .map(row => (row.id === 'about' ? { ...row, description: own.about } : row)),
          title: id === 'account' ? own.data : title
        }))
      ]
    : sections

  const description: ReactNode = (
    <span className="settings-home-description">
      <span>{dismissed ? copy.description.dismissed : copy.description.firstVisit}</span>
      {dismissed && (
        <button
          className="settings-home-header-link"
          data-slot="settings-home-agent-settings-link"
          data-testid="settings-home-agent-settings-link"
          onClick={() => void navigate(PROFILES_ROUTE)}
          type="button"
        >
          {copy.agentSettingsLink}
        </button>
      )}
    </span>
  )

  return (
    <>
      <PageHeader
        actions={<SettingsHomeSearch />}
        data-slot="settings-home-heading"
        description={description}
        title={t.commandCenter.settings}
      />
      <SettingsContent>
        <div className="settings-home" data-slot="settings-home" data-testid="settings-home">
          {!dismissed && (
            <section
              aria-label={copy.banner.title}
              className="settings-home-banner"
              data-slot="settings-home-banner"
              data-testid="settings-home-banner"
            >
              <div className="settings-home-banner-copy">
                <p className="settings-home-banner-title">{copy.banner.title}</p>
                <p className="settings-home-banner-body">{copy.banner.body}</p>
              </div>
              <div className="settings-home-banner-actions">
                <Button onClick={() => $settingsHomeBannerDismissed.set(true)} size="sm" type="button" variant="ghost">
                  {copy.banner.dismiss}
                </Button>
                <Button
                  data-slot="settings-home-banner-agent-settings"
                  onClick={() => void navigate(PROFILES_ROUTE)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {copy.banner.agentSettings}
                </Button>
              </div>
            </section>
          )}
          {shownSections.map(section => (
            <SettingsGroup description={section.description} key={section.id} title={section.title}>
              <PageCard className="global-settings-card">
                {section.rows.map((row, index) => (
                  <SettingsHomeRow edge={edgeFor(index, section.rows.length)} key={row.id} {...row} />
                ))}
              </PageCard>
            </SettingsGroup>
          ))}
        </div>
      </SettingsContent>
    </>
  )
}
