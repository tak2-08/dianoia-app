import { useStore } from '@nanostores/react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { getGlobalModelOptions } from '@/api/models'
import { Loader2 } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useLocalCopy } from './copy'
import {
  $followList,
  $listMode,
  $onScreen,
  $translateError,
  $translateLang,
  $translateModel,
  $translateRun,
  $translations,
  lookupTranslation,
  requestTranslations,
  setListMode,
  setTranslateLang,
  setTranslateModel,
  showOnList,
  showOriginal,
  splitMarkdown,
  stopTranslation,
  TRANSLATE_LANGUAGES,
  translateList,
  translationKey,
  untranslated
} from './translate-store'

const LINK =
  'inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-xs max-sm:min-h-10 max-sm:text-sm text-(--ui-text-tertiary) underline underline-offset-2 hover:text-foreground disabled:cursor-default disabled:no-underline'

const STOP =
  'inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-(--ui-bg-tertiary) px-2.5 text-xs font-medium text-(--ui-text-secondary) hover:bg-(--ui-control-hover-background) hover:text-foreground disabled:cursor-default disabled:opacity-60 max-sm:h-10 max-sm:px-4'

export interface Translation {
  /** What to show for each source, translated where available and wanted. */
  shown: string[]
  translated: boolean
  pending: boolean
  toggle: () => void
  retranslate: () => void
}

export function useTranslations(sources: string[]): Translation {
  const lang = useStore($translateLang)
  const all = useStore($translations)
  // Callers build the array each render; its content is what identifies it.
  const signature = sources.join('\u0000')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const texts = useMemo(() => sources, [signature])

  useEffect(() => {
    texts.forEach(text => lookupTranslation(lang, text))
  }, [lang, texts])

  const real = texts.filter(text => text.trim())
  const entries = real.map(text => all[translationKey(lang, text)])
  const translated = real.length > 0 && entries.every(entry => entry?.text && !entry.original)
  const pending = entries.some(entry => entry?.pending)

  const shown = texts.map(text => {
    const entry = all[translationKey(lang, text)]

    return entry?.text && !entry.original ? entry.text : text
  })

  return {
    shown,
    translated,
    pending,
    toggle: () => (translated ? showOriginal(real) : void requestTranslations(real)),
    retranslate: () => void requestTranslations(real, true)
  }
}

/** One description: cached translation if there is one, else the original. */
export function useTranslatedText(text: string): Translation & { text: string } {
  const state = useTranslations([text])

  return { ...state, text: state.shown[0] ?? text }
}

export function useTranslatedMarkdown(markdown: string): Translation & { text: string } {
  const parts = useMemo(() => splitMarkdown(markdown), [markdown])
  const state = useTranslations(parts)
  const changed = state.shown.some((part, index) => part !== parts[index])

  return { ...state, text: changed ? state.shown.join('\n\n') : markdown }
}

/** The text link that switches between the translation and the original. */
export function TranslateLink({ state, className }: { state: Translation; className?: string }) {
  const copy = useLocalCopy()
  const error = useStore($translateError)
  const run = useStore($translateRun)

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-3', className)}>
      {state.pending ? (
        <>
          <span className="inline-flex items-center gap-1.5 text-xs text-(--ui-text-tertiary) tabular-nums max-sm:text-sm">
            <Loader2 className="size-3 animate-spin" />
            {run && run.total > 1 ? copy.translatingCount(run.done, run.total) : copy.translating}
          </span>
          <button className={STOP} disabled={run?.stopping} onClick={stopTranslation} type="button">
            <span aria-hidden className="size-1.5 rounded-[1px] bg-current" />
            {copy.stop}
          </button>
        </>
      ) : (
        <button className={LINK} disabled={run?.stopping} onClick={state.toggle} type="button">
          {run?.stopping ? copy.stopping : state.translated ? copy.showOriginal : copy.translate}
        </button>
      )}
      {state.translated && !state.pending && (
        <button className={LINK} onClick={state.retranslate} type="button">
          {copy.retranslate}
        </button>
      )}
      {error && !state.translated && !state.pending && (
        <span className="text-xs text-destructive">
          {copy.translateFailed}: {error.slice(0, 160)}
        </span>
      )}
    </span>
  )
}

const SELECT =
  'h-6 max-w-52 max-sm:h-10 max-sm:max-w-full max-sm:flex-1 max-sm:text-base rounded-md border border-(--ui-stroke-tertiary) bg-(--ui-bg-elevated,transparent) px-1.5 text-xs text-(--ui-text-secondary) outline-none'

/** Language and model used for translating. */
export function TranslateSettings() {
  const copy = useLocalCopy()
  const lang = useStore($translateLang)
  const model = useStore($translateModel)

  const options = useQuery({
    queryKey: ['translate-model-options'],
    queryFn: () => getGlobalModelOptions(),
    staleTime: 5 * 60_000,
    retry: false
  })

  const providers = (options.data?.providers ?? []).filter(row => row.models?.length && row.authenticated !== false)
  const value = model ? JSON.stringify([model.provider, model.model]) : ''
  const [showModel, setShowModel] = useState(Boolean(model))

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs text-(--ui-text-tertiary) max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:gap-2">
      <label className="inline-flex items-center gap-1 max-sm:grid max-sm:gap-1">
        {copy.translateTo}
        <select className={SELECT} onChange={event => setTranslateLang(event.target.value)} value={lang}>
          {TRANSLATE_LANGUAGES.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {!showModel && (
        <button className="cursor-pointer border-0 bg-transparent p-0 text-xs underline-offset-4 hover:text-foreground hover:underline" onClick={() => setShowModel(true)} type="button">
          {copy.translateModel}…
        </button>
      )}
      {showModel && (
      <label className="inline-flex items-center gap-1 max-sm:grid max-sm:gap-1">
        {copy.translateModel}
        <select
          className={SELECT}
          onChange={event => {
            if (!event.target.value) {
              setTranslateModel(null)

              return
            }

            const [provider, name] = JSON.parse(event.target.value) as [string, string]
            setTranslateModel({ provider, model: name })
          }}
          value={value}
        >
          <option value="">{copy.currentModel}</option>
          {providers.map(row => (
            <optgroup key={row.slug} label={row.name}>
              {row.models?.map(name => (
                <option key={name} value={JSON.stringify([row.slug, name])}>
                  {name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      )}
    </span>
  )
}

/** A card or row description in a market list. */
export function useListText(text: string): string {
  const lang = useStore($translateLang)
  const mode = useStore($listMode)
  const follow = useStore($followList)
  const entry = useStore($translations, { keys: [translationKey(lang, text)] })[translationKey(lang, text)]
  const missing = Boolean(entry?.checked && !entry.text && !entry.pending)

  useEffect(() => showOnList(text), [text])

  useEffect(() => {
    if (mode !== 'original') {
      lookupTranslation(lang, text)
    }
  }, [lang, mode, text])

  // The model starts only when the reader asks (TranslateBar), and then keeps up with what scrolls into view.
  useEffect(() => {
    if (follow && missing && mode === 'translate') {
      void requestTranslations([text])
    }
  }, [follow]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if ($followList.get() && entry?.checked && !entry.text && !entry.pending && mode === 'translate') {
      void requestTranslations([text])
    }
  }, [entry?.checked]) // eslint-disable-line react-hooks/exhaustive-deps

  return mode !== 'original' && entry?.text ? entry.text : text
}

const SEGMENT =
  'h-7 cursor-pointer rounded-md border-0 px-3 text-xs font-medium transition-colors max-sm:h-10 max-sm:flex-1 max-sm:text-sm'

/** The row above a market list: 원문 / 번역, what is left to translate with start and stop, language and model. */
export function TranslateBar() {
  const copy = useLocalCopy()
  const mode = useStore($listMode)
  const error = useStore($translateError)
  const all = useStore($translations)
  const lang = useStore($translateLang)
  const texts = useStore($onScreen)
  const run = useStore($translateRun)
  const translating = mode === 'translate'
  const left = translating && !run ? untranslated(lang, texts, all).length : 0

  // Leaving the list ends its translation: the model is not kept busy for a page nobody is looking at.
  useEffect(
    () => () => {
      if ($followList.get()) {
        stopTranslation()
        $followList.set(false)
      }
    },
    []
  )

  const segment = (active: boolean) =>
    cn(
      SEGMENT,
      active
        ? 'bg-(--ui-bg-elevated,var(--color-card)) text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.12)]'
        : 'bg-transparent text-(--ui-text-tertiary) hover:text-foreground'
    )

  return (
    <div className="flex flex-wrap items-center justify-end gap-3 max-sm:w-full max-sm:justify-start">
      {translating && run && (
        <span className="inline-flex items-center gap-2 text-xs text-(--ui-text-tertiary) tabular-nums" role="status">
          <Loader2 className="size-3.5 animate-spin" />
          {run.stopping ? copy.stopping : copy.translatingCount(run.done, run.total)}
          {!run.stopping && (
            <button className={STOP} onClick={stopTranslation} type="button">
              <span aria-hidden className="size-1.5 rounded-[1px] bg-current" />
              {copy.stop}
            </button>
          )}
        </span>
      )}
      {translating && !run && error && (
        <span className="text-xs text-destructive" title={error}>
          {copy.translateFailed}
        </span>
      )}
      {left > 0 && (
        <button className={STOP} onClick={translateList} type="button">
          {error ? copy.retry : copy.translateMissing(left)}
        </button>
      )}
      <TranslateSettings />
      <div
        aria-label={copy.translateTo}
        className="inline-flex items-center gap-0.5 rounded-lg bg-(--ui-bg-tertiary,var(--color-muted)) p-0.5 max-sm:w-full"
        role="radiogroup"
      >
        <button aria-checked={!translating} className={segment(!translating)} onClick={() => setListMode('original')} role="radio" type="button">
          {copy.original}
        </button>
        <button aria-checked={translating} className={segment(translating)} onClick={() => setListMode('translate')} role="radio" type="button">
          {copy.translated}
        </button>
      </div>
    </div>
  )
}
