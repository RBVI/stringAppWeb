/**
 * Desktop's other queries: disease (DiseaseSearchTaskFactory and
 * GetStringIDsFromDiseasesTask), PubMed (GetStringIDsFromPubmedTask),
 * compound (CompoundQueryTask) and cross-species (CrossSpeciesQueryTask and
 * LoadSpeciesInteractions).
 */
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'

import {
  COMPOUND_TYPE,
  DISEASE_TYPE,
  type Entity,
  type TextMiningResult,
  diseaseProteins,
  entityQuery,
  jensenNetwork,
  pubmedSearch,
  textMiningProteins,
} from './api/jensenlab'
import { type NetworkEdge, STRING_API, getDataVersion, getNetwork, isRegulatory, resolveIds } from './api/string'
import { postForm } from './api/http'
import { buildNetwork, type BuiltNetwork } from './model/buildNetwork'
import { buildFromJensen } from './model/jensenNetwork'
import type { Species } from './model/species'
import { addTextMining } from './model/textmining'
import { saveNetworkMeta, type StringDatabase } from './networkMeta'
import {
  type QueryResult,
  addJensenLabData,
  createStringNetwork,
  layout,
  networkName,
  pickFirst,
  speciesNamer,
  splitTerms,
} from './query'
import { type QuerySettings, getSettings } from './settings'

/** Diseases matching what was typed (types -26), best first. */
export function findDiseases(text: string): Promise<Entity[]> {
  return entityQuery(text.trim(), DISEASE_TYPE, 100)
}

/** The one disease to use without asking: the only match, or the only exact one. */
export function obviousDisease(text: string, matches: Entity[]): Entity | null {
  if (matches.length === 1) return matches[0]
  const t = text.trim().toLowerCase()
  const exact = matches.filter((m) => m.primary.toLowerCase() === t)
  return exact.length === 1 ? exact[0] : null
}

/** Desktop names PubMed networks after the query, cut to 15 letters and "...". */
export function pubmedNetworkName(query: string): string {
  return query.length > 18 ? `${query.slice(0, 15)}...` : query
}

interface Finish {
  built: BuiltNetwork
  name: string
  settings: QuerySettings
  queryTerms: Map<string, string>
  database: StringDatabase
  directed?: boolean
  layoutIt?: boolean
}

async function finish(apis: AppContextApis, f: Finish): Promise<IdType> {
  const dataVersion = await getDataVersion()
  const networkId = createStringNetwork(apis, f.built, {
    name: f.name,
    settings: f.settings,
    dataVersion,
    database: f.database,
  })
  saveNetworkMeta(apis, networkId, {
    species: f.settings.species,
    confidence: f.settings.confidence,
    networkType: f.settings.networkType,
    dataVersion,
    queryTerms: Object.fromEntries(f.queryTerms),
    directed: f.directed ?? false,
    database: f.database,
  })
  if (f.layoutIt !== false) await layout(apis, networkId)
  return networkId
}

/**
 * A STRING network for proteins found by text mining or DISEASES, with their
 * scores as node columns (LoadInteractions + AddTextMiningResultsTask).
 */
async function textMiningNetwork(
  apis: AppContextApis,
  results: TextMiningResult[],
  opts: { name: string; disease: boolean; settings: QuerySettings },
): Promise<IdType> {
  const { settings } = opts
  const taxId = settings.species.taxId
  const resolved = await resolveIds(
    results.map((r) => r.stringId),
    taxId,
  )
  const { queryTerms, annotations } = pickFirst(resolved)
  if (!queryTerms.size) throw new Error('STRING could not identify any of the proteins found')
  const edges = await getNetwork({
    stringIds: [...queryTerms.keys()],
    taxId,
    confidence: settings.confidence,
    networkType: settings.networkType,
  })
  const speciesName = await speciesNamer(settings.species, edges.map((e) => String(e.ncbiTaxonId)))
  const built = buildNetwork({ edges, networkType: settings.networkType, queryTerms, annotations, speciesName, taxId })
  await addJensenLabData(built)
  // STRING may map an id to a newer one; score by the id the text mining gave, then by the query term.
  const byTerm = new Map([...queryTerms].map(([id, term]) => [term, id]))
  addTextMining(
    built,
    results.map((r) => ({ ...r, stringId: byTerm.get(r.stringId) ?? r.stringId })),
    opts.disease,
  )
  return finish(apis, {
    built,
    name: opts.name,
    settings,
    queryTerms,
    database: 'string-db',
    directed: edges.some(isRegulatory),
  })
}

export async function diseaseQuery(
  apis: AppContextApis,
  disease: Entity,
  settings: QuerySettings = getSettings(),
): Promise<IdType> {
  const results = await diseaseProteins(disease.id, settings.species.taxId, settings.maxProteins)
  if (!results.length) throw new Error(`DISEASES returned no results for "${disease.primary}" in ${settings.species.name}`)
  return textMiningNetwork(apis, results, { name: disease.primary, disease: true, settings })
}

export async function pubmedQuery(
  apis: AppContextApis,
  query: string,
  settings: QuerySettings = getSettings(),
): Promise<{ networkId: IdType; articles: number; downloaded: number; proteins: number }> {
  const { count, ids } = await pubmedSearch(query)
  if (!count || !ids.length) throw new Error('PubMed returned no results')
  const results = await textMiningProteins(ids, settings.species.taxId, settings.maxProteins)
  if (!results.length) throw new Error(`No ${settings.species.name} proteins are mentioned in those articles`)
  const networkId = await textMiningNetwork(apis, results, { name: pubmedNetworkName(query), disease: false, settings })
  return { networkId, articles: count, downloaded: ids.length, proteins: results.length }
}

/**
 * The first STITCH compound for each term: the CIDm (merged) id. EntityQuery
 * answers with CIDs (stereo) and CIDm ids; desktop keeps the CIDm.
 */
export function pickCompounds(matches: Entity[]): Map<string, Entity> {
  const out = new Map<string, Entity>()
  for (const m of matches) {
    const term = m.query ?? m.matched
    if (out.has(term)) continue
    if (m.id.startsWith('CIDm')) out.set(term, m)
    else if (m.id.startsWith('CIDs')) out.set(term, { ...m, id: `CIDm${m.id.slice(4)}` })
  }
  return out
}

export const JENSENLAB_UNSUPPORTED =
  'Regulatory networks are not available for compound and cross-species queries. Choose the full or physical network.'

export async function compoundQuery(
  apis: AppContextApis,
  text: string,
  settings: QuerySettings = getSettings(),
): Promise<QueryResult> {
  const terms = splitTerms(text)
  if (!terms.length) throw new Error('Enter one or more compound or protein names')
  // The Jensen Lab API has no regulatory network; the options show the full one instead.
  if (settings.networkType === 'regulatory') settings = { ...settings, networkType: 'functional' }
  const taxId = settings.species.taxId

  // Proteins from STRING first, then compounds for every term (StringNetwork.getAnnotationBatch).
  const [resolved, compounds] = await Promise.all([
    resolveIds(terms, taxId),
    entityQuery(terms.join('\n'), COMPOUND_TYPE, 10 * terms.length).then(pickCompounds),
  ])
  const { queryTerms } = pickFirst(resolved)
  for (const term of terms) {
    if (resolved.has(term)) continue
    const c = compounds.get(term)
    if (c && !queryTerms.has(c.id)) queryTerms.set(c.id, term)
  }
  if (!queryTerms.size) throw new Error(`Your query returned no results for ${settings.species.name}`)
  const unmatched = terms.filter((t) => ![...queryTerms.values()].includes(t))

  let additional = settings.additionalNodes
  if (queryTerms.size === 1 && additional === 0) additional = 10
  const onlyCompound = queryTerms.size === 1 && [...queryTerms.keys()][0].startsWith('CID')
  const net = await jensenNetwork(
    {
      entities: [...queryTerms.keys()],
      additional,
      // A lone compound adds proteins; anything else adds compounds, as desktop does.
      filter: onlyCompound ? `${taxId}.%` : 'CIDm%',
    },
    settings.confidence,
    settings.networkType as 'functional' | 'physical',
  )
  const hasCompounds = net.nodes.some((n) => n['@id'].startsWith('stitchdb:'))
  const database: StringDatabase = hasCompounds ? 'stitch' : 'string'
  const speciesName = await speciesNamer(
    settings.species,
    net.nodes.map((n) => n['@id'].split(':')[1].split('.')[0]).filter((t) => /^\d+$/.test(t)),
  )
  const built = buildFromJensen(net, {
    networkType: settings.networkType as 'functional' | 'physical',
    database,
    queryTerms,
    speciesName,
  })
  if (!built.nodes.size) throw new Error(`Your query returned no results for ${settings.species.name}`)

  let name = networkName(settings.networkType, [...queryTerms.values()])
  if (hasCompounds) name = name.replace(/^STRING network/, 'STITCH network')
  const networkId = await finish(apis, { built, name, settings, queryTerms, database })
  return { networkId, unmatched }
}

/** Species that STRING has host-pathogen interactions with (desktop's pairs_v12.0.tsv). */
let pairsPromise: Promise<Map<number, number[]>> | null = null
export function loadPairs(): Promise<Map<number, number[]>> {
  pairsPromise ??= import('./model/pairs_v12.0.tsv?raw').then(({ default: tsv }) => parsePairs(tsv))
  return pairsPromise
}

export function parsePairs(tsv: string): Map<number, number[]> {
  const out = new Map<number, number[]>()
  for (const line of tsv.split('\n')) {
    const [a, list] = line.trim().split('\t')
    if (!a || !list) continue
    out.set(Number(a), list.split(',').map(Number))
  }
  return out
}

export interface SpeciesQuery {
  species1: Species
  species2?: Species | null
  confidence: number
  networkType: 'functional' | 'physical'
}

/** Above this the browser struggles; desktop has no limit. */
export const MAX_SPECIES_EDGES = 250_000

export async function speciesQuery(apis: AppContextApis, q: SpeciesQuery): Promise<IdType> {
  const base = getSettings()
  const settings: QuerySettings = {
    ...base,
    species: q.species1,
    confidence: q.confidence,
    networkType: q.networkType,
    // Thousands of nodes: STRING colors would be thousands of colors.
    stringColors: false,
  }
  const knownTaxa = [String(q.species1.taxId), ...(q.species2 ? [String(q.species2.taxId)] : [])]

  if (q.species2 || q.species1.type === 'virus') {
    // Interactions between two species, or within a virus: the Jensen Lab API.
    const net = await jensenNetwork(
      { organism: q.species1.taxId, organism2: q.species2?.taxId },
      q.confidence,
      q.networkType,
    )
    if (!net.edges.length) {
      throw new Error(
        q.species2
          ? `STRING has no interactions between ${q.species1.name} and ${q.species2.name} at this cutoff`
          : `STRING has no interactions for ${q.species1.name} at this cutoff`,
      )
    }
    const speciesName = await speciesNamer(q.species1, knownTaxa)
    const built = buildFromJensen(net, { networkType: q.networkType, database: 'string', speciesName })
    const name = q.species2 ? `${q.species1.name} & ${q.species2.name}` : q.species1.name
    return finish(apis, { built, name, settings, queryTerms: new Map(), database: 'string' })
  }

  // A whole species from STRING.
  const edges = await postForm<NetworkEdge[]>(`${STRING_API}json/network`, {
    identifiers: '__ALL_PROTEINS__',
    species: q.species1.name,
    required_score: q.confidence * 10,
    network_type: q.networkType,
  })
  if (!edges.length) {
    throw new Error(
      `STRING returned no network for all of ${q.species1.name}. The whole network may be too large to send: try a higher confidence cutoff or the physical network.`,
    )
  }
  if (edges.length > MAX_SPECIES_EDGES) {
    throw new Error(
      `The whole ${q.species1.name} network has ${edges.length.toLocaleString()} edges at this cutoff, too many for the browser. Try a higher confidence cutoff or the physical network.`,
    )
  }
  const speciesName = await speciesNamer(q.species1, knownTaxa)
  const built = buildNetwork({
    edges,
    networkType: q.networkType,
    queryTerms: new Map(),
    annotations: new Map(),
    speciesName,
    taxId: q.species1.taxId,
  })
  if (built.nodes.size <= 5000) await addJensenLabData(built)
  return finish(apis, {
    built,
    name: q.species1.name,
    settings,
    queryTerms: new Map(),
    database: 'string-db',
  })
}
