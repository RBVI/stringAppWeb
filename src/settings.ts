/**
 * Protein query options: the search bar's "More Options" panel writes them,
 * the submit handler reads them. Kept in app-scoped appData so they survive
 * a reload, like desktop's stringApp properties.
 */
import { useSyncExternalStore } from 'react'

import type { NetworkType } from './api/string'
import { HUMAN, type Species } from './model/species'

export interface QuerySettings {
  species: Species
  /** 0–100 */
  confidence: number
  additionalNodes: number
  /** Disease and PubMed queries: the most proteins to take (desktop's maxProteins). */
  maxProteins: number
  networkType: NetworkType
  /** Desktop's "Show STRING colors". */
  stringColors: boolean
}

export const DEFAULTS: QuerySettings = {
  species: HUMAN,
  confidence: 40,
  additionalNodes: 0,
  maxProteins: 100,
  networkType: 'functional',
  stringColors: true,
}

let current: QuerySettings = DEFAULTS
const listeners = new Set<() => void>()
let persist: ((s: QuerySettings) => void) | null = null

export function getSettings(): QuerySettings {
  return current
}

export function setSettings(patch: Partial<QuerySettings>): void {
  current = { ...current, ...patch }
  listeners.forEach((l) => l())
  persist?.(current)
}

/** Load saved settings and save every change through `save`. */
export function initSettings(saved: unknown, save: (s: QuerySettings) => void): void {
  if (saved && typeof saved === 'object') current = { ...DEFAULTS, ...(saved as Partial<QuerySettings>) }
  persist = save
}

export function useSettings(): QuerySettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getSettings,
  )
}
