import type { ComponentType } from 'react'

import { isRaw, pick, type Raw, text } from '../fields'
import type { DrawProps } from '../index'

import Chance from './sim/chance'
import Gears from './sim/gears'
import Lens from './sim/lens'
import Orbit from './sim/orbit'
import Pendulum from './sim/pendulum'
import Projectile from './sim/projectile'
import { gathered } from './sim/read'
import Refraction from './sim/refraction'
import Spring from './sim/spring'
import Wave from './sim/wave'

type Simulation = 'coin' | 'dice' | 'gears' | 'lens' | 'orbit' | 'pendulum' | 'projectile' | 'refraction' | 'spring' | 'wave'

const SIMS: Record<Simulation, ComponentType<DrawProps>> = {
  coin: Chance,
  dice: Chance,
  gears: Gears,
  lens: Lens,
  orbit: Orbit,
  pendulum: Pendulum,
  projectile: Projectile,
  refraction: Refraction,
  spring: Spring,
  wave: Wave
}

/** Words that name a simulation, in a type, a name or a title. The more particular come first. */
const WORDS: [Simulation, RegExp][] = [
  ['coin', /coin|동전/i],
  ['dice', /\bdice|\bdie\b|주사위/i],
  ['gears', /\bgears?\b|\bcog|톱니|기어/i],
  ['pendulum', /pendulum|진자|단진자/i],
  ['spring', /spring|hooke|harmonic|용수철|스프링|단진동/i],
  ['refraction', /refract|snell|굴절|전반사/i],
  ['lens', /\blens|렌즈/i],
  ['orbit', /orbit|kepler|planet|궤도|공전|케플러/i],
  ['wave', /wave|interference|superposition|파동|간섭|중첩|정상파/i],
  ['projectile', /projectile|parabol|cannon|throw|포물선|투사체|던진|던지기|발사/i]
]

/** Fields only one simulation has, for a block that says no more than "simulation". */
const FIELDS: [Simulation, string[]][] = [
  ['gears', ['teeth', 'teeth1', 'teeth2']],
  ['refraction', ['n1', 'n2']],
  ['orbit', ['eccentricity', 'semimajoraxis']],
  ['lens', ['f', 'focal', 'focallength']],
  ['wave', ['wavelength', 'lambda']],
  ['spring', ['k', 'mass', 'springconstant', 'stiffness']],
  ['dice', ['sides', 'faces', 'dice']],
  ['pendulum', ['length', 'l']],
  ['projectile', ['speed', 'velocity', 'v0', 'v']]
]

/** Which simulation a block means, or undefined. */
export function simulationOf(raw: Raw, type: string): Simulation | undefined {
  const all = gathered(raw)
  const said = [type, ...['kind', 'name', 'simulation', 'sim', 'shape', 'model', 'system', 'topic', 'title'].map(name => text(isRaw(raw[name]) ? pick(raw[name], 'type', 'name') : raw[name]))]

  for (const word of said) {
    const found = WORDS.find(([, pattern]) => pattern.test(word))

    if (found) {
      return found[0]
    }
  }

  return FIELDS.find(([, names]) => names.some(name => all[name] !== undefined))?.[0]
}

/** One of the small physics and chance simulations. */
export default function Sim({ raw, type }: DrawProps) {
  const found = simulationOf(raw, type)

  if (!found) {
    throw new Error('Name the simulation as the type: projectile, pendulum, spring, wave, refraction, lens, orbit, gears, dice or coin. Example: {"type":"pendulum","length":1,"angle":30}')
  }

  const Named = SIMS[found]

  return <Named raw={isRaw(raw.simulation) ? { ...raw, ...raw.simulation } : raw} type={found} />
}
