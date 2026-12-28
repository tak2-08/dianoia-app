import { useStore } from '@nanostores/react'
import { type ComponentType, type ReactElement, type ReactNode, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import type { WebAccessStatus } from '@/hermes'
import { useI18n } from '@/i18n'
import { copyImageFromUrl } from '@/lib/browser-image-copy'
import { downloadBlob } from '@/lib/download'
import { openExternalLink } from '@/lib/external-link'
import { hostHas } from '@/lib/host-capabilities'
import { Check, Download, Mail, QrCode, Send } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { notifyError } from '@/store/notifications'
import { $connection } from '@/store/session'

/** Shown at 144 to 176px; drawn larger so a saved or pasted code stays sharp. */
const QR_PIXELS = 720
const DONE_MS = 1500

/** Web access serves THIS machine: the native app on its local connection only. */
export function useWebAccessAvailable(): boolean {
  const connection = useStore($connection)

  return hostHas('webAccessHost') && connection?.mode !== 'remote'
}

/** The gateway serves the configured web app: it applied this config, not an earlier one's port. */
export function servesConfig(status: WebAccessStatus): boolean {
  const { state, url } = status.gateway

  if (!status.enabled || state !== 'serving' || url === null) {
    return false
  }

  try {
    return new URL(url).port === String(status.port)
  } catch {
    // An address the pane cannot read is not one it can confirm.
    return false
  }
}

/** The address another device can open right now; null while there is none (off, restarting, this computer only). */
export function sharedAddress(status: undefined | WebAccessStatus): null | string {
  if (!status || !servesConfig(status) || status.mode === 'local') {
    return null
  }

  if (status.mode === 'public') {
    return status.public_url || null
  }

  return status.lan_address ? `http://${status.lan_address}:${status.port}` : null
}

const COPY = {
  en: {
    title: 'Open on another device',
    scan: 'Point your phone camera at the code',
    lan: 'The device has to be on the same Wi-Fi or network.',
    public: 'Opens from anywhere.',
    signIn: 'It asks for your sign-in. The link never contains the password.',
    copy: 'Copy link',
    share: 'Share',
    copyQr: 'Copy QR',
    saveQr: 'Save QR',
    copied: 'Copied',
    email: 'Send by email',
    message: 'Copy with a short note',
    messageHint: 'Paste it into a chat app',
    subject: 'Hermes link',
    qrAlt: (url: string) => `QR code for ${url}`,
    failed: 'Could not share the link',
    note: (url: string, lan: boolean) => `Open Hermes here:\n${url}${lan ? '\n(Only on the same Wi-Fi)' : ''}`,
    bar: 'Web access',
    barTitle: 'Web access is on: link and QR code',
    settings: 'Web access settings'
  },
  ko: {
    title: '다른 기기에서 열기',
    scan: '휴대폰 카메라로 QR을 비추세요',
    lan: '같은 와이파이나 네트워크에 있어야 열려요.',
    public: '어디서든 열려요.',
    signIn: '열면 로그인 화면이 나와요. 링크에 비밀번호는 들어 있지 않아요.',
    copy: '링크 복사',
    share: '공유',
    copyQr: 'QR 복사',
    saveQr: 'QR 저장',
    copied: '복사됨',
    email: '이메일로 보내기',
    message: '안내문과 함께 복사',
    messageHint: '카카오톡 등에 붙여넣기',
    subject: 'Hermes 접속 링크',
    qrAlt: (url: string) => `${url} QR 코드`,
    failed: '링크를 공유하지 못했어요',
    note: (url: string, lan: boolean) => `Hermes 접속 링크예요.\n${url}${lan ? '\n(같은 와이파이에서만 열려요)' : ''}`,
    bar: '웹 접근',
    barTitle: '웹 접근이 켜져 있어요: 링크와 QR 보기',
    settings: '웹 접근 설정'
  }
}

export function useWebShareCopy() {
  const { locale } = useI18n()

  return String(locale).startsWith('ko') ? COPY.ko : COPY.en
}

function useQr(url: string): null | string {
  const [made, setMade] = useState<null | { image: string; url: string }>(null)

  useEffect(() => {
    let current = true

    // Lazy: the encoder is only needed while a code is on screen.
    void import('qrcode')
      .then(QRCode => QRCode.toDataURL(url, { errorCorrectionLevel: 'M', margin: 2, width: QR_PIXELS }))
      .then(image => current && setMade({ image, url }))
      // The link and its buttons work without the picture.
      .catch(error => console.error('[web-access] QR', error))

    return () => {
      current = false
    }
  }, [url])

  // Never a code for the address before this one.
  return made?.url === url ? made.image : null
}

function pngBlob(dataUrl: string): Blob {
  const bytes = Uint8Array.from(atob(dataUrl.split(',', 2)[1] ?? ''), char => char.charCodeAt(0))

  return new Blob([bytes], { type: 'image/png' })
}

function ActionTile({
  disabled,
  done,
  doneLabel,
  expanded,
  icon: Icon,
  label,
  onClick
}: {
  disabled?: boolean
  done?: boolean
  doneLabel?: string
  expanded?: boolean
  icon: ComponentType<{ className?: string }>
  label: string
  onClick: () => void
}) {
  const Shown = done ? Check : Icon

  return (
    <button
      aria-expanded={expanded}
      className={cn(
        'grid min-h-14 min-w-0 cursor-pointer place-content-center justify-items-center gap-1 rounded-lg border-0 bg-(--ui-bg-quaternary) px-1 py-2 text-xs text-(--ui-text-secondary) transition-colors',
        'hover:bg-(--chrome-action-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default disabled:opacity-50',
        expanded && 'bg-(--chrome-action-hover) text-foreground'
      )}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      <Shown className="size-4" />
      <span aria-live="polite" className="max-w-full truncate">
        {done ? doneLabel : label}
      </span>
    </button>
  )
}

/** The link to this computer's web app, ready for another device: a code to scan, and ways to pass the address on.
 *  Everything is one press; nothing opens a second menu, because the status bar shows this inside one. */
export function WebAccessShare({
  className,
  footer,
  lan,
  url
}: {
  className?: string
  footer?: ReactNode
  /** The address only answers on this network. */
  lan: boolean
  url: string
}): ReactElement {
  const copy = useWebShareCopy()
  const qr = useQr(url)
  const [ways, setWays] = useState(false)
  const [qrCopied, setQrCopied] = useState(false)

  useEffect(() => {
    if (!qrCopied) {
      return
    }

    const timer = setTimeout(() => setQrCopied(false), DONE_MS)

    return () => clearTimeout(timer)
  }, [qrCopied])

  // The system's own share sheet where there is one; otherwise the ways every computer has.
  const share = async () => {
    const data = { text: copy.note(url, lan), title: copy.subject }

    if (typeof navigator.share !== 'function' || (navigator.canShare && !navigator.canShare(data))) {
      setWays(open => !open)

      return
    }

    try {
      await navigator.share(data)
    } catch (error) {
      // Closing the sheet is not a failure.
      if (!(error instanceof DOMException && error.name === 'AbortError')) {
        setWays(true)
      }
    }
  }

  const copyQr = async () => {
    try {
      const copyImage = window.hermesDesktop?.writeClipboardImage

      setQrCopied(copyImage ? await copyImage(qr!) : await copyImageFromUrl(qr!))
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  const save = () => {
    try {
      downloadBlob(pngBlob(qr!), 'Hermes-QR.png')
    } catch (error) {
      notifyError(error, copy.failed)
    }
  }

  return (
    <div className={cn('grid min-w-0 gap-3', className)} data-slot="web-access-share">
      <div className="flex min-w-0 flex-wrap items-center gap-4">
        {/* White in every theme: cameras need the light margin around the code. */}
        <div className="grid size-36 shrink-0 place-items-center overflow-hidden rounded-xl bg-white">
          {qr ? (
            <img alt={copy.qrAlt(url)} className="size-full [image-rendering:pixelated]" draggable={false} src={qr} />
          ) : (
            <QrCode className="size-8 text-black/20" />
          )}
        </div>
        <div className="grid min-w-48 flex-1 gap-1.5">
          <p className="m-0 text-sm font-medium text-foreground">{copy.scan}</p>
          <p className="m-0 font-mono text-[0.8125rem] wrap-anywhere text-(--ui-text-secondary) select-text">{url}</p>
          <p className="m-0 text-xs leading-relaxed text-(--ui-text-tertiary)">
            {lan ? copy.lan : copy.public} {copy.signIn}
          </p>
        </div>
      </div>
      <CopyButton buttonVariant="default" className="w-full" label={copy.copy} text={url} />
      <div className="grid grid-cols-3 gap-2">
        <ActionTile expanded={ways} icon={Send} label={copy.share} onClick={() => void share()} />
        <ActionTile
          disabled={!qr}
          done={qrCopied}
          doneLabel={copy.copied}
          icon={QrCode}
          label={copy.copyQr}
          onClick={() => void copyQr()}
        />
        <ActionTile disabled={!qr} icon={Download} label={copy.saveQr} onClick={save} />
      </div>
      {ways && (
        <div className="grid gap-2 sm:grid-cols-2">
          <CopyButton buttonVariant="outline" className="w-full" label={copy.message} text={copy.note(url, lan)} title={copy.messageHint}>
            {copy.message}
          </CopyButton>
          <Button
            className="w-full"
            onClick={() =>
              openExternalLink(
                `mailto:?subject=${encodeURIComponent(copy.subject)}&body=${encodeURIComponent(copy.note(url, lan))}`
              )
            }
            type="button"
            variant="outline"
          >
            <Mail className="size-3.5" />
            {copy.email}
          </Button>
          <p className="m-0 text-xs text-(--ui-text-tertiary) sm:col-span-2">{copy.messageHint}</p>
        </div>
      )}
      {footer}
    </div>
  )
}
