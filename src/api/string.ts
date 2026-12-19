/** The STRING and Jensen Lab endpoints desktop stringApp's protein query uses. */
import { postForm } from './http'

export const STRING_API = 'https://string-db.org/api/'
/** Desktop stringApp 2.3's server config (jensenlab.org/assets/stringapp/string_app_v2_3_0.json). */
export const JENSENLAB_API = 'https://api12b.jensenlab.org/'

export type NetworkType = 'functional' | 'physical' | 'regulatory'

export const NETWORK_TYPES: { value: NetworkType; label: string }[] = [
  { value: 'functional', label: 'full STRING network' },
  { value: 'physical', label: 'physical subnetwork' },
  { value: 'regulatory', label: 'regulatory subnetwork' },
]

/** One match from `json/get_string_ids` with `csdata=1`. */
export interface Annotation {
  queryIndex: number | string
  queryItem?: string
  stringId: string
  ncbiTaxonId: number | string
  taxonName?: string
  preferredName: string
  annotation?: string
  uniprot?: string
  /** PDB chains: an array, or (older responses) a list literal "['2ac0_A', '2k8f_B']". */
  structures?: string[] | string
  sequence?: string
  color?: string
  image?: string
}

/** Functional and physical edges. */
export interface StringEdge {
  stringId_A: string
  stringId_B: string
  preferredName_A: string
  preferredName_B: string
  ncbiTaxonId: string
  score: number
  [channel: string]: string | number
}

/** Regulatory edges: one row per direction. */
export interface RegulatoryEdge {
  source_string_id: string
  target_string_id: string
  source_preferred_name: string
  target_preferred_name: string
  ncbiTaxonId: string
  combined_score: number
  sign?: 'pos' | 'neg' | string
  [channel: string]: string | number | undefined
}

export type NetworkEdge = StringEdge | RegulatoryEdge

export function isRegulatory(e: NetworkEdge): e is RegulatoryEdge {
  return 'source_string_id' in e
}

/**
 * Resolve query terms to STRING ids. Every match comes back, in query order;
 * a term STRING cannot map is simply missing. The query is split into
 * batches of 5000, as desktop does.
 */
export async function resolveIds(
  terms: string[],
  taxId: number,
  signal?: AbortSignal,
): Promise<Map<string, Annotation[]>> {
  const out = new Map<string, Annotation[]>()
  for (let i = 0; i < terms.length; i += 5000) {
    const batch = terms.slice(i, i + 5000)
    const anns = await postForm<Annotation[]>(
      `${STRING_API}json/get_string_ids`,
      { identifiers: batch.join('\n'), species: taxId, csdata: 1, echo_query: 1 },
      signal,
    )
    for (const a of anns) {
      const term = a.queryItem ?? batch[Number(a.queryIndex)]
      if (term === undefined) continue
      const list = out.get(term) ?? []
      list.push(a)
      out.set(term, list)
    }
  }
  return out
}

export interface NetworkQuery {
  stringIds: string[]
  taxId: number
  /** 0–100, as desktop's slider. */
  confidence: number
  additionalNodes?: number
  networkType: NetworkType
}

export function getNetwork(q: NetworkQuery, signal?: AbortSignal): Promise<NetworkEdge[]> {
  return postForm<NetworkEdge[]>(
    `${STRING_API}json/network`,
    {
      identifiers: [...new Set(q.stringIds)].join('\n'),
      species: q.taxId,
      required_score: q.confidence * 10,
      network_type: q.networkType,
      additional_network_nodes: q.additionalNodes ? q.additionalNodes : undefined,
    },
    signal,
  )
}

/** One node from the Jensen Lab `nodes` endpoint: `@id` plus target/tissue/compartment data. */
export type NodeInfo = { '@id': string } & Record<string, string | number>

/** TISSUES, COMPARTMENTS and Pharos target data for STRING nodes. */
export async function getNodeInfo(stringIds: string[], signal?: AbortSignal): Promise<NodeInfo[]> {
  const res = await postForm<NodeInfo[] | [NodeInfo[], ...unknown[]]>(
    `${JENSENLAB_API}nodes`,
    { entities: stringIds.join('\n') },
    signal,
  )
  // The Jensen Lab API wraps results as [results, limited].
  if (Array.isArray(res) && Array.isArray(res[0])) return res[0] as NodeInfo[]
  return res as NodeInfo[]
}

let versionPromise: Promise<string> | null = null

/** STRING's data version ("12.5"), for the `data version` network column. */
export function getDataVersion(): Promise<string> {
  versionPromise ??= postForm<{ string_version: string }[]>(`${STRING_API}json/version`, {})
    .then((v) => v[0]?.string_version ?? '')
    .catch(() => {
      versionPromise = null
      return ''
    })
  return versionPromise
}

/** ['2ac0_A', ...] or "['2ac0_A', '2k8f_B']" -> ['2ac0_A', '2k8f_B'] */
export function parseStructures(s: string[] | string | undefined): string[] {
  if (!s) return []
  if (Array.isArray(s)) return s.map(String).filter(Boolean)
  return s
    .replace(/^\s*\[|\]\s*$/g, '')
    .split(',')
    .map((x) => x.trim().replace(/^'|'$/g, ''))
    .filter(Boolean)
}
