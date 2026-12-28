/** One row on the market to add your own skill or MCP server without knowing where each lives. */
import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { createSkill, getSkillSources, importSkillFolder } from '@/api/local-manage'
import { SKILLS_QUERY_KEY } from '@/app/capabilities/skills/skills-data'
import { AddServerDialog } from '@/app/capabilities/connectors/add-dialog'
import { useMcpServers } from '@/app/capabilities/mcp/use-mcp-servers'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Textarea } from '@/components/ui/textarea'
import { useI18n } from '@/i18n'
import { queryClient } from '@/lib/query-client'
import { $gateway } from '@/store/gateway'
import { installHubSkill, notifyHubActionFailed } from '@/store/hub-actions'
import { notify, notifyError } from '@/store/notifications'

const en = {
  add: 'Add your own',
  skill: 'Add a skill',
  server: 'Connect an MCP server',
  link: 'From a link',
  folder: 'From a folder',
  write: 'Write one',
  linkHint: 'A GitHub folder address, a SKILL.md address, or a market identifier.',
  linkPlaceholder: 'https://github.com/owner/repo/tree/main/skills/name',
  install: 'Install',
  installStarted: 'Installing skill',
  installFailed: 'Could not install',
  folderHint: 'A folder on this computer that contains SKILL.md (scripts and references come along).',
  import: 'Import',
  installed: 'Installed',
  found: 'Found on this computer',
  name: 'Name (lowercase, hyphens)',
  description: 'When should the agent use it?',
  body: 'Instructions for the agent',
  create: 'Create',
  added: (name: string) => `Added ${name}. It applies to new chats.`,
  failed: 'Could not add the skill'
}

const ko: typeof en = {
  add: '직접 추가',
  skill: '스킬 추가',
  server: 'MCP 서버 연결',
  link: '주소로',
  folder: '폴더에서',
  write: '직접 작성',
  linkHint: 'GitHub 폴더 주소, SKILL.md 주소 또는 마켓 식별자를 붙여넣으세요.',
  linkPlaceholder: 'https://github.com/owner/repo/tree/main/skills/name',
  install: '설치',
  installStarted: '스킬을 설치하는 중',
  installFailed: '설치하지 못했습니다',
  folderHint: 'SKILL.md가 들어 있는 이 컴퓨터의 폴더입니다. scripts, references 파일도 함께 가져옵니다.',
  import: '가져오기',
  installed: '설치됨',
  found: '이 컴퓨터에서 찾은 스킬',
  name: '이름 (영문 소문자, 하이픈)',
  description: '에이전트가 언제 이 스킬을 써야 하나요?',
  body: '에이전트가 따를 지침',
  create: '만들기',
  added: name => `${name} 스킬을 추가했습니다. 새 대화부터 적용됩니다.`,
  failed: '스킬을 추가하지 못했습니다'
}

/** `github.com/o/r/tree/main/a/b` is what a browser shows; the installer wants `o/r/a/b`. */
export function skillIdentifier(input: string): string {
  const text = input.trim().replace(/\/+$/, '')
  const folder = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:tree|blob)\/[^/]+\/(.+?)(?:\/SKILL\.md)?$/i.exec(text)

  return folder ? `${folder[1]}/${folder[2]}/${folder[3]}` : text
}

type Way = 'link' | 'folder' | 'write'

function AddSkillBody({ copy, onDone }: { copy: typeof en; onDone: () => void }) {
  const [way, setWay] = useState<Way>('link')
  const [link, setLink] = useState('')
  const [folder, setFolder] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const sources = useQuery({ queryKey: ['local-skill-sources'], queryFn: () => getSkillSources(), enabled: way === 'folder' })

  const add = async (label: () => Promise<string>) => {
    setBusy(true)

    try {
      const added = await label()
      void queryClient.invalidateQueries({ queryKey: SKILLS_QUERY_KEY })
      notify({ kind: 'success', title: copy.skill, message: copy.added(added) })
      onDone()
    } catch (err) {
      notifyError(err, copy.failed)
    } finally {
      setBusy(false)
    }
  }

  const install = () => {
    const identifier = skillIdentifier(link)
    notify({ kind: 'success', title: copy.installStarted, message: identifier })
    void installHubSkill(identifier).catch(err => notifyHubActionFailed(err, copy.installFailed, identifier))
    onDone()
  }

  return (
    <div className="grid gap-3">
      <SegmentedControl<Way>
        onChange={setWay}
        options={[
          { id: 'link', label: copy.link },
          { id: 'folder', label: copy.folder },
          { id: 'write', label: copy.write }
        ]}
        value={way}
      />
      {way === 'link' && (
        <form
          className="grid gap-2"
          onSubmit={event => {
            event.preventDefault()
            install()
          }}
        >
          <p className="text-xs text-(--ui-text-tertiary)">{copy.linkHint}</p>
          <Input autoFocus onChange={e => setLink(e.target.value)} placeholder={copy.linkPlaceholder} value={link} />
          <Button className="justify-self-end max-sm:h-11 max-sm:w-full" disabled={!link.trim()} size="sm" type="submit">
            {copy.install}
          </Button>
        </form>
      )}
      {way === 'folder' && (
        <div className="grid gap-2">
          <p className="text-xs text-(--ui-text-tertiary)">{copy.folderHint}</p>
          <form
            className="flex gap-2 max-sm:grid"
            onSubmit={event => {
              event.preventDefault()
              void add(async () => (await importSkillFolder(folder)).name)
            }}
          >
            <Input
              className="min-w-0 flex-1"
              onChange={e => setFolder(e.target.value)}
              placeholder="C:\Users\me\.claude\skills\my-skill"
              value={folder}
            />
            <Button className="max-sm:h-11" disabled={busy || !folder.trim()} size="sm" type="submit">
              {copy.import}
            </Button>
          </form>
          {sources.data && sources.data.skills.length > 0 && (
            <>
              <h4 className="mt-1 text-xs font-semibold">{copy.found}</h4>
              <ul className="grid max-h-56 gap-1 overflow-y-auto">
                {sources.data.skills.map(skill => (
                  <li className="flex items-center gap-2" key={skill.path}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium">
                        {skill.name} <span className="text-(--ui-text-tertiary)">· {skill.agent}</span>
                      </span>
                      <span className="block truncate text-[0.6875rem] text-(--ui-text-tertiary)">
                        {skill.description}
                      </span>
                    </span>
                    <Button
                      disabled={busy || skill.installed}
                      onClick={() => void add(async () => (await importSkillFolder(skill.path)).name)}
                      size="xs"
                      variant="outline"
                    >
                      {skill.installed ? copy.installed : copy.import}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {way === 'write' && (
        <form
          className="grid gap-2"
          onSubmit={event => {
            event.preventDefault()
            const id = name.trim()
            const content = `---\nname: ${id}\ndescription: ${JSON.stringify(description.trim())}\n---\n\n${body.trim()}\n`
            void add(async () => {
              await createSkill(id, content)

              return id
            })
          }}
        >
          <Input onChange={e => setName(e.target.value)} placeholder={copy.name} value={name} />
          <Input onChange={e => setDescription(e.target.value)} placeholder={copy.description} value={description} />
          <Textarea className="min-h-40" onChange={e => setBody(e.target.value)} placeholder={copy.body} value={body} />
          <Button
            className="justify-self-end max-sm:h-11 max-sm:w-full"
            disabled={busy || !name.trim() || !description.trim() || !body.trim()}
            size="sm"
            type="submit"
          >
            {copy.create}
          </Button>
        </form>
      )}
    </div>
  )
}

/** Mounted only while open: the MCP controller reads this agent's configuration. */
function AddServer({ onClose }: { onClose: () => void }) {
  const gateway = useStore($gateway)
  const mcp = useMcpServers({ gateway })

  return <AddServerDialog controller={mcp} onOpenChange={open => !open && onClose()} open profile={undefined} />
}

export function QuickAddBar() {
  const { locale } = useI18n()
  const copy = String(locale).startsWith('ko') ? ko : en
  const [open, setOpen] = useState<'skill' | 'server' | null>(null)

  return (
    <div className="flex flex-wrap items-center gap-3 text-xs max-sm:grid max-sm:grid-cols-2 max-sm:gap-2" data-quick-add>
      <span className="text-(--ui-text-tertiary) max-sm:col-span-2">{copy.add}</span>
      <Button className="max-sm:h-11 max-sm:rounded-lg max-sm:border max-sm:border-(--ui-stroke-tertiary) max-sm:text-sm" onClick={() => setOpen('skill')} size="xs" variant="textStrong">
        + {copy.skill}
      </Button>
      <Button className="max-sm:h-11 max-sm:rounded-lg max-sm:border max-sm:border-(--ui-stroke-tertiary) max-sm:text-sm" onClick={() => setOpen('server')} size="xs" variant="textStrong">
        + {copy.server}
      </Button>
      {open === 'skill' && (
        <Dialog onOpenChange={next => !next && setOpen(null)} open>
          <DialogContent className="min-w-[min(34rem,90vw)]">
            <DialogTitle>{copy.skill}</DialogTitle>
            <DialogDescription className="sr-only">{copy.linkHint}</DialogDescription>
            <AddSkillBody copy={copy} onDone={() => setOpen(null)} />
          </DialogContent>
        </Dialog>
      )}
      {open === 'server' && <AddServer onClose={() => setOpen(null)} />}
    </div>
  )
}
