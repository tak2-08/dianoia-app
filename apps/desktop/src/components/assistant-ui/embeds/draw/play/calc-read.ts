import { compileExpression, type Evaluate } from '../../chart/expression'
import { isRaw, list, type Param, pick, type Raw, readParams, text, tidy } from '../fields'
import { degreesToRadians, nameFinder, saysDegrees } from '../math/geo-angles'

/** How a figure is meant that formulas need in another form: 5% as 0.05, 30° in radians. */
export type Sign = '%' | '°'

export interface Result {
  /** Worked out from the sliders and the results before it. */
  compute: Evaluate
  /** The formula as it is worked out, with percentages divided and degrees turned into radians. */
  exact: string
  formula: string
  label: string
  /** The name formulas are worked out with; the same as `name` unless that is in another script. */
  letter: string
  name: string
  /** The values this formula takes as percentages or degrees. */
  signs: Readonly<Record<string, Sign>>
  unit: string
}

export interface Calc {
  params: Param[]
  /** The value the first result is drawn against; empty for no picture. */
  plot: string
  results: Result[]
  /** Results that could not be read, by name. */
  skipped: string[]
  /** What each slider is called in the formulas, by its letter. */
  symbols: Record<string, string>
}

const PLAIN = /^[a-zA-Zα-ωΑ-Ω]\w*$/

/** Names in other scripts ("전압") as letters the formula reader knows, everywhere they are used. */
function translator(names: string[]) {
  const letters = new Map(names.filter(name => name && !PLAIN.test(name)).sort((a, b) => b.length - a.length).map((name, index) => [name, `zz${index}`]))

  return {
    back: (formula: string) => formula.replace(/zz(\d+)/g, (all, index: string) => [...letters.keys()][Number(index)] ?? all),
    name: (name: string) => letters.get(name) ?? name,
    text: (formula: string) => [...letters].reduce((found, [name, letter]) => found.split(name).join(` ${letter} `), formula)
  }
}

interface Written {
  formula: string
  label: string
  name: string
  unit: string
}

/** {I: "V/R"}, {I: ["V/R", "A"]}, {I: {expr, unit, label}}, [{name, expr}], ["I = V/R"] or one bare formula. */
function written(value: unknown): Written[] {
  const entry = (name: string, given: unknown): Written => {
    if (Array.isArray(given)) {
      return { formula: text(given[0]), label: text(given[2]), name, unit: text(given[1]) }
    }

    if (isRaw(given)) {
      const fields = tidy(given) as Raw

      return {
        formula: text(pick(fields, 'expr', 'expression', 'formula', 'equation', 'value', 'calc', 'eq')),
        label: text(pick(fields, 'label', 'title', 'text', 'description')),
        name: name || text(pick(fields, 'name', 'symbol', 'id', 'key')),
        unit: text(fields.unit)
      }
    }

    return { formula: text(given), label: '', name, unit: '' }
  }

  const single = (given: unknown): Written => {
    // Some write {"I": "V/R"} once for each result.
    if (isRaw(given) && Object.keys(given).length === 1) {
      const [name, inner] = Object.entries(given)[0]!

      return entry(name, inner)
    }

    if (Array.isArray(given)) {
      return entry(text(given[0]), given.slice(1))
    }

    const found = entry('', given)
    const split = /^\s*([^\s=<>!()*/+^-][^=<>!()*/+^-]*?)\s*(?:\[([^\]]+)\]\s*)?=(?!=)\s*(.+)$/.exec(found.formula)

    return split ? { ...found, formula: split[3]!, name: found.name || split[1]!, unit: found.unit || (split[2] ?? '') } : found
  }

  if (isRaw(value)) {
    const keys = Object.keys(value).map(key => key.toLowerCase())

    return keys.some(key => ['expr', 'expression', 'formula'].includes(key)) ? [single(value)] : Object.entries(value).map(([name, given]) => entry(name, given))
  }

  // Commas belong to formulas such as max(a, b).
  return (typeof value === 'string' ? value.split(/[\n;]+/) : list(value)).slice(0, 24).map(single)
}

/** Without a prototype: a result may be called "constructor". */
const units = (value: unknown): Record<string, string> => {
  const found = Object.create(null) as Record<string, string>

  for (const [name, unit] of isRaw(value) ? Object.entries(value) : []) {
    found[name] = text(unit)
  }

  return found
}

/** Every word the block says about one slider. */
const wordsOf = (given: unknown): string => (Array.isArray(given) ? given : isRaw(given) ? Object.values(given) : [given]).flat().filter(entry => typeof entry === 'string').join(' ')

const PERCENT = /%(?!p)|퍼센트|percent(?!i)|\bpct\b/i
const ANGLE = /(?<![감생시조착])각(?:\s|$)|각도|^[θφ]$|theta|\bphi\b|\bangle/i

/** Whether the writer divides this value by 100 himself: r/100, r/12/100, (100 − r). */
const divides = (formula: string, name: string) =>
  nameFinder([name]).test(formula) &&
  (/(?:\/|÷|\}\{)\s*\(?\s*(?:(?:12|365)\s*[*×]\s*)?(?:100|400|1200|36500)(?![\d.])|(?<![\d.])0?\.01(?!\d)/.test(formula) || new RegExp(`(?<![\\d.])100\\s*[-+−]\\s*${nameFinder([name]).source}|${nameFinder([name]).source}\\s*[-+−]\\s*100(?!\\d)`).test(formula))

/** Which sliders hold percentages and which angles in degrees, by what is written beside them. */
function signsOf(params: readonly Param[], said: (name: string) => string, formulas: readonly string[]): Map<string, Sign> {
  const found = new Map<string, Sign>()

  for (const { label, max, name, unit } of params) {
    const words = `${label} ${unit} ${said(name)}`

    // [0.05, 0, 0.2, "%"] is a share already.
    if ((PERCENT.test(words) || /percent/i.test(name)) && (max > 1 || /\d\s*%/.test(words)) && !formulas.some(formula => divides(formula, name))) {
      found.set(name, '%')
    } else if (saysDegrees(words) || (max >= 45 && (ANGLE.test(name) || ANGLE.test(label)) && !/rad|라디안/i.test(words))) {
      found.set(name, '°')
    }
  }

  return found
}

/** "Prn" as P*r*n where all three are values, so that each can be found. */
const apart = (formula: string, names: readonly string[]) =>
  formula.replace(/(?<![\wα-ωΑ-Ω가-힣\\])[a-zA-Z]{2,5}(?![\wα-ωΑ-Ω가-힣]|\s*\()/g, word => (word !== 'pi' && !names.includes(word) && [...word].every(letter => names.includes(letter)) ? `(${[...word].join('*')})` : word))

/** The formula as it has to be worked out, and which signs that took. */
function exactly(formula: string, unit: string, signs: ReadonlyMap<string, Sign>, names: readonly string[]): { exact: string; used: Record<string, Sign> } {
  const used = Object.create(null) as Record<string, Sign>
  const named = (sign: Sign) => [...signs].filter(([, own]) => own === sign).map(([name]) => name)
  const [percents, angles] = [named('%'), named('°')]
  const loose = signs.size > 0 ? apart(formula, names) : formula
  // An answer in degrees out of asin(…), unless the writer turns it himself.
  const answers = saysDegrees(unit) && !/deg|180|57\.\d/.test(formula)
  let exact = degreesToRadians(loose, angles, answers)

  if (exact !== loose) {
    angles.filter(name => nameFinder([name]).test(formula)).forEach(name => (used[name] = '°'))
  }

  if (percents.length > 0) {
    exact = exact.replace(nameFinder(percents), name => {
      used[name] = '%'

      return `(${name}/100)`
    })

    // Percentages added up are a percentage again.
    if (/^\s*%/.test(unit) && percents.some(name => used[name]) && !/100/.test(formula)) {
      exact = `100*(${exact})`
    }
  }

  return { exact: Object.keys(used).length > 0 || exact !== loose ? exact : formula, used }
}

export function readCalc(raw: Raw): Calc {
  const given = pick(raw, 'params', 'inputs', 'input', 'values', 'data')
  const results = written(pick(raw, 'results', 'result', 'outputs', 'output', 'formulas', 'formula', 'expr', 'expression', 'equation', 'equations', 'calc'))
    .filter(entry => entry.formula)
    .slice(0, 8)
    .map((entry, index) => ({ ...entry, name: entry.name || (index === 0 ? '=' : `= ${index + 1}`) }))
  const named = Array.isArray(given) ? given.filter(isRaw).map(entry => text(pick(entry, 'name', 'symbol', 'id'))) : isRaw(given) ? Object.keys(given) : []
  const letters = translator([...named, ...results.map(entry => entry.name)])
  const renamed = Array.isArray(given)
    ? given.filter(isRaw).map((entry, index) => ({ label: text(pick(entry, 'label', 'title', 'text')) || named[index], ...entry, name: letters.name(named[index]!), symbol: undefined }))
    : isRaw(given)
      ? Object.fromEntries(Object.entries(given).map(([name, value]) => [letters.name(name.trim()), value]))
      : {}
  const unit = units(raw.units)
  const read = readParams(renamed, []).map(param => {
    const name = letters.back(param.name)

    return { ...param, label: param.label === param.name ? name : param.label, unit: param.unit || (param.label.includes(unit[name] ?? '\u0000') ? '' : (unit[name] ?? '')) }
  })
  const entryOf = (name: string) => (Array.isArray(renamed) ? renamed.find(entry => entry.name === name) : Object.hasOwn(renamed, name) ? renamed[name] : undefined)
  const signs = signsOf(read.map(param => ({ ...param, name: letters.back(param.name) })), name => wordsOf(entryOf(letters.name(name))), results.map(entry => entry.formula))
  const labels = units(pick(raw, 'labels', 'names'))
  const known = read.map(param => param.name)
  const skipped: string[] = []

  const found = results.flatMap((entry): Result[] => {
    const measure = entry.unit || unit[entry.name] || ''

    try {
      const { exact, used } = exactly(entry.formula, measure, signs, known.map(name => letters.back(name)))
      const compute = compileExpression(letters.text(exact), known)
      const written = letters.name(entry.name)
      // "I (A)" is a name nothing can refer to.
      const letter = PLAIN.test(written) ? written : `result${known.length}`

      if (!known.includes(letter)) {
        known.push(letter)
      }

      if (saysDegrees(measure)) {
        signs.set(entry.name, '°')
      } else if (/^\s*%/.test(measure) && /100/.test(exact) && !results.some(other => divides(other.formula, entry.name))) {
        signs.set(entry.name, '%')
      }

      return [{ compute, exact, formula: entry.formula, label: entry.label || labels[entry.name] || '', letter, name: entry.name, signs: used, unit: measure }]
    } catch {
      skipped.push(entry.name)

      return []
    }
  })

  if (found.length === 0) {
    const missing = results.length > 0 ? `"${results[0]!.formula.slice(0, 60)}" uses something that is not in "params", or is not a formula` : 'There is no formula in "results"'

    throw new Error(`${missing}. Example: {"type":"calc","params":{"V":[12,0,24],"R":[6,1,50]},"results":{"I":"V/R"},"units":{"I":"A"}}`)
  }

  const params = read.map(param => {
    const name = letters.back(param.name)
    const sign = found.map(result => result.signs[name]).find(Boolean)
    const words = `${param.label} ${param.unit}`

    // The slider says how it is meant, unless its label does.
    return sign && !(sign === '%' ? PERCENT.test(words) : saysDegrees(words)) ? { ...param, unit: sign } : param
  })
  const wanted = Array.isArray(raw.plot) ? text(raw.plot[0]) : isRaw(raw.plot) ? text(pick(raw.plot, 'x', 'param', 'name', 'against')) : text(raw.plot)
  const none = raw.plot === false || raw.plot === null || /^(?:none|no|off|false|없음)$/i.test(wanted)
  const on = params.find(param => param.name === letters.name(wanted) || param.label === wanted) ?? params.find(param => param.name.toLowerCase() === wanted.toLowerCase()) ?? params[0]

  return { params, plot: none || !on ? '' : on.name, results: found, skipped, symbols: Object.fromEntries(params.map(param => [param.name, letters.back(param.name)])) }
}

/** Every result for these slider values, each one able to use the ones before it. */
export function computeAll(results: readonly Result[], values: Readonly<Record<string, number>>): number[] {
  const known: Record<string, number> = { ...values }

  return results.map(result => (known[result.letter] = result.compute(known)))
}

const LETTER = /[\wα-ωΑ-Ω가-힣]/

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹'

/** A sum with school signs and room around them: 100*(1+5/100)^10 → 100 × (1 + 5 ÷ 100)¹⁰. */
export const spoken = (sum: string): string =>
  sum
    .replace(/\*\*/g, '^')
    .replace(/\s*\^\s*/g, '^')
    .replace(/\^\(?(\d+)\)?(?![\d.])/g, (_all, power: string) => [...power].map(digit => RAISED[Number(digit)]).join(''))
    .replace(/\s*\*\s*/g, ' × ')
    .replace(/\s*\/\s*/g, ' ÷ ')
    .replace(/(?<=[^\s(,])\s*([+−-])\s*(?=\S)/g, (all: string, sign: string, at: number, whole: string) => (/[×÷^(,+−-]\s*$|\de$/i.test(whole.slice(0, at)) ? all : ` ${sign === '-' ? '−' : sign} `))
    .replace(/^-/, '−')
    .trim()

/** The formula with its numbers put in, or '' when that would not read as the same sum. `write` gives a number as text. */
export function filled(formula: string, values: Readonly<Record<string, number>>, value: number, write: (value: number) => string, { exact, signs }: Pick<Result, 'exact' | 'signs'> = { exact: formula, signs: {} }): string {
  const names = Object.keys(values).sort((a, b) => b.length - a.length)

  const put = (formula: string, as: (value: number, name: string) => string) => {
    let found = ''

    for (let at = 0; at < formula.length; ) {
      const before = formula[at - 1] ?? ''
      const name = names.find(entry => formula.startsWith(entry, at) && !(LETTER.test(before) && !/\d/.test(before)) && !LETTER.test(formula[at + entry.length] ?? ''))

      if (name) {
        const figure = as(values[name]!, name)
        found += `${/[\d)]$/.test(found.trimEnd()) ? '*' : ''}${figure.startsWith('-') || figure.startsWith('−') || /e/i.test(figure) ? `(${figure})` : figure}`
        at += name.length
      } else {
        found += formula[at]
        at += 1
      }
    }

    return found
  }

  try {
    const again = compileExpression(put(exact, String), [])({})

    if (!(Math.abs(again - value) <= Math.abs(value) * 1e-9 + 1e-12)) {
      return ''
    }
  } catch {
    return ''
  }

  const shown = put(formula, (figure, name) => `${write(figure)}${signs[name] ?? ''}`)

  return shown === formula ? '' : spoken(shown)
}
