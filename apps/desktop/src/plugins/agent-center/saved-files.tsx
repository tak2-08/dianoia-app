import { useQuery, useQueryClient } from '@tanstack/react-query'

import { getBrowserDownloads, setBrowserSaveDir } from '@/api/local-manage'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { revealDesktopPath, selectDesktopPaths } from '@/lib/desktop-fs'
import { cn } from '@/lib/utils'
import { notify, notifyError } from '@/store/notifications'

import { useAgentCenterCopy } from './copy'
import { Card, mono } from './ui'

const size = (bytes: number) =>
  bytes > 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

export function SavedFiles() {
  const copy = useAgentCenterCopy()
  const client = useQueryClient()
  const query = useQuery({ queryKey: ['ac-downloads'], queryFn: getBrowserDownloads, refetchInterval: 6000 })
  const files = query.data?.files ?? []
  const dir = query.data?.dir ?? ''

  const change = async (path: string) => {
    try {
      await setBrowserSaveDir(path)
      await client.invalidateQueries({ queryKey: ['ac-downloads'] })
      notify({ kind: 'success', message: copy.folderChanged })
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  const pick = async () => {
    try {
      const [chosen] = await selectDesktopPaths({ defaultPath: dir || undefined, directories: true, multiple: false, title: copy.pickTitle })

      if (chosen) {
        await change(chosen)
      }
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  return (
    <Card
      action={
        dir && (
          <Button onClick={() => void revealDesktopPath(dir).catch(error => notifyError(error, copy.failed))} size="xs" variant="text">
            {copy.openFolder}
          </Button>
        )
      }
      hint={copy.filesHint}
      title={copy.filesTitle}
    >
      <div className="flex items-center gap-2 rounded-lg bg-(--ui-bg-tertiary) px-3 py-2">
        <Codicon className="shrink-0 text-(--ui-text-tertiary)" name="folder-opened" size="1rem" />
        <span className={cn(mono, 'min-w-0 flex-1')}>{dir}</span>
        <span className="shrink-0 text-[0.7rem] text-(--ui-text-tertiary)">{query.data?.custom ? copy.customTag : copy.defaultTag}</span>
      </div>
      {files.length === 0 ? (
        <p className="text-[0.8125rem] text-(--ui-text-tertiary)">{copy.noFiles}</p>
      ) : (
        <ul className="grid divide-y divide-(--ui-stroke-tertiary)">
          {files.slice(0, 6).map(file => (
            <li className="flex items-center gap-2 py-1.5 text-sm" key={file.name}>
              <Codicon className="shrink-0 text-(--ui-text-tertiary)" name="file" size="0.9rem" />
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="shrink-0 text-xs text-(--ui-text-tertiary)">{size(file.size)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        <Button className="max-sm:h-10" onClick={() => void pick()} size="xs" variant="text">
          {copy.changeFolder}
        </Button>
        {query.data?.custom && (
          <Button className="max-sm:h-10" onClick={() => void change('')} size="xs" variant="text">
            {copy.backToDefault}
          </Button>
        )}
      </div>
    </Card>
  )
}
