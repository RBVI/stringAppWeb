/**
 * STRING responses -> nodes and edges with desktop stringApp's columns.
 * A port of JSONUtils.createNodeFromStringDb / createEdgeFromStringDb /
 * addExtraNodeData, kept free of host calls so it can be tested alone.
 */
import type { ValueType } from 'cyweb/ApiTypes'

import {
  type Annotation,
  type NetworkEdge,
  type NetworkType,
  type NodeInfo,
  isRegulatory,
  parseStructures,
} from '../api/string'
import { COMPARTMENT_NS, Col, ENHANCED_LABEL, EVIDENCE, REGULATORY_EVIDENCE, TARGET_NS, TISSUE_NS } from './columns'

export type Row = Record<string, ValueType>

export interface BuiltNode {
  stringId: string
  row: Row
}

export interface BuiltEdge {
  source: string
  target: string
  directed: boolean
  row: Row
}

export interface BuiltNetwork {
  /** In creation order, keyed by STRING id. */
  nodes: Map<string, BuiltNode>
  edges: BuiltEdge[]
}

export interface BuildInput {
  edges: NetworkEdge[]
  networkType: NetworkType
  /** Query nodes: STRING id -> the term the user typed. */
  queryTerms: Map<string, string>
  /** Annotations by STRING id (query nodes and, if fetched, added ones). */
  annotations: Map<string, Annotation>
  /** Taxon id -> species name, as desktop's Species.getSpeciesName. */
  speciesName: (taxId: string) => string
  /** Species of query nodes that have no edges. */
  taxId: number
}

/** Desktop's interaction codes: pp (functional), ppp (physical), rpp (regulatory). */
export function interactionFor(type: NetworkType): string {
  return type === 'physical' ? 'ppp' : type === 'regulatory' ? 'rpp' : 'pp'
}

export function newNodeRow(stringId: string, displayName: string, species: string): Row {
  return {
    [Col.name]: stringId,
    [Col.display]: displayName,
    [Col.stringId]: stringId,
    [Col.species]: species,
    [Col.id]: `stringdb:${stringId}`,
    [Col.namespace]: 'stringdb',
    [Col.style]: 'string:',
    [Col.nodeType]: 'protein',
    [Col.enhancedLabel]: ENHANCED_LABEL,
  }
}

/** ModelUtils.updateNodeAttributes: color only for query nodes. */
export function applyAnnotation(row: Row, a: Annotation, isQueryNode: boolean): void {
  if (a.annotation) row[Col.description] = a.annotation
  if (a.uniprot) row[Col.canonical] = a.uniprot
  if (a.sequence) row[Col.sequence] = a.sequence
  if (a.image) row[Col.image] = a.image
  if (a.color && isQueryNode) row[Col.color] = a.color
  const structures = parseStructures(a.structures)
  if (structures.length) row[Col.structures] = structures
  if (!row[Col.display] && a.preferredName) row[Col.display] = a.preferredName
}

export function regulationSign(apiSign: unknown): string {
  return apiSign === 'pos' ? 'positive' : apiSign === 'neg' ? 'negative' : 'unknown'
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0)

export function buildNetwork(input: BuildInput): BuiltNetwork {
  const nodes = new Map<string, BuiltNode>()
  const edges: BuiltEdge[] = []
  const edgeIndex = new Map<string, BuiltEdge>()
  const interaction = interactionFor(input.networkType)

  const node = (id: string, name: string, taxId: string): BuiltNode => {
    let n = nodes.get(id)
    if (!n) {
      n = { stringId: id, row: newNodeRow(id, name, input.speciesName(taxId)) }
      const ann = input.annotations.get(id)
      const query = input.queryTerms.get(id)
      if (ann) applyAnnotation(n.row, ann, query !== undefined)
      if (query !== undefined) n.row[Col.queryTerm] = query
      nodes.set(id, n)
    }
    return n
  }

  for (const e of input.edges) {
    if (isRegulatory(e)) {
      const s = node(e.source_string_id, e.source_preferred_name, e.ncbiTaxonId).stringId
      const t = node(e.target_string_id, e.target_preferred_name, e.ncbiTaxonId).stringId
      const key = `${s}\t${t}`
      let edge = edgeIndex.get(key)
      if (!edge) {
        edge = { source: s, target: t, directed: true, row: edgeRow(s, t, interaction) }
        edgeIndex.set(key, edge)
        edges.push(edge)
      }
      edge.row[Col.score] = num(e.combined_score)
      for (const c of REGULATORY_EVIDENCE) if (c.key in e) edge.row[c.column] = num(e[c.key])
      edge.row[Col.regulationSign] = regulationSign(e.sign)
    } else {
      const s = node(e.stringId_A, e.preferredName_A, e.ncbiTaxonId).stringId
      const t = node(e.stringId_B, e.preferredName_B, e.ncbiTaxonId).stringId
      // Undirected: A-B and B-A are one edge, as network.containsEdge does on desktop.
      const key = s < t ? `${s}\t${t}` : `${t}\t${s}`
      let edge = edgeIndex.get(key)
      if (!edge) {
        edge = { source: s, target: t, directed: false, row: edgeRow(s, t, interaction) }
        edgeIndex.set(key, edge)
        edges.push(edge)
      }
      edge.row[Col.score] = num(e.score)
      for (const c of EVIDENCE) if (c.key in e) edge.row[c.column] = num(e[c.key])
    }
  }

  // Query nodes with no edges still go in the network.
  for (const [id, term] of input.queryTerms) {
    if (!nodes.has(id)) {
      const ann = input.annotations.get(id)
      node(id, ann?.preferredName ?? term, String(ann?.ncbiTaxonId ?? input.taxId))
    }
  }

  return { nodes, edges }
}

function edgeRow(source: string, target: string, interaction: string): Row {
  return {
    [Col.name]: `${source} (${interaction}) ${target}`,
    [Col.interaction]: interaction,
    [Col.interspecies]: false,
  }
}

/**
 * Add Jensen Lab TISSUES / COMPARTMENTS / Pharos data (JSONUtils.addExtraNodeData).
 * Only the target::, tissue:: and compartment:: keys are taken.
 */
export function addNodeInfo(network: BuiltNetwork, info: NodeInfo[]): void {
  const byAtId = new Map<string, BuiltNode>()
  for (const n of network.nodes.values()) byAtId.set(String(n.row[Col.id]), n)
  for (const item of info) {
    const n = byAtId.get(item['@id'])
    if (!n) continue
    for (const [k, v] of Object.entries(item)) {
      if (k.startsWith(TARGET_NS)) n.row[k] = String(v)
      else if (k.startsWith(TISSUE_NS) || k.startsWith(COMPARTMENT_NS)) n.row[k] = num(v)
    }
  }
}
