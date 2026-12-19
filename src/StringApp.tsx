/**
 * stringApp for Cytoscape Web: a STRING protein query in the host's network
 * search bar, and a STRING panel on the right for the network it makes.
 */
import { Button, DialogActions, DialogContent, Typography } from '@mui/material'
import type { AppContext, AppContextApis, CyAppWithLifecycle } from 'cyweb/ApiTypes'
import { lazy } from 'react'
import { description, displayName, id, version } from 'virtual:cyweb-app-meta'

import { setApis } from './appApis'
import logo from './assets/string_logo.png?inline'
import { compoundQuery, diseaseQuery, findDiseases, obviousDisease, pubmedQuery } from './queries'
import { proteinQuery } from './query'
import { createStringHook } from './graphics/hook'
import { getSettings, initSettings } from './settings'

const PANEL_ID = 'StringPanel'
const ProteinOptions = lazy(() => import('./ui/SearchOptions').then((m) => ({ default: m.ProteinOptions })))
const CompoundOptions = lazy(() => import('./ui/SearchOptions').then((m) => ({ default: m.CompoundOptions })))
const TextMiningOptions = lazy(() => import('./ui/SearchOptions').then((m) => ({ default: m.TextMiningOptions })))
const StringPanel = lazy(() => import('./ui/StringPanel'))
const EnrichmentPanel = lazy(() => import('./ui/EnrichmentPanel'))

function tell(apis: AppContextApis, title: string, text: string): void {
  apis.dialog.open({
    id: 'stringapp-message',
    title,
    maxWidth: 'xs',
    render: ({ close }) => (
      <>
        <DialogContent>
          <Typography variant="body2">{text}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>OK</Button>
        </DialogActions>
      </>
    ),
  })
}

function reportUnmatched(apis: AppContextApis, unmatched: string[]): void {
  if (!unmatched.length) return
  apis.dialog.open({
    id: 'stringapp-unmatched',
    title: 'Some terms were not found',
    maxWidth: 'xs',
    render: ({ close }) => (
      <>
        <DialogContent>
          <Typography variant="body2">
            STRING could not match {unmatched.length === 1 ? 'this term' : `these ${unmatched.length} terms`}, so{' '}
            {unmatched.length === 1 ? 'it is' : 'they are'} not in the network:
          </Typography>
          <Typography variant="body2" sx={{ mt: 1, fontFamily: 'monospace', wordBreak: 'break-word' }}>
            {unmatched.join(', ')}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={close}>OK</Button>
        </DialogActions>
      </>
    ),
  })
}

export const StringApp: CyAppWithLifecycle = {
  id,
  name: displayName,
  description,
  version,
  apiVersion: '1.0',

  resources: [
    {
      slot: 'right-panel',
      id: PANEL_ID,
      title: 'STRING',
      requires: { network: true },
      component: StringPanel,
    },
    {
      slot: 'right-panel',
      id: 'StringEnrichmentPanel',
      title: 'STRING Enrichment',
      requires: { network: true },
      component: EnrichmentPanel,
    },
  ],

  mount(context: AppContext): void {
    const { apis } = context
    setApis(apis)

    const saved = apis.appData.getGlobal('settings')
    initSettings(saved.success ? saved.data.value : undefined, (s) => apis.appData.setGlobal('settings', s))

    // Desktop's `string:` custom graphics: the glass ball or flat design, with
    // the structure image.
    const hook = createStringHook({
      settings: getSettings,
      nodeCount: (networkId) => {
        const r = apis.workspace.getNetworkSummary(networkId)
        return r.success ? r.data.nodeCount : 0
      },
    })
    const h = apis.nodeGraphics.setRenderHook(hook as unknown as Parameters<typeof apis.nodeGraphics.setRenderHook>[0])
    if (!h.success) console.error('[stringApp] could not register the node graphics hook', h.error)

    const common = { icon: logo, website: 'https://string-db.org' }
    const providers = [
      {
        id: 'protein',
        name: 'STRING protein query',
        description: 'Find a STRING network for one or more proteins',
        placeholder: 'Protein names or identifiers, e.g. TP53 MDM2 EGFR',
        optionsComponent: ProteinOptions,
        onSubmit: async ({ query }: { query: string }) => {
          const { unmatched } = await proteinQuery(apis, query)
          apis.panel.open('right', PANEL_ID)
          reportUnmatched(apis, unmatched)
        },
      },
      {
        id: 'disease',
        name: 'STRING disease query',
        description: 'Find a STRING network for the proteins most associated with a disease (DISEASES)',
        placeholder: 'A disease, e.g. Alzheimer disease',
        optionsComponent: TextMiningOptions,
        onSubmit: async ({ query }: { query: string }) => {
          const matches = await findDiseases(query)
          if (!matches.length) throw new Error(`No disease matches "${query}"`)
          const { pickDisease } = await import('./ui/QueryDialogs')
          const disease = obviousDisease(query, matches) ?? (await pickDisease(apis, query, matches))
          if (!disease) return
          await diseaseQuery(apis, disease)
          apis.panel.open('right', PANEL_ID)
        },
      },
      {
        id: 'pubmed',
        name: 'STRING PubMed query',
        description: 'Find a STRING network for the proteins mentioned in the PubMed abstracts a query finds',
        placeholder: 'A PubMed query, e.g. jet-lag[TIAB]',
        optionsComponent: TextMiningOptions,
        onSubmit: async ({ query }: { query: string }) => {
          const r = await pubmedQuery(apis, query)
          apis.panel.open('right', PANEL_ID)
          if (r.downloaded < r.articles)
            tell(
              apis,
              'PubMed query',
              `PubMed found ${r.articles.toLocaleString()} articles; the network uses the proteins in the first ${r.downloaded.toLocaleString()}.`,
            )
        },
      },
      {
        id: 'compound',
        name: 'STITCH compound query',
        description: 'Find a network of compounds and proteins (STITCH)',
        placeholder: 'Compound or protein names, e.g. imatinib aspirin',
        optionsComponent: CompoundOptions,
        onSubmit: async ({ query }: { query: string }) => {
          const { unmatched } = await compoundQuery(apis, query)
          apis.panel.open('right', PANEL_ID)
          reportUnmatched(apis, unmatched)
        },
      },
    ]
    for (const p of providers) {
      const r = apis.resource.registerNetworkSearchProvider({ ...common, ...p })
      if (!r.success) console.error(`[stringApp] could not register the ${p.id} search`, r.error)
    }

    const m = apis.resource.registerMenuItem({
      id: 'species-network',
      label: 'STRING: species network...',
      tooltip: 'Every STRING interaction within a species, or between a host and a pathogen',
      icon: logo,
      onClick: async (menuApis) => {
        const { openCrossSpecies } = await import('./ui/QueryDialogs')
        openCrossSpecies(menuApis, () => menuApis.panel.open('right', PANEL_ID))
      },
    })
    if (!m.success) console.error('[stringApp] could not register the menu item', m.error)
  },

  unmount(): void {
    setApis(null)
  },
}
