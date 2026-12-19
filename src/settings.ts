/**
 * Protein query options: the search bar's "More Options" panel writes them,
 * the submit handler reads them. Kept in app-scoped appData so they survive
 * a reload, like desktop's stringApp properties.
 */
import { useSyncExternalStore } from 'react'

import type { NetworkType } from './api/string'
import type { NodeDesign } from './graphics/designs'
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
  /** Desktop's "Show flat node design" / "Show glass ball effect", or neither. */
  nodeDesign: NodeDesign
  /** Desktop's "Show structure images". */
  structureImages: boolean
  /**
   * Desktop's "Show STRING style labels", drawn by the enhancedGraphics app.
   * Unset follows whether that app is loaded, as desktop does.
   */
  enhancedLabels?: boolean
}

export const DEFAULTS: QuerySettings = {
  species: HUMAN,
  confidence: 40,
  additionalNodes: 0,
  maxProteins: 100,
  networkType: 'functional',
  stringColors: true,
  nodeDesign: 'flat',
  structureImages: true,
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
