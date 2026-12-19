/**
 * Jensen Lab `network` responses (compound and cross-species queries) ->
 * nodes and edges with desktop's columns. A port of JSONUtils.createNode,
 * createEdge and ModelUtils.shortenCompoundNames.
 */
import type { JensenNetwork } from '../api/jensenlab'
import { parseStructures } from '../api/string'
import type { BuiltEdge, BuiltNetwork, BuiltNode, Row } from './buildNetwork'
import { Col, ENHANCED_LABEL, ENHANCED_LABEL_COMPOUND } from './columns'

/** Desktop's ModelUtils.getType: CID ids are compounds. */
export function nodeType(id: string): 'compound' | 'protein' {
  return id.startsWith('CID') ? 'compound' : 'protein'
}

export interface JensenBuildInput {
  /** The query's network type: physical edges are ppp / ppc. */
  networkType: 'functional' | 'physical'
  /** Desktop's database: `stitch` labels compound edges pc / cc. */
  database: 'stitch' | 'string'
  /** Query nodes: id -> the term the user typed. */
  queryTerms?: Map<string, string>
  speciesName: (taxId: string) => string
}

/** Values desktop takes as they are, beyond the special keys below. */
const SKIP = new Set(['@id', 'name', 'canonical', 'description', 'image', 'imageurl'])

export function buildFromJensen(net: JensenNetwork, input: JensenBuildInput): BuiltNetwork {
  const nodes = new Map<string, BuiltNode>()
  for (const n of net.nodes) {
    const atId = n['@id']
    const colon = atId.indexOf(':')
    const namespace = atId.slice(0, colon)
    const id = atId.slice(colon + 1)
    if (nodes.has(id)) continue
    const type = nodeType(id)
    const row: Row = {
      [Col.name]: id,
      [Col.display]: n.name,
      [Col.stringId]: id,
      [Col.id]: atId,
      [Col.namespace]: namespace,
      [Col.style]: typeof n.image === 'string' && n.image ? `string:${n.image}` : 'string:',
      [Col.nodeType]: type,
      [Col.enhancedLabel]: type === 'protein' ? ENHANCED_LABEL : ENHANCED_LABEL_COMPOUND,
    }
    if (type === 'protein' && id.includes('.')) row[Col.species] = input.speciesName(id.slice(0, id.indexOf('.')))
    if (typeof n.description === 'string') row[Col.description] = n.description
    if (typeof n.canonical === 'string') row[Col.canonical] = n.canonical
    if (typeof n.imageurl === 'string') row[Col.image] = n.imageurl
    for (const [k, v] of Object.entries(n)) {
      if (SKIP.has(k) || v === null || v === undefined) continue
      if (k === Col.structures) row[k] = parseStructures(v as string[]).flatMap((s) => s.split(',')).filter(Boolean)
      else if (k === Col.interactorScore) row[k] = Math.round(Number(v) * 1e6) / 1e6
      else if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') row[k] = v
      else if (Array.isArray(v)) row[k] = v.map(String)
    }
    const term = input.queryTerms?.get(id)
    if (term !== undefined) row[Col.queryTerm] = term
    nodes.set(id, { stringId: id, row })
  }
  shortenCompoundNames([...nodes.values()])

  const p = input.networkType === 'physical' ? 'p' : ''
  const edges: BuiltEdge[] = []
  const index = new Map<string, BuiltEdge>()
  for (const e of net.edges) {
    const s = nodes.get(e.source)
    const t = nodes.get(e.target)
    if (!s || !t) continue
    const key = e.source < e.target ? `${e.source}\t${e.target}` : `${e.target}\t${e.source}`
    let edge = index.get(key)
    if (!edge) {
      let interaction = `${p}pp`
      if (input.database === 'stitch') {
        const sc = s.row[Col.nodeType] === 'compound'
        const tc = t.row[Col.nodeType] === 'compound'
        interaction = sc && tc ? 'cc' : sc || tc ? `${p}pc` : `${p}pp`
      }
      const ss = s.row[Col.species]
      const ts = t.row[Col.species]
      edge = {
        source: e.source,
        target: e.target,
        directed: false,
        row: {
          [Col.name]: `${e.source} (${interaction}) ${e.target}`,
          [Col.interaction]: interaction,
          [Col.interspecies]: ss !== undefined && ts !== undefined && ss !== ts,
        },
      }
      index.set(key, edge)
      edges.push(edge)
    }
    // A pair can come twice (one row per direction); keep each channel's best score.
    for (const [k, v] of Object.entries(e.scores ?? {})) edge.row[k] = Math.max(Number(edge.row[k] ?? 0), Number(v))
  }
  return { nodes, edges }
}

const MAX_SHORT = 15

/**
 * Long compound names become their first 14 letters and a dot, the full name
 * kept in `full name` (ModelUtils.shortenCompoundNames). Names that would
 * shorten to the same text stay whole.
 */
export function shortenCompoundNames(nodes: BuiltNode[]): void {
  const byShort = new Map<string, BuiltNode[]>()
  for (const n of nodes) {
    const name = String(n.row[Col.display] ?? '')
    if (n.row[Col.nodeType] !== 'compound' || name.length <= MAX_SHORT) continue
    const short = `${name.slice(0, MAX_SHORT - 1)}.`
    byShort.set(short, [...(byShort.get(short) ?? []), n])
  }
  for (const [short, list] of byShort) {
    if (list.length !== 1) continue
    list[0].row[Col.fullName] = list[0].row[Col.display]
    list[0].row[Col.display] = short
  }
}

/**
 * The Jensen Lab API sends compound drawings as URL-safe base64 (- and _),
 * which desktop decodes itself; browsers need standard base64 in a data: URL.
 * Only the displayed copy is converted; the column keeps desktop's value.
 */
export function displayableDataUrl(url: string): string {
  const i = url.indexOf(';base64,')
  if (!url.startsWith('data:') || i < 0) return url
  const head = url.slice(0, i + ';base64,'.length)
  return head + url.slice(head.length).replace(/-/g, '+').replace(/_/g, '/')
}
