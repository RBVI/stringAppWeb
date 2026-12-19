import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import type { Entity, JensenNetwork, TextMiningHit } from '../src/api/jensenlab'
import { scoreParam } from '../src/api/jensenlab'
import { publicationsTsv, splitPublication } from '../src/enrichment/terms'
import { buildNetwork } from '../src/model/buildNetwork'
import { Col, ENHANCED_LABEL_COMPOUND } from '../src/model/columns'
import { toCx2 } from '../src/model/cx2'
import { buildFromJensen, displayableDataUrl, nodeType, shortenCompoundNames } from '../src/model/jensenNetwork'
import { addTextMining } from '../src/model/textmining'
import { obviousDisease, parsePairs, pickCompounds, pubmedNetworkName } from '../src/queries'

const fixture = <T>(name: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const speciesName = (t: string) => ({ '9606': 'Homo sapiens', '11676': 'Human immunodeficiency virus 1' })[t] ?? t

describe('compound networks from the Jensen Lab API', () => {
  const net = fixture<JensenNetwork>('jensen-compound.json')
  const built = buildFromJensen(net, {
    networkType: 'functional',
    database: 'stitch',
    queryTerms: new Map([['CIDm00005291', 'imatinib']]),
    speciesName,
  })

  it('makes compound and protein nodes with desktop columns', () => {
    const imatinib = built.nodes.get('CIDm00005291')!.row
    expect(imatinib[Col.nodeType]).toBe('compound')
    expect(imatinib[Col.namespace]).toBe('stitchdb')
    expect(imatinib[Col.id]).toBe('stitchdb:CIDm00005291')
    expect(imatinib[Col.queryTerm]).toBe('imatinib')
    expect(imatinib[Col.species]).toBeUndefined()
    expect(String(imatinib[Col.style])).toMatch(/^string:data:image\/png;base64,/)
    expect(imatinib[Col.smiles]).toMatch(/^CC1=C/)
    expect(imatinib[Col.enhancedLabel]).toBe(ENHANCED_LABEL_COMPOUND)

    const tp53 = built.nodes.get('9606.ENSP00000269305')!.row
    expect(tp53[Col.nodeType]).toBe('protein')
    expect(tp53[Col.species]).toBe('Homo sapiens')
    expect(tp53[Col.style]).toBe('string:')
    expect(tp53[Col.canonical]).toBe('Q8J016')
    expect((tp53[Col.structures] as string[]).length).toBeGreaterThan(5)
    expect(tp53['tissue::liver']).toBeCloseTo(3.945085)
  })

  it('labels compound-protein edges pc and keeps the score columns', () => {
    const e = built.edges.find((x) => x.source === '9606.ENSP00000257290' && x.target === 'CIDm00005291')!
    expect(e.row[Col.interaction]).toBe('pc')
    expect(e.row[Col.name]).toBe('9606.ENSP00000257290 (pc) CIDm00005291')
    expect(e.row[Col.score]).toBeCloseTo(0.999)
    expect(e.row[Col.interspecies]).toBe(false)
  })

  it('writes CX2 the host accepts', () => {
    const { cx2 } = toCx2(built, { name: 'x', networkAttributes: {}, visualProperties: {} })
    const decl = (cx2 as unknown as Record<string, unknown>[]).find((a) => 'attributeDeclarations' in a) as {
      attributeDeclarations: [{ nodes: Record<string, { d: string }> }]
    }
    expect(decl.attributeDeclarations[0].nodes[Col.structures].d).toBe('list_of_string')
  })
})

describe('cross-species networks', () => {
  const net = fixture<JensenNetwork>('jensen-pair.json')
  const built = buildFromJensen(net, { networkType: 'physical', database: 'string', speciesName })

  it('marks edges between species and uses physical interactions', () => {
    const inter = built.edges.filter((e) => e.row[Col.interspecies] === true)
    expect(inter.length).toBeGreaterThan(0)
    for (const e of inter) expect(e.source.split('.')[0]).not.toBe(e.target.split('.')[0])
    expect(new Set(built.edges.map((e) => e.row[Col.interaction]))).toEqual(new Set(['ppp']))
    const hiv = [...built.nodes.values()].find((n) => n.stringId.startsWith('11676.'))!
    expect(hiv.row[Col.species]).toBe('Human immunodeficiency virus 1')
  })

  it('merges a pair given once per direction, keeping the best scores', () => {
    const twice: JensenNetwork = {
      nodes: [
        { '@id': 'stringdb:9606.A', name: 'A' },
        { '@id': 'stringdb:9606.B', name: 'B' },
      ],
      edges: [
        { source: '9606.A', target: '9606.B', scores: { 'stringdb::score': 0.5, 'stringdb::textmining': 0.5 } },
        { source: '9606.B', target: '9606.A', scores: { 'stringdb::score': 0.7 } },
      ],
    }
    const b = buildFromJensen(twice, { networkType: 'functional', database: 'string', speciesName })
    expect(b.edges).toHaveLength(1)
    expect(b.edges[0].row[Col.score]).toBe(0.7)
    expect(b.edges[0].row['stringdb::textmining']).toBe(0.5)
  })
})

describe('compound helpers', () => {
  it('knows compounds by their CID ids', () => {
    expect(nodeType('CIDm00002244')).toBe('compound')
    expect(nodeType('9606.ENSP00000269305')).toBe('protein')
  })

  it('takes the CIDm id for each term', () => {
    const picked = pickCompounds(fixture<[Entity[], boolean]>('entity-compound.json')[0])
    expect(picked.get('aspirin')!.id).toBe('CIDm00002244')
    expect(picked.get('imatinib')!.id).toBe('CIDm00005291')
    expect(pickCompounds([{ type: -1, id: 'CIDs00001234', matched: 'x', primary: 'x', query: 'x' }]).get('x')!.id).toBe(
      'CIDm00001234',
    )
  })

  it('shortens long compound names unless two would clash', () => {
    const node = (id: string, name: string) => ({
      stringId: id,
      row: { [Col.display]: name, [Col.nodeType]: 'compound' } as Record<string, string>,
    })
    const a = node('CIDm1', 'acetylsalicylic acid')
    const b = node('CIDm2', 'sodium dodecyl sulfate A')
    const c = node('CIDm3', 'sodium dodecyl sulfate B')
    shortenCompoundNames([a, b, c])
    expect(a.row[Col.display]).toBe('acetylsalicyli.')
    expect(a.row[Col.fullName]).toBe('acetylsalicylic acid')
    expect(b.row[Col.display]).toBe('sodium dodecyl sulfate A')
  })

  it('makes URL-safe base64 drawings displayable', () => {
    expect(displayableDataUrl('data:image/png;base64,ab-c_d')).toBe('data:image/png;base64,ab+c/d')
    expect(displayableDataUrl('https://x/y-z_w.png')).toBe('https://x/y-z_w.png')
  })

  it('sends the score as desktop does', () => {
    expect(scoreParam(40)).toBe('0.40')
    expect(scoreParam(100)).toBe('1.0')
  })
})

describe('disease and PubMed queries', () => {
  const asthma = (primary: string, id: string): Entity => ({ type: -26, id, matched: primary, primary })

  it('picks the only match, or the only exact one', () => {
    expect(obviousDisease('x', [asthma('asthma', 'DOID:2841')])?.id).toBe('DOID:2841')
    expect(obviousDisease('Asthma', [asthma('asthma', 'DOID:2841'), asthma('allergic asthma', 'DOID:9415')])?.id).toBe(
      'DOID:2841',
    )
    expect(obviousDisease('asth', [asthma('asthma', 'DOID:2841'), asthma('allergic asthma', 'DOID:9415')])).toBeNull()
  })

  it('names PubMed networks after the query, shortened', () => {
    expect(pubmedNetworkName('jet-lag[TIAB]')).toBe('jet-lag[TIAB]')
    expect(pubmedNetworkName('p53 apoptosis mitochondria')).toBe('p53 apoptosis m...')
  })

  it('adds DISEASES and text mining scores to nodes', () => {
    const [hits] = fixture<[Record<string, TextMiningHit>, boolean]>('integration.json')
    const results = Object.entries(hits).map(([id, h]) => ({ ...h, stringId: `9606.${id}` }))
    const built = buildNetwork({
      edges: [],
      networkType: 'functional',
      queryTerms: new Map(results.map((r) => [r.stringId, r.stringId])),
      annotations: new Map(),
      speciesName,
      taxId: 9606,
    })
    addTextMining(built, results, true)
    expect(built.nodes.get('9606.ENSP00000252486')!.row[Col.diseaseScore]).toBe(5)
    expect(built.nodes.get('9606.ENSP00000252486')!.row[Col.tmScore]).toBeUndefined()

    addTextMining(built, [{ stringId: '9606.ENSP00000252486', name: 'APOE', score: 1.2, foreground: 4, background: 900 }], false)
    const row = built.nodes.get('9606.ENSP00000252486')!.row
    expect(row[Col.tmScore]).toBe(1.2)
    expect(row[Col.tmForeground]).toBe(4)
    const { cx2 } = toCx2(built, { name: 'x', networkAttributes: {}, visualProperties: {} })
    const decl = (cx2 as unknown as Record<string, unknown>[]).find((a) => 'attributeDeclarations' in a) as {
      attributeDeclarations: [{ nodes: Record<string, { d: string }> }]
    }
    expect(decl.attributeDeclarations[0].nodes[Col.tmForeground].d).toBe('integer')
  })
})

describe('species pairs and publications', () => {
  it('reads desktop pairs file', () => {
    const pairs = parsePairs(readFileSync(new URL('../src/model/pairs_v12.0.tsv', import.meta.url), 'utf8'))
    expect(pairs.get(9606)).toContain(11676)
    expect(pairs.get(670)).toEqual([11676])
  })

  it('splits the year from a publication title and exports them', () => {
    expect(splitPublication('(2020) Zinc shapes p53')).toEqual({ year: '2020', title: 'Zinc shapes p53' })
    expect(splitPublication('No year')).toEqual({ year: '', title: 'No year' })
    const tsv = publicationsTsv([
      {
        name: 'PMID:33263541',
        description: '(2020) Zinc shapes p53',
        category: 'Reference publications',
        pValue: 1e-5,
        fdr: 0.001,
        genesBG: 12,
        stringIds: ['a', 'b'],
        genes: ['TP53', 'MDM2'],
      },
    ])
    expect(tsv.split('\n')[1].split('\t')).toEqual(['33263541', '2020', 'Zinc shapes p53', '0.001', '2', '12', 'TP53|MDM2'])
  })
})
