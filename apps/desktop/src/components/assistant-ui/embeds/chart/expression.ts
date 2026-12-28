/**
 * A small maths reader for function charts: `a*sin(b x) + x^2`. Its own parser instead of `eval`, because the text comes
 * from a model. It knows numbers, the chart's variables, the constants and functions below, and nothing else.
 */

export type Evaluate = (values: Readonly<Record<string, number>>) => number

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  abs: Math.abs,
  acos: Math.acos,
  asin: Math.asin,
  atan: Math.atan,
  ceil: Math.ceil,
  cos: Math.cos,
  cosh: Math.cosh,
  exp: Math.exp,
  floor: Math.floor,
  ln: Math.log,
  log: (value, base) => (base === undefined ? Math.log10(value) : Math.log(value) / Math.log(base)),
  log10: Math.log10,
  log2: Math.log2,
  max: Math.max,
  min: Math.min,
  mod: (a, b) => a - b * Math.floor(a / b),
  pow: Math.pow,
  round: Math.round,
  sign: Math.sign,
  sin: Math.sin,
  sinh: Math.sinh,
  sqrt: Math.sqrt,
  tan: Math.tan,
  tanh: Math.tanh
}

const CONSTANTS: Record<string, number> = { e: Math.E, pi: Math.PI, π: Math.PI }
const MAX_LENGTH = 400

type Token = { kind: 'name' | 'number' | 'op'; text: string }

const TOKEN = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-zA-Zπθ_][a-zA-Z0-9_]*)|(\*\*|[-+*/^(),|]))/gy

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

    at = TOKEN.lastIndex

    if (match[1]) {
      tokens.push({ kind: 'number', text: match[1] })
    } else if (match[2]) {
      tokens.push(...splitName(match[2], variables))
    } else {
      tokens.push({ kind: 'op', text: match[3] === '**' ? '^' : match[3]! })
    }
  }

  return tokens
}

/** `ax` is a·x when a and x are variables; an unknown name is an error, not a zero. */
function splitName(name: string, variables: ReadonlySet<string>): Token[] {
  const known = (part: string) => variables.has(part) || Object.hasOwn(CONSTANTS, part) || Object.hasOwn(FUNCTIONS, part)

  if (known(name)) {
    return [{ kind: 'name', text: name }]
  }

  const parts = [...name]

  if (parts.every(part => variables.has(part) || Object.hasOwn(CONSTANTS, part))) {
    return parts.map(text => ({ kind: 'name', text }))
  }

  throw new Error(`Unknown name "${name}"`)
}

export function compileExpression(source: string, names: readonly string[]): Evaluate {
  const text = source
    .slice(0, MAX_LENGTH + 1)
    .replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=/, '')
    .replace(/Math\./g, '')
    .replace(/[×·]/g, '*')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')

  if (!text.trim() || text.length > MAX_LENGTH) {
    throw new Error('Empty or too long')
  }

  const variables = new Set(names)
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
    const base = atom()

    if (!isOp('^')) {
      return base
    }

    at += 1
    const exponent = unary(inBars)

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
      const inner = sum()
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

    if (Object.hasOwn(FUNCTIONS, name) && !variables.has(name)) {
      const call = FUNCTIONS[name]!

      if (!isOp('(')) {
        const inner = power(false)

        return v => call(inner(v))
      }

      at += 1
      const args = [sum()]

      while (isOp(',')) {
        at += 1
        args.push(sum())
      }

      take(')')

      return v => call(...args.map(arg => arg(v)))
    }

    return variables.has(name) ? v => v[name]! : () => CONSTANTS[name]!
  }

  const result = sum()

  if (at < tokens.length) {
    throw new Error(`Unexpected "${tokens[at]!.text}"`)
  }

  return result
}
