// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { $requestedLocale } from '@/i18n/runtime'

import { installKoreanLiterals } from './literal-ko'

const tick = () => new Promise(resolve => requestAnimationFrame(() => resolve(null)))

describe('installKoreanLiterals', () => {
  it('swaps known English literals only while the language is Korean', async () => {
    document.body.innerHTML = '<p id="a">More settings</p><p id="b">Unlisted English sentence</p><p id="c">기본 · This device</p><input id="d" placeholder="Open logs">'
    $requestedLocale.set('en')
    installKoreanLiterals()
    await tick()
    expect(document.getElementById('a')?.textContent).toBe('More settings')

    $requestedLocale.set('ko')
    await tick()
    await tick()
    expect(document.getElementById('a')?.textContent).toBe('추가 설정')
    expect(document.getElementById('b')?.textContent).toBe('Unlisted English sentence')
    expect(document.getElementById('c')?.textContent).toBe('기본 · 이 컴퓨터')
    expect(document.getElementById('d')?.getAttribute('placeholder')).toBe('로그 열기')

    const late = document.createElement('p')
    late.textContent = 'Use Plaid through Hermes'
    document.body.append(late)
    await tick()
    expect(late.textContent).toBe('Hermes에서 Plaid 사용')
  })
})
