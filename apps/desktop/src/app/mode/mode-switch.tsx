import { useStore } from '@nanostores/react'

import { Codicon } from '@/components/ui/codicon'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Tip, TipKeybindLabel } from '@/components/ui/tooltip'
import { $appMode, isSessionMode, SESSION_MODES } from '@/store/session-mode'

import { useModeCopy } from './copy'
import {
  openSide,
  SIDE_ICONS,
  sideActionId,
  type SideSignal,
  useFollowOpenChat,
  useOtherSideSignals,
  useSideShortcuts
} from './sides'

function SideDot({ signal }: { signal: SideSignal | undefined }) {
  const copy = useModeCopy()

  return signal ? (
    <>
      <span aria-hidden className="mode-dot" data-signal={signal} />
      <span className="sr-only">, {copy[signal]}</span>
    </>
  ) : null
}

/** Chat, Work and Code, under the logo; folded, one button with the same three in a menu. */
export function ModeSwitch({ collapsed }: { collapsed: boolean }) {
  const copy = useModeCopy()
  const mode = useStore($appMode)
  const signals = useOtherSideSignals()
  useFollowOpenChat()
  useSideShortcuts()

  if (!collapsed) {
    return (
      <div aria-label={copy.switcher} className="mode-switch" role="group">
        <SegmentedControl
          className="w-full"
          onChange={openSide}
          options={SESSION_MODES.map(side => ({
            id: side,
            label: (
              <Tip label={<TipKeybindLabel actionId={sideActionId(side)} text={copy.about[side]} />} side="bottom">
                <span className="mode-switch-name">
                  {copy.names[side]}
                  <SideDot signal={signals[side]} />
                </span>
              </Tip>
            )
          }))}
          value={mode}
        />
      </div>
    )
  }

  const signal = Object.values(signals).includes('waiting') ? 'waiting' : Object.values(signals)[0]

  return (
    <div className="portal-rail-group mode-switch-folded shrink-0">
      <DropdownMenu>
        <Tip label={`${copy.switcher}: ${copy.names[mode]}`} placement="left-rail">
          <DropdownMenuTrigger asChild>
            <button aria-label={`${copy.switcher}: ${copy.names[mode]}`} className="portal-nav-row" type="button">
              <span className="portal-nav-row-icon">
                <Codicon name={SIDE_ICONS[mode]} />
                <SideDot signal={signal} />
              </span>
            </button>
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="start" className="portal-rail-popover" side="right">
          <DropdownMenuRadioGroup onValueChange={side => isSessionMode(side) && openSide(side)} value={mode}>
            {SESSION_MODES.map(side => (
              <DropdownMenuRadioItem key={side} value={side}>
                <Codicon name={SIDE_ICONS[side]} />
                {copy.names[side]}
                <SideDot signal={signals[side]} />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
