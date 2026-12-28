import { useStore } from '@nanostores/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'

import { actOnJob, getActivity, getPlans } from '@/api/local-manage'
import { startChatWith } from '@/app/local-manage/start-chat'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { notifyError } from '@/store/notifications'
import { $projects, refreshProjects } from '@/store/projects'

import { useAgentCenterCopy } from './copy'
import { Card } from './ui'

const when = (value: null | string) => (value ? new Date(value).toLocaleString() : '–')

function Plans() {
  const copy = useAgentCenterCopy()
  const projects = useStore($projects)
  const [project, setProject] = useState('')
  const [open, setOpen] = useState('')

  useEffect(() => {
    void refreshProjects().catch(() => undefined)
  }, [])

  const choices = projects.filter(row => !row.archived && (row.primary_path || row.folders[0]?.path))
  const current = choices.find(row => row.id === project) ?? choices[0]
  const path = current?.primary_path || current?.folders[0]?.path || ''
  const plans = useQuery({ queryKey: ['ac-plans', path], queryFn: () => getPlans(path), enabled: Boolean(path), staleTime: 0 })
  const list = plans.data?.plans ?? []

  if (!choices.length) {
    return (
      <Card hint={copy.noProject} title={copy.plansTitle}>
        {null}
      </Card>
    )
  }

  return (
    <Card
      action={
        <Button className="max-sm:h-11 max-sm:w-full" onClick={() => startChatWith('/plan ', { path, submit: false })} size="sm">
          {copy.newPlan}
        </Button>
      }
      hint={copy.plansHint}
      title={copy.plansTitle}
    >
      {choices.length > 1 && (
        <select
          aria-label={copy.project}
          className="h-9 w-full rounded-md bg-(--ui-bg-tertiary) px-2 text-sm max-sm:h-11 max-sm:text-base"
          onChange={event => setProject(event.target.value)}
          value={current?.id}
        >
          {choices.map(row => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      )}
      {list.length === 0 ? (
        <p className="text-[0.8125rem] text-(--ui-text-tertiary)">{copy.noPlans}</p>
      ) : (
        <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
          {list.map(plan => (
            <li className="grid gap-2 py-2" key={plan.name}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{plan.title}</span>
                <Button className="max-sm:h-10" onClick={() => setOpen(open === plan.name ? '' : plan.name)} size="xs" variant="text">
                  {open === plan.name ? copy.hide : copy.show}
                </Button>
                <Button className="max-sm:h-10" onClick={() => startChatWith(copy.approveBack(plan.name), { path })} size="xs">
                  {copy.approve}
                </Button>
              </div>
              {open === plan.name && (
                <pre className="max-h-72 overflow-auto rounded-lg bg-(--ui-bg-tertiary) p-2.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap">
                  {plan.content}
                </pre>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Research() {
  const copy = useAgentCenterCopy()
  const [topic, setTopic] = useState('')

  return (
    <Card hint={copy.researchHint} title={copy.researchTitle}>
      <Textarea
        className="min-h-14 text-sm max-sm:text-base"
        onChange={event => setTopic(event.target.value)}
        placeholder={copy.topicPlaceholder}
        value={topic}
      />
      <div>
        <Button
          className="max-sm:h-11 max-sm:w-full"
          disabled={!topic.trim()}
          onClick={() => {
            startChatWith(copy.researchPrompt(topic.trim()))
            setTopic('')
          }}
          size="sm"
        >
          {copy.start}
        </Button>
      </div>
    </Card>
  )
}

function Activity() {
  const copy = useAgentCenterCopy()
  const nav = useNavigate()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['ac-activity'], queryFn: getActivity, refetchInterval: 8000 })
  const jobs = query.data?.jobs ?? []

  if (jobs.length === 0 && !query.data?.browser_held) {
    return (
      <div className="flex gap-4 px-1">
        <Button onClick={() => nav('/cron')} size="xs" variant="text">
          {copy.routines}
        </Button>
        <Button onClick={() => nav('/inbox')} size="xs" variant="text">
          {copy.inbox}
        </Button>
      </div>
    )
  }

  return (
    <Card
      action={
        <Button onClick={() => nav('/cron')} size="xs" variant="text">
          {copy.routines}
        </Button>
      }
      title={copy.activityTitle}
    >
      {query.data?.browser_held && <p className="text-xs text-amber-500">{copy.browserHeld}</p>}
      {jobs.length > 0 && (
        <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
          {jobs.map(job => (
            <li className="grid gap-0.5 py-2" key={job.id}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{job.name}</span>
                {!job.enabled && <span className="text-xs text-(--ui-text-tertiary)">{copy.paused}</span>}
                <Button
                  className="max-sm:h-10"
                  onClick={async () => {
                    try {
                      await actOnJob(job.id, job.enabled ? 'pause' : 'resume')
                      await client.invalidateQueries({ queryKey: ['ac-activity'] })
                    } catch (error) {
                      notifyError(error, copy.failed)
                    }
                  }}
                  size="xs"
                  variant="text"
                >
                  {job.enabled ? copy.pause : copy.resume}
                </Button>
              </div>
              <p className="text-xs text-(--ui-text-tertiary)">
                {job.schedule} · {copy.next} {when(job.next_run)} · {copy.last} {when(job.last_run)}
                {job.last_status ? ` (${job.last_status})` : ''}
              </p>
              {job.last_error && <p className="truncate text-xs text-destructive">{job.last_error}</p>}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

export function JobsTab() {
  return (
    <div className="grid gap-4">
      <Research />
      <Plans />
      <Activity />
    </div>
  )
}
