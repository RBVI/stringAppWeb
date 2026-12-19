/**
 * The Jensen Lab API calls behind desktop's disease, PubMed, compound and
 * cross-species queries, and NCBI's esearch for PubMed. All send
 * `Access-Control-Allow-Origin: *`.
 */
import { postForm } from './http'
import { JENSENLAB_API } from './string'

/** Entity types in the Jensen Lab API: -1 compounds, -26 diseases; > 0 a taxon id. */
export const COMPOUND_TYPE = -1
export const DISEASE_TYPE = -26

/** One match from `EntityQuery`. */
export interface Entity {
  type: number
  id: string
  matched: string
  primary: string
  query?: string
  description?: string
}

/** Results come back as [results, limited]. */
type Wrapped<T> = [T, boolean]

function unwrap<T>(r: Wrapped<T> | T): T {
  return Array.isArray(r) && r.length === 2 && typeof r[1] === 'boolean' ? (r[0] as T) : (r as T)
}

/** Desktop's GetDiseaseTermsTask and the compound half of StringNetwork.getAnnotations. */
export async function entityQuery(query: string, types: number, limit: number, signal?: AbortSignal): Promise<Entity[]> {
  const r = await postForm<Wrapped<Entity[]>>(`${JENSENLAB_API}EntityQuery`, { query, types, limit, format: 'json' }, signal)
  return unwrap(r) ?? []
}

/** One protein from `Integration` (DISEASES) or `Textmining`, keyed by its id without the taxon. */
export interface TextMiningHit {
  name: string
  score: number
  foreground?: number
  background?: number
}

export interface TextMiningResult extends TextMiningHit {
  /** The full STRING id, `<taxon>.<id>`. */
  stringId: string
}

function toResults(hits: Record<string, TextMiningHit> | undefined, taxId: number): TextMiningResult[] {
  return Object.entries(hits ?? {}).map(([id, h]) => ({ ...h, stringId: `${taxId}.${id}` }))
}

/** Proteins associated with a disease (GetStringIDsFromDiseasesTask). */
export async function diseaseProteins(
  diseaseId: string,
  taxId: number,
  limit: number,
  signal?: AbortSignal,
): Promise<TextMiningResult[]> {
  const r = await postForm<Wrapped<Record<string, TextMiningHit>>>(
    `${JENSENLAB_API}Integration`,
    { type1: DISEASE_TYPE, id1: diseaseId, type2: taxId, limit, format: 'json' },
    signal,
  )
  return toResults(unwrap(r), taxId)
}

/** Proteins mentioned in a set of PubMed abstracts (GetStringIDsFromPubmedTask). */
export async function textMiningProteins(
  pmids: string[],
  taxId: number,
  limit: number,
  signal?: AbortSignal,
): Promise<TextMiningResult[]> {
  const r = await postForm<Wrapped<Record<string, TextMiningHit>>>(
    `${JENSENLAB_API}Textmining`,
    { documents: pmids.join(' '), type2: taxId, limit, format: 'json' },
    signal,
  )
  return toResults(unwrap(r), taxId)
}

export const ESEARCH = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi'

/** PubMed ids for a query: up to 40,000, as desktop asks. */
export async function pubmedSearch(term: string, signal?: AbortSignal): Promise<{ count: number; ids: string[] }> {
  const body = new URLSearchParams({ db: 'pubmed', retmode: 'json', retmax: '40000', term })
  let res: Response
  try {
    res = await fetch(ESEARCH, { method: 'POST', body, signal })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new Error('Cannot connect to PubMed')
  }
  if (!res.ok) throw new Error(`PubMed returned ${res.status}`)
  const json = (await res.json()) as { esearchresult?: { count?: string; idlist?: string[]; ERROR?: string } }
  const r = json.esearchresult
  if (!r) throw new Error('PubMed returned no results')
  if (r.ERROR) throw new Error(`PubMed: ${r.ERROR}`)
  return { count: Number(r.count ?? 0), ids: r.idlist ?? [] }
}

/** A node of the Jensen Lab `network` endpoint: `@id`, `name` and annotation columns. */
export type JensenNode = { '@id': string; name: string } & Record<string, unknown>

export interface JensenEdge {
  source: string
  target: string
  /** Desktop's edge column names, e.g. `stringdb::score`. */
  scores: Record<string, number>
}

export interface JensenNetwork {
  nodes: JensenNode[]
  edges: JensenEdge[]
}

export type JensenNetworkQuery =
  | {
      /** Compound query (LoadInteractions2): proteins and CIDm compounds. */
      entities: string[]
      additional?: number
      /** `<taxon>.%` adds proteins, `CIDm%` adds compounds. */
      filter?: string
    }
  | {
      /** Cross-species query (LoadSpeciesInteractions): every interaction within or between species. */
      organism: number
      organism2?: number
    }

/** Desktop's score parameter: "0.40", or "1.0" for 100. */
export function scoreParam(confidence: number): string {
  return confidence >= 100 ? '1.0' : (confidence / 100).toFixed(2)
}

export async function jensenNetwork(
  q: JensenNetworkQuery,
  confidence: number,
  database: 'functional' | 'physical',
  signal?: AbortSignal,
): Promise<JensenNetwork> {
  const params: Record<string, string | number | undefined> = { database, score: scoreParam(confidence) }
  if ('entities' in q) {
    params.entities = q.entities.join('\n')
    if (q.additional) {
      params.additional = q.additional
      params.filter = q.filter
    }
  } else {
    params.organism = q.organism
    params.organism2 = q.organism2
  }
  const r = await postForm<JensenNetwork | Wrapped<JensenNetwork>>(`${JENSENLAB_API}network`, params, signal)
  const net = unwrap(r as Wrapped<JensenNetwork>)
  return { nodes: net?.nodes ?? [], edges: net?.edges ?? [] }
}
