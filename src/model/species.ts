/**
 * STRING species, from the same species_v12.0.tsv desktop ships:
 * `taxId \t core|periphery|virus \t official name \t compact name [\t alias]`.
 */
export interface Species {
  taxId: number
  type: 'core' | 'periphery' | 'virus'
  officialName: string
  /** The name desktop shows and stores in `stringdb::species`. */
  name: string
  alias?: string
}

export const HUMAN: Species = {
  taxId: 9606,
  type: 'core',
  officialName: 'Homo sapiens',
  name: 'Homo sapiens',
  alias: 'human',
}

export function parseSpecies(tsv: string): Species[] {
  const out: Species[] = []
  for (const line of tsv.split('\n')) {
    const cols = line.trim().split('\t')
    if (cols.length < 4) continue
    const taxId = Number(cols[0])
    if (!Number.isInteger(taxId)) continue
    out.push({
      taxId,
      type: cols[1] as Species['type'],
      officialName: cols[2],
      name: cols[3],
      ...(cols[4] ? { alias: cols[4] } : {}),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

let cached: Promise<Species[]> | null = null

/** The full list (~12,800 species), loaded on first use as its own chunk. */
export function loadSpecies(): Promise<Species[]> {
  cached ??= import('../species_v12.0.tsv?raw').then((m) => parseSpecies(m.default))
  return cached
}

const byTaxId = new Map<string, Species>()

/** Desktop's Species.getSpeciesName: the name for a taxon id, once loaded. */
export async function speciesName(taxId: string | number): Promise<string> {
  if (byTaxId.size === 0) for (const s of await loadSpecies()) byTaxId.set(String(s.taxId), s)
  return byTaxId.get(String(taxId))?.name ?? String(taxId)
}
