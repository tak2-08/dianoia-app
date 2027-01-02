import { describe, expect, it } from 'vitest'

import { blockTitle, languageName } from './code-block-head'

describe('code block head', () => {
  it('names languages and leaves plain text unnamed', () => {
    expect(languageName('py')).toBe('Python')
    expect(languageName('zig')).toBe('zig')
    expect(languageName('text')).toBe('')
    expect(languageName(undefined)).toBe('')
  })

  it('titles a block by its first real line', () => {
    expect(blockTitle('\n# app.py\nimport os', 'Python')).toBe('app.py')
    expect(blockTitle('{\n  "a": 1\n}', 'JSON')).toBe('"a": 1')
    expect(blockTitle('{}', 'JSON')).toBe('JSON')
  })
})
