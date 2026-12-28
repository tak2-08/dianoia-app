/** Translations of market text: looked up from the backend's disk cache automatically, made on request. */
import { atom, map } from 'nanostores'

import { stopTranslateJob, translateTexts } from '@/api/local-manage'

export const TRANSLATE_LANGUAGES = [
  ['ko', '한국어'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['zh', '简体中文'],
  ['zh-hant', '繁體中文'],
  ['es', 'Español'],
  ['fr', 'Français'],
  ['de', 'Deutsch'],
  ['ru', 'Русский'],
  ['pt', 'Português'],
  ['vi', 'Tiếng Việt'],
  ['ar', 'العربية']
] as const

const LANG_KEY = 'hermes.translate.lang'
const MODEL_KEY = 'hermes.translate.model'

export interface TranslateModel {
  provider: string
  model: string
}

function stored(key: string): null | string {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function persist(key: string, value: null | string): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key)
    } else {
      window.localStorage.setItem(key, value)
    }
  } catch {
    // Storage can be unavailable; the choice then lasts for this window only.
  }
}

function storedModel(): null | TranslateModel {
  try {
    const value = JSON.parse(stored(MODEL_KEY) ?? 'null') as null | TranslateModel

    return value?.provider && value.model ? value : null
  } catch {
    return null
  }
}

export const $translateLang = atom<string>(stored(LANG_KEY) ?? 'ko')
export const $translateModel = atom<null | TranslateModel>(storedModel())

export function setTranslateLang(lang: string): void {
  stopTranslation()
  persist(LANG_KEY, lang)
  $translateLang.set(lang)
}

export function setTranslateModel(model: null | TranslateModel): void {
  stopTranslation()
  persist(MODEL_KEY, model ? JSON.stringify(model) : null)
  $translateModel.set(model)
}

export interface TranslationEntry {
  text?: string
  pending?: boolean
  /** The disk cache was asked: without `text`, only the model can translate it. */
  checked?: boolean
  /** The reader asked for the original back; the translation stays cached. */
  original?: boolean
}

export const $translations = map<Record<string, TranslationEntry>>({})
export const $translateError = atom<null | string>(null)

export const translationKey = (lang: string, text: string): string => `${lang}\n${text}`

function patch(lang: string, text: string, change: TranslationEntry): void {
  const key = translationKey(lang, text)
  $translations.setKey(key, { ...$translations.get()[key], ...change })
}

/** Groups the sources into requests the backend accepts. */
function chunks(texts: string[], maxItems: number, maxChars: number): string[][] {
  const out: string[][] = []
  let chunk: string[] = []
  let size = 0

  for (const text of texts) {
    if (chunk.length && (chunk.length >= maxItems || size + text.length > maxChars)) {
      out.push(chunk)
      chunk = []
      size = 0
    }

    chunk.push(text)
    size += text.length
  }

  if (chunk.length) {
    out.push(chunk)
  }

  return out
}

const looked = new Set<string>()
let queue = new Map<string, Set<string>>()
let scheduled = false

async function flushLookups(): Promise<void> {
  const current = queue
  queue = new Map()
  scheduled = false

  for (const [lang, texts] of current) {
    for (const part of chunks([...texts], 40, 200_000)) {
      try {
        const { translations } = await translateTexts({ texts: part, lang, cached_only: true })
        part.forEach((text, index) => {
          const found = translations[index]

          patch(lang, text, found ? { text: found, checked: true } : { checked: true })
        })
      } catch {
        // An older backend or a dropped connection: ask again next time.
        part.forEach(text => looked.delete(translationKey(lang, text)))
      }
    }
  }
}

/** Ask the disk cache for `text` once; hits from every caller in the same tick share one request. */
export function lookupTranslation(lang: string, text: string): void {
  const key = translationKey(lang, text)

  if (!text.trim() || text.length > 24_000 || looked.has(key)) {
    return
  }

  looked.add(key)
  queue.set(lang, (queue.get(lang) ?? new Set()).add(text))

  if (!scheduled) {
    scheduled = true
    setTimeout(() => void flushLookups(), 40)
  }
}

/** The model at work right now; null when it is not translating anything. */
export interface TranslateRun {
  done: number
  total: number
  stopping: boolean
}

export const $translateRun = atom<null | TranslateRun>(null)

let generation = 0
let currentJob = ''
let chain: Promise<void> = Promise.resolve()
const waiting = new Map<string, string>() // key -> text still to do, in every queued run

/** Stop the model now. What it finished stays; the rest goes back to "not translated". */
export function stopTranslation(): void {
  if (!$translateRun.get()) {
    return
  }

  generation += 1
  $followList.set(false)
  $translateRun.set({ ...$translateRun.get()!, stopping: true })

  for (const [key] of waiting) {
    const entry = $translations.get()[key]
    $translations.setKey(key, { ...entry, pending: false })
  }

  waiting.clear()

  if (currentJob) {
    void stopTranslateJob(currentJob).catch(() => undefined)
  }
}

async function runPart(part: string[], lang: string, refresh: boolean): Promise<'failed' | 'ok' | 'stopped'> {
  const model = $translateModel.get()
  const job = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const mine = generation
  currentJob = job

  try {
    const result = await translateTexts({ texts: part, lang, refresh, job, provider: model?.provider, model: model?.model })

    part.forEach((text, index) => {
      const made = result.translations[index]
      waiting.delete(translationKey(lang, text))
      patch(lang, text, made ? { text: made, pending: false } : { pending: false })
    })

    if (result.stopped || mine !== generation) {
      return 'stopped'
    }

    if (result.error) {
      $translateError.set(result.error)

      // One item the model could not do is no reason to give up on the others.
      return result.translations.some(Boolean) ? 'ok' : 'failed'
    }

    return 'ok'
  } catch (err) {
    if (mine !== generation) {
      return 'stopped'
    }

    $translateError.set(err instanceof Error ? err.message : String(err))

    return 'failed'
  } finally {
    currentJob = ''
  }
}

/** Translate whatever is missing and show translations for all of `texts`. Runs never overlap. */
export function requestTranslations(texts: string[], refresh = false): Promise<void> {
  const lang = $translateLang.get()
  const sources = [...new Set(texts.filter(text => text.trim()))]

  sources.forEach(text => patch(lang, text, { original: false }))

  const missing = sources.filter(text => {
    const entry = $translations.get()[translationKey(lang, text)]

    return !entry?.pending && (refresh || !entry?.text)
  })

  if (!missing.length) {
    return Promise.resolve()
  }

  const mine = generation

  missing.forEach(text => {
    waiting.set(translationKey(lang, text), text)
    patch(lang, text, { pending: true })
  })
  $translateError.set(null)
  const before = $translateRun.get()
  $translateRun.set(
    before && !before.stopping ? { ...before, total: before.total + missing.length } : { done: 0, total: missing.length, stopping: false }
  )

  const work = async () => {
    for (const part of chunks(missing, 4, 3000)) {
      if (mine !== generation) {
        break
      }

      const outcome = await runPart(part, lang, refresh)

      if (outcome !== 'ok') {
        if (outcome === 'failed') {
          // The model is unreachable: everything queued behind this would fail the same way.
          generation += 1
          $followList.set(false)
          waiting.forEach((_, key) => $translations.setKey(key, { ...$translations.get()[key], pending: false }))
          waiting.clear()
        }

        break
      }

      const run = $translateRun.get()

      if (run) {
        $translateRun.set({ ...run, done: run.done + part.length })
      }
    }

    missing.forEach(text => {
      if (mine !== generation && !waiting.has(translationKey(lang, text))) {
        patch(lang, text, { pending: false })
      }
    })
  }

  const turn = chain.then(work).finally(() => {
    if (chain === turn) {
      $translateRun.set(null)
    }
  })

  chain = turn

  return turn
}

export function showOriginal(texts: string[]): void {
  const lang = $translateLang.get()
  texts.forEach(text => patch(lang, text, { original: true }))
}

/** Split long markdown at blank lines outside code fences, so each piece is translated on its own. */
export function splitMarkdown(markdown: string, limit = 2500): string[] {
  const parts: string[] = []
  let current: string[] = []
  let size = 0
  let fenced = false

  const flush = () => {
    const part = current.join('\n').trim()

    if (part) {
      parts.push(part)
    }

    current = []
    size = 0
  }

  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
    }

    current.push(line)
    size += line.length + 1

    if (!fenced && size >= limit && !line.trim()) {
      flush()
    } else if (size >= limit * 4) {
      flush()
    }
  }

  flush()

  return parts
}

/** Market lists: translations (those already made show by themselves), or the originals. */
export type ListMode = 'original' | 'translate'

const LIST_KEY = 'hermes.translate.list'

export const $listMode = atom<ListMode>(stored(LIST_KEY) === 'original' ? 'original' : 'translate')

/** The reader pressed "translate": cards that scroll into view are translated too, until it is stopped or done with. */
export const $followList = atom(false)

/** Descriptions on screen, counted per text because a card can appear twice. */
const onScreen = new Map<string, number>()
export const $onScreen = atom<readonly string[]>([])
let publishing = false

function publish(): void {
  if (!publishing) {
    publishing = true
    setTimeout(() => {
      publishing = false
      $onScreen.set([...onScreen.keys()])
    }, 60)
  }
}

export function showOnList(text: string): () => void {
  if (!text.trim()) {
    return () => undefined
  }

  onScreen.set(text, (onScreen.get(text) ?? 0) + 1)
  publish()

  return () => {
    const left = (onScreen.get(text) ?? 1) - 1

    if (left > 0) {
      onScreen.set(text, left)
    } else {
      onScreen.delete(text)
    }

    publish()
  }
}

/** On-screen texts that only the model can translate. */
export function untranslated(lang: string, texts: readonly string[], all: Record<string, TranslationEntry>): string[] {
  return texts.filter(text => {
    const entry = all[translationKey(lang, text)]

    return entry?.checked && !entry.text && !entry.pending
  })
}

export function translateList(): void {
  $followList.set(true)
  void requestTranslations(untranslated($translateLang.get(), $onScreen.get(), $translations.get()))
}

export function setListMode(mode: ListMode): void {
  persist(LIST_KEY, mode)
  $listMode.set(mode)

  if (mode === 'original') {
    stopTranslation()
    $followList.set(false)
  }
}
