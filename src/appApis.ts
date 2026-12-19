/** The per-app API object from mount(), for code that runs outside React. */
import type { AppContextApis } from 'cyweb/ApiTypes'

let apis: AppContextApis | null = null

export function setApis(a: AppContextApis | null): void {
  apis = a
}

export function getApis(): AppContextApis {
  if (!apis) throw new Error('stringApp is not mounted')
  return apis
}
