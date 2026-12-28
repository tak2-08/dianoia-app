import { useQuery, useQueryClient } from '@tanstack/react-query'

import { getTempFiles, saveTempFiles, sessionFiles, type TempFiles } from '@/api/agent-screen'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { confirm } from '@/store/confirm'
import { notify, notifyError } from '@/store/notifications'

import { TEMP_HOURS, useLimitsCopy } from './limits-copy'

export const fileSize = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`)
export const hoursLeft = (expires: null | number) => (expires ? (expires * 1000 - Date.now()) / 3_600_000 : 0)

export function HoursSelect({ label, onChange, value }: { label: string; onChange: (hours: number) => void; value: number }) {
  const copy = useLimitsCopy()
  const options = TEMP_HOURS.some(h => Math.abs(h - value) < 0.01) ? TEMP_HOURS : [...TEMP_HOURS, value].sort((a, b) => a - b)

  return (
    <select
      aria-label={label}
      className="h-7 rounded-md border border-(--ui-stroke-secondary) bg-(--ui-bg-tertiary) px-2 text-xs text-foreground max-sm:h-10"
      onChange={event => onChange(Number(event.target.value))}
      value={options.find(h => Math.abs(h - value) < 0.01)}
    >
      {options.map(h => (
        <option key={h} value={h}>
          {copy.tempLasts(h)}
        </option>
      ))}
    </select>
  )
}

/** Keep or delete one chat's temporary files, with the same questions everywhere. */
export function useTempActions(profile = '') {
  const copy = useLimitsCopy()
  const client = useQueryClient()

  return async (what: 'clear' | 'keep', which: { session?: string; room?: string }) => {
    if (what === 'clear' && !(await confirm({ title: copy.tempClearAsk, destructive: true }))) {
      return
    }

    try {
      const done = await sessionFiles({ do: what, ...which }, profile)
      notify({ kind: 'success', message: what === 'keep' ? copy.tempKept(done.files ?? 0) : copy.tempCleared })
    } catch (error) {
      notifyError(error, copy.failed)
    }

    await Promise.all(['ac-temp', 'ac-session', 'ac-sandbox-files'].map(key => client.invalidateQueries({ queryKey: [key] })))
  }
}

/** The default for every chat, in the computer's settings. */
export function TempSettings() {
  const copy = useLimitsCopy()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['ac-temp'], queryFn: getTempFiles, staleTime: 0 })
  const act = useTempActions()
  const data = query.data

  if (!data) {
    return null
  }

  const save = (change: Partial<TempFiles>) =>
    void saveTempFiles(change.on ?? data.on, change.hours ?? data.hours)
      .then(next => client.setQueryData(['ac-temp'], next))
      .catch(error => notifyError(error, copy.failed))

  return (
    <div className="grid gap-2 border-t border-(--ui-stroke-tertiary) pt-3">
      <label className="flex items-center justify-between gap-3 text-xs font-medium">
        <span className="grid">
          {copy.tempTitle}
          <span className="text-[0.6875rem] font-normal text-(--ui-text-tertiary)">{copy.tempAll}</span>
        </span>
        <Switch aria-label={copy.tempTitle} checked={data.on} onCheckedChange={on => save({ on })} />
      </label>
      <label className="flex items-center justify-between gap-3 text-xs font-medium">
        {copy.tempAfter}
        <HoursSelect label={copy.tempAfter} onChange={hours => save({ hours })} value={data.hours} />
      </label>
      <p className="text-[0.6875rem] text-(--ui-text-tertiary)">
        {copy.tempHint} {copy.tempLimit}
      </p>
      {data.rooms.length > 0 && (
        <div className="grid gap-1">
          <p className="text-[0.6875rem] font-medium text-(--ui-text-tertiary)">{copy.tempNow}</p>
          <ul className="grid max-h-40 gap-1 overflow-y-auto">
            {data.rooms.map(room => (
              <li className="grid gap-0.5 rounded-md bg-(--ui-bg-tertiary) px-2 py-1.5 text-xs" key={room.id}>
                <span className="truncate">{room.title || copy.tempUnnamed}</span>
                <span className="flex items-center justify-between gap-2 text-[0.6875rem] text-(--ui-text-tertiary)">
                  {copy.sessionUsed(fileSize(room.size), copy.tempLeft(hoursLeft(room.expires)))}
                  <span className="flex">
                    <Button onClick={() => void act('keep', { room: room.id })} size="xs" variant="text">
                      {copy.tempKeep}
                    </Button>
                    <Button onClick={() => void act('clear', { room: room.id })} size="xs" variant="text">
                      {copy.tempClear}
                    </Button>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
