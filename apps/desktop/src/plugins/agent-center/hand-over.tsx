import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { endInvite, getInvite, inviteAgent, shareSiteLogin } from '@/api/browser-help'
import { startChatWith } from '@/app/local-manage/start-chat'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { notify, notifyError } from '@/store/notifications'

import { $aiPrefs, chosenModel } from './ai-prefs'
import { useAssistCopy } from './assist-copy'

const KEY = ['browser-invite'] as const

/** The only ways anything goes from the user's browser to the agent: the page, its sign-in, or an invitation. */
export function HandOver({ tab, url }: { tab: string; url: string }) {
  const copy = useAssistCopy()
  const [open, setOpen] = useState(false)
  const [job, setJob] = useState('')
  const [login, setLogin] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (work: () => Promise<void>) => {
    setBusy(true)

    try {
      await work()
    } catch (error) {
      notifyError(error, copy.failed)
    } finally {
      setBusy(false)
    }
  }

  const share = async () => {
    const { site, cookies } = await shareSiteLogin(tab)
    notify({ kind: cookies ? 'success' : 'info', message: cookies ? copy.shared(site, cookies) : copy.nothingToShare })
  }

  const give = () =>
    run(async () => {
      if (login) {
        await share()
      }

      startChatWith([job.trim() || copy.handDefault, copy.onPage(url)].join('\n\n'), { model: chosenModel($aiPrefs.get().agentModel) })
      setOpen(false)
    })

  const invite = () =>
    run(async () => {
      const made = await inviteAgent(tab)
      startChatWith([job.trim() || copy.handDefault, copy.inviteTask(made.code, made.url)].join('\n\n'), { model: chosenModel($aiPrefs.get().agentModel) })
      setOpen(false)
    })

  return (
    <Popover
      onOpenChange={next => {
        setOpen(next)
        setLogin(false)
      }}
      open={open}
    >
      <PopoverTrigger asChild>
        <button
          className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent px-2 text-xs font-medium text-(--ui-text-secondary) hover:bg-(--ui-control-hover-background) hover:text-foreground"
          title={copy.hand}
          type="button"
        >
          <Codicon name="hubot" size="0.95rem" />
          <span className="max-lg:hidden">{copy.hand}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-80 max-w-[90vw] gap-3 p-3">
        <p className="text-xs leading-snug text-(--ui-text-tertiary)">{copy.handHint}</p>
        <textarea
          className="min-h-16 w-full resize-none rounded-lg border-0 bg-(--ui-bg-tertiary) px-3 py-2 text-[0.8125rem] text-foreground outline-none placeholder:text-(--ui-text-tertiary)"
          maxLength={4000}
          onChange={event => setJob(event.target.value)}
          onKeyDown={event => event.stopPropagation()}
          placeholder={copy.handPlaceholder}
          value={job}
        />
        <div className="grid gap-1.5">
          <Button disabled={busy} onClick={() => void give()} size="sm">
            {copy.handSend}
          </Button>
          <p className="text-[0.6875rem] text-(--ui-text-tertiary)">{copy.handSendHint}</p>
          <label className="flex items-center justify-between gap-3 text-xs">
            {copy.withLogin}
            <Switch aria-label={copy.withLogin} checked={login} onCheckedChange={setLogin} />
          </label>
        </div>
        <div className="grid gap-1.5 border-t border-(--ui-stroke-tertiary) pt-3">
          <Button disabled={busy} onClick={() => void invite()} size="sm" variant="outline">
            {copy.inviteSend}
          </Button>
          <p className="text-[0.6875rem] text-(--ui-text-tertiary)">{copy.inviteHint}</p>
          <Button disabled={busy} onClick={() => void run(share)} size="sm" variant="ghost">
            {copy.shareOnly}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Shown under the address bar while the agent may use this tab. */
export function InviteNotice({ tab }: { tab: string }) {
  const copy = useAssistCopy()
  const client = useQueryClient()
  const query = useQuery({ queryKey: KEY, queryFn: getInvite, refetchInterval: 1500 })
  const invite = query.data

  if (!invite?.target || !tab.endsWith(`|${invite.target}`)) {
    return null
  }

  return (
    <div className="flex items-center gap-2 border-b border-(--ui-stroke-tertiary) bg-(--ui-bg-tertiary) px-3 py-1.5 text-xs">
      <Codicon name="hubot" size="0.85rem" />
      <span className="min-w-0 flex-1 truncate">{invite.working ? copy.invitedWorking : copy.invited}</span>
      <button
        className="cursor-pointer rounded-md border-0 bg-transparent px-2 py-0.5 font-semibold hover:bg-(--ui-control-hover-background)"
        onClick={() => void endInvite().then(() => client.invalidateQueries({ queryKey: KEY }))}
        type="button"
      >
        {copy.inviteEnd}
      </button>
    </div>
  )
}
