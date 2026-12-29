/** The laws behind the simulations, as plain functions of plain numbers. Angles go in as degrees; lengths, times and masses in SI. */

const rad = (degrees: number) => (degrees * Math.PI) / 180
const deg = (radians: number) => (radians * 180) / Math.PI
/** cos 90° is 6e-17 to a computer and 0 to a reader. */
const clean = (value: number) => (Math.abs(value) < 1e-9 ? 0 : value)

export interface Flight {
  /** Highest point above the ground. */
  height: number
  range: number
  time: number
  /** When it is highest. */
  top: number
  velocity: (t: number) => [number, number]
  where: (t: number) => [number, number]
}

/** A throw without air: range v² sin 2a / g from the ground, or from `from` metres up. */
export function flight(speed: number, angle: number, gravity: number, from = 0): Flight {
  const across = clean(speed * Math.cos(rad(angle)))
  const up = clean(speed * Math.sin(rad(angle)))
  const time = clean((up + Math.sqrt(up * up + 2 * gravity * from)) / gravity)

  return {
    height: clean(from + (up > 0 ? (up * up) / (2 * gravity) : 0)),
    range: clean(across * time),
    time,
    top: Math.max(0, up / gravity),
    velocity: t => [across, up - gravity * t],
    where: t => [across * t, Math.max(0, clean(from + up * t - (gravity * t * t) / 2))]
  }
}

export const smallPeriod = (length: number, gravity: number) => 2 * Math.PI * Math.sqrt(length / gravity)

/** The period of a real pendulum, by the arithmetic-geometric mean. The school formula is its limit for small swings. */
export function exactPeriod(length: number, gravity: number, angle: number): number {
  let a = 1
  let b = Math.cos(rad(angle) / 2)

  for (let round = 0; round < 12 && Math.abs(a - b) > 1e-15; round += 1) {
    ;[a, b] = [(a + b) / 2, Math.sqrt(a * b)]
  }

  return smallPeriod(length, gravity) / a
}

/** One full swing of θ″ = −(g/L) sin θ by fourth-order Runge–Kutta, let go at rest from `angle`: the angle in degrees at any time. */
export function swing(length: number, gravity: number, angle: number, steps = 1200): (t: number) => number {
  const period = exactPeriod(length, gravity, angle)
  const by = period / steps
  const pull = (theta: number) => (-gravity / length) * Math.sin(theta)
  const angles = new Float64Array(steps + 1)
  let theta = rad(angle)
  let turning = 0

  for (let step = 0; step <= steps; step += 1) {
    angles[step] = deg(theta)
    const k1 = turning
    const l1 = pull(theta)
    const k2 = turning + (by / 2) * l1
    const l2 = pull(theta + (by / 2) * k1)
    const k3 = turning + (by / 2) * l2
    const l3 = pull(theta + (by / 2) * k2)
    const k4 = turning + by * l3
    const l4 = pull(theta + by * k3)
    theta += (by / 6) * (k1 + 2 * k2 + 2 * k3 + k4)
    turning += (by / 6) * (l1 + 2 * l2 + 2 * l3 + l4)
  }

  return t => {
    const at = ((((t % period) + period) % period) / period) * steps
    const low = Math.min(steps - 1, Math.floor(at))

    return angles[low]! + (angles[low + 1]! - angles[low]!) * (at - low)
  }
}

export interface Oscillation {
  frequency: number
  omega: number
  period: number
}

export function oscillation(mass: number, stiffness: number): Oscillation {
  const omega = Math.sqrt(stiffness / mass)

  return { frequency: omega / (2 * Math.PI), omega, period: (2 * Math.PI) / omega }
}

/** A wave running to the right (or to the left with way = -1): its height at x and t. */
export const waveAt = (x: number, t: number, amplitude: number, length: number, speed: number, phase = 0, way = 1) =>
  amplitude * Math.sin(2 * Math.PI * ((way * x) / length - (speed * t) / length) + rad(phase))

export interface Bend {
  /** Beyond this angle nothing gets through; null when the second medium is not the thinner one. */
  critical: null | number
  /** The angle after the surface; null when all of it is reflected. */
  out: null | number
  /** Share of the light thrown back (Fresnel, unpolarised). */
  reflected: number
}

/** Snell: n1 sin a = n2 sin b. */
export function bend(angle: number, n1: number, n2: number): Bend {
  const critical = n1 > n2 ? deg(Math.asin(n2 / n1)) : null
  const sine = (n1 / n2) * Math.sin(rad(angle))

  if (sine > 1) {
    return { critical, out: null, reflected: 1 }
  }

  const a = Math.cos(rad(angle))
  const b = Math.sqrt(1 - sine * sine)
  const across = n1 * a + n2 * b === 0 ? 1 : ((n1 * a - n2 * b) / (n1 * a + n2 * b)) ** 2
  const along = n1 * b + n2 * a === 0 ? 1 : ((n1 * b - n2 * a) / (n1 * b + n2 * a)) ** 2

  return { critical, out: deg(Math.asin(sine)), reflected: (across + along) / 2 }
}

export interface Picture {
  /** Behind the lens when positive, on the object's side when negative; null when the rays leave side by side. */
  distance: null | number
  /** Negative when upside down. */
  size: number
}

/** The thin lens: 1/f = 1/d + 1/d′, size −d′/d. A hollow lens has a negative f. */
export function image(focal: number, distance: number): Picture {
  const gap = distance - focal

  if (Math.abs(gap) < Math.abs(focal) * 1e-6) {
    return { distance: null, size: Infinity }
  }

  const behind = (focal * distance) / gap

  return { distance: behind, size: -behind / distance }
}

/** Kepler's equation M = E − e sin E, by Newton. */
export function eccentricAnomaly(mean: number, eccentricity: number): number {
  const turn = Math.floor(mean / (2 * Math.PI)) * 2 * Math.PI
  const within = mean - turn
  // From π it converges for every ellipse.
  let anomaly = eccentricity > 0.7 ? Math.PI : within

  for (let round = 0; round < 60; round += 1) {
    const step = (anomaly - eccentricity * Math.sin(anomaly) - within) / (1 - eccentricity * Math.cos(anomaly))
    anomaly -= step

    if (Math.abs(step) < 1e-13) {
      break
    }
  }

  return anomaly + turn
}

/** Where a planet is after this part of its year (0 to 1), seen from the sun; the ellipse's half length is 1. */
export function planet(part: number, eccentricity: number): [number, number] {
  const anomaly = eccentricAnomaly(2 * Math.PI * part, eccentricity)

  return [Math.cos(anomaly) - eccentricity, Math.sqrt(1 - eccentricity ** 2) * Math.sin(anomaly)]
}

/** Speed against that of a planet on a circle with the same year (vis-viva). */
export const planetSpeed = (radius: number) => Math.sqrt(2 / radius - 1)

/** Chance of every total of `dice` dice with `sides` sides, from the smallest total up. */
export function totals(dice: number, sides: number): number[] {
  let chances = [1]

  for (let die = 0; die < dice; die += 1) {
    const next = new Array<number>(chances.length + sides - 1).fill(0)
    chances.forEach((chance, total) => {
      for (let face = 0; face < sides; face += 1) {
        next[total + face]! += chance / sides
      }
    })
    chances = next
  }

  return chances
}
