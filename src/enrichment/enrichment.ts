/**
 * Retrieving enrichment for a network and drawing it on nodes
 * (desktop's GetEnrichmentTask and ViewUtils.drawCharts / resetCharts).
 */
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'

import { postForm } from '../api/http'
import { STRING_API } from '../api/string'
import { Col } from '../model/columns'
import { getNetworkMeta } from '../networkMeta'
import {
  type ApiEnrichmentTerm,
  type ChartType,
  COL_PASSTHROUGH,
  COL_TERM_INTEGERS,
  COL_TERM_NAMES,
  type EnrichmentTerm,
  type PpiEnrichment,
  PUBLICATIONS,
  byFdr,
  nodeChart,
  toPpi,
  toTerm,
} from './terms'

export interface EnrichmentSettings {
  categories: string[]
  removeRedundant: boolean
  overlapCutoff: number
  chartType: ChartType
  topTerms: number
  /** Term name -> color, for terms the user picked to chart. */
  picked: Record<string, string>
  /** Show only terms that include every selected node. */
  filterBySelection: boolean
}

export const DEFAULT_ENRICHMENT_SETTINGS: EnrichmentSettings = {
  categories: [],
  removeRedundant: false,
  overlapCutoff: 0.5,
  chartType: 'SPLIT',
  topTerms: 5,
  picked: {},
  filterBySelection: false,
}

export interface EnrichmentResult {
  terms: EnrichmentTerm[]
  /** PMID terms, for the publications view. */
  publications: EnrichmentTerm[]
  ppi: PpiEnrichment | null
  /** STRING ids of the proteins analyzed. */
  analyzed: string[]
  /** "genome", or the name of the network used as background. */
  background: string
  settings: EnrichmentSettings
  /** Charts currently drawn. */
  charted: boolean
}

const KEY = 'enrichment'

/** The default group, as desktop's "STRING Enrichment: All" table. */
export const ALL_GROUP = 'All'

/** Every retrieval for a network: the whole network and any cluster groups. */
export interface EnrichmentStore {
  current: string
  groups: Record<string, EnrichmentResult>
}

export function getEnrichmentStore(apis: AppContextApis, networkId: IdType): EnrichmentStore | null {
  const r = apis.appData.get(networkId, KEY)
  if (!r.success || !r.data.value) return null
  const v = r.data.value as EnrichmentStore
  return v.groups && Object.keys(v.groups).length ? v : null
}

function saveStore(apis: AppContextApis, networkId: IdType, store: EnrichmentStore): void {
  const r = apis.appData.set(networkId, KEY, store, { export: true })
  if (!r.success) throw new Error(`Could not save the enrichment: ${r.error.message}`)
}

/** The group shown in the panel. */
export function getEnrichment(apis: AppContextApis, networkId: IdType): EnrichmentResult | null {
  const store = getEnrichmentStore(apis, networkId)
  return store ? (store.groups[store.current] ?? Object.values(store.groups)[0] ?? null) : null
}

export function saveEnrichment(
  apis: AppContextApis,
  networkId: IdType,
  result: EnrichmentResult,
  group?: string,
  makeCurrent = false,
): void {
  const store = getEnrichmentStore(apis, networkId) ?? { current: ALL_GROUP, groups: {} }
  const name = group ?? store.current
  saveStore(apis, networkId, {
    current: makeCurrent ? name : store.current in store.groups ? store.current : name,
    groups: { ...store.groups, [name]: result },
  })
}

export function setCurrentGroup(apis: AppContextApis, networkId: IdType, group: string): void {
  const store = getEnrichmentStore(apis, networkId)
  if (store?.groups[group]) saveStore(apis, networkId, { ...store, current: group })
}

export function updateSettings(apis: AppContextApis, networkId: IdType, patch: Partial<EnrichmentSettings>): void {
  const cur = getEnrichment(apis, networkId)
  if (cur) saveEnrichment(apis, networkId, { ...cur, settings: { ...cur.settings, ...patch } })
}

interface ProteinRow {
  nodeId: IdType
  stringId: string
  display: string
}

/** Protein nodes, as desktop counts them: a STRING id, type protein, not excluded. */
export function proteins(apis: AppContextApis, networkId: IdType): ProteinRow[] {
  const cols = apis.table.getColumns(networkId, 'node')
  const have = new Set(cols.success ? cols.data.columns.map((c) => c.name) : [])
  const wanted = [Col.stringId, Col.display, Col.nodeType, 'use for enrichment'].filter((c) => have.has(c))
  const t = apis.table.getTable(networkId, 'node', { columns: wanted })
  if (!t.success) return []
  return t.data.rows
    .filter((r) => r[Col.stringId] && (r[Col.nodeType] ?? 'protein') === 'protein' && r['use for enrichment'] !== false)
    .map((r) => ({ nodeId: String(r.id), stringId: String(r[Col.stringId]), display: String(r[Col.display] ?? '') }))
}

export interface RetrieveOptions {
  /** Only the selected nodes (needs at least two). */
  selectedOnly: boolean
  /** A network whose proteins are the background; genome when omitted. */
  backgroundNetworkId?: IdType
}

/** Desktop skips the PPI enrichment for networks this large. */
const LARGE_NETWORK = 2000

function backgroundFor(
  apis: AppContextApis,
  analyzed: ProteinRow[],
  backgroundNetworkId?: IdType,
): { ids?: string[]; name: string } {
  if (!backgroundNetworkId) return { name: 'genome' }
  const ids = proteins(apis, backgroundNetworkId).map((p) => p.stringId)
  const bg = new Set(ids)
  if (!analyzed.every((p) => bg.has(p.stringId)))
    throw new Error('Task cannot be performed. Nodes from the foreground are missing in the background.')
  if (bg.size === new Set(analyzed.map((p) => p.stringId)).size)
    throw new Error('Task cannot be performed. Nodes from the foreground are the same as the background.')
  const s = apis.workspace.getNetworkSummary(backgroundNetworkId)
  return { ids, name: s.success ? s.data.name : backgroundNetworkId }
}

/** One enrichment request (plus PPI enrichment) for a set of proteins. */
async function enrich(
  taxId: number,
  analyzed: ProteinRow[],
  all: ProteinRow[],
  background: { ids?: string[]; name: string },
  settings: EnrichmentSettings,
): Promise<EnrichmentResult> {
  const params = {
    identifiers: analyzed.map((p) => p.stringId).join('\n'),
    species: taxId,
    background_string_identifiers: background.ids?.join('\n'),
  }
  const [raw, ppiRaw] = await Promise.all([
    postForm<ApiEnrichmentTerm[]>(`${STRING_API}json/enrichment`, params),
    analyzed.length > LARGE_NETWORK
      ? Promise.resolve(null)
      : postForm<Record<string, number | string>[]>(`${STRING_API}json/ppi_enrichment`, params).catch((e) => {
          console.warn('[stringApp] PPI enrichment failed', e)
          return null
        }),
  ])
  const names = new Map(all.map((p) => [p.stringId, p.display]))
  const terms = raw.map((a) => ({ api: a, term: toTerm(a, (id) => names.get(id) || undefined) }))
  return {
    terms: terms.filter((t) => t.api.category !== PUBLICATIONS.key).map((t) => t.term).sort(byFdr),
    publications: terms.filter((t) => t.api.category === PUBLICATIONS.key).map((t) => t.term).sort(byFdr),
    ppi: ppiRaw?.[0] ? toPpi(ppiRaw[0]) : null,
    analyzed: analyzed.map((p) => p.stringId),
    background: background.name,
    settings,
    charted: false,
  }
}

function taxIdOf(apis: AppContextApis, networkId: IdType): number {
  const meta = getNetworkMeta(apis, networkId)
  if (!meta) throw new Error('This is not a STRING network')
  return meta.species.taxId
}

/** Filters carry over to a new retrieval; picked chart terms do not. */
function carriedSettings(apis: AppContextApis, networkId: IdType): EnrichmentSettings {
  return { ...DEFAULT_ENRICHMENT_SETTINGS, ...getEnrichment(apis, networkId)?.settings, picked: {} }
}

export async function retrieveEnrichment(
  apis: AppContextApis,
  networkId: IdType,
  opts: RetrieveOptions,
): Promise<EnrichmentResult> {
  const taxId = taxIdOf(apis, networkId)
  const all = proteins(apis, networkId)
  let analyzed = all
  if (opts.selectedOnly) {
    const sel = apis.selection.getSelection(networkId)
    const ids = new Set(sel.success ? sel.data.selectedNodes : [])
    analyzed = all.filter((p) => ids.has(p.nodeId))
    if (analyzed.length < 2) throw new Error('Select at least two STRING proteins, or retrieve for all nodes')
  }
  if (!analyzed.length) throw new Error('Task cannot be performed. No nodes selected for enrichment.')
  const background = backgroundFor(apis, analyzed, opts.backgroundNetworkId)

  const result = await enrich(taxId, analyzed, all, background, carriedSettings(apis, networkId))
  if (getEnrichment(apis, networkId)?.charted) resetCharts(apis, networkId)
  saveEnrichment(apis, networkId, result, ALL_GROUP, true)
  return result
}

export interface ClusterOptions {
  /** Node column whose values define the groups (e.g. an MCL cluster column). */
  column: string
  maxGroups: number
  minGroupSize: number
  backgroundNetworkId?: IdType
}

/** Groups of proteins by a column's value, largest first (GetClusterEnrichmentTask). */
export function groupsByColumn(
  apis: AppContextApis,
  networkId: IdType,
  opts: Pick<ClusterOptions, 'column' | 'maxGroups' | 'minGroupSize'>,
): { value: string; members: ProteinRow[] }[] {
  const all = proteins(apis, networkId)
  const t = apis.table.getTable(networkId, 'node', { columns: [opts.column] })
  if (!t.success) throw new Error(t.error.message)
  const byNode = new Map(t.data.rows.map((r) => [String(r.id), r[opts.column]]))
  const groups = new Map<string, ProteinRow[]>()
  for (const p of all) {
    const v = byNode.get(p.nodeId)
    if (v === undefined || v === null || v === '' || Array.isArray(v)) continue
    const key = String(v)
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  return [...groups]
    .map(([value, members]) => ({ value, members }))
    .filter((g) => g.members.length >= opts.minGroupSize)
    .sort((a, b) => b.members.length - a.members.length || a.value.localeCompare(b.value, undefined, { numeric: true }))
    .slice(0, opts.maxGroups)
}

/** Enrichment for each group, stored as "<column> <value>" groups. Returns the group names. */
export async function retrieveClusterEnrichment(
  apis: AppContextApis,
  networkId: IdType,
  opts: ClusterOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const taxId = taxIdOf(apis, networkId)
  const all = proteins(apis, networkId)
  const groups = groupsByColumn(apis, networkId, opts)
  if (!groups.length)
    throw new Error(`No group in ${opts.column} has at least ${opts.minGroupSize} STRING proteins`)
  const settings = carriedSettings(apis, networkId)
  const names: string[] = []
  let done = 0
  // A few at a time, to be gentle with the STRING API.
  const queue = groups.slice()
  const worker = async () => {
    for (let g = queue.shift(); g; g = queue.shift()) {
      const background = backgroundFor(apis, g.members, opts.backgroundNetworkId)
      const result = await enrich(taxId, g.members, all, background, settings)
      const name = `${opts.column} ${g.value}`
      saveEnrichment(apis, networkId, result, name)
      names.push(name)
      onProgress?.(++done, groups.length)
    }
  }
  await Promise.all([worker(), worker(), worker()])
  setCurrentGroup(apis, networkId, `${opts.column} ${groups[0].value}`)
  return names
}

function replaceColumn(apis: AppContextApis, networkId: IdType, name: string, type: 'list_of_string' | 'list_of_integer' | 'string', dflt: string | string[] | number[]) {
  apis.table.deleteColumn(networkId, 'node', name)
  const r = apis.table.createColumn(networkId, 'node', name, type, dflt)
  if (!r.success) throw new Error(`Could not create the ${name} column: ${r.error.message}`)
}

/**
 * Write desktop's chart columns and map enrichmentPassthrough to custom
 * graphics 4, where desktop puts it. The enhancedGraphics app draws them.
 */
export function drawCharts(
  apis: AppContextApis,
  networkId: IdType,
  charted: { term: EnrichmentTerm; color: string }[],
  type: ChartType,
): void {
  if (!charted.length) throw new Error('No terms to chart')
  replaceColumn(apis, networkId, COL_TERM_NAMES, 'list_of_string', [])
  replaceColumn(apis, networkId, COL_TERM_INTEGERS, 'list_of_integer', [])
  replaceColumn(apis, networkId, COL_PASSTHROUGH, 'string', '')

  // setValues, not editRows: editRows replaces whole rows and would drop every other column.
  const edits: { id: IdType; column: string; value: string | string[] | number[] }[] = []
  for (const p of proteins(apis, networkId)) {
    const c = nodeChart(p.stringId, charted, type)
    edits.push(
      { id: p.nodeId, column: COL_TERM_NAMES, value: c.names },
      { id: p.nodeId, column: COL_TERM_INTEGERS, value: c.integers },
      { id: p.nodeId, column: COL_PASSTHROUGH, value: c.spec ?? '' },
    )
  }
  const w = apis.table.setValues(networkId, 'node', edits)
  if (!w.success) throw new Error(`Could not write the chart columns: ${w.error.message}`)
  const m = apis.visualStyle.createPassthroughMapping(networkId, 'nodeImageChart4', COL_PASSTHROUGH, 'string')
  if (!m.success) throw new Error(`Could not map the charts: ${m.error.message}`)

  // Charts belong to one group at a time.
  const store = getEnrichmentStore(apis, networkId)
  if (store) {
    for (const [name, r] of Object.entries(store.groups))
      if (r.charted && name !== store.current) saveEnrichment(apis, networkId, { ...r, charted: false }, name)
    const cur = getEnrichment(apis, networkId)
    if (cur) saveEnrichment(apis, networkId, { ...cur, charted: true })
  }
}

export function resetCharts(apis: AppContextApis, networkId: IdType): void {
  apis.visualStyle.deleteMapping(networkId, 'nodeImageChart4')
  for (const c of [COL_PASSTHROUGH, COL_TERM_INTEGERS, COL_TERM_NAMES]) apis.table.deleteColumn(networkId, 'node', c)
  const store = getEnrichmentStore(apis, networkId)
  if (store)
    for (const [name, r] of Object.entries(store.groups))
      if (r.charted) saveEnrichment(apis, networkId, { ...r, charted: false }, name)
}

/** Select the network's nodes for a term (desktop selects them on row click). */
export function selectTermNodes(apis: AppContextApis, networkId: IdType, terms: EnrichmentTerm[]): void {
  const want = new Set(terms.flatMap((t) => t.stringIds))
  const nodeIds = proteins(apis, networkId).filter((p) => want.has(p.stringId)).map((p) => p.nodeId)
  apis.selection.exclusiveSelect(networkId, nodeIds, [])
}

/** Download the shown terms as TSV. */
export function downloadTsv(fileName: string, tsv: string): void {
  const url = URL.createObjectURL(new Blob([tsv], { type: 'text/tab-separated-values' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
