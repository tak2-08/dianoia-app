import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { $apiRequestScope } from '@/api/client'
import { sharedAddress, useWebAccessAvailable, useWebShareCopy, WebAccessShare } from '@/app/settings/web-access-share'
import type { StatusbarItem } from '@/app/shell/statusbar-controls'
import { Button } from '@/components/ui/button'
import { getWebAccessStatus } from '@/hermes'
import { Globe } from '@/lib/icons'
import { queryClient } from '@/lib/query-client'
import { requestRoute } from '@/store/recovery-requests'
import { $statusbarHiddenIds } from '@/store/statusbar-prefs'

const POLL_MS = 30_000

/** While web access is on, its link and QR code are one click away. Absent while no other device could open it. */
export function useWebAccessStatusbarItem(): StatusbarItem {
  const copy = useWebShareCopy()
  const available = useWebAccessAvailable()
  const shown = !useStore($statusbarHiddenIds).includes('web-access')

  // The settings pane reads the same entry, so a Start there shows here at once.
  const { data } = useQuery(
    {
      enabled: available && shown,
      queryFn: getWebAccessStatus,
      queryKey: ['web-access', JSON.stringify(useStore($apiRequestScope))],
      refetchInterval: POLL_MS,
      retry: false,
      staleTime: POLL_MS
    },
    queryClient
  )

  const url = available ? sharedAddress(data) : null
  const lan = data?.mode === 'lan'

  return useMemo<StatusbarItem>(
    () => ({
      hidden: !url,
      icon: <Globe className="size-3" />,
      id: 'web-access',
      label: copy.bar,
      menuAlign: 'end',
      menuClassName: 'w-[25rem] max-w-[calc(100vw-1rem)] p-0',
      menuContent: url
        ? close => (
            <WebAccessShare
              className="p-4"
              footer={
                <Button
                  className="justify-self-center"
                  onClick={() => {
                    close()
                    requestRoute('/settings?tab=web-access')
                  }}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  {copy.settings}
                </Button>
              }
              lan={lan}
              url={url}
            />
          )
        : undefined,
      title: copy.barTitle,
      toggleLabel: available ? copy.bar : undefined,
      variant: 'menu'
    }),
    [available, copy, lan, url]
  )
}
