import { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { useI18n } from '@/i18n'

import { PageHeader } from '@/app/redesign/page-header'
import { SegmentedControl } from '@/components/ui/segmented-control'

import { useAgentCenterCopy } from './copy'
import { JobsTab } from './jobs-tab'
import { MemoryTab } from './memory-tab'
import { PermissionsTab } from './permissions-tab'
import { useScreenCopy } from './screen-copy'
import { ScreenTab } from './screen-tab'

type Tab = 'jobs' | 'memory' | 'safety' | 'screen'

export function AgentCenterPage() {
  const copy = useAgentCenterCopy()
  const screenCopy = useScreenCopy()
  const { locale } = useI18n()
  const [params] = useSearchParams()
  const wanted = params.get('tab')
  const [tab, setTab] = useState<Tab>(wanted === 'memory' || wanted === 'safety' || wanted === 'jobs' || wanted === 'screen' ? wanted : 'screen')

  // The floating monitor's "open large" lands here with ?tab=…; follow it while the page is already open.
  useEffect(() => {
    if (wanted === 'screen' || wanted === 'memory' || wanted === 'safety' || wanted === 'jobs') {
      setTab(wanted)
    }
  }, [wanted])

  // The user's browser lives in one place only, its own page in the side menu.
  const navigate = useNavigate()

  useEffect(() => {
    if (wanted === 'browser') {
      navigate('/browser-space', { replace: true })
    }
  }, [navigate, wanted])

  return (
    <section aria-label={copy.title} className="agent-center-page flex h-full min-h-0 flex-col" data-page-surface="">
      <div
        className="page-stage min-h-0 flex-1 overscroll-contain pt-(--portal-page-top) pb-24 max-sm:pt-14"
        data-scrolls=""
      >
        <PageHeader description={copy.subtitle} title={copy.title} />
        <div className="grid gap-5 max-sm:gap-4">
          <SegmentedControl<Tab>
            className="max-sm:w-full"
            onChange={setTab}
            options={[
              { id: 'screen', label: screenCopy.tab },
              { id: 'memory', label: copy.tabs.memory },
              { id: 'safety', label: copy.tabs.safety },
              { id: 'jobs', label: copy.tabs.jobs }
            ]}
            value={tab}
          />
          {tab === 'screen' && <ScreenTab />}
          {tab === 'memory' && <MemoryTab locale={String(locale)} />}
          {tab === 'safety' && <PermissionsTab />}
          {tab === 'jobs' && <JobsTab />}
        </div>
      </div>
    </section>
  )
}
