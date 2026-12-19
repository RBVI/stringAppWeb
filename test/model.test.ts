import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import type { Annotation, NetworkEdge, NodeInfo } from '../src/api/string'
import { parseStructures } from '../src/api/string'
import { addNodeInfo, buildNetwork, regulationSign } from '../src/model/buildNetwork'
import { Col, ENHANCED_LABEL } from '../src/model/columns'
import { toCx2 } from '../src/model/cx2'
import { parseSpecies } from '../src/model/species'
import { hsbToHex, stringColors, stringStyle } from '../src/model/style'
import { networkName, pickFirst, splitTerms } from '../src/query'

const fixture = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8')) as T

const TP53 = '9606.ENSP00000269305'
const MDM2 = '9606.ENSP00000258149'
const EGFR = '9606.ENSP00000275493'

function resolved() {
  const anns = fixture<Annotation[]>('resolve')
  const map = new Map<string, Annotation[]>()
  for (const a of anns) map.set(a.queryItem!, [...(map.get(a.queryItem!) ?? []), a])
  return pickFirst(map)
}

describe('query terms', () => {
  it('splits on newlines, commas, semicolons, tabs and spaces, without repeats', () => {
    expect(splitTerms(' TP53, MDM2;EGFR\tTP53\nBRCA1  ')).toEqual(['TP53', 'MDM2', 'EGFR', 'BRCA1'])
  })

  it('takes the first STRING match per term, as desktop does', () => {
    const { queryTerms, annotations } = resolved()
    expect([...queryTerms]).toEqual([
      [TP53, 'TP53'],
      [MDM2, 'MDM2'],
      [EGFR, 'EGFR'],
    ])
    expect(annotations.get(TP53)?.preferredName).toBe('TP53')
  })

  it('names networks as desktop does', () => {
    expect(networkName('functional', ['TP53'])).toBe('STRING network - TP53')
    expect(networkName('physical', ['a', 'b'])).toBe('STRING network (physical)')
    expect(networkName('regulatory', ['a'])).toBe('STRING network (regulatory) - a')
  })
})

describe('buildNetwork', () => {
  const { queryTerms, annotations } = resolved()

  it('makes functional nodes and edges with desktop columns', () => {
    const edges = fixture<NetworkEdge[]>('network-functional')
    const net = buildNetwork({
      edges,
      networkType: 'functional',
      queryTerms,
      annotations,
      speciesName: () => 'Homo sapiens',
      taxId: 9606,
    })
    const tp53 = net.nodes.get(TP53)!.row
    expect(tp53[Col.name]).toBe(TP53)
    expect(tp53[Col.display]).toBe('TP53')
    expect(tp53[Col.id]).toBe(`stringdb:${TP53}`)
    expect(tp53[Col.species]).toBe('Homo sapiens')
    expect(tp53[Col.queryTerm]).toBe('TP53')
    expect(tp53[Col.style]).toBe('string:')
    expect(tp53[Col.enhancedLabel]).toBe(ENHANCED_LABEL)
    expect(tp53[Col.canonical]).toBe('P53_HUMAN')
    expect(tp53[Col.color]).toMatch(/^rgb/)
    expect(Array.isArray(tp53[Col.structures])).toBe(true)

    // Added nodes are not query nodes.
    const added = [...net.nodes.values()].filter((n) => !queryTerms.has(n.stringId))
    expect(added.length).toBeGreaterThan(0)
    expect(added.every((n) => n.row[Col.queryTerm] === undefined && n.row[Col.color] === undefined)).toBe(true)

    expect(net.edges).toHaveLength(edges.length)
    const e = net.edges[0]
    expect(e.directed).toBe(false)
    expect(e.row[Col.interaction]).toBe('pp')
    expect(e.row[Col.name]).toBe(`${e.source} (pp) ${e.target}`)
    expect(e.row[Col.score]).toBe(edges[0].score)
    expect(e.row['stringdb::textmining']).toBe((edges[0] as Record<string, unknown>).tscore)
  })

  it('keeps query nodes that have no edges', () => {
    const net = buildNetwork({
      edges: [],
      networkType: 'physical',
      queryTerms,
      annotations,
      speciesName: () => 'Homo sapiens',
      taxId: 9606,
    })
    expect([...net.nodes.keys()]).toEqual([TP53, MDM2, EGFR])
    expect(net.nodes.get(EGFR)!.row[Col.display]).toBe('EGFR')
  })

  it('merges A-B and B-A into one undirected edge', () => {
    const e = (a: string, b: string, score: number) =>
      ({ stringId_A: a, stringId_B: b, preferredName_A: a, preferredName_B: b, ncbiTaxonId: '9606', score }) as NetworkEdge
    const net = buildNetwork({
      edges: [e('x', 'y', 0.5), e('y', 'x', 0.7)],
      networkType: 'physical',
      queryTerms: new Map(),
      annotations: new Map(),
      speciesName: () => 's',
      taxId: 1,
    })
    expect(net.edges).toHaveLength(1)
    expect(net.edges[0].row[Col.interaction]).toBe('ppp')
    expect(net.edges[0].row[Col.score]).toBe(0.7)
  })

  it('makes directed regulatory edges with a sign', () => {
    const edges = fixture<NetworkEdge[]>('network-regulatory')
    const net = buildNetwork({
      edges,
      networkType: 'regulatory',
      queryTerms,
      annotations,
      speciesName: () => 'Homo sapiens',
      taxId: 9606,
    })
    expect(net.edges).toHaveLength(edges.length)
    for (const e of net.edges) {
      expect(e.directed).toBe(true)
      expect(e.row[Col.interaction]).toBe('rpp')
      expect(['positive', 'negative', 'unknown']).toContain(e.row[Col.regulationSign])
    }
    expect(regulationSign('pos')).toBe('positive')
    expect(regulationSign('neg')).toBe('negative')
    expect(regulationSign(undefined)).toBe('unknown')
  })

  it('adds Jensen Lab tissue, compartment and target data only', () => {
    const net = buildNetwork({
      edges: [],
      networkType: 'functional',
      queryTerms,
      annotations,
      speciesName: () => 'Homo sapiens',
      taxId: 9606,
    })
    addNodeInfo(net, fixture<NodeInfo[]>('nodes'))
    const row = net.nodes.get(TP53)!.row
    expect(typeof row['tissue::liver']).toBe('number')
    expect(typeof row['compartment::nucleus']).toBe('number')
    expect(typeof row['target::family']).toBe('string')
    expect(row['canonical']).toBeUndefined()
    expect(net.nodes.get(EGFR)!.row['tissue::liver']).toBeUndefined()
  })
})

describe('CX2', () => {
  it('writes nodes, edges, declarations, network attributes and the style', () => {
    const { queryTerms, annotations } = resolved()
    const net = buildNetwork({
      edges: fixture<NetworkEdge[]>('network-functional'),
      networkType: 'functional',
      queryTerms,
      annotations,
      speciesName: () => 'Homo sapiens',
      taxId: 9606,
    })
    const { cx2, nodeIds } = toCx2(net, {
      name: 'STRING network',
      networkAttributes: { 'confidence score': 0.4, species: 'Homo sapiens' },
      visualProperties: stringStyle({ nodeNames: [...net.nodes.keys()] }),
    })
    const aspects = Object.fromEntries((cx2 as Record<string, unknown>[]).map((a) => [Object.keys(a)[0], Object.values(a)[0]]))
    expect(aspects.CXVersion).toBe('2.0')
    const decl = (aspects.attributeDeclarations as Record<string, Record<string, { d: string }>>[])[0]
    expect(decl.networkAttributes['confidence score'].d).toBe('double')
    expect(decl.nodes[Col.structures].d).toBe('list_of_string')
    expect(decl.edges[Col.score].d).toBe('double')
    expect(decl.edges['stringdb::fusion']).toEqual({ d: 'double', v: 0 })
    const nodes = aspects.nodes as { id: number }[]
    const edges = aspects.edges as { s: number; t: number }[]
    expect(nodes).toHaveLength(net.nodes.size)
    expect(edges.every((e) => nodes[e.s] && nodes[e.t])).toBe(true)
    expect(nodeIds.get(net.edges[0].source)).toBe(edges[0].s)
    const metaData = aspects.metaData as { name: string; elementCount: number }[]
    expect(metaData.find((m) => m.name === 'nodes')?.elementCount).toBe(net.nodes.size)
    expect((aspects.status as { success: boolean }[])[0].success).toBe(true)
  })
})

describe('STRING style', () => {
  it('matches java.awt.Color.getHSBColor', () => {
    expect(hsbToHex(0, 0, 0.9)).toBe('#E6E6E6')
    expect(hsbToHex(0, 0.7, 0.9)).toBe('#E64545')
    expect(hsbToHex(1 / 3, 0.4, 0.9)).toBe('#8AE68A')
  })

  it('walks the color wheel with alternating saturation', () => {
    const c = stringColors(['a', 'b', 'c'])
    expect([...c.keys()]).toEqual(['a', 'b', 'c'])
    expect(c.get('a')).toBe('#E64545')
    expect(c.get('b')).toBe('#8AE68A')
  })

  it('maps edge width and opacity to score, and label to display name', () => {
    const s = stringStyle({ nodeNames: ['a'] }) as {
      default: { node: Record<string, unknown> }
      nodeMapping: Record<string, { type: string; definition: { attribute: string } }>
      edgeMapping: Record<string, { type: string; definition: { attribute: string; map: unknown[] } }>
    }
    expect(s.default.node.NODE_WIDTH).toBe(45)
    expect(s.nodeMapping.NODE_LABEL.definition.attribute).toBe('display name')
    expect(s.nodeMapping.NODE_BACKGROUND_COLOR.type).toBe('DISCRETE')
    expect(s.edgeMapping.EDGE_WIDTH.type).toBe('CONTINUOUS')
    expect(s.edgeMapping.EDGE_WIDTH.definition.map).toHaveLength(4)
    expect(stringStyle({ nodeNames: [], stringColors: false }).nodeMapping).not.toHaveProperty('NODE_BACKGROUND_COLOR')
  })
})

describe('species and structures', () => {
  it('parses the desktop species table', () => {
    const list = parseSpecies('9606\tcore\tHomo sapiens\tHomo sapiens\thuman\n10090\tcore\tMus musculus\tMus musculus\n\n')
    expect(list.map((s) => s.taxId)).toEqual([9606, 10090])
    expect(list[0].alias).toBe('human')
  })

  it('reads STRING structure lists', () => {
    expect(parseStructures("['2ac0_A', '2k8f_B']")).toEqual(['2ac0_A', '2k8f_B'])
    expect(parseStructures(['2ac0_A', '2k8f_B'])).toEqual(['2ac0_A', '2k8f_B'])
    expect(parseStructures(undefined)).toEqual([])
  })
})
