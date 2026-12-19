/** A built STRING network -> one CX2 document for network.createNetworkFromCx2. */
import type { Cx2, ValueType } from 'cyweb/ApiTypes'

import { EVIDENCE, INTEGER_COLUMNS } from './columns'
import type { BuiltNetwork, Row } from './buildNetwork'

type CxType = 'string' | 'double' | 'boolean' | 'integer' | 'long' | 'list_of_string' | 'list_of_double' | 'list_of_boolean'

export function cxType(v: ValueType): CxType {
  if (Array.isArray(v)) {
    const first = v[0]
    return typeof first === 'number' ? 'list_of_double' : typeof first === 'boolean' ? 'list_of_boolean' : 'list_of_string'
  }
  if (typeof v === 'number') return 'double'
  if (typeof v === 'boolean') return 'boolean'
  return 'string'
}

/** Column -> CX2 type over all rows; the first value seen decides. */
function declare(rows: Row[]): Record<string, { d: CxType; v?: ValueType }> {
  const decl: Record<string, { d: CxType; v?: ValueType }> = {}
  for (const row of rows)
    for (const [k, v] of Object.entries(row)) if (!(k in decl) && v !== undefined && v !== null) decl[k] = { d: cxType(v) }
  return decl
}

export interface Cx2Options {
  name: string
  /** Network table values (desktop's confidence score, species, ...). */
  networkAttributes: Row
  visualProperties: Record<string, unknown>
  /** STRING id -> [x, y], when known. */
  positions?: Map<string, [number, number]>
}

/** Returns the CX2 plus the CX2 node id assigned to each STRING id. */
export function toCx2(net: BuiltNetwork, opts: Cx2Options): { cx2: Cx2; nodeIds: Map<string, number> } {
  const nodeIds = new Map<string, number>()
  const nodes: Record<string, unknown>[] = []
  let i = 0
  for (const n of net.nodes.values()) {
    nodeIds.set(n.stringId, i)
    const pos = opts.positions?.get(n.stringId)
    nodes.push({ id: i, v: n.row, ...(pos ? { x: pos[0], y: pos[1] } : {}) })
    i++
  }
  const edges = net.edges.map((e, j) => ({
    id: j,
    s: nodeIds.get(e.source),
    t: nodeIds.get(e.target),
    v: e.row,
  }))

  const nodeDecl = declare([...net.nodes.values()].map((n) => n.row))
  for (const c of INTEGER_COLUMNS) if (c in nodeDecl) nodeDecl[c] = { d: 'integer' }
  const edgeDecl = declare(net.edges.map((e) => e.row))
  // Desktop creates every channel column with a 0.0 default.
  for (const c of EVIDENCE) if (c.column in edgeDecl || net.edges.length) edgeDecl[c.column] = { d: 'double', v: 0 }
  const netDecl = declare([opts.networkAttributes])
  netDecl.name = { d: 'string' }

  const aspects: Record<string, unknown>[] = [
    { attributeDeclarations: [{ networkAttributes: netDecl, nodes: nodeDecl, edges: edgeDecl }] },
    { networkAttributes: [{ name: opts.name, ...opts.networkAttributes }] },
    { nodes },
    { edges },
    { visualProperties: [opts.visualProperties] },
    {
      visualEditorProperties: [
        { properties: { nodeSizeLocked: false, arrowColorMatchesEdge: false, nodeCustomGraphicsSizeSync: true } },
      ],
    },
  ]
  const metaData = aspects.map((a) => {
    const name = Object.keys(a)[0]
    return { name, elementCount: (a[name] as unknown[]).length }
  })
  const cx2 = [
    { CXVersion: '2.0', hasFragments: false },
    { metaData },
    ...aspects,
    { status: [{ error: '', success: true }] },
  ] as unknown as Cx2
  return { cx2, nodeIds }
}
