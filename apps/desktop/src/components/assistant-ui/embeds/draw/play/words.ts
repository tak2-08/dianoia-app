/** Korean words around names and numbers: 5와 2, 7이, 3을. The particle follows the last sound of what is read aloud. */

type Particle = '과/와' | '으로/로' | '은/는' | '을/를' | '이/가'

const ENDS_IN_L = 8

/** The final consonant of the last syllable as Unicode numbers it; 0 when it ends in a vowel. */
function lastSound(word: string): number {
  const plain = word.replace(/[\s"'’”)\]]+$/, '')
  const char = plain.at(-1) ?? ''
  const code = char.charCodeAt(0)

  if (code >= 0xac00 && code <= 0xd7a3) {
    return (code - 0xac00) % 28
  }

  if (/\d/.test(char)) {
    // 영, 일, 삼, 육, 칠, 팔 end in a consonant; so do 십, 백, 천 and 만.
    return char === '1' || char === '7' || char === '8' ? ENDS_IN_L : char === '0' || char === '3' || char === '6' ? 1 : 0
  }

  return /[lr]/i.test(char) ? ENDS_IN_L : /[mn]/i.test(char) ? 1 : 0
}

/** "5" + 과/와 → "5와". */
export function josa(word: string, particle: Particle): string {
  const [closed, open] = particle.split('/') as [string, string]
  const sound = lastSound(word)

  return word + (sound === 0 || (particle === '으로/로' && sound === ENDS_IN_L) ? open : closed)
}

const RAISED: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }

export const raised = (power: number) => [...String(power)].map(char => RAISED[char] ?? char).join('')

/** 8.99e+22 as it is written by hand: 8.99 × 10²². */
export const byHand = (figure: string) => figure.replace(/(\d+(?:\.\d*?[1-9])?)(?:\.?0*)e\+?(-?\d+)/, (_all, digits: string, power: string) => `${digits} × 10${raised(Number(power))}`)
