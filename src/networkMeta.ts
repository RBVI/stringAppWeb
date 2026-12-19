/**
 * What the app knows about a STRING network it made: species, confidence,
 * network type, the query. Stored in appData with `export: true`, so it
 * travels with the network (CX2, NDEx). Desktop keeps the same facts in the
 * network table, which is also written, for desktop.
 *
 * A STRING network made elsewhere (desktop, an older session) has no entry;
 * `getNetworkMeta` then reads what it can from the node table.
 */
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'

import type { NetworkType } from './api/string'
import { Col } from './model/columns'
import type { Species } from './model/species'

/**
 * Desktop's `database` network attribute: `string-db` for networks from the
 * STRING API, `stitch` for compound networks and `string` for cross-species
 * networks, both from the Jensen Lab API.
 */
export type StringDatabase = 'string-db' | 'stitch' | 'string'

export interface StringNetworkMeta {
  species: Species
  confidence: number
  networkType: NetworkType
  dataVersion: string
  /** STRING id -> query term, for the query nodes. */
  queryTerms: Record<string, string>
  directed: boolean
  /** Missing means `string-db` (networks from before phase 3). */
  database?: StringDatabase
}

export function databaseOf(meta: StringNetworkMeta): StringDatabase {
  return meta.database ?? 'string-db'
}

const KEY = 'network'

export function saveNetworkMeta(apis: AppContextApis, networkId: IdType, meta: StringNetworkMeta): void {
  const r = apis.appData.set(networkId, KEY, meta, { export: true })
  if (!r.success) console.warn('[stringApp] could not save network data', r.error)
}

export function getNetworkMeta(apis: AppContextApis, networkId: IdType): StringNetworkMeta | null {
  const r = apis.appData.get(networkId, KEY)
  if (r.success && r.data.value) return r.data.value as StringNetworkMeta
  return inferNetworkMeta(apis, networkId)
}

/** A STRING network without our entry: species from the node table. */
export function inferNetworkMeta(apis: AppContextApis, networkId: IdType): StringNetworkMeta | null {
  const cols = apis.table.getColumns(networkId, 'node')
  if (!cols.success || !cols.data.columns.some((c) => c.name === Col.stringId)) return null
  const t = apis.table.getTable(networkId, 'node', { columns: [Col.stringId, Col.species, Col.queryTerm] })
  if (!t.success || !t.data.rows.length) return null
  const first = t.data.rows.find((r) => r[Col.stringId]) ?? t.data.rows[0]
  const stringId = String(first[Col.stringId] ?? '')
  const taxId = Number(stringId.split('.')[0])
  const name = String(first[Col.species] ?? taxId)
  const queryTerms: Record<string, string> = {}
  for (const r of t.data.rows) if (r[Col.queryTerm]) queryTerms[String(r[Col.stringId])] = String(r[Col.queryTerm])
  return {
    species: { taxId, type: 'core', officialName: name, name },
    confidence: 40,
    networkType: 'functional',
    dataVersion: '',
    queryTerms,
    directed: false,
    inferred: true,
  } as StringNetworkMeta & { inferred: true }
}

export function isInferred(meta: StringNetworkMeta): boolean {
  return (meta as { inferred?: boolean }).inferred === true
}
