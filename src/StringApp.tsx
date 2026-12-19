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
import { proteinQuery } from './query'
import { initSettings } from './settings'

const PANEL_ID = 'StringPanel'
const SearchOptions = lazy(() => import('./ui/SearchOptions'))
const StringPanel = lazy(() => import('./ui/StringPanel'))
const EnrichmentPanel = lazy(() => import('./ui/EnrichmentPanel'))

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

    const r = apis.resource.registerNetworkSearchProvider({
      id: 'protein',
      name: 'STRING protein query',
      description: 'Find a STRING network for one or more proteins',
      icon: logo,
      website: 'https://string-db.org',
      placeholder: 'Protein names or identifiers, e.g. TP53 MDM2 EGFR',
      optionsComponent: SearchOptions,
      onSubmit: async ({ query }) => {
        const { unmatched } = await proteinQuery(apis, query)
        apis.panel.open('right', PANEL_ID)
        reportUnmatched(apis, unmatched)
      },
    })
    if (!r.success) console.error('[stringApp] could not register the search provider', r.error)
  },

  unmount(): void {
    setApis(null)
  },
}
