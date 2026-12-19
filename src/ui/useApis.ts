import type { AppContextApis } from 'cyweb/ApiTypes'
import { useAppContext } from 'cyweb/AppIdContext'

import { getApis } from '../appApis'

/** The per-app APIs inside a host-rendered component. */
export function useApis(): AppContextApis {
  return useAppContext()?.apis ?? getApis()
}
