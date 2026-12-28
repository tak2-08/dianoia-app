import { BrandMark } from '@/components/brand-mark'
import { useI18n } from '@/i18n'
import { PRODUCT_NAME } from '@/lib/brand'

import license from '../../../../../LICENSE?raw'

import { SettingsContent } from './primitives'

const BASE = { name: 'Hermes Agent', owner: 'Nous Research', version: '1.0.7' }

/** About this build: its own name, what it is built on, and the licence text that has to travel with it. */
export function OwnAbout() {
  const { locale } = useI18n()
  const korean = locale.startsWith('ko')

  return (
    <SettingsContent>
      <div className="own-about">
        <BrandMark className="size-20" />
        <h1>{PRODUCT_NAME}</h1>
        <p>
          {korean
            ? `오픈소스 ${BASE.name} ${BASE.version}(${BASE.owner})을 바탕으로 만들었어요.`
            : `Built on the open-source ${BASE.name} ${BASE.version} by ${BASE.owner}.`}
        </p>
        <details>
          <summary>{korean ? '라이선스' : 'Licence'}</summary>
          <pre>{license}</pre>
        </details>
      </div>
    </SettingsContent>
  )
}
