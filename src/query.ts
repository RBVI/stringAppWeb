/**
 * The protein query (desktop's StringSearchTaskFactory + ProteinQueryTask +
 * LoadInteractions): resolve terms, fetch the network, add Jensen Lab node
 * data, then create the network with the STRING style and lay it out.
 */
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'

import {
  type Annotation,
  NETWORK_TYPES,
  type NetworkType,
  JENSENLAB_API,
  getDataVersion,
  getNetwork,
  getNodeInfo,
  isRegulatory,
  resolveIds,
} from './api/string'
import { addNodeInfo, applyAnnotation, buildNetwork, type BuiltNetwork, type Row } from './model/buildNetwork'
import { Col } from './model/columns'
import { toCx2 } from './model/cx2'
import { loadSpecies, type Species } from './model/species'
import { applyDisplay, enhancedLabelsOn } from './graphics/display'
import { stringStyle } from './model/style'
import { getSettings, type QuerySettings } from './settings'
import { saveNetworkMeta, type StringDatabase, type StringNetworkMeta } from './networkMeta'

/** Split what was typed into terms: newlines, commas, semicolons, tabs or spaces. */
export function splitTerms(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean))]
}

/** Desktop picks the first (best) STRING match for each term. */
export function pickFirst(resolved: Map<string, Annotation[]>): {
  queryTerms: Map<string, string>
  annotations: Map<string, Annotation>
} {
  const queryTerms = new Map<string, string>()
  const annotations = new Map<string, Annotation>()
  for (const [term, anns] of resolved) {
    const a = anns[0]
    if (!a || queryTerms.has(a.stringId)) continue
    queryTerms.set(a.stringId, term)
    annotations.set(a.stringId, a)
  }
  return { queryTerms, annotations }
}

export function networkName(type: NetworkType, terms: string[]): string {
  let name = 'STRING network'
  if (type === 'physical') name += ' (physical)'
  else if (type === 'regulatory') name += ' (regulatory)'
  if (terms.length === 1) name += ` - ${terms[0]}`
  return name
}

export function networkTypeLabel(type: NetworkType): string {
  return NETWORK_TYPES.find((t) => t.value === type)?.label ?? type
}

/** Desktop's network table values for a STRING network. */
export function networkAttributes(
  s: Pick<QuerySettings, 'confidence' | 'networkType'> & { species: Species },
  dataVersion: string,
  database: StringDatabase = 'string-db',
): Row {
  return {
    [Col.confidence]: s.confidence / 100,
    [Col.networkType]: networkTypeLabel(s.networkType),
    [Col.database]: database,
    [Col.netSpecies]: s.species.name,
    [Col.dataVersion]: dataVersion,
    [Col.uri]: `${JENSENLAB_API}network`,
  }
}

/**
 * taxId -> species name. The ~230 KB species list is loaded only when some
 * taxon is not the known one (a cross-species or host-pathogen result).
 */
export async function speciesNamer(known: Species, taxIds: Iterable<string> = []): Promise<(taxId: string) => string> {
  const needList = [...taxIds].some((t) => String(t) !== String(known.taxId))
  const byTax = new Map(needList ? (await loadSpecies()).map((s) => [String(s.taxId), s.name]) : [])
  byTax.set(String(known.taxId), known.name)
  return (taxId) => byTax.get(String(taxId)) ?? String(taxId)
}

/** Annotate nodes STRING added (not query nodes): descriptions, structures, images. */
export async function annotateAdded(
  built: BuiltNetwork,
  annotations: Map<string, Annotation>,
  taxId: number,
  signal?: AbortSignal,
): Promise<void> {
  const missing = [...built.nodes.keys()].filter((id) => !annotations.has(id))
  if (!missing.length) return
  try {
    const resolved = await resolveIds(missing, taxId, signal)
    for (const [term, anns] of resolved) {
      const node = built.nodes.get(term)
      const a = anns.find((x) => x.stringId === term) ?? anns[0]
      if (!node || !a) continue
      applyAnnotation(node.row, a, false)
    }
  } catch (e) {
    console.warn('[stringApp] Unable to get additional node annotations', e)
  }
}

export async function addJensenLabData(built: BuiltNetwork, signal?: AbortSignal): Promise<void> {
  try {
    addNodeInfo(built, await getNodeInfo([...built.nodes.keys()], signal))
  } catch (e) {
    console.warn('[stringApp] Network error from Jensen Lab API', e)
  }
}

/** Run a layout STRING-style: the host's force-directed layout if it has one. */
export async function layout(apis: AppContextApis, networkId: IdType): Promise<void> {
  const res = apis.layout.getAvailableLayouts()
  const layouts = res.success ? res.data.layouts : []
  const pick =
    layouts.find((l) => /cose|force|fcose/i.test(l.algorithmName) && l.type === 'force') ??
    layouts.find((l) => l.type === 'force')
  const r = await apis.layout.applyLayout(networkId, pick ? { algorithmName: pick.algorithmName } : {})
  if (!r.success) console.warn('[stringApp] layout failed', r.error)
}

export interface QueryResult {
  networkId: IdType
  unmatched: string[]
}

export async function proteinQuery(
  apis: AppContextApis,
  text: string,
  settings: QuerySettings = getSettings(),
): Promise<QueryResult> {
  const terms = splitTerms(text)
  if (!terms.length) throw new Error('Enter one or more protein names or identifiers')
  const { species } = settings
  const taxId = species.taxId

  const resolved = await resolveIds(terms, taxId)
  const { queryTerms, annotations } = pickFirst(resolved)
  if (!queryTerms.size) throw new Error(`Your query returned no results for ${species.name}`)
  const unmatched = terms.filter((t) => !resolved.has(t))

  // Mimics the STRING web site: one protein and no interactors asked for -> 10.
  let additionalNodes = settings.additionalNodes
  if (queryTerms.size === 1 && additionalNodes === 0) additionalNodes = 10

  const [edges, dataVersion] = await Promise.all([
    getNetwork({
      stringIds: [...queryTerms.keys()],
      taxId,
      confidence: settings.confidence,
      additionalNodes,
      networkType: settings.networkType,
    }),
    getDataVersion(),
  ])
  const speciesName = await speciesNamer(species, edges.map((e) => String(e.ncbiTaxonId)))

  const built = buildNetwork({
    edges,
    networkType: settings.networkType,
    queryTerms,
    annotations,
    speciesName,
    taxId,
  })
  await Promise.all([
    additionalNodes > 0 ? annotateAdded(built, annotations, taxId) : Promise.resolve(),
    addJensenLabData(built),
  ])

  const networkId = createStringNetwork(apis, built, {
    name: networkName(settings.networkType, [...queryTerms.values()]),
    settings,
    dataVersion,
  })
  saveNetworkMeta(apis, networkId, {
    species,
    confidence: settings.confidence,
    networkType: settings.networkType,
    dataVersion,
    queryTerms: Object.fromEntries(queryTerms),
    directed: edges.some(isRegulatory),
  } satisfies StringNetworkMeta)
  await layout(apis, networkId)
  return { networkId, unmatched }
}

export function createStringNetwork(
  apis: AppContextApis,
  built: BuiltNetwork,
  opts: {
    name: string
    settings: Pick<
      QuerySettings,
      'confidence' | 'networkType' | 'stringColors' | 'species' | 'nodeDesign' | 'enhancedLabels'
    >
    dataVersion: string
    database?: StringDatabase
  },
): IdType {
  const nodeNames = [...built.nodes.values()].map((n) => String(n.row[Col.name]))
  const { cx2 } = toCx2(built, {
    name: opts.name,
    networkAttributes: networkAttributes(opts.settings, opts.dataVersion, opts.database),
    visualProperties: stringStyle({
      nodeNames,
      stringColors: opts.settings.stringColors,
      stringGraphics: opts.settings.nodeDesign !== 'plain',
      enhancedLabels: enhancedLabelsOn(opts.settings),
      compounds: [...built.nodes.values()].some((n) => n.row[Col.nodeType] === 'compound'),
    }),
  })
  const res = apis.network.createNetworkFromCx2({ cxData: cx2 })
  if (!res.success) throw new Error(`Could not create the network: ${res.error.message}`)
  // The host gives a style without a label mapping its own `name` label, so
  // the display options are set again on the network it made.
  applyDisplay(apis, res.data.networkId, opts.settings)
  return res.data.networkId
}
