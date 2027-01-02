import './this-chat.css'

import { compactNumber } from '@hermes/shared'
import { useStore } from '@nanostores/react'
import { type ReactNode, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'

import { useChatOwner } from '@/app/chat/use-chat-owner'
import { CRON_ROUTE } from '@/app/routes'
import { routinePaused, routineTitle } from '@/app/routines/routine-model'
import { useAgentRoutines } from '@/app/routines/routines-by-agent'
import { refOf, selectRoutine } from '@/app/routines/routines-store'
import { openPage, SiteIcon } from '@/components/assistant-ui/sources/card'
import type { WebSource } from '@/components/assistant-ui/sources/model'
import { hostOf } from '@/components/assistant-ui/thread/work-trail-model'
import { Codicon } from '@/components/ui/codicon'
import { Tip } from '@/components/ui/tooltip'
import type { CronJob } from '@/hermes'
import { displayPath } from '@/lib/display-path'
import { useSessionSlice, useStoreSelector } from '@/lib/use-session-slice'
import { revealFile } from '@/store/file-actions'
import { $portalAgentProjects, agentPortalProjectsFor, resolvePortalProjectForSession } from '@/store/portal-projects'
import { $activeGatewayProfile } from '@/store/profile'
import { $currentUsage, $selectedStoredSessionId } from '@/store/session'
import { $focusedStoredSessionId } from '@/store/session-focus'
import { $focusedRuntimeId, $focusedWorkspaceCwd, $sessionStates } from '@/store/session-states'
import { $retainedTodosBySession, $todosBySession } from '@/store/todos'

import { focusReviewTarget, type NeedsItem, useNeedsItems } from '../overview-needs'

import { useThisChatCopy } from './copy'
import { FileRows, useFileRows } from './files'
import { chatDigest, type ChatDigest, type Step, stepsOf } from './model'

const NOTHING = JSON.stringify(chatDigest([]))
const signatures = new WeakMap<object, string>()

/** The digest as one string, so that the panel draws again only when something it shows has changed. */
function signatureOf(messages: Parameters<typeof chatDigest>[0] | undefined): string {
  if (!messages) {
    return NOTHING
  }

  const signature = signatures.get(messages) ?? JSON.stringify(chatDigest(messages))
  signatures.set(messages, signature)

  return signature
}

function Section({ aside, children, title }: { aside?: ReactNode; children: ReactNode; title: string }) {
  return (
    <section aria-label={title} className="this-chat-section">
      <h3 className="this-chat-heading">
        <span>{title}</span>
        {aside}
      </h3>
      {children}
    </section>
  )
}

/** The first few of a list, and one button for the rest. */
function Folded<T>({ items, render, shown }: { items: readonly T[]; render: (item: T) => ReactNode; shown: number }) {
  const copy = useThisChatCopy()
  const [all, setAll] = useState(false)
  // One more row takes no more room than the button that hides it.
  const folds = items.length > shown + 1

  return (
    <>
      {(all || !folds ? items : items.slice(0, shown)).map(render)}
      {folds && (
        <button aria-expanded={all} className="this-chat-more" onClick={() => setAll(!all)} type="button">
          {all ? copy.showLess : copy.more(items.length - shown)}
        </button>
      )}
    </>
  )
}

const STEP_ICONS: Record<Step['state'], string> = {
  done: 'check',
  now: 'loading',
  open: 'circle-large-outline',
  skipped: 'dash'
}
const DONE_SHOWN = 3

function StepRow({ step }: { step: Step }) {
  const copy = useThisChatCopy()

  return (
    <li className="this-chat-step" data-state={step.state} style={{ paddingInlineStart: `${Math.min(step.depth, 3) * 1.125}rem` }}>
      <Codicon aria-hidden name={STEP_ICONS[step.state]} size="0.875rem" spinning={step.state === 'now'} />
      <span className="min-w-0 flex-1">
        {step.text}
        <span className="sr-only">, {copy.state[step.state]}</span>
      </span>
    </li>
  )
}

function Steps({ steps }: { steps: readonly Step[] }) {
  const copy = useThisChatCopy()
  const [all, setAll] = useState(false)
  const counted = steps.filter(step => step.state !== 'skipped')
  const done = steps.filter(step => step.state === 'done' || step.state === 'skipped')
  const folds = done.length > DONE_SHOWN

  return (
    <Section
      aside={
        <span className="this-chat-aside">
          {counted.filter(step => step.state === 'done').length}/{counted.length}
        </span>
      }
      title={copy.steps}
    >
      {folds && (
        <button aria-expanded={all} className="this-chat-step this-chat-fold" data-state="done" onClick={() => setAll(!all)} type="button">
          <Codicon aria-hidden name={all ? 'chevron-down' : 'chevron-right'} size="0.875rem" />
          {copy.done(done.length)}
        </button>
      )}
      <ul className="this-chat-list">
        {(folds && !all ? steps.filter(step => !done.includes(step)) : steps).map(step => (
          <StepRow key={step.id} step={step} />
        ))}
      </ul>
    </Section>
  )
}

function Needs({ items }: { items: readonly NeedsItem[] }) {
  const copy = useThisChatCopy()

  const said = (item: NeedsItem) =>
    ({
      approval: copy.saidApproval,
      password: copy.saidPassword,
      question: copy.saidQuestion,
      secret: copy.saidSecret(item.label)
    })[item.kind]

  return (
    <Section title={copy.needs}>
      {items.map(item => (
        <Tip key={item.key} label={item.label}>
          <button className="this-chat-row" onClick={focusReviewTarget} type="button">
            <Codicon aria-hidden className="text-(--portal-text-brand)" name="bell-dot" size="0.875rem" />
            <span className="this-chat-name">{said(item)}</span>
            <span className="this-chat-meta">{copy.review}</span>
          </button>
        </Tip>
      ))}
    </Section>
  )
}

function Source({ source }: { source: WebSource }) {
  const host = hostOf(source.url)

  return (
    <Tip label={source.url}>
      <button className="this-chat-row" onClick={() => openPage(source.url)} type="button">
        <SiteIcon url={source.url} />
        <span className="this-chat-name">{source.title || host}</span>
        {source.title !== host && <span className="this-chat-meta">{host}</span>}
      </button>
    </Tip>
  )
}

interface ContextReading {
  max: number
  percent: number
  used: number
}

function ContextSection({
  folder,
  project,
  reading
}: {
  folder: string
  project: null | { id: string; name: string }
  reading: ContextReading | null
}) {
  const copy = useThisChatCopy()
  const navigate = useNavigate()
  const revealable = Boolean(window.hermesDesktop?.revealPath)

  return (
    <Section title={copy.context}>
      {project && (
        <button
          className="this-chat-row"
          onClick={() => void navigate(`/projects?id=${encodeURIComponent(project.id)}`)}
          type="button"
        >
          <Codicon aria-hidden name="project" size="0.875rem" />
          <span className="this-chat-name">{project.name}</span>
          <span className="this-chat-meta">{copy.project}</span>
        </button>
      )}
      {folder && (
        <Tip label={displayPath(folder)}>
          <button className="this-chat-row" disabled={!revealable} onClick={() => void revealFile(folder)} type="button">
            <Codicon aria-hidden name="folder" size="0.875rem" />
            <span className="this-chat-name">{folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder}</span>
            <span className="this-chat-meta">{copy.folder}</span>
          </button>
        </Tip>
      )}
      {reading && (
        <Tip label={copy.contextHint(compactNumber(reading.used), compactNumber(reading.max))}>
          <div className="this-chat-gauge" tabIndex={0}>
            <div
              aria-label={copy.context}
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={reading.percent}
              className="this-chat-bar"
              role="progressbar"
            >
              <span style={{ width: `${reading.percent}%` }} />
            </div>
            <span className="this-chat-meta">{copy.contextUsed(reading.percent)}</span>
          </div>
        </Tip>
      )}
    </Section>
  )
}

function Routines({ jobs, profile }: { jobs: readonly CronJob[]; profile: string }) {
  const copy = useThisChatCopy()
  const navigate = useNavigate()

  return (
    <Section title={copy.routines}>
      {jobs.map(job => (
        <button
          className="this-chat-row"
          key={job.id}
          onClick={() => {
            selectRoutine(refOf({ ...job, profile: job.profile ?? profile }))
            void navigate(CRON_ROUTE)
          }}
          type="button"
        >
          <Codicon aria-hidden name="clock" size="0.875rem" />
          <span className="this-chat-name">{routineTitle(job)}</span>
          <span className="this-chat-meta">{routinePaused(job) ? copy.routineOff : job.schedule_display}</span>
        </button>
      ))}
    </Section>
  )
}

/** The side panel's own page: where the work stands, what it left, what it rests on. */
export function ThisChat() {
  const copy = useThisChatCopy()
  const chat = useStore($focusedStoredSessionId)
  const runtimeId = useStore($focusedRuntimeId)
  const selected = useStore($selectedStoredSessionId)
  const owner = useChatOwner(chat)
  const ambientProfile = useStore($activeGatewayProfile)
  const profile = owner.profile || ambientProfile || 'default'
  const folder = useStore($focusedWorkspaceCwd)
  const projects = useStore($portalAgentProjects)
  const needs = useNeedsItems(runtimeId, chat)
  const live = useSessionSlice($todosBySession, runtimeId)
  const retained = useSessionSlice($retainedTodosBySession, runtimeId)

  const busy = useStoreSelector($sessionStates, states => {
    const state = runtimeId ? states[runtimeId] : undefined

    return Boolean(state && (state.busy || state.awaitingResponse))
  })

  const signature = useStoreSelector($sessionStates, states => signatureOf(runtimeId ? states[runtimeId]?.messages : undefined))
  const digest = useMemo(() => JSON.parse(signature) as ChatDigest, [signature])

  const ownUsage = useStoreSelector($sessionStates, states => (runtimeId ? states[runtimeId]?.usage : null) ?? null)
  const shownUsage = useStore($currentUsage)
  // The app-wide reading is the main chat's.
  const usage = ownUsage ?? (chat === selected ? shownUsage : null)

  const reading =
    usage?.context_max && usage.context_used
      ? {
          max: usage.context_max,
          percent: Math.max(0, Math.min(100, Math.round(usage.context_percent ?? (100 * usage.context_used) / usage.context_max))),
          used: usage.context_used
        }
      : null

  const project = useMemo(() => {
    const entry = agentPortalProjectsFor(projects, { connectionId: owner.connectionId ?? null, profile })
    const id = resolvePortalProjectForSession(entry, owner.row ?? { cwd: folder, id: chat ?? '' })

    return entry.projects.find(candidate => candidate.id === id) ?? null
  }, [chat, folder, owner.connectionId, owner.row, profile, projects])

  const routines = useAgentRoutines(owner).filter(job => digest.jobs.includes(job.id))
  const steps = stepsOf(live.length > 0 ? live : retained.length > 0 ? retained : digest.todos, busy)
  const files = useFileRows(chat, owner, digest.files)

  const quiet =
    needs.length + steps.length + files.rows.length + digest.sources.length + routines.length === 0 && !files.loading

  return (
    <section aria-label={copy.title} className="this-chat">
      <header className="this-chat-title">
        <h2>{copy.title}</h2>
      </header>
      {/* Keyed, so that another chat starts at its top. */}
      <div className="this-chat-body" key={chat ?? ''}>
      {needs.length > 0 && <Needs items={needs} />}
      {steps.length > 0 && <Steps steps={steps} />}
      {files.rows.length > 0 && (
        <Section aside={files.rows.length > 1 && <span className="this-chat-aside">{files.rows.length}</span>} title={copy.files}>
          <FileRows files={files} />
        </Section>
      )}
      {digest.sources.length > 0 && (
        <Section
          aside={digest.sources.length > 1 && <span className="this-chat-aside">{digest.sources.length}</span>}
          title={copy.sources}
        >
          <Folded
            items={digest.sources}
            render={source => <Source key={source.url} source={source} />}
            shown={6}
          />
        </Section>
      )}
      {quiet && <p className="this-chat-empty">{copy.empty}</p>}
      {(project || folder || reading) && <ContextSection folder={folder} project={project} reading={reading} />}
      {routines.length > 0 && <Routines jobs={routines} profile={profile} />}
      </div>
    </section>
  )
}
