import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { getLogins, type Logins, setAutoSignOut, signOutSites } from '@/api/browser-help'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Switch } from '@/components/ui/switch'
import { confirm } from '@/store/confirm'
import { notifyError } from '@/store/notifications'

import { useAssistCopy } from './assist-copy'

const KEY = ['agent-logins'] as const

/** Who is signed in where in the shared browser, with a way out of each. */
export function LoginsPanel() {
  const copy = useAssistCopy()
  const client = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: getLogins, staleTime: 0, retry: 1 })
  const [busy, setBusy] = useState('')
  const [all, setAll] = useState(false)
  const data = query.data

  const run = async (id: string, work: () => Promise<unknown>) => {
    setBusy(id)

    try {
      await work()
      await client.invalidateQueries({ queryKey: KEY })
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy('')
    }
  }

  const auto = (site: string, on: boolean) => void run(site, async () => client.setQueryData<Logins>(KEY, await setAutoSignOut(site, on)))

  if (!data) {
    return <div className="h-32 animate-pulse" />
  }

  return (
    <div className="grid max-h-[26rem] gap-2 overflow-y-auto p-3">
      <p className="text-xs leading-snug text-(--ui-text-tertiary)">{copy.loginsHint}</p>
      <label className="flex items-center justify-between gap-3 rounded-lg bg-(--ui-bg-tertiary) px-3 py-2 text-xs font-medium">
        {copy.autoOutAll}
        <Switch aria-label={copy.autoOutAll} checked={data.auto_out_all} onCheckedChange={on => auto('', on)} />
      </label>
      {data.sites.length === 0 && <p className="py-3 text-center text-xs text-(--ui-text-tertiary)">{copy.loginsEmpty}</p>}
      <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
        {data.sites.map(row => (
          <li className="grid gap-1 py-2" key={row.site}>
            <div className="flex min-w-0 items-center gap-2">
              <Codicon className="shrink-0 text-(--ui-text-tertiary)" name={row.by === 'agent' ? 'hubot' : 'account'} size="0.9rem" />
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate text-[0.8125rem] font-medium">{row.site}</span>
                <span className="text-[0.6875rem] text-(--ui-text-tertiary)">
                  {row.by === 'agent' ? copy.byAgent : row.by === 'shared' ? copy.byShared : row.by === 'user' ? copy.byUser : ''}
                  {row.at > 0 && ` · ${new Date(row.at * 1000).toLocaleString()}`}
                </span>
              </span>
              <Button disabled={busy !== ''} loading={busy === row.site} onClick={() => void run(row.site, () => signOutSites([row.site]))} size="xs" variant="secondary">
                {copy.signOut}
              </Button>
            </div>
            <label className="flex items-center gap-2 pl-6 text-[0.6875rem] text-(--ui-text-tertiary)">
              <Switch aria-label={`${row.site} ${copy.autoOut}`} checked={row.auto_out || data.auto_out_all} disabled={data.auto_out_all} onCheckedChange={on => auto(row.site, on)} />
              {copy.autoOut}
            </label>
          </li>
        ))}
      </ul>
      {!data.running && <p className="text-[0.6875rem] text-(--ui-text-tertiary)">{copy.offline}</p>}
      {data.others.length > 0 && (
        <button className="cursor-pointer border-0 bg-transparent p-0 text-left text-[0.6875rem] text-(--ui-text-tertiary) hover:text-foreground" onClick={() => setAll(!all)} type="button">
          <Codicon name={all ? 'chevron-down' : 'chevron-right'} size="0.7rem" /> {copy.others(data.others.length)}
        </button>
      )}
      {all && (
        <ul className="grid gap-1">
          {data.others.map(row => (
            <li className="flex items-center gap-2 text-xs" key={row.site}>
              <span className="min-w-0 flex-1 truncate">{row.site}</span>
              <Button disabled={busy !== ''} loading={busy === row.site} onClick={() => void run(row.site, () => signOutSites([row.site]))} size="xs" variant="text">
                {copy.signOut}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button
        className="justify-self-end"
        disabled={busy !== ''}
        onClick={async () => {
          if (await confirm({ title: copy.signOutAllConfirm, destructive: true })) {
            void run('*', () => signOutSites(null))
          }
        }}
        size="xs"
        variant="text"
      >
        {copy.signOutAll}
      </Button>
    </div>
  )
}
