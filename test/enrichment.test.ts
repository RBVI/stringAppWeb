import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  type ApiEnrichmentTerm,
  type EnrichmentTerm,
  PAIRED,
  byFdr,
  categoryName,
  chartedTerms,
  filterTerms,
  jaccard,
  nodeChart,
  presentCategories,
  toPpi,
  toTerm,
  toTsv,
} from '../src/enrichment/terms'

const raw = JSON.parse(readFileSync(new URL('./fixtures/enrichment.json', import.meta.url), 'utf8')) as ApiEnrichmentTerm[]
const terms = raw.filter((a) => a.category !== 'PMID').map((a) => toTerm(a, () => undefined)).sort(byFdr)

const term = (name: string, ids: string[], category = 'KEGG Pathways', fdr = 0.01): EnrichmentTerm => ({
  name,
  description: name,
  category,
  pValue: fdr,
  fdr,
  genesBG: 10,
  stringIds: ids,
  genes: ids,
})

describe('enrichment terms', () => {
  it('reads STRING rows with desktop category names', () => {
    const t = toTerm(raw[0], (id) => (id === '9606.ENSP00000269305' ? 'TP53' : undefined))
    expect(t.category).toBe('COMPARTMENTS')
    expect(t.stringIds).toEqual(raw[0].inputGenes)
    expect(t.genes).toContain('TP53')
    expect(categoryName('Process')).toBe('GO Biological Process')
    expect(categoryName('RCTM')).toBe('Reactome Pathways')
    expect(categoryName('Hallmark')).toBe('Hallmark')
  })

  it('sorts by FDR and lists categories in desktop order', () => {
    for (let i = 1; i < terms.length; i++) expect(terms[i].fdr).toBeGreaterThanOrEqual(terms[i - 1].fdr)
    const cats = presentCategories(terms)
    expect(cats.indexOf('GO Biological Process')).toBeLessThan(cats.indexOf('KEGG Pathways'))
    expect(cats.at(-1)).toBe('Hallmark')
  })

  it('reads the PPI enrichment, with 0 shown as 1e-16', () => {
    const p = toPpi({ number_of_nodes: 4, number_of_edges: 6, average_node_degree: 3, local_clustering_coefficient: 1, expected_number_of_edges: 5, p_value: 0 })
    expect(p).toEqual({
      ppiEnrichment: 1e-16,
      enrichmentNodes: 4,
      enrichmentExpectedEdges: 5,
      enrichmentEdges: 6,
      enrichmentClusteringCoeff: 1,
      enrichmentAvgDegree: 3,
    })
  })
})

describe('filtering', () => {
  const a = term('a', ['1', '2', '3', '4'])
  const b = term('b', ['1', '2', '3', '5'], 'KEGG Pathways', 0.02) // jaccard(a,b) = 3/5
  const c = term('c', ['7', '8'], 'GO Biological Process', 0.03)

  it('computes Jaccard similarity', () => {
    expect(jaccard(a.stringIds, b.stringIds)).toBeCloseTo(0.6)
    expect(jaccard(a.stringIds, c.stringIds)).toBe(0)
  })

  it('filters by category', () => {
    expect(filterTerms([a, b, c], { categories: ['GO Biological Process'], removeRedundant: false, overlapCutoff: 0.5 })).toEqual([c])
    expect(filterTerms([a, b, c], { categories: [], removeRedundant: false, overlapCutoff: 0.5 })).toHaveLength(3)
  })

  it('removes terms overlapping a more significant kept term', () => {
    expect(filterTerms([a, b, c], { categories: [], removeRedundant: true, overlapCutoff: 0.5 })).toEqual([a, c])
    expect(filterTerms([a, b, c], { categories: [], removeRedundant: true, overlapCutoff: 0.7 })).toEqual([a, b, c])
  })

  it('keeps only terms with every selected protein', () => {
    expect(filterTerms([a, b, c], { categories: [], removeRedundant: false, overlapCutoff: 0.5, withAll: ['1', '4'] })).toEqual([a])
  })
})

describe('charts', () => {
  const a = term('a', ['1', '2'])
  const b = term('b', ['2', '3'])
  const charted = [
    { term: a, color: '#a6cee3' },
    { term: b, color: '#1f78b4' },
  ]

  it('writes desktop split donuts, with white slices for missing terms', () => {
    const c = nodeChart('1', charted, 'SPLIT')
    expect(c.names).toEqual(['a', ''])
    expect(c.integers).toEqual([1, 1])
    expect(c.spec).toBe(
      'circoschart: firstarc=1.0 arcwidth=0.4 attributelist="enrichmentTermsIntegers" showlabels="false" colorlist="#a6cee3,#ffffff"',
    )
  })

  it('uses transparent slices for teeth and full colors for pies', () => {
    expect(nodeChart('3', charted, 'TEETH').spec).toBe(
      'circoschart: borderwidth=0 firstarc=1.0 arcwidth=0.4 attributelist="enrichmentTermsIntegers" showlabels="false" colorlist="#ffffff00,#1f78b4ff"',
    )
    const pie = nodeChart('3', charted, 'PIE')
    expect(pie.integers).toEqual([0, 1])
    expect(pie.spec).toBe('piechart: attributelist="enrichmentTermsIntegers" showlabels="false" colorlist="#a6cee3,#1f78b4"')
  })

  it('draws nothing on nodes without a charted term', () => {
    expect(nodeChart('9', charted, 'SPLIT')).toEqual({ names: ['', ''], integers: [0, 0], spec: null })
  })

  it('charts picked terms, else the top N with the Paired palette', () => {
    expect(chartedTerms([a, b], { b: '#123456' }, 5)).toEqual([{ term: b, color: '#123456' }])
    expect(chartedTerms([a, b], {}, 1)).toEqual([{ term: a, color: PAIRED[0] }])
  })
})

describe('export', () => {
  it('writes one TSV row per term', () => {
    const tsv = toTsv([term('GO:1', ['1', '2'])]).trim().split('\n')
    expect(tsv[0].split('\t')).toContain('FDR value')
    expect(tsv[1].split('\t')).toEqual(['KEGG Pathways', 'GO:1', 'GO:1', '0.01', '0.01', '2', '10', '1|2'])
  })
})
