import { afterEach, describe, expect, it } from 'vitest'

import { brandDeep, brandText, installBrand } from './brand'

afterEach(() => installBrand(false))

describe('brand', () => {
  it('changes nothing until it is installed', () => {
    expect(brandText('Hermes is ready')).toBe('Hermes is ready')
  })

  it('names the product in plain and Korean text', () => {
    installBrand()
    expect(brandText('Hermes Agent is ready. Ask Hermes.')).toBe('Dianoia is ready. Ask Dianoia.')
    expect(brandText('Hermes가 멈췄습니다. Hermes의 설정')).toBe('Dianoia가 멈췄습니다. Dianoia의 설정')
  })

  it('leaves commands, links, paths, model names and services alone', () => {
    installBrand()

    for (const text of [
      '`Hermes run`',
      'https://x.y/Hermes',
      'C:\\Hermes\\logs',
      'Hermes 4 70B',
      'Hermes-4-405B',
      'Hermes Cloud',
      'hermes gateway run',
      'HermesHome',
      'Hermes.exe'
    ]) {
      expect(brandText(text)).toBe(text)
    }
  })

  it('keeps the words a formatter is given', () => {
    installBrand()
    const copy = brandDeep({ rows: ['Hermes'], title: (name: string) => `Hermes opened ${name}` })
    expect(copy.title('Hermes 신화')).toBe('Dianoia opened Hermes 신화')
    expect(copy.rows).toEqual(['Dianoia'])
  })
})
