import { useStore } from '@nanostores/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

import { getTogetherSetting, saveTogetherSetting } from '@/api/agent-screen'
import { getProfiles } from '@/api/profiles'
import { forgetPermission, getSafety, type Safety, saveSafety, type SafetyChange } from '@/api/local-manage'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Codicon } from '@/components/ui/codicon'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { revealDesktopPath, selectDesktopPaths } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { confirm } from '@/store/confirm'
import { notifyError } from '@/store/notifications'
import { $activeGatewayProfile } from '@/store/profile'

import { DENY_GROUPS, PRESETS, type PresetId, useAgentCenterCopy } from './copy'
import { InternetCard } from './internet-card'
import { useLimitsCopy } from './limits-copy'
import { useScreenCopy } from './screen-copy'
import { PlaybookCard } from './teach'
import { Card, mono, Row } from './ui'

const groupOn = (deny: string[], patterns: readonly string[]) => patterns.every(p => deny.includes(p))
const groupedPatterns = new Set<string>(DENY_GROUPS.flatMap(group => group.patterns))
const allGroupPatterns = DENY_GROUPS.flatMap(group => [...group.patterns])

const presetOf = (safety: Safety): null | PresetId =>
  (Object.entries(PRESETS).find(([, p]) => p.mode === safety.mode && p.cron_mode === safety.cron_mode)?.[0] as PresetId) ?? null

const isRecommended = (safety: Safety) =>
  presetOf(safety) === 'balanced' && safety.workspace.enabled && groupOn(safety.deny, allGroupPatterns)

type Apply = (change: SafetyChange) => void

function Presets({ apply, safety }: { apply: Apply; safety: Safety }) {
  const copy = useAgentCenterCopy()
  const current = presetOf(safety)

  const choose = async (id: PresetId) => {
    if (id === 'free' && !(await confirm({ title: copy.offWarn, destructive: true }))) {
      return
    }

    apply({ ...PRESETS[id] })
  }

  return (
    <Card title={copy.presetTitle}>
      <div className="grid grid-cols-3 gap-2 max-sm:grid-cols-1" role="radiogroup">
        {(Object.keys(PRESETS) as PresetId[]).map(id => {
          const on = current === id

          return (
            <button
              aria-checked={on}
              className={cn(
                'grid content-start gap-1 rounded-lg p-3 text-left transition-colors',
                on ? 'bg-primary/10 ring-2 ring-primary' : 'bg-(--ui-bg-tertiary) hover:bg-(--chrome-action-hover)'
              )}
              key={id}
              onClick={() => void choose(id)}
              role="radio"
              type="button"
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                {copy.presets[id].name}
                {id === 'balanced' && (
                  <span className="rounded-full bg-primary/15 px-1.5 py-px text-[0.65rem] font-medium text-primary">{copy.recommended}</span>
                )}
              </span>
              <span className="text-[0.8125rem] leading-snug text-(--ui-text-secondary)">{copy.presets[id].text}</span>
            </button>
          )
        })}
      </div>
      {!isRecommended(safety) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-[0.8125rem] text-(--ui-text-tertiary)">
          <span>{copy.customSettings}</span>
          <Button
            className="max-sm:h-10"
            onClick={() =>
              apply({ ...PRESETS.balanced, workspace_enabled: true, deny: [...allGroupPatterns, ...safety.deny.filter(p => !groupedPatterns.has(p))] })
            }
            size="sm"
            variant="secondary"
          >
            {copy.resetRecommended}
          </Button>
        </div>
      )}
    </Card>
  )
}

function WorkFolder({ apply, safety }: { apply: Apply; safety: Safety }) {
  const copy = useAgentCenterCopy()
  const ws = safety.workspace

  const addRoot = (folder: string) => {
    if (folder && !ws.extra_roots.includes(folder)) {
      apply({ extra_roots: [...ws.extra_roots, folder] })
    }
  }

  const pick = async () => {
    try {
      const [dir] = await selectDesktopPaths({ directories: true, multiple: false, title: copy.pickFolderTitle })

      if (dir) {
        addRoot(dir)
      }
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  return (
    <Card
      action={
        <Button onClick={() => void revealDesktopPath(ws.work_dir).catch(error => notifyError(error, copy.failed))} size="xs" variant="text">
          {copy.openFolder}
        </Button>
      }
      hint={copy.folderHint}
      title={copy.folderTitle}
    >
      <div className="flex items-center gap-2 rounded-lg bg-(--ui-bg-tertiary) px-3 py-2">
        <Codicon className="shrink-0 text-(--ui-text-tertiary)" name="folder-opened" size="1rem" />
        <span className={cn(mono, 'min-w-0 flex-1')}>{ws.work_dir}</span>
      </div>
      <Row label={copy.askOutside}>
        <Switch checked={ws.enabled} onCheckedChange={checked => apply({ workspace_enabled: checked })} />
      </Row>
      {ws.extra_roots.length > 0 && (
        <div className="grid gap-1">
          <div className="text-xs text-(--ui-text-tertiary)">{copy.allowedFolders}</div>
          <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
            {ws.extra_roots.map(root => (
              <li className="flex items-center gap-2 py-1.5" key={root}>
                <span className={cn(mono, 'min-w-0 flex-1')}>{root}</span>
                <Button
                  aria-label={copy.remove}
                  className="max-sm:size-10"
                  onClick={() => apply({ extra_roots: ws.extra_roots.filter(item => item !== root) })}
                  size="icon-sm"
                  variant="ghost"
                >
                  <Codicon name="close" size="0.85rem" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <Button className="max-sm:h-11 max-sm:w-full" onClick={() => void pick()} size="sm" variant="secondary">
          <Codicon name="add" size="0.85rem" />
          {copy.addFolder}
        </Button>
      </div>
    </Card>
  )
}

function BlockedFolders({ apply, safety }: { apply: Apply; safety: Safety }) {
  const copy = useLimitsCopy()
  const blocked = safety.workspace.blocked_roots

  const pick = async () => {
    try {
      const [folder] = await selectDesktopPaths({ directories: true, multiple: false, title: copy.pickBlocked })

      if (folder && !blocked.includes(folder)) {
        apply({ blocked_roots: [...blocked, folder] })
      }
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  return (
    <Card hint={copy.blockedHint} title={copy.blockedTitle}>
      {blocked.length > 0 && (
        <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
          {blocked.map(folder => (
            <li className="flex items-center gap-2 py-1.5" key={folder}>
              <Codicon className="shrink-0 text-(--ui-text-tertiary)" name="circle-slash" size="0.9rem" />
              <span className={cn(mono, 'min-w-0 flex-1')}>{folder}</span>
              <Button
                aria-label={copy.remove}
                className="max-sm:size-10"
                onClick={() => apply({ blocked_roots: blocked.filter(item => item !== folder) })}
                size="icon-sm"
                variant="ghost"
              >
                <Codicon name="close" size="0.85rem" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button className="max-sm:h-11 max-sm:w-full" onClick={() => void pick()} size="sm" variant="secondary">
          <Codicon name="add" size="0.85rem" />
          {copy.blockFolder}
        </Button>
      </div>
    </Card>
  )
}

function Details({ apply, profile, safety }: { apply: Apply; profile: string; safety: Safety }) {
  const copy = useAgentCenterCopy()
  const client = useQueryClient()
  const [custom, setCustom] = useState('')
  const mine = safety.deny.filter(pattern => !groupedPatterns.has(pattern))

  const forget = useMutation({
    mutationFn: (key: string) => forgetPermission(key, profile),
    onError: error => notifyError(error, copy.failed),
    onSuccess: data => client.setQueryData(['ac-safety', profile], data)
  })

  const toggle = (patterns: readonly string[], on: boolean) =>
    apply({ deny: on ? safety.deny.filter(p => !patterns.includes(p)) : [...safety.deny, ...patterns.filter(p => !safety.deny.includes(p))] })

  return (
    <details className="group rounded-xl bg-(--ui-bg-card)">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium max-sm:px-3.5 [&::-webkit-details-marker]:hidden">
        <Codicon className="transition-transform group-open:rotate-90" name="chevron-right" size="0.9rem" />
        {copy.more}
      </summary>
      <div className="grid gap-5 px-4 pb-4 max-sm:px-3.5">
        <section className="grid gap-1">
          <h3 className="text-sm font-semibold">{copy.denyTitle}</h3>
          <p className="text-xs text-(--ui-text-tertiary)">{copy.denyHint}</p>
          <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
            {DENY_GROUPS.map(group => {
              const on = groupOn(safety.deny, group.patterns)

              return (
                <li key={group.id}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 py-1.5">
                    <Checkbox checked={on} onCheckedChange={() => toggle(group.patterns, on)} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm leading-snug">{copy.deny[group.id].name}</span>
                      <span className="block font-mono text-xs text-(--ui-text-tertiary)">{copy.deny[group.id].text}</span>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
          {mine.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 pt-1">
              {mine.map(pattern => (
                <li className="inline-flex items-center gap-1 rounded-full bg-(--ui-bg-tertiary) py-1 pr-1 pl-2.5 font-mono text-xs" key={pattern}>
                  {pattern}
                  <button
                    aria-label={copy.remove}
                    className="grid size-5 place-items-center rounded-full hover:bg-(--chrome-action-hover) max-sm:size-7"
                    onClick={() => apply({ deny: safety.deny.filter(item => item !== pattern) })}
                    type="button"
                  >
                    <Codicon name="close" size="0.7rem" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex gap-1.5 pt-1"
            onSubmit={event => {
              event.preventDefault()
              const value = custom.trim()

              if (value && !safety.deny.includes(value)) {
                apply({ deny: [...safety.deny, value] })
              }

              setCustom('')
            }}
          >
            <Input
              aria-label={copy.customDeny}
              className="min-w-0 flex-1 font-mono max-sm:h-10 max-sm:text-base"
              onChange={event => setCustom(event.target.value)}
              placeholder={`${copy.customDeny} — ${copy.customDenyPlaceholder}`}
              value={custom}
            />
            <Button className="max-sm:h-10" disabled={!custom.trim()} size="sm" type="submit" variant="secondary">
              {copy.add}
            </Button>
          </form>
        </section>
        {safety.remembered.length > 0 && (
          <section className="grid gap-1">
            <h3 className="text-sm font-semibold">{copy.remembered}</h3>
            <p className="text-xs text-(--ui-text-tertiary)">{copy.rememberedHint}</p>
            <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
              {safety.remembered.map(row => (
                <li className="flex items-center gap-2 py-1.5" key={row.key}>
                  <span className={cn(mono, 'min-w-0 flex-1')}>{row.label}</span>
                  <Button className="max-sm:h-10" disabled={forget.isPending} onClick={() => forget.mutate(row.key)} size="xs" variant="text">
                    {copy.takeBack}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">{copy.cronTitle}</h3>
          <SegmentedControl
            className="max-sm:w-full"
            onChange={value => apply({ cron_mode: value })}
            options={[
              { id: 'deny', label: copy.cronModes.deny },
              { id: 'approve', label: copy.cronModes.approve }
            ]}
            value={safety.cron_mode === 'approve' ? 'approve' : 'deny'}
          />
        </section>
      </div>
    </details>
  )
}

function WorkTogether() {
  const copy = useScreenCopy()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['ac-together'], queryFn: getTogetherSetting, staleTime: 0 })

  const save = useMutation({
    mutationFn: saveTogetherSetting,
    onError: error => notifyError(error, copy.failed),
    onSuccess: data => client.setQueryData(['ac-together'], data)
  })

  if (!query.data) {
    return null
  }

  return (
    <Card title={copy.togetherSetting}>
      <Row hint={copy.togetherSettingHint} label={copy.togetherSettingLabel}>
        <Switch aria-label={copy.togetherSettingLabel} checked={query.data.allowed} onCheckedChange={on => save.mutate(on)} />
      </Row>
    </Card>
  )
}

export function PermissionsTab() {
  const copy = useAgentCenterCopy()
  const client = useQueryClient()
  const limits = useLimitsCopy()
  const active = useStore($activeGatewayProfile) || 'default'
  const [profile, setProfile] = useState(active)
  const profiles = useQuery({ queryKey: ['ac-profiles'], queryFn: () => getProfiles(), staleTime: 30_000 }).data?.profiles ?? []
  const nameOf = (id: string) => profiles.find(row => row.name === id)?.display_name || id

  // Follow the app when it changes to another agent.
  useEffect(() => setProfile(active), [active])
  const query = useQuery({ queryKey: ['ac-safety', profile], queryFn: () => getSafety(profile), staleTime: 0 })

  const save = useMutation({
    mutationFn: (change: SafetyChange) => saveSafety(change, profile),
    onError: error => notifyError(error, copy.failed),
    onSuccess: data => client.setQueryData(['ac-safety', profile], data)
  })

  const safety = query.data

  const apply: Apply = change => save.mutate(change)

  const whose = profiles.length > 1 && (
    <label className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <span className="font-medium">{limits.whose}</span>
      <select
        className="h-8 max-w-64 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-card) px-2 text-sm text-foreground max-sm:h-11"
        onChange={event => setProfile(event.target.value)}
        value={profile}
      >
        {profiles.map(row => (
          <option key={row.name} value={row.name}>
            {row.display_name || row.name}
          </option>
        ))}
      </select>
    </label>
  )

  if (!safety) {
    return whose ? <div>{whose}</div> : null
  }

  return (
    <div className="grid gap-4">
      {whose}
      <Presets apply={apply} safety={safety} />
      <InternetCard profile={profile} who={nameOf(profile)} />
      <WorkFolder apply={apply} safety={safety} />
      <BlockedFolders apply={apply} safety={safety} />
      <WorkTogether />
      <PlaybookCard />
      <Details apply={apply} profile={profile} safety={safety} />
    </div>
  )
}
