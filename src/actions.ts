/**
 * Changing an existing STRING network: confidence (desktop's
 * ChangeConfidenceTask) and expanding it (ExpandNetworkTask).
 */
import type { AppContextApis, IdType, ValueType } from 'cyweb/ApiTypes'

import { jensenNetwork } from './api/jensenlab'
import { type Annotation, getNetwork, resolveIds } from './api/string'
import { buildNetwork, type BuiltNetwork } from './model/buildNetwork'
import { buildFromJensen } from './model/jensenNetwork'
import { Col } from './model/columns'
import { stringColors } from './model/style'
import { databaseOf, getNetworkMeta, saveNetworkMeta, type StringNetworkMeta } from './networkMeta'
import { addJensenLabData, annotateAdded, layout, speciesNamer } from './query'

function must<T>(r: { success: true; data: T } | { success: false; error: { message: string } }): T {
  if (!r.success) throw new Error(r.error.message)
  return r.data
}

/** STRING id -> host node id, for every node with a STRING id. */
export function nodeIndex(apis: AppContextApis, networkId: IdType): Map<string, IdType> {
  const t = must(apis.table.getTable(networkId, 'node', { columns: [Col.stringId] }))
  const out = new Map<string, IdType>()
  for (const r of t.rows) if (r[Col.stringId]) out.set(String(r[Col.stringId]), String(r.id))
  return out
}

function edgeKey(a: string, b: string, directed: boolean): string {
  return directed || a < b ? `${a}\t${b}` : `${b}\t${a}`
}

function requireMeta(apis: AppContextApis, networkId: IdType): StringNetworkMeta {
  const meta = getNetworkMeta(apis, networkId)
  if (!meta) throw new Error('This is not a STRING network')
  return meta
}

/** Existing edges as STRING-id keys, with their score. */
function existingEdges(apis: AppContextApis, networkId: IdType, byNode: Map<IdType, string>, directed: boolean) {
  const { edges } = must(apis.element.getEdges(networkId))
  return edges.map((e) => ({
    id: e.id,
    key: edgeKey(byNode.get(e.sourceId) ?? '', byNode.get(e.targetId) ?? '', directed),
    score: typeof e.attributes[Col.score] === 'number' ? (e.attributes[Col.score] as number) : undefined,
  }))
}

/** Add the built edges a network lacks, between nodes it has. */
function addMissingEdges(
  apis: AppContextApis,
  networkId: IdType,
  built: BuiltNetwork,
  index: Map<string, IdType>,
  have: Set<string>,
): number {
  const specs = built.edges
    .filter((e) => index.has(e.source) && index.has(e.target) && !have.has(edgeKey(e.source, e.target, e.directed)))
    .map((e) => ({
      sourceNodeId: index.get(e.source)!,
      targetNodeId: index.get(e.target)!,
      attributes: e.row as Record<string, ValueType>,
    }))
  if (specs.length) must(apis.element.createEdges(networkId, specs, { autoSelect: false }))
  return specs.length
}

export interface ChangeResult {
  added: number
  removed: number
}

/**
 * Raise: remove edges scoring below the new cutoff. Lower: fetch the network
 * for the same nodes at the new cutoff and add the edges that are missing.
 */
export async function changeConfidence(apis: AppContextApis, networkId: IdType, confidence: number): Promise<ChangeResult> {
  const meta = requireMeta(apis, networkId)
  const index = nodeIndex(apis, networkId)
  const byNode = new Map([...index].map(([s, n]) => [n, s]))
  const edges = existingEdges(apis, networkId, byNode, meta.directed)
  let added = 0
  let removed = 0

  if (confidence > meta.confidence) {
    const drop = edges.filter((e) => e.score !== undefined && e.score < confidence / 100).map((e) => e.id)
    if (drop.length) removed = must(apis.element.deleteEdges(networkId, drop)).deletedEdgeCount
  } else if (confidence < meta.confidence && databaseOf(meta) !== 'string-db') {
    // Compound and cross-species networks come from the Jensen Lab API.
    const built = await jensenFor(meta, [...index.keys()], confidence)
    added = addMissingEdges(apis, networkId, built, index, new Set(edges.map((e) => e.key)))
  } else if (confidence < meta.confidence) {
    const result = await getNetwork({
      stringIds: [...index.keys()],
      taxId: meta.species.taxId,
      confidence,
      networkType: meta.networkType,
    })
    const built = buildNetwork({
      edges: result,
      networkType: meta.networkType,
      queryTerms: new Map(),
      annotations: new Map(),
      speciesName: () => meta.species.name,
      taxId: meta.species.taxId,
    })
    added = addMissingEdges(apis, networkId, built, index, new Set(edges.map((e) => e.key)))
  }
  saveNetworkMeta(apis, networkId, { ...meta, confidence })
  return { added, removed }
}

/** The Jensen Lab network among these ids, built with desktop's columns. */
async function jensenFor(
  meta: StringNetworkMeta,
  ids: string[],
  confidence: number,
  more?: { additional: number; filter: string },
): Promise<BuiltNetwork> {
  const type = meta.networkType === 'physical' ? 'physical' : 'functional'
  const net = await jensenNetwork({ entities: ids, ...more }, confidence, type)
  const taxa = net.nodes.map((n) => n['@id'].split(':')[1].split('.')[0]).filter((t) => /^\d+$/.test(t))
  const speciesName = await speciesNamer(meta.species, taxa)
  const database = databaseOf(meta) === 'stitch' ? 'stitch' : 'string'
  return buildFromJensen(net, { networkType: type, database, speciesName })
}

export interface ExpandOptions {
  additionalNodes: number
  /** Expand from these nodes only (host ids); all nodes when empty. */
  fromNodeIds?: IdType[]
  /** STITCH networks: add proteins of the network's species, or compounds. */
  kind?: 'proteins' | 'compounds'
}

/**
 * Ask STRING for up to N more interactors of the network (or of the given
 * nodes), add them with their edges to every node already there, recolor and
 * lay out.
 */
export async function expandNetwork(apis: AppContextApis, networkId: IdType, opts: ExpandOptions): Promise<number> {
  const meta = requireMeta(apis, networkId)
  const index = nodeIndex(apis, networkId)
  const byNode = new Map([...index].map(([s, n]) => [n, s]))
  const from = opts.fromNodeIds?.length
    ? opts.fromNodeIds.map((id) => byNode.get(id)).filter((s): s is string => !!s)
    : [...index.keys()]
  if (!from.length) throw new Error('None of the selected nodes are STRING nodes')
  if (databaseOf(meta) === 'string') throw new Error('Cross-species networks cannot be expanded')
  if (databaseOf(meta) === 'stitch') return expandJensen(apis, networkId, meta, index, byNode, from, opts)

  const q = { taxId: meta.species.taxId, confidence: meta.confidence, networkType: meta.networkType }
  const expanded = await getNetwork({ ...q, stringIds: from, additionalNodes: opts.additionalNodes })
  const newIds = new Set<string>()
  for (const e of expanded) {
    const ids = 'stringId_A' in e ? [e.stringId_A, e.stringId_B] : [e.source_string_id, e.target_string_id]
    for (const id of ids) if (!index.has(String(id))) newIds.add(String(id))
  }
  if (!newIds.size) return 0

  // Every edge among old and new nodes, not just those touching `from`.
  const all = await getNetwork({ ...q, stringIds: [...index.keys(), ...newIds] })
  const speciesName = await speciesNamer(meta.species, all.map((e) => String(e.ncbiTaxonId)))
  const built = buildNetwork({
    edges: all,
    networkType: meta.networkType,
    queryTerms: new Map(),
    annotations: new Map<string, Annotation>(),
    speciesName,
    taxId: meta.species.taxId,
  })
  const fresh: BuiltNetwork = {
    nodes: new Map([...built.nodes].filter(([id]) => newIds.has(id))),
    edges: [],
  }
  await Promise.all([annotateAdded(fresh, new Map(), meta.species.taxId), addJensenLabData(fresh)])

  // New nodes start around the nodes they were expanded from.
  const anchor = centroid(apis, networkId, from.map((s) => index.get(s)!))
  const created = must(
    apis.element.createNodes(
      networkId,
      [...fresh.nodes.values()].map((n, i) => {
        const a = (2 * Math.PI * i) / fresh.nodes.size
        return { position: [anchor[0] + 150 * Math.cos(a), anchor[1] + 150 * Math.sin(a)], attributes: n.row }
      }),
      { autoSelect: false },
    ),
  )
  ;[...fresh.nodes.keys()].forEach((sid, i) => index.set(sid, created.nodes[i].nodeId))
  addMissingEdges(apis, networkId, built, index, new Set(existingEdges(apis, networkId, byNode, meta.directed).map((e) => e.key)))

  recolor(apis, networkId)
  await layout(apis, networkId)
  return fresh.nodes.size
}

/** Expand a STITCH network through the Jensen Lab API (desktop's ExpandNetworkTask for STITCH). */
async function expandJensen(
  apis: AppContextApis,
  networkId: IdType,
  meta: StringNetworkMeta,
  index: Map<string, IdType>,
  byNode: Map<IdType, string>,
  from: string[],
  opts: ExpandOptions,
): Promise<number> {
  const filter = opts.kind === 'compounds' ? 'CIDm%' : `${meta.species.taxId}.%`
  const expanded = await jensenFor(meta, from, meta.confidence, { additional: opts.additionalNodes, filter })
  const newIds = [...expanded.nodes.keys()].filter((id) => !index.has(id))
  if (!newIds.length) return 0
  // Every edge among old and new nodes, not just those touching `from`.
  const built = await jensenFor(meta, [...index.keys(), ...newIds], meta.confidence)
  const fresh = newIds.map((id) => built.nodes.get(id) ?? expanded.nodes.get(id)!).filter(Boolean)

  const anchor = centroid(apis, networkId, from.map((s) => index.get(s)!))
  const created = must(
    apis.element.createNodes(
      networkId,
      fresh.map((n, i) => {
        const a = (2 * Math.PI * i) / fresh.length
        return { position: [anchor[0] + 150 * Math.cos(a), anchor[1] + 150 * Math.sin(a)], attributes: n.row }
      }),
      { autoSelect: false },
    ),
  )
  fresh.forEach((n, i) => index.set(n.stringId, created.nodes[i].nodeId))
  addMissingEdges(apis, networkId, built, index, new Set(existingEdges(apis, networkId, byNode, meta.directed).map((e) => e.key)))
  recolor(apis, networkId)
  await layout(apis, networkId)
  return fresh.length
}

function centroid(apis: AppContextApis, networkId: IdType, nodeIds: IdType[]): [number, number] {
  const r = apis.element.getNodes(networkId, nodeIds)
  if (!r.success || !r.data.nodes.length) return [0, 0]
  const n = r.data.nodes
  return [n.reduce((s, x) => s + x.position[0], 0) / n.length, n.reduce((s, x) => s + x.position[1], 0) / n.length]
}

/** Redo the STRING colors over all nodes, if the network still uses them. */
export function recolor(apis: AppContextApis, networkId: IdType): void {
  const m = apis.visualStyle.getMapping(networkId, 'nodeBackgroundColor')
  if (!m.success || !m.data.mapping || m.data.mapping.attribute !== Col.name) return
  const t = apis.table.getTable(networkId, 'node', { columns: [Col.name] })
  if (!t.success) return
  const colors = stringColors(t.data.rows.map((r) => String(r[Col.name])))
  apis.visualStyle.createDiscreteMapping(networkId, 'nodeBackgroundColor', Col.name, 'string', Object.fromEntries(colors))
}
