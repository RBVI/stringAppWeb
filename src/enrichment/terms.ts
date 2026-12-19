/**
 * STRING functional enrichment: terms, categories, filtering and charts.
 * A port of desktop's EnrichmentTerm, EnrichmentTableModel.filter and
 * ViewUtils.drawCharts, without host calls so it can be tested alone.
 */

/** Desktop's TermCategory: API key -> name shown. */
export const CATEGORIES: { key: string; name: string }[] = [
  { key: 'Process', name: 'GO Biological Process' },
  { key: 'Component', name: 'GO Cellular Component' },
  { key: 'Function', name: 'GO Molecular Function' },
  { key: 'DISEASES', name: 'DISEASES' },
  { key: 'HPO', name: 'Monarch Phenotype' },
  { key: 'KEGG', name: 'KEGG Pathways' },
  { key: 'RCTM', name: 'Reactome Pathways' },
  { key: 'WikiPathways', name: 'WikiPathways' },
  { key: 'Keyword', name: 'UniProt Keywords' },
  { key: 'InterPro', name: 'InterPro Domains' },
  { key: 'PFAM', name: 'Pfam' },
  { key: 'SMART', name: 'SMART Domains' },
  { key: 'COMPARTMENTS', name: 'COMPARTMENTS' },
  { key: 'TISSUES', name: 'TISSUES' },
  { key: 'NetworkNeighborAL', name: 'STRING Clusters' },
]
export const PUBLICATIONS = { key: 'PMID', name: 'Reference publications' }

/** Desktop shows a category STRING added later by its API key. */
export function categoryName(key: string): string {
  return CATEGORIES.find((c) => c.key === key)?.name ?? (key === PUBLICATIONS.key ? PUBLICATIONS.name : key)
}

/** One row of `json/enrichment`. */
export interface ApiEnrichmentTerm {
  category: string
  term: string
  description: string
  number_of_genes: number
  number_of_genes_in_background: number
  ncbiTaxonId: number
  inputGenes: string[]
  preferredNames: string[]
  p_value: number
  fdr: number
}

export interface EnrichmentTerm {
  /** Term id, e.g. GO:0006915 (desktop's "term name"). */
  name: string
  description: string
  /** The shown category name, e.g. "GO Biological Process". */
  category: string
  pValue: number
  fdr: number
  genesBG: number
  /** STRING ids of the enriched proteins. */
  stringIds: string[]
  /** Their display names. */
  genes: string[]
}

export function toTerm(a: ApiEnrichmentTerm, displayName: (stringId: string) => string | undefined): EnrichmentTerm {
  const stringIds = a.inputGenes ?? []
  return {
    name: a.term,
    description: a.description,
    category: categoryName(a.category),
    pValue: a.p_value,
    fdr: a.fdr,
    genesBG: a.number_of_genes_in_background,
    stringIds,
    genes: stringIds.map((id, i) => displayName(id) ?? a.preferredNames?.[i] ?? id),
  }
}

/** Desktop sorts terms by FDR (EnrichmentTerm.compareTo). */
export function byFdr(a: EnrichmentTerm, b: EnrichmentTerm): number {
  return a.fdr - b.fdr || a.pValue - b.pValue
}

/** `json/ppi_enrichment`, with desktop's network-table names. */
export interface PpiEnrichment {
  ppiEnrichment: number
  enrichmentNodes: number
  enrichmentExpectedEdges: number
  enrichmentEdges: number
  enrichmentClusteringCoeff: number
  enrichmentAvgDegree: number
}

export function toPpi(r: Record<string, number | string>): PpiEnrichment {
  const n = (k: string) => Number(r[k] ?? 0)
  const p = n('p_value')
  return {
    // Desktop shows 0 as 1e-16.
    ppiEnrichment: p === 0 ? 1e-16 : p,
    enrichmentNodes: n('number_of_nodes'),
    enrichmentExpectedEdges: n('expected_number_of_edges'),
    enrichmentEdges: n('number_of_edges'),
    enrichmentClusteringCoeff: n('local_clustering_coefficient'),
    enrichmentAvgDegree: n('average_node_degree'),
  }
}

export function jaccard(a: string[], b: string[]): number {
  if (!a.length && !b.length) return 0
  const set = new Set(a)
  let inter = 0
  for (const x of b) if (set.has(x)) inter++
  return inter / (a.length + b.length - inter)
}

export interface FilterOptions {
  /** Shown category names; empty means all. */
  categories: string[]
  removeRedundant: boolean
  /** Max Jaccard similarity to any more significant kept term. */
  overlapCutoff: number
  /** Keep terms that include all of these STRING ids (desktop's "filter by selected nodes"). */
  withAll?: string[]
}

/** EnrichmentTableModel.filter + filterByNodeSUID(annotateAllNodes = true). */
export function filterTerms(terms: EnrichmentTerm[], opts: FilterOptions): EnrichmentTerm[] {
  let out = opts.categories.length ? terms.filter((t) => opts.categories.includes(t.category)) : terms.slice()
  if (opts.removeRedundant && out.length) {
    const kept: EnrichmentTerm[] = [out[0]]
    for (const t of out.slice(1)) {
      if (Math.max(...kept.map((k) => jaccard(k.stringIds, t.stringIds))) < opts.overlapCutoff) kept.push(t)
    }
    out = kept
  }
  if (opts.withAll?.length) {
    const need = opts.withAll
    out = out.filter((t) => need.every((id) => t.stringIds.includes(id)))
  }
  return out
}

/** "STRING Enrichment" categories present, in desktop's order then any new ones. */
export function presentCategories(terms: EnrichmentTerm[]): string[] {
  const present = new Set(terms.map((t) => t.category))
  const known = CATEGORIES.map((c) => c.name).filter((n) => present.has(n))
  return [...known, ...[...present].filter((n) => !known.includes(n)).sort()]
}

/** ColorBrewer "Paired", desktop's default enrichment palette. */
export const PAIRED = [
  '#a6cee3', '#1f78b4', '#b2df8a', '#33a02c', '#fb9a99', '#e31a1c',
  '#fdbf6f', '#ff7f00', '#cab2d6', '#6a3d9a', '#ffff99', '#b15928',
]

export type ChartType = 'SPLIT' | 'FULL' | 'TEETH' | 'SPLIT_PIE' | 'PIE'

export const CHART_TYPES: { value: ChartType; label: string }[] = [
  { value: 'SPLIT', label: 'Split donut' },
  { value: 'FULL', label: 'Full donut' },
  { value: 'TEETH', label: 'Donut slices only' },
  { value: 'SPLIT_PIE', label: 'Split pie chart' },
  { value: 'PIE', label: 'Pie chart' },
]

export const COL_TERM_NAMES = 'enrichmentTermsNames'
export const COL_TERM_INTEGERS = 'enrichmentTermsIntegers'
export const COL_PASSTHROUGH = 'enrichmentPassthrough'

const PIE_CHART = 'piechart: attributelist="enrichmentTermsIntegers" showlabels="false" colorlist="'
const CIRCOS_CHART =
  'circoschart: firstarc=1.0 arcwidth=0.4 attributelist="enrichmentTermsIntegers" showlabels="false" colorlist="'
const CIRCOS_CHART2 =
  'circoschart: borderwidth=0 firstarc=1.0 arcwidth=0.4 attributelist="enrichmentTermsIntegers" showlabels="false" colorlist="'

export interface NodeChart {
  names: string[]
  integers: number[]
  /** The enhancedGraphics spec, or null when the node has none of the terms. */
  spec: string | null
}

/**
 * One node's chart columns (ViewUtils.getTermNames + nodeColors). For split
 * charts a missing term gets a white (or, for TEETH, transparent) slice and
 * its integer becomes 1, so every slice has the same size.
 */
export function nodeChart(
  stringId: string,
  charted: { term: EnrichmentTerm; color: string }[],
  type: ChartType,
): NodeChart {
  const names = charted.map(({ term }) => (term.stringIds.includes(stringId) ? term.name : ''))
  const integers = charted.map(({ term }) => (term.stringIds.includes(stringId) ? 1 : 0))
  if (!integers.some((i) => i > 0)) return { names, integers, spec: null }

  let colors: string[]
  if (type === 'FULL' || type === 'PIE') {
    colors = charted.map((c) => c.color)
  } else {
    colors = charted.map((c, i) => {
      if (integers[i] > 0) return type === 'TEETH' ? `${c.color}ff` : c.color
      integers[i] = 1
      return type === 'TEETH' ? '#ffffff00' : '#ffffff'
    })
  }
  const head = type === 'PIE' || type === 'SPLIT_PIE' ? PIE_CHART : type === 'TEETH' ? CIRCOS_CHART2 : CIRCOS_CHART
  return { names, integers, spec: `${head}${colors.join(',')}"` }
}

/** Terms to chart: the ones the user picked, else the top N shown, colored from the palette. */
export function chartedTerms(
  shown: EnrichmentTerm[],
  picked: Record<string, string>,
  topTerms: number,
): { term: EnrichmentTerm; color: string }[] {
  const chosen = shown.filter((t) => picked[t.name])
  if (chosen.length) return chosen.map((term) => ({ term, color: picked[term.name] }))
  return shown.slice(0, topTerms).map((term, i) => ({ term, color: PAIRED[i % PAIRED.length] }))
}

const TSV_COLUMNS = [
  'category',
  'term name',
  'description',
  'FDR value',
  'p-value',
  '# genes',
  '# background genes',
  'genes',
] as const

/** ExportEnrichmentTableTask: one row per term, tab separated. */
export function toTsv(terms: EnrichmentTerm[]): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ')
  const lines = [TSV_COLUMNS.join('\t')]
  for (const t of terms) {
    lines.push(
      [t.category, t.name, t.description, t.fdr, t.pValue, t.stringIds.length, t.genesBG, t.genes.join('|')]
        .map((v) => clean(String(v)))
        .join('\t'),
    )
  }
  return lines.join('\n') + '\n'
}

/** STRING describes a publication as "(2020) Title"; desktop shows the year in its own column. */
export function splitPublication(description: string): { year: string; title: string } {
  const m = /^\((\d{4})\)\s*(.*)$/s.exec(description)
  return m ? { year: m[1], title: m[2] } : { year: '', title: description }
}

/** ExportPublicationsTask: one row per publication, tab separated. */
export function publicationsTsv(terms: EnrichmentTerm[]): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ')
  const lines = [['PMID', 'year', 'title', 'FDR value', '# genes', '# background genes', 'genes'].join('\t')]
  for (const t of terms) {
    const { year, title } = splitPublication(t.description)
    lines.push(
      [t.name.replace(/^PMID:/, ''), year, title, t.fdr, t.stringIds.length, t.genesBG, t.genes.join('|')]
        .map((v) => clean(String(v)))
        .join('\t'),
    )
  }
  return lines.join('\n') + '\n'
}
