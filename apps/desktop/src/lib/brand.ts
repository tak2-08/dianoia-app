/**
 * This build's product name. The code, its catalogs and the language packs keep the upstream wording
 * ("Hermes"); everything the person reads goes through `brandText` / `brandDeep` at the one place each
 * text source resolves (i18n registry, redesign copy, plugin strings), so new upstream strings and
 * packs are covered without editing them.
 *
 * Off until `installBrand()` runs (entry.ts, before any app module), so upstream tests that pin the
 * original wording keep describing the original wording. No imports here: entry.ts must stay app-free.
 */

export const PRODUCT_NAME = 'Dianoia'

let on = false

export function installBrand(enabled = true): void {
  on = enabled
}

/** True in the running app. This build is not its original maker's: it offers no account, plan, usage sharing,
 *  log upload or update of theirs, and anything that would send data there stays closed. */
export const isOwnBuild = (): boolean => on

/** The plugin and skill page's name. */
export const marketName = (): string => (on ? 'Market' : 'Hermes Market')

// Left alone: code in backticks, URLs, real third-party services and their owner, model names
// ("Hermes 4", "Hermes-4"), paths and identifiers.
const KEEP = /`[^`]*`|https?:\/\/\S+|Hermes Cloud|Hermes[- ]\d[\w.-]*/g
const NAME = /(?<![\w\\/.@-])Hermes(?: (?:Agent|Desktop|Light)(?!\w))?(?![\w\\/]|\.\w)/g

const swap = (text: string) => text.replace(NAME, PRODUCT_NAME)

/** The product name in one piece of interface text. */
export function brandText(text: string): string {
  if (!on || !text.includes('Hermes')) {
    return text
  }

  let out = ''
  let from = 0

  for (const kept of text.matchAll(KEEP)) {
    out += swap(text.slice(from, kept.index)) + kept[0]
    from = kept.index + kept[0].length
  }

  return out + swap(text.slice(from))
}

// A formatter's arguments are the person's own words (a chat title, a model name): hide the name in
// them while the sentence around them is branded, then put it back.
const HOLD = '\uE000'

function brandFormatter(format: (...args: unknown[]) => unknown): (...args: unknown[]) => unknown {
  return (...args) => {
    const held = args.map(arg => (typeof arg === 'string' ? arg.replaceAll('Hermes', HOLD) : arg))
    const out = format(...held)

    return typeof out === 'string' ? brandText(out).replaceAll(HOLD, 'Hermes') : out
  }
}

function brandValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return brandText(value)
  }

  if (typeof value === 'function') {
    return brandFormatter(value as (...args: unknown[]) => unknown)
  }

  if (Array.isArray(value)) {
    return value.map(brandValue)
  }

  if (value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, brandValue(entry)]))
  }

  return value
}

/** A whole catalog, branded. Callers memoize: the result is a new object. */
export function brandDeep<T>(value: T): T {
  return on ? (brandValue(value) as T) : value
}
