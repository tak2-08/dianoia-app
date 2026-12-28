/** Settings → Memory: a pointer to the Agent Center memory page, where entries are read and managed. */
import { useNavigate } from 'react-router'

import type { ProfileScope } from '@/api/client'
import { Button } from '@/components/ui/button'
import { useI18n } from '@/i18n'

export function MemoryFiles(_props: { profile?: ProfileScope }) {
  const navigate = useNavigate()
  const ko = String(useI18n().locale).startsWith('ko')

  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-(--ui-bg-card) p-4">
      <div className="min-w-0 flex-1 basis-60">
        <h3 className="text-sm font-semibold">{ko ? '기억 내용 보기·관리' : 'See and manage what is remembered'}</h3>
        <p className="text-xs text-(--ui-text-tertiary)">
          {ko
            ? '나에 대한 정보와 Hermes 메모를 읽고, 고치고, 브리핑을 받을 수 있어요.'
            : 'Read and edit what Hermes knows about you, or ask for a briefing.'}
        </p>
      </div>
      <Button onClick={() => navigate('/agent-center?tab=memory')} size="sm" variant="secondary">
        {ko ? '열기' : 'Open'}
      </Button>
    </section>
  )
}
