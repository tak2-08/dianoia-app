const fold = (name: string) => name.replace(/_/g, '').toLowerCase()
const DECLARED = /\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g

/**
 * A page that stopped on "LightTimes is not defined" while it declares LIGHT_TIMES: the same name in another spelling, the
 * slip small models make most. Returns the page with the name as declared, or null when there is nothing so plain to mend.
 */
export function repairedPage(code: string, error: string): null | string {
  const wrong = /ReferenceError: ([A-Za-z_$][\w$]*) is not defined/.exec(error)?.[1]

  if (!wrong) {
    return null
  }

  const right = [...new Set([...code.matchAll(DECLARED)].map(([, name]) => name!))].filter(name => name !== wrong && fold(name) === fold(wrong))

  return right.length === 1 ? code.replace(new RegExp(`(?<![\\w$.])${wrong.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'), () => right[0]!) : null
}
