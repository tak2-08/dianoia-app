import { useMemo, useState } from 'react'

import { niceTicks } from '../../../chart/spec'
import { number, pick, type Raw, text } from '../../fields'
import { DrawFrame, PlayButton, say, useClock, useFrameCopy, useKo } from '../../frame'
import type { DrawProps } from '../../index'
import { GRID, INK, MUTED } from '../../plot'

import { totals } from './physics'
import { gathered } from './read'
import { Facts, figure, Mark, ORANGE, pathOf, SOFT, SURFACE } from './scene'

/** What is thrown: its outcomes in order, their chances, and what each is worth in the average. */
export interface Chance {
  coin: boolean
  dice: number
  chances: number[]
  /** Throws one press of the long button makes. */
  many: number
  /** The value of the first outcome; the rest follow by one. */
  first: number
  sides: number
}

const held = (value: null | number, low: number, high: number, usual: number) => (value === null || !Number.isFinite(value) ? usual : Math.min(high, Math.max(low, value)))

export function readChance(raw: Raw, type: string): Chance {
  const all = gathered(raw)
  const coin = /^coin/.test(type)
  const single = (...names: string[]) => {
    const value = pick(all, ...names)

    return number(Array.isArray(value) ? value[0] : value)
  }
  const count = single('count', 'n', 'number', 'dice', 'coins')
  const throws = single('throws', 'rolls', 'flips', 'tosses', 'trials', 'times', 'repeat', '횟수')
  // {"type": "dice", "count": 100} asks for a hundred throws, not for a hundred dice.
  const many = Math.round(held(throws ?? (count !== null && (coin || count > 6) ? count : null), 1, 10_000, 100))

  if (coin) {
    const p = held(single('p', 'probability', 'heads', 'bias'), 0, 1, 0.5)

    return { chances: [p, 1 - p], coin, dice: 1, first: 0, many, sides: 2 }
  }

  const dice = Math.round(held(count !== null && count <= 6 ? count : null, 1, 6, 1))
  const sides = Math.round(held(single('sides', 'faces', '면'), 2, 20, 6))

  return { chances: totals(dice, sides), coin, dice, first: dice, many, sides }
}

export interface Tally {
  counts: number[]
  /** [throws so far, average so far], thinned out as it grows. */
  course: [number, number][]
  last: number[]
  sum: number
  thrown: number
}

const MOST = 100_000
const POINTS = 400

export const emptyTally = (chance: Chance): Tally => ({ counts: chance.chances.map(() => 0), course: [], last: [], sum: 0, thrown: 0 })

/** The tally after `times` more throws. Dice are thrown one by one, never drawn from the expected shares. */
export function thrown(tally: Tally, chance: Chance, times: number, random: () => number = Math.random): Tally {
  const counts = [...tally.counts]
  let course = [...tally.course]
  let { last, sum, thrown: total } = tally
  const rounds = Math.min(times, MOST - total)

  for (let round = 0; round < rounds; round += 1) {
    // Heads count as 1, so their average is their share.
    last = chance.coin ? [random() < chance.chances[0]! ? 1 : 0] : Array.from({ length: chance.dice }, () => 1 + Math.min(chance.sides - 1, Math.floor(random() * chance.sides)))
    const value = last.reduce((a, b) => a + b, 0)
    counts[chance.coin ? 1 - value : value - chance.first]! += 1
    sum += value
    total += 1
    course.push([total, sum / total])
  }

  if (course.length > POINTS * 2) {
    const every = Math.ceil(course.length / POINTS)
    course = course.filter((_point, index) => index % every === 0 || index === course.length - 1)
  }

  return { counts, course, last, sum, thrown: total }
}

/** Spots of a die by face, on a 3 × 3 grid. */
const SPOTS: Record<number, number[]> = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }

function Die({ sides, value, x, y }: { sides: number; value: number; x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect fill={SURFACE} height={30} rx={7} stroke={INK} strokeWidth={1.5} width={30} x={0.75} y={0.75} />
      {sides <= 6 && SPOTS[value] ? (
        SPOTS[value].map(spot => <circle cx={8 + (spot % 3) * 7.75} cy={8 + Math.floor(spot / 3) * 7.75} fill={INK} key={spot} r={2.6} />)
      ) : (
        <text fill={INK} fontSize={13} fontWeight={600} textAnchor="middle" x={15.75} y={20.5}>
          {value}
        </text>
      )}
    </g>
  )
}

export default function ChanceSim({ raw, type }: DrawProps) {
  const ko = useKo()
  const copy = useFrameCopy()
  const chance = useMemo(() => readChance(raw, type), [raw, type])
  const [tally, setTally] = useState(() => emptyTally(chance))
  const [playing, setPlaying] = useState(false)
  const { chances, coin, dice, first, many, sides } = chance
  const names = coin ? [say(ko, '앞면', 'Heads'), say(ko, '뒷면', 'Tails')] : chances.map((_value, index) => String(first + index))
  const mean = coin ? chances[0]! : (dice * (sides + 1)) / 2
  const average = tally.thrown > 0 ? tally.sum / tally.thrown : null
  const share = (value: number) => figure(Number((value * 100).toFixed(1)), '%')
  const worst = tally.thrown > 0 ? Math.max(...chances.map((value, index) => Math.abs(tally.counts[index]! / tally.thrown - value))) : null

  const player = useClock(playing, () => {
    // Slowly at first, to see single throws; then in handfuls.
    setTally(now => thrown(now, chance, Math.max(1, Math.round(now.thrown / 60))))

    if (tally.thrown >= MOST) {
      setPlaying(false)
    }
  })

  const add = (times: number) => {
    setPlaying(false)
    setTally(now => thrown(now, chance, times))
  }

  const picture = (width: number) => {
    const wide = width >= 560
    const plot = wide ? width * 0.56 : width
    const [top, base] = [58, 238]
    const highest = Math.max(...chances, ...tally.counts.map(count => (tally.thrown > 0 ? count / tally.thrown : 0)))
    const ticks = niceTicks(0, highest * 100, 4)
    const ceiling = ticks.at(-1)! / 100
    const left = 34
    const band = (plot - left - 6) / chances.length
    const bar = Math.min(band * 0.7, 72)
    const y = (value: number) => base - (value / ceiling) * (base - top)
    const every = Math.ceil(20 / band)
    const graph = { base: wide ? base : base + 178, left: wide ? plot + 46 : 34, right: width - 6, top: wide ? top : base + 74 }
    // Every average there can be, so the line is never cut off.
    const reach = coin ? 0.5 : (dice * (sides - 1)) / 2
    const across = (count: number) => graph.left + (Math.log10(Math.max(1, count)) / Math.max(1, Math.log10(Math.max(10, tally.thrown)))) * (graph.right - graph.left)
    const up = (value: number) => Math.min(graph.base, Math.max(graph.top, (graph.top + graph.base) / 2 - ((value - (coin ? 0.5 : mean)) / reach) * ((graph.base - graph.top) / 2)))
    const powers = Array.from({ length: Math.floor(Math.log10(Math.max(10, tally.thrown)) + 1e-9) + 1 }, (_value, index) => 10 ** index)
    const center = coin ? 0.5 : mean

    return (
      <>
        <g>
          {tally.last.length === 0 ? (
            <text fill={MUTED} fontSize={12} x={0} y={24}>
              {coin ? say(ko, '동전을 던져 보세요.', 'Throw the coin.') : say(ko, '주사위를 던져 보세요.', 'Throw the dice.')}
            </text>
          ) : coin ? (
            <>
              <circle cx={16} cy={18} fill={tally.last[0] ? 'var(--chart-6)' : SOFT} r={15} stroke={INK} strokeWidth={1.5} />
              <text fill={INK} fontSize={12} x={40} y={22}>
                {names[tally.last[0] ? 0 : 1]}
              </text>
            </>
          ) : (
            <>
              {tally.last.map((value, index) => (
                <Die key={index} sides={sides} value={value} x={index * 38} y={2} />
              ))}
              {dice > 1 && (
                <text fill={INK} fontSize={13} fontWeight={600} x={dice * 38 + 6} y={23}>
                  {`= ${tally.last.reduce((a, b) => a + b, 0)}`}
                </text>
              )}
            </>
          )}
        </g>
        {ticks.map(tick => (
          <g key={tick}>
            <line stroke={GRID} strokeWidth={tick === 0 ? 1.5 : 1} x1={left} x2={plot - 4} y1={y(tick / 100)} y2={y(tick / 100)} />
            <Mark anchor="end" x={left - 6} y={y(tick / 100) + 4}>
              {figure(tick, '%')}
            </Mark>
          </g>
        ))}
        {chances.map((value, index) => {
          const x = left + band * (index + 0.5)
          const now = tally.thrown > 0 ? tally.counts[index]! / tally.thrown : 0

          return (
            <g key={index}>
              {now > 0 && <rect fill={ORANGE} height={Math.max(1, base - y(now))} rx={Math.min(4, bar / 3)} width={bar} x={x - bar / 2} y={y(now)} />}
              <line stroke={INK} strokeWidth={2} x1={x - bar / 2 - 2} x2={x + bar / 2 + 2} y1={y(value)} y2={y(value)} />
              {index % every === 0 && (
                <Mark x={x} y={base + 16}>
                  {names[index]}
                </Mark>
              )}
            </g>
          )
        })}
        <Mark anchor="start" x={graph.left} y={graph.top - 12}>
          {coin ? say(ko, '앞면이 나온 비율', 'Share of heads') : say(ko, '눈의 평균', 'Average')}
        </Mark>
        <path d={`M${graph.left} ${graph.base}H${graph.right}`} stroke={GRID} strokeWidth={1.5} />
        <path d={`M${graph.left} ${up(mean)}H${graph.right}`} stroke={INK} strokeWidth={1.5} />
        {[center + reach, center, center - reach].map(value => (
          <Mark anchor="end" key={value} x={graph.left - 6} y={up(value) + 4}>
            {coin ? share(value) : figure(Number(value.toFixed(1)))}
          </Mark>
        ))}
        {powers.map(power => (
          <Mark anchor={power === 1 ? 'start' : across(power) > graph.right - 14 ? 'end' : 'middle'} key={power} x={across(power)} y={graph.base + 16}>
            {power === 1 ? say(ko, '1번', '1') : figure(power)}
          </Mark>
        ))}
        <path d={pathOf(tally.course.map(([count, value]) => [across(count), up(value)] as const))} fill="none" stroke={ORANGE} strokeLinejoin="round" strokeWidth={2} />
        {average !== null && <circle cx={across(tally.thrown)} cy={up(average)} fill={ORANGE} r={5} stroke={SURFACE} strokeWidth={2} />}
      </>
    )
  }

  return (
    <DrawFrame
      controls={
        <div className="draw-try-choices draw-try-run" ref={player}>
          <PlayButton label={playing ? copy.pause : copy.play} onClick={() => setPlaying(!playing)} playing={playing} />
          {[...new Set([1, 10, many, 1000])]
            .sort((a, b) => a - b)
            .map(times => (
              <button className="draw-try-choice" disabled={tally.thrown >= MOST} key={times} onClick={() => add(times)} type="button">
                {say(ko, `${figure(times)}번 던지기`, times === 1 ? 'Throw once' : `Throw ${figure(times)}`)}
              </button>
            ))}
        </div>
      }
      legend={
        <div className="draw-try-key">
          <span>
            <span className="chart-swatch" style={{ background: ORANGE }} /> {say(ko, '실제로 나온 비율', 'What came up')}
          </span>
          <span>
            <span className="draw-try-rule" /> {say(ko, '이론으로 예상한 값', 'What theory expects')}
          </span>
        </div>
      }
      note={text(pick(raw, 'note', 'text'))}
      onReset={
        tally.thrown > 0 &&
        (() => {
          setPlaying(false)
          setTally(emptyTally(chance))
        })
      }
      summary={
        <Facts
          rows={[
            [say(ko, '던진 횟수', 'Throws'), say(ko, `${figure(tally.thrown)}번`, figure(tally.thrown))],
            average !== null && [coin ? say(ko, '앞면 비율', 'Heads') : say(ko, '평균', 'Average'), coin ? share(average) : average.toFixed(2)],
            [coin ? say(ko, '예상 비율', 'Expected') : say(ko, '예상 평균', 'Expected average'), coin ? share(mean) : figure(mean)],
            worst !== null && [say(ko, '예상과 가장 큰 차이', 'Largest gap'), say(ko, `${figure(Number((worst * 100).toFixed(1)))}%p`, `${figure(Number((worst * 100).toFixed(1)))} points`)]
          ]}
          said={say(ko, '많이 던질수록 나온 비율이 예상한 값에 가까워지는 경향이 있어요 (큰 수의 법칙).', 'The more throws, the closer the shares tend to come to what is expected (law of large numbers).')}
        />
      }
      table={() => ({
        head: [coin ? say(ko, '면', 'Side') : dice > 1 ? say(ko, '눈의 합', 'Total') : say(ko, '눈', 'Face'), say(ko, '횟수', 'Count'), say(ko, '비율 (%)', 'Share (%)'), say(ko, '예상 (%)', 'Expected (%)')],
        rows: names.map((name, index) => [name, String(tally.counts[index]!), tally.thrown > 0 ? ((tally.counts[index]! / tally.thrown) * 100).toFixed(2) : '–', (chances[index]! * 100).toFixed(2)])
      })}
      title={text(raw.title) || (coin ? say(ko, '동전 던지기', 'Coin tosses') : dice > 1 ? say(ko, `주사위 ${dice}개의 합`, `Total of ${dice} dice`) : say(ko, '주사위 던지기', 'Dice throws'))}
    >
      {width => (
        <div className="chart-plot">
          <svg
            aria-label={say(ko, `${figure(tally.thrown)}번 던진 결과`, `Result of ${figure(tally.thrown)} throws`)}
            height={width >= 560 ? 262 : 440}
            role="img"
            viewBox={`0 0 ${width} ${width >= 560 ? 262 : 440}`}
            width={width}
          >
            {picture(width)}
          </svg>
        </div>
      )}
    </DrawFrame>
  )
}
