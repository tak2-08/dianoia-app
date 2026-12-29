import { list, number, type Raw, show } from '../fields'
import { say } from '../frame'

import { josa } from './words'

export const METHODS = ['bubble', 'selection', 'insertion', 'quick', 'merge'] as const
export type Method = (typeof METHODS)[number]

export const METHOD_NAMES: Record<Method, [string, string]> = {
  bubble: ['버블 정렬', 'Bubble sort'],
  insertion: ['삽입 정렬', 'Insertion sort'],
  merge: ['병합 정렬', 'Merge sort'],
  quick: ['퀵 정렬', 'Quick sort'],
  selection: ['선택 정렬', 'Selection sort']
}

/** What happens in one step; `a` and `b` are the values it is about. */
export type Event =
  | { a: number; b: number; kind: 'compare'; swapped: boolean }
  | { a: number; b: number; best: boolean; kind: 'candidate' }
  | { a: number; b: number; kind: 'place' }
  | { a: number; kind: 'pivot' | 'pivot-placed' | 'settled' | 'take' }
  | { a: number; b: number; kind: 'partition'; swapped: boolean; toFront: boolean }
  | { kind: 'done' | 'start' }
  | { kind: 'merge'; left: number[]; right: number[] }
  | { a: number; b: number; kind: 'merge-compare' }
  | { a: number; kind: 'merge-rest' }

export interface Step {
  comparisons: number
  /** Positions in their final place. */
  done: number[]
  event: Event
  /** Positions looked at now. */
  look: number[]
  moves: number
  /** The indices of the given numbers, as they stand now: equal numbers keep their own bar. */
  order: number[]
  /** The part being worked on, first and last position. */
  part?: [number, number]
  pivot?: number
}

export const MOST_BARS = 24

/** Every step from the given order to the sorted one. Pure: the same numbers give the same steps. */
export function sortSteps(values: readonly number[], method: Method, down = false): Step[] {
  const steps: Step[] = []
  const order = values.map((_value, index) => index)
  const done = new Set<number>()
  let comparisons = 0
  let moves = 0

  const at = (position: number) => values[order[position]!]!
  /** Whether a belongs strictly after b. */
  const after = (a: number, b: number) => (down ? a < b : a > b)

  const swap = (a: number, b: number) => {
    ;[order[a], order[b]] = [order[b]!, order[a]!]
    moves += 1
  }

  const note = (event: Event, look: number[] = [], more: Pick<Step, 'part' | 'pivot'> = {}) => {
    steps.push({ comparisons, done: [...done], event, look, moves, order: [...order], ...more })
  }

  const bubble = () => {
    for (let end = order.length - 1; end > 0; end -= 1) {
      let swaps = 0

      for (let index = 0; index < end; index += 1) {
        const [a, b] = [at(index), at(index + 1)]
        const swapped = after(a, b)
        comparisons += 1

        if (swapped) {
          swap(index, index + 1)
          swaps += 1
        }

        note({ a, b, kind: 'compare', swapped }, [index, index + 1])
      }

      done.add(end)

      // A round without a swap means everything already stands right.
      if (swaps === 0) {
        break
      }

      note({ a: at(end), kind: 'settled' }, [end])
    }
  }

  const selection = () => {
    for (let start = 0; start < order.length - 1; start += 1) {
      let best = start

      for (let index = start + 1; index < order.length; index += 1) {
        const better = after(at(best), at(index))
        comparisons += 1
        const event: Event = { a: at(index), b: at(best), best: better, kind: 'candidate' }

        if (better) {
          best = index
        }

        note(event, [...new Set([index, best])], { part: [start, order.length - 1] })
      }

      const [a, b] = [at(best), at(start)]

      if (best !== start) {
        swap(start, best)
      }

      done.add(start)
      note(best === start ? { a, kind: 'settled' } : { a, b, kind: 'place' }, best === start ? [start] : [start, best])
    }
  }

  const insertion = () => {
    for (let next = 1; next < order.length; next += 1) {
      note({ a: at(next), kind: 'take' }, [next], { part: [0, next] })

      for (let index = next; index > 0; index -= 1) {
        const [a, b] = [at(index - 1), at(index)]
        const swapped = after(a, b)
        comparisons += 1

        if (swapped) {
          swap(index - 1, index)
        }

        note({ a, b, kind: 'compare', swapped }, [index - 1, index], { part: [0, next] })

        if (!swapped) {
          break
        }
      }
    }
  }

  const quick = (low: number, high: number) => {
    if (low >= high) {
      return
    }

    const pivot = at(high)
    const part: [number, number] = [low, high]
    note({ a: pivot, kind: 'pivot' }, [high], { part, pivot: high })
    let edge = low

    for (let index = low; index < high; index += 1) {
      const value = at(index)
      const toFront = after(pivot, value)
      const swapped = toFront && index !== edge
      const look = toFront ? [edge] : [index]
      comparisons += 1

      if (toFront) {
        if (swapped) {
          swap(edge, index)
        }

        edge += 1
      }

      note({ a: value, b: pivot, kind: 'partition', swapped, toFront }, look, { part, pivot: high })
    }

    if (edge !== high) {
      swap(edge, high)
    }

    done.add(edge)

    // A side of one number is sorted already.
    for (const [from, to] of [
      [low, edge - 1],
      [edge + 1, high]
    ] as const) {
      if (from === to) {
        done.add(from)
      }
    }

    note({ a: pivot, kind: 'pivot-placed' }, [edge], { part, pivot: edge })
    quick(low, edge - 1)
    quick(edge + 1, high)
  }

  const merge = (low: number, high: number) => {
    if (low >= high) {
      return
    }

    const middle = Math.floor((low + high) / 2)
    merge(low, middle)
    merge(middle + 1, high)
    const left = order.slice(low, middle + 1)
    const right = order.slice(middle + 1, high + 1)
    const part: [number, number] = [low, high]
    const last = low === 0 && high === order.length - 1
    note({ kind: 'merge', left: left.map(index => values[index]!), right: right.map(index => values[index]!) }, [], { part })

    for (let place = low; place <= high; place += 1) {
      const [a, b] = [left[0], right[0]]
      let event: Event

      if (a !== undefined && b !== undefined) {
        comparisons += 1
        const first = after(values[a]!, values[b]!) ? right.shift()! : left.shift()!
        event = first === a ? { a: values[a]!, b: values[b]!, kind: 'merge-compare' } : { a: values[b]!, b: values[a]!, kind: 'merge-compare' }
        order[place] = first
      } else {
        order[place] = (left.shift() ?? right.shift())!
        event = { a: at(place), kind: 'merge-rest' }
      }

      moves += 1
      // What is still waiting keeps its order behind the merged ones.
      ;[...left, ...right].forEach((index, offset) => (order[place + 1 + offset] = index))

      if (last) {
        done.add(place)
      }

      note(event, [place], { part })
    }
  }

  note({ kind: 'start' })

  if (method === 'bubble') {
    bubble()
  } else if (method === 'selection') {
    selection()
  } else if (method === 'insertion') {
    insertion()
  } else if (method === 'quick') {
    quick(0, order.length - 1)
  } else {
    merge(0, order.length - 1)
  }

  order.forEach((_index, position) => done.add(position))
  note({ kind: 'done' })

  return steps
}

/** "5와 2를 비교해요. 5가 더 커서 자리를 바꿔요." */
export function sortSentence(step: Step, count: number, ko: boolean, down = false): string {
  const { event } = step
  const more = down ? '작' : '크'
  const word = (value: number) => show(value)
  const [bigger, smaller] = down ? ['smaller', 'larger'] : ['larger', 'smaller']

  switch (event.kind) {
    case 'compare': {
      const [a, b] = [word(event.a), word(event.b)]
      const met = say(ko, `${josa(a, '과/와')} ${josa(b, '을/를')} 비교해요.`, `Compare ${a} and ${b}.`)

      return event.swapped
        ? `${met} ${say(ko, `${josa(a, '이/가')} 더 ${more === '크' ? '커서' : '작아서'} 자리를 바꿔요.`, `${a} is ${bigger}, so they swap.`)}`
        : `${met} ${event.a === event.b ? say(ko, '같으니 그대로 둬요.', 'They are equal, so they stay.') : say(ko, '순서가 맞으니 그대로 둬요.', 'They are in order, so they stay.')}`
    }

    case 'candidate': {
      const [a, b] = [word(event.a), word(event.b)]
      const extreme = down ? '큰' : '작은'
      const met = say(ko, `${josa(a, '을/를')} 지금까지 가장 ${extreme} ${josa(b, '과/와')} 비교해요.`, `Compare ${a} with ${b}, the ${smaller}st so far.`).replace('largerst', 'largest').replace('smallerst', 'smallest')

      return event.best
        ? `${met} ${say(ko, `${josa(a, '이/가')} 더 ${down ? '커요' : '작아요'}. 이제 가장 ${extreme} 수는 ${a}${josa(a, '이/가').endsWith('이') ? '이에요' : '예요'}.`, `${a} is ${smaller}, so it takes over.`)}`
        : `${met} ${say(ko, `가장 ${extreme} 수는 그대로예요.`, `${b} stays.`)}`
    }

    case 'place':
      return say(ko, `가장 ${down ? '큰' : '작은'} ${josa(word(event.a), '을/를')} 앞으로 보내고 ${josa(word(event.b), '과/와')} 자리를 바꿔요.`, `${word(event.a)} goes to the front and swaps with ${word(event.b)}.`)

    case 'settled':
      return say(ko, `${josa(word(event.a), '은/는')} 이제 제자리예요.`, `${word(event.a)} is now in its place.`)

    case 'take':
      return say(ko, `다음 수 ${josa(word(event.a), '을/를')} 앞쪽에서 들어갈 자리를 찾아 넣어요.`, `Take the next number, ${word(event.a)}, and find its place among those before it.`)

    case 'pivot':
      return say(ko, `맨 끝의 ${josa(word(event.a), '을/를')} 기준으로 정해요.`, `Take the last number, ${word(event.a)}, as the pivot.`)

    case 'partition': {
      const [a, b] = [word(event.a), word(event.b)]
      const met = say(ko, `${josa(a, '을/를')} 기준 ${josa(b, '과/와')} 비교해요.`, `Compare ${a} with the pivot ${b}.`)

      return event.toFront
        ? `${met} ${say(ko, `더 ${down ? '커서' : '작아서'} 앞쪽에 ${event.swapped ? '보내요' : '둬요'}.`, `It is ${smaller}, so it ${event.swapped ? 'goes' : 'stays'} in front.`)}`
        : `${met} ${event.a === event.b ? say(ko, '같으니 뒤쪽에 둬요.', 'It is equal, so it stays behind.') : say(ko, `더 ${down ? '작아서' : '커서'} 뒤쪽에 둬요.`, `It is ${bigger}, so it stays behind.`)}`
    }

    case 'pivot-placed':
      return say(ko, `기준 ${josa(word(event.a), '을/를')} 두 무리 사이에 놓아요. 이제 제자리예요.`, `The pivot ${word(event.a)} goes between the two groups. It is now in its place.`)

    case 'merge': {
      const [left, right] = [event.left, event.right].map(part => (part.length > 6 ? say(ko, `${part.length}개`, `${part.length} numbers`) : `[${part.map(word).join(', ')}]`))

      return say(ko, `정렬된 두 묶음 ${josa(left!, '과/와')} ${josa(right!, '을/를')} 하나로 합쳐요.`, `Merge the two sorted parts ${left} and ${right}.`)
    }

    case 'merge-compare': {
      const [a, b] = [word(event.a), word(event.b)]

      return event.a === event.b
        ? say(ko, `두 묶음의 맨 앞이 ${josa(a, '으로/로')} 같아요. 왼쪽 것을 먼저 놓아요.`, `Both parts start with ${a}. The left one goes first.`)
        : say(ko, `두 묶음의 맨 앞 ${josa(a, '과/와')} ${josa(b, '을/를')} 비교해요. ${josa(a, '이/가')} 더 ${down ? '커서' : '작아서'} 먼저 놓아요.`, `Compare the first of each part, ${a} and ${b}. ${a} is ${smaller}, so it goes first.`)
    }

    case 'merge-rest':
      return say(ko, `한쪽 묶음이 비었어요. 남은 ${josa(word(event.a), '을/를')} 그대로 놓아요.`, `One part is empty, so the remaining ${word(event.a)} follows.`)

    case 'start':
      return say(ko, `숫자 ${count}개를 ${down ? '큰' : '작은'} 것부터 놓을 거예요. 재생을 눌러 보세요.`, `${count} numbers, to be put in order from ${down ? 'large to small' : 'small to large'}. Press play.`)

    case 'done':
      return say(ko, '정렬이 끝났어요.', 'Everything is in order.')
  }
}

/** The numbers of a block, whatever they are called. */
export function readNumbers(raw: Raw): number[] {
  for (const name of ['data', 'values', 'numbers', 'array', 'list', 'items', 'input', 'arr', 'nums', 'x']) {
    const given = raw[name]
    const found = (typeof given === 'string' ? list(given.replace(/[[\](){}]/g, '').replace(/(\d)\s+(?=[-\d])/g, '$1, ')) : list(given))
      .map(entry => number(typeof entry === 'object' && entry !== null ? Object.values(entry).find(value => number(value) !== null) : entry))
      .filter(entry => entry !== null)

    if (found.length > 0) {
      return found
    }
  }

  return []
}

export function methodNamed(name: string): Method | undefined {
  const words: [Method, RegExp][] = [
    ['bubble', /bubble|버블|거품/i],
    ['selection', /select|선택/i],
    ['insertion', /insert|삽입/i],
    ['quick', /quick|퀵/i],
    ['merge', /merge|병합|합병/i]
  ]

  return words.find(([, pattern]) => pattern.test(name))?.[0]
}
