/**
 * A small maths reader for function charts: `a*sin(b x) + x^2`. Its own parser instead of `eval`, because the text comes
 * from a model. It knows numbers, the chart's variables, the constants and functions below, and nothing else.
 */

export type Evaluate = (values: Readonly<Record<string, number>>) => number

/** Γ by Lanczos; factorials and binomials of any size come from it. */
function gamma(x: number): number {
  if (x < 0.5) {
    return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x))
  }

  const terms = [676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406, 12.507343278686905, -0.13857109526572012, 9.984369578019572e-6, 1.5056327351493116e-7]
  const shifted = x - 1
  const base = shifted + 7.5
  const sum = terms.reduce((total, term, index) => total + term / (shifted + index + 1), 0.9999999999998099)

  return Math.sqrt(2 * Math.PI) * base ** (shifted + 0.5) * Math.exp(-base) * sum
}

const factorial = (n: number) => (Number.isInteger(n) && n >= 0 && n < 171 ? Math.round(gamma(n + 1)) : n > -1 ? gamma(n + 1) : NaN)

function choose(n: number, k: number): number {
  if (k < 0 || k > n) {
    return 0
  }

  const steps = Math.min(k, n - k)

  // C(2002, 1001) already has 601 digits, far past the largest number there is.
  if (!(steps <= 1000)) {
    return Number.isNaN(steps) ? NaN : Infinity
  }

  let result = 1

  for (let index = 1; index <= steps && result < Infinity; index += 1) {
    result = (result * (n - steps + index)) / index
  }

  return result < 1e9 ? Math.round(result * 1e6) / 1e6 : result
}

/** ln n!, by Stirling where n! itself is too large. */
const logFactorial = (n: number) => (n < 171 ? Math.log(gamma(n + 1)) : n * Math.log(n) - n + Math.log(2 * Math.PI * n) / 2 + 1 / (12 * n))

/** The chance of k hits in n tries; through logarithms when C(n, k) is too large to be a number. */
function binomial(n: number, k: number, p: number): number {
  const ways = choose(n, k)

  return ways < Infinity || !(p > 0 && p < 1) ? (ways < Infinity ? ways * p ** k * (1 - p) ** (n - k) : 0) : Math.exp(logFactorial(n) - logFactorial(k) - logFactorial(n - k) + k * Math.log(p) + (n - k) * Math.log(1 - p))
}

/** Area under the normal curve up to x (Abramowitz and Stegun 7.1.26, error below 1.5e-7). */
function normalArea(x: number, mean = 0, deviation = 1): number {
  const z = (x - mean) / (deviation * Math.SQRT2)
  const t = 1 / (1 + 0.3275911 * Math.abs(z))
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z)

  return 0.5 * (1 + Math.sign(z) * erf)
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  acos: Math.acos,
  asin: Math.asin,
  arccos: Math.acos,
  arcsin: Math.asin,
  arctan: Math.atan,
  atan: Math.atan,
  atan2: Math.atan2,
  binom: (n, k, p) => binomial(n, k, p!),
  cbrt: Math.cbrt,
  ceil: Math.ceil,
  cos: Math.cos,
  cosh: Math.cosh,
  cot: value => 1 / Math.tan(value),
  csc: value => 1 / Math.sin(value),
  deg: value => (value * 180) / Math.PI,
  exp: Math.exp,
  fact: factorial,
  floor: Math.floor,
  ln: Math.log,
  log: (value, base) => (base === undefined ? Math.log10(value) : Math.log(value) / Math.log(base)),
  gamma,
  log10: Math.log10,
  log2: Math.log2,
  max: Math.max,
  min: Math.min,
  mod: (a, b) => a - b * Math.floor(a / b),
  nCr: choose,
  normal: (x, mean = 0, deviation = 1) => Math.exp(-((x - mean) ** 2) / (2 * deviation ** 2)) / (deviation * Math.sqrt(2 * Math.PI)),
  normalcdf: normalArea,
  pow: Math.pow,
  rad: value => (value * Math.PI) / 180,
  round: Math.round,
  sec: value => 1 / Math.cos(value),
  sign: Math.sign,
  sin: Math.sin,
  sinh: Math.sinh,
  sqrt: Math.sqrt,
  tan: Math.tan,
  tanh: Math.tanh
}

const CONSTANTS: Record<string, number> = { PI: Math.PI, e: Math.E, pi: Math.PI, tau: 2 * Math.PI, π: Math.PI }
const MAX_LENGTH = 400

type Token = { /** Written right after the one before it, without a space. */ joined?: boolean; kind: 'name' | 'number' | 'op'; text: string }

const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-zA-Zα-ωΑ-Ω_][a-zA-Z0-9_]*)|(\*\*|<=|>=|==|!=|[-+*/^(),|<>?:!]))/gy

function tokenize(text: string, variables: ReadonlySet<string>): Token[] {
  const tokens: Token[] = []
  TOKEN.lastIndex = 0
  let at = 0

  while (at < text.length) {
    TOKEN.lastIndex = at
    const match = TOKEN.exec(text)

    if (!match) {
      if (text.slice(at).trim()) {
        throw new Error(`Cannot read "${text.slice(at, at + 12)}"`)
      }

      break
    }

    const joined = at > 0 && !/^\s/.test(match[0])
    const count = tokens.length
    at = TOKEN.lastIndex

    if (match[1]) {
      tokens.push({ kind: 'number', text: match[1] })
    } else if (match[2]) {
      tokens.push(...splitName(match[2], variables))
    } else {
      tokens.push({ kind: 'op', text: match[3] === '**' ? '^' : match[3]! })
    }

    tokens.slice(count).forEach((token, index) => (token.joined = joined || index > 0))
  }

  return tokens
}

const NAMES = Object.keys(FUNCTIONS).sort((a, b) => b.length - a.length)
/** "log_2": the logarithm to a base of its own. */
const LOG_BASE = /^log_(\d+|[a-zA-Z])/

/** `sinx`, `xlnx`, `sin2x` and `log_2x` in their parts, or null. Letters after a function need a variable: "sine" is a word. */
function runTogether(name: string, single: (letter: string) => boolean, isVariable: (letter: string) => boolean): null | string[] {
  const based = LOG_BASE.exec(name)?.[0]
  const letters = (part: string) => [...part].every(single)

  for (let start = 0; start <= 2 && start < name.length; start += 1) {
    const rest = name.slice(start)
    const call = start === 0 && based ? based : NAMES.find(entry => rest.startsWith(entry))

    if (!call || !letters(name.slice(0, start))) {
      continue
    }

    const [, figure = '', after = ''] = /^(\d*)(.*)$/.exec(rest.slice(call.length))!
    const whole = !figure && !after

    if ((whole && (start > 0 || based)) || (after.length > 0 && after.length <= 3 && letters(after) && [...after].some(isVariable))) {
      return [...name.slice(0, start), call, ...(figure ? [figure] : []), ...after]
    }
  }

  return null
}

/** `ax` is a·x when a and x are variables; an unknown name is an error, not a zero. */
function splitName(name: string, variables: ReadonlySet<string>): Token[] {
  const known = (part: string) => variables.has(part) || Object.hasOwn(CONSTANTS, part) || Object.hasOwn(FUNCTIONS, part)

  if (known(name)) {
    return [{ kind: 'name', text: name }]
  }

  const single = (part: string) => variables.has(part) || Object.hasOwn(CONSTANTS, part)
  const parts = [...name].every(single) ? [...name] : runTogether(name, single, part => variables.has(part))

  if (!parts) {
    throw new Error(`Unknown name "${name}"`)
  }

  return parts.map(text => ({ kind: /^\d/.test(text) ? 'number' : 'name', text }))
}

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿˣ'
const LOWERED = '₀₁₂₃₄₅₆₇₈₉'

const openBrackets = (text: string) => [...text].reduce((open, char) => (char === '(' ? open + 1 : char === ')' ? Math.max(0, open - 1) : open), 0)

/** Maths as people and models type it (superscripts, ×, √, a little LaTeX) in the plain form read below. */
export function plainMaths(source: string): string {
  let text = source.replace(/^\s*\$+|\$+\s*$/g, '')

  // Innermost braces first, so nested ones resolve.
  for (let round = 0; round < 12 && text.includes('{'); round += 1) {
    text = text
      .replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, '(($1)/($2))')
      .replace(/\\sqrt\s*\[(\d+)\]\s*\{([^{}]*)\}/g, '(($2)^(1/$1))')
      .replace(/\\sqrt\s*\{([^{}]*)\}/g, 'sqrt($1)')
      .replace(/\^\s*\{([^{}]*)\}/g, '^($1)')
      .replace(/_\s*\{(\w+)\}/g, '_$1 ')
  }

  return text
    // "x^2 (포물선)" says what it is after the formula.
    .replace(/\s*\([^()]*[가-힣][^()]*\)\s*$/, '')
    .replace(/\\(?:left|right|,|;|!|quad)/g, '')
    .replace(/\\(?:cdot|times)/g, '*')
    .replace(/\\(?=[a-zA-Z])/g, '')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\b(?:Math|math|np|numpy)\./g, '')
    // 1,000x; but max(1,200) has two values.
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (figure, at: number, all: string) => (openBrackets(all.slice(0, at)) > 0 ? figure : figure.replace(/,/g, '')))
    .replace(/[×·∙⋅]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/√\s*(?=\()/g, 'sqrt')
    .replace(/√\s*([\w.]+)/g, 'sqrt($1)')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿˣ]+/g, raised => `^(${[...raised].map(char => '0123456789-nx'[RAISED.indexOf(char)]).join('')})`)
    .replace(/log([₀-₉]+)/g, (_all, base: string) => `log_${[...base].map(digit => LOWERED.indexOf(digit)).join('')} `)
    .replace(/∞/g, '1e999')
    .replace(/(?<![a-zA-Z_])theta\b/g, 'θ')
    // sin^2(x) is (sin(x))^2; sin^-1(x) is the inverse.
    .replace(/\b(sin|cos|tan)\^\(?-1\)?\s*(?=[(\w])/g, 'a$1 ')
    .replace(/\b(sin|cos|tan|log|ln)\^\(?(\d+)\)?\s*(\([^()]*\)|[a-zA-Zθ]\w*)/g, '($1($3))^$2')
}

export function compileExpression(source: string, names: readonly string[]): Evaluate {
  const read = plainMaths(source.slice(0, MAX_LENGTH + 1))
  // A bracket left open at the end is closed.
  const text = `${read}${')'.repeat(openBrackets(read))}`.replace(/^\s*(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=(?!=)/, '')

  if (!text.trim() || text.length > MAX_LENGTH) {
    throw new Error('Empty or too long')
  }

  const variables = new Set(names)

  // θ and theta are one letter, whichever the sliders use.
  if (variables.has('theta')) {
    variables.add('θ')
  }

  const tokens = tokenize(text, variables)
  let at = 0
  const peek = () => tokens[at]
  const isOp = (op: string) => peek()?.kind === 'op' && peek()!.text === op

  const take = (op: string) => {
    if (!isOp(op)) {
      throw new Error(`Expected "${op}"`)
    }

    at += 1
  }

  /** Comparison and choice, so a formula can have pieces: x < 0 ? -x : x^2. */
  const choice = (): Evaluate => {
    const left = sum()
    let test = left
    const sign = peek()?.kind === 'op' ? peek()!.text : ''

    if (['!=', '<', '<=', '==', '>', '>='].includes(sign)) {
      at += 1
      const right = sum()
      const compare: Record<string, (a: number, b: number) => boolean> = {
        '!=': (a, b) => a !== b,
        '<': (a, b) => a < b,
        '<=': (a, b) => a <= b,
        '==': (a, b) => a === b,
        '>': (a, b) => a > b,
        '>=': (a, b) => a >= b
      }
      test = v => Number(compare[sign]!(left(v), right(v)))
    }

    if (!isOp('?')) {
      return test
    }

    at += 1
    const yes = choice()
    take(':')
    const no = choice()

    return v => (test(v) ? yes(v) : no(v))
  }

  const sum = (inBars = false): Evaluate => {
    let left = product(inBars)

    while (isOp('+') || isOp('-')) {
      const minus = tokens[at++]!.text === '-'
      const a = left
      const b = product(inBars)
      left = minus ? v => a(v) - b(v) : v => a(v) + b(v)
    }

    return left
  }

  const startsFactor = (inBars: boolean) => {
    const token = peek()

    return Boolean(token) && (token!.kind !== 'op' || token!.text === '(' || (token!.text === '|' && !inBars))
  }

  /** A number, a variable or a constant comes next: it still belongs to "sin 2x", unlike another function. */
  const isFactor = (ahead = 0) => {
    const token = tokens[at + ahead]

    return token !== undefined && token.kind !== 'op' && (token.kind === 'number' || variables.has(token.text) || Object.hasOwn(CONSTANTS, token.text))
  }

  /** What a function without brackets is taken of: sin 2x is sin(2x), sin x cos x is a product, and so is sin x e^x. */
  const bareArgument = (): Evaluate => {
    const byNumber = peek()?.kind === 'number' || Object.hasOwn(CONSTANTS, peek()?.text ?? '')
    let inner = unary(false)

    for (;;) {
      // sin 2*x, too.
      const star = byNumber && isOp('*') && isFactor(1)
      const grows = tokens[at]?.text === 'e' && tokens[at + 1]?.text === '^'

      if (!star && (!isFactor() || grows)) {
        return inner
      }

      at += Number(star)
      const [first, next] = [inner, power(false)]
      inner = v => first(v) * next(v)
    }
  }

  const product = (inBars: boolean): Evaluate => {
    let left = unary(inBars)

    for (;;) {
      const a = left

      if (isOp('*') || isOp('/')) {
        const divide = tokens[at++]!.text === '/'
        const b = unary(inBars)
        left = divide ? v => a(v) / b(v) : v => a(v) * b(v)
      } else if (startsFactor(inBars)) {
        const b = power(inBars)
        left = v => a(v) * b(v)
      } else {
        return left
      }
    }
  }

  const unary = (inBars: boolean): Evaluate => {
    if (isOp('-')) {
      at += 1
      const inner = unary(inBars)

      return v => -inner(v)
    }

    if (isOp('+')) {
      at += 1
    }

    return power(inBars)
  }

  const power = (inBars: boolean): Evaluate => {
    let base = atom()

    while (isOp('!')) {
      at += 1
      const whole = base
      base = v => factorial(whole(v))
    }

    if (!isOp('^')) {
      return base
    }

    const before = tokens[at - 1]!
    at += 1
    const bare = isOp('-') ? tokens[at + 1] : peek()
    let exponent = unary(inBars)

    // e^2x is e^(2x) and 2^kx is 2^(kx); x^2y stays x²·y, and 10^8x is a large number of x.
    if (bare && bare.kind !== 'op' && (before.text === 'e' || (before.kind === 'number' && Number(before.text) !== 10)) && !variables.has(before.text)) {
      while (peek()?.joined && isFactor()) {
        const first = exponent
        const next = power(inBars)
        exponent = v => first(v) * next(v)
      }
    }

    return v => base(v) ** exponent(v)
  }

  const atom = (): Evaluate => {
    const token = tokens[at++]

    if (!token) {
      throw new Error('Unexpected end')
    }

    if (token.kind === 'number') {
      const value = Number(token.text)

      return () => value
    }

    if (token.text === '(') {
      const inner = choice()
      take(')')

      return inner
    }

    if (token.text === '|') {
      const inner = sum(true)
      take('|')

      return v => Math.abs(inner(v))
    }

    if (token.kind !== 'name') {
      throw new Error(`Unexpected "${token.text}"`)
    }

    const { text: name } = token

    const base = LOG_BASE.exec(name)?.[1]

    if ((base || Object.hasOwn(FUNCTIONS, name)) && !variables.has(name)) {
      if (base && !/^\d/.test(base) && !variables.has(base) && !Object.hasOwn(CONSTANTS, base)) {
        throw new Error(`Unknown name "${name}"`)
      }

      const worth = (v: Readonly<Record<string, number>>) => (/^\d/.test(base!) ? Number(base) : (v[base!] ?? CONSTANTS[base!]!))

      if (base) {
        const inner = isOp('(') ? atom() : bareArgument()

        return v => Math.log(inner(v)) / Math.log(worth(v))
      }

      const call = FUNCTIONS[name]!

      if (!isOp('(')) {
        const inner = bareArgument()

        return v => call(inner(v))
      }

      at += 1
      const args = [choice()]

      while (isOp(',')) {
        at += 1
        args.push(choice())
      }

      take(')')

      return v => call(...args.map(arg => arg(v)))
    }

    return variables.has(name) ? v => (name === 'θ' ? (v.θ ?? v.theta!) : v[name]!) : () => CONSTANTS[name]!
  }

  const result = choice()

  if (at < tokens.length) {
    throw new Error(`Unexpected "${tokens[at]!.text}"`)
  }

  return result
}

/**
 * The letters of a formula that nothing explains: `a*sin(b*x)` with only x known gives a and b. A run of letters such as
 * `ax` is taken apart when every letter could stand alone. Words that are neither are left for the reader to refuse.
 */
export function unknownLetters(source: string, known: readonly string[]): string[] {
  const found = new Set<string>()

  for (const [name] of plainMaths(source).matchAll(/[a-zA-Zα-ωΑ-Ω_][a-zA-Z0-9_]*/g)) {
    if (known.includes(name) || Object.hasOwn(CONSTANTS, name) || Object.hasOwn(FUNCTIONS, name)) {
      continue
    }

    const based = LOG_BASE.exec(name)?.[1]
    const apart = runTogether(name, letter => /^[a-zA-Zα-ω]$/.test(letter), letter => known.includes(letter))

    const letters = apart ? [...apart.filter(part => /^[a-zA-Zα-ω]$/.test(part)), ...(based ? [based] : [])] : /^[a-zA-Zα-ω]\d*$/.test(name) ? [name] : name.length <= 3 && /^[a-zA-Zα-ω]+$/.test(name) ? [...name] : []
    letters.filter(letter => !known.includes(letter) && !Object.hasOwn(CONSTANTS, letter) && /^\D/.test(letter)).forEach(letter => found.add(letter))
  }

  return [...found]
}
