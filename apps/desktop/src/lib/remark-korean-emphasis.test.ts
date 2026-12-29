import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'

import { remarkKoreanEmphasis } from './remark-korean-emphasis'
import type { MdastNode } from './remark-soft-breaks'

const plain = (node: MdastNode): string =>
  node.type === 'strong' ? `<b>${node.children!.map(plain).join('')}</b>` : node.type === 'inlineCode' ? `[${node.value}]` : (node.value ?? node.children?.map(plain).join('') ?? '')

const read = (source: string) => {
  const processor = unified().use(remarkParse).use(remarkKoreanEmphasis as never)

  return plain(processor.runSync(processor.parse(source)) as MdastNode)
}

describe('bold before a Korean particle', () => {
  it.each([
    ['요인은 **"충전소"**와 **"가격"**입니다.', '요인은 <b>"충전소"</b>와 <b>"가격"</b>입니다.'],
    ['**`npm install`**을 실행', '<b>[npm install]</b>을 실행'],
    ['**톱니바퀴 A(파랑)**와 **B(빨강)**가 돈다', '<b>톱니바퀴 A(파랑)</b>와 <b>B(빨강)</b>가 돈다'],
    ['**가격**은 그대로', '<b>가격</b>은 그대로'],
    ['2 ** 3 ** 4', '2 ** 3 ** 4'],
    ['a**', 'a**'],
    ['\\*\\*"그대로"\\*\\*요', '**"그대로"**요'],
    ['`**"코드"**와`', '[**"코드"**와]']
  ])('%s', (source, shown) => expect(read(source)).toBe(shown))
})
