import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { getInternet, type InternetSettings, type NetChoice, saveInternet } from '@/api/agent-screen'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { notifyError } from '@/store/notifications'

import { useLimitsCopy } from './limits-copy'
import { SiteList } from './net-editor'
import { Card, mono, Row } from './ui'

function Choice({ data, kind, save }: { data: InternetSettings; kind: 'browser' | 'sandbox'; save: (choice: NetChoice) => void }) {
  const copy = useLimitsCopy()
  const choice = data[kind]
  const set = (change: Partial<NetChoice>) => save({ ...choice, ...change })

  return (
    <div className="grid gap-3">
      <SegmentedControl
        className="max-sm:w-full"
        onChange={mode => set({ mode })}
        options={(['all', 'list', 'none'] as const).map(id => ({ id, label: copy.modes[id] }))}
        value={choice.mode}
      />
      {choice.mode === 'list' && (
        <>
          <SiteList domains={choice.domains} onChange={domains => set({ domains })} />
          <div className="grid divide-y divide-(--ui-stroke-tertiary)">
            {kind === 'sandbox' && (
              <Row hint={copy.packagesHint} label={copy.packages}>
                <Switch aria-label={copy.packages} checked={choice.packages} onCheckedChange={packages => set({ packages })} />
              </Row>
            )}
            <Row hint={data.plugins.length ? data.plugins.map(row => `${row.name}: ${row.domains.join(', ')}`).join(' · ') : copy.pluginsNone} label={copy.plugins}>
              <Switch aria-label={copy.plugins} checked={choice.plugins} onCheckedChange={plugins => set({ plugins })} />
            </Row>
            {kind === 'browser' && (
              <Row hint={copy.strictHint} label={copy.strict}>
                <Switch aria-label={copy.strict} checked={choice.strict} onCheckedChange={strict => set({ strict })} />
              </Row>
            )}
          </div>
        </>
      )}
      {kind === 'sandbox' && choice.mode === 'list' && data.denied.length > 0 && (
        <div className="grid gap-1">
          <h4 className="text-xs text-(--ui-text-tertiary)">{copy.denied}</h4>
          <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
            {data.denied
              .filter(row => !choice.domains.includes(row.host))
              .map(row => (
                <li className="flex items-center gap-2 py-1" key={row.host}>
                  <span className={`${mono} min-w-0 flex-1`}>{row.host}</span>
                  <Button onClick={() => set({ domains: [...choice.domains, row.host] })} size="xs" variant="text">
                    {copy.allow}
                  </Button>
                </li>
              ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export function InternetCard({ profile, who }: { profile: string; who: string }) {
  const copy = useLimitsCopy()
  const client = useQueryClient()
  const key = ['ac-internet', profile]
  const query = useQuery({ queryKey: key, queryFn: () => getInternet(profile), staleTime: 0 })

  const save = useMutation({
    mutationFn: (change: Parameters<typeof saveInternet>[1]) => saveInternet(profile, change),
    onError: error => notifyError(error, copy.failed),
    onSuccess: data => client.setQueryData(key, data)
  })

  if (!query.data) {
    return null
  }

  const part = 'grid gap-2.5 border-t border-(--ui-stroke-tertiary) pt-3.5'

  return (
    <Card hint={copy.internetHint} title={copy.internet}>
      <section className={part}>
        <header>
          <h3 className="text-sm font-semibold">{copy.browserTitle}</h3>
          <p className="text-xs text-(--ui-text-tertiary)">{copy.browserHint(who)}</p>
        </header>
        <Choice data={query.data} kind="browser" save={browser => save.mutate({ browser })} />
      </section>
      <section className={part}>
        <header>
          <h3 className="text-sm font-semibold">{copy.sandboxTitle}</h3>
          <p className="text-xs text-(--ui-text-tertiary)">{copy.sandboxHint}</p>
        </header>
        <Choice data={query.data} kind="sandbox" save={sandbox => save.mutate({ sandbox })} />
      </section>
      <p className="border-t border-(--ui-stroke-tertiary) pt-3 text-xs text-(--ui-text-tertiary)">{copy.pcNote}</p>
    </Card>
  )
}
