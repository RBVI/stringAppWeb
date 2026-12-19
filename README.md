# stringApp for Cytoscape Web

A Cytoscape Web app that queries [STRING](https://string-db.org) for protein
networks: a port of the Cytoscape Desktop
[stringApp](https://github.com/RBVI/stringApp).

Networks use desktop stringApp's table columns, network attributes and STRING
style, so a network made here opens in Cytoscape Desktop as a STRING network.

## Status

All four phases are done: core, enrichment, other queries and node graphics.

Core:

- **STRING protein query** in the host's network search bar. "More Options"
  sets species (all 12,800 STRING species), confidence cutoff, maximum
  additional interactors and network type (full, physical or regulatory).
  As on desktop and the STRING site, a single protein with 0 interactors
  gets 10.
- The network gets desktop's node and edge columns, Jensen Lab TISSUES,
  COMPARTMENTS and Pharos target data, and the STRING style: STRING colors,
  edge width and opacity by score, and regulatory arrows and colors.
- A **STRING panel** on the right shows the species, type and confidence,
  and the details of the selected nodes (structure image, description, links
  to STRING, UniProt and GeneCards) and edges (evidence channels).
- **Change confidence**: raising it removes edges; lowering it fetches the
  missing ones from STRING.
- **Expand**: adds up to N more interactors, to the whole network or to the
  selected nodes, with their edges to every node already there.

Enrichment, in a **STRING Enrichment** tab of the right panel:

- **Retrieve** functional enrichment from STRING for the whole network or the
  selected nodes, against the genome or another network as background, with
  STRING's PPI enrichment (edges vs expected, p-value).
- **Groups in a column** (desktop's cluster enrichment): one enrichment per
  value of a node column, such as an MCL cluster, with maximum group count
  and minimum group size. An "Enrichment table" menu switches between them.
- **Filter** by category, remove redundant terms (Jaccard cutoff), and keep
  only terms that contain every selected node.
- Click a row to select its proteins.
- **Charts**: split donut, full donut, donut slices, split pie or pie for the
  top N terms or the terms picked in the color column. They use desktop's
  `enrichmentTermsNames`, `enrichmentTermsIntegers` and
  `enrichmentPassthrough` columns, mapped to custom graphics 4, and are
  drawn by the enhancedGraphics web app, which must be installed.
- **Export** the shown terms as TSV.
- Results are kept in the app's network data and exported with the network.

Other queries, as more providers in the search bar and an Apps menu item:

- **STRING disease query**: proteins most associated with a disease in
  DISEASES, up to a maximum number. When several diseases match, a dialog
  lists them; the only match, or the only exact one, is used directly.
  Nodes get desktop's `stringdb::disease score`.
- **STRING PubMed query**: proteins mentioned in the abstracts a PubMed query
  finds (up to 40,000 articles, as desktop), with
  `stringdb::textmining score`, `foreground` and `background`.
- **STITCH compound query**: compounds and proteins, from the Jensen Lab
  API. Compound nodes have desktop's columns (SMILES, structure drawing in
  `stringdb::STRING style`, long names shortened), and edges are `pc`, `cc`
  or `pp`. Confidence changes and Expand (with proteins or compounds) work
  on these networks too.
- **Apps ▸ STRING: species network**: every interaction within a species
  (from STRING), or between a host and a pathogen (from the Jensen Lab
  API, using desktop's list of species pairs). Interspecies edges are marked.
- The STRING panel shows compound drawings, SMILES and PubChem links, and
  disease and text mining scores.
- The enrichment tab has a **Publications** view: the enriched PubMed
  articles with year, title, FDR and genes, a link to PubMed, row selection
  and export.

Node graphics, desktop's `string:` custom graphics, drawn through the host's
node graphics hook:

- The **flat** design (desktop's default) or the **glass ball**, over the
  node's color, so selected nodes take the host's selection color as
  desktop turns them yellow. Compounds are drawn as pills.
- **Structure images** inside the node, for networks of up to 300 nodes,
  as desktop does.
- **STRING-style labels**: desktop's label in custom graphics 3, drawn by
  the enhancedGraphics app. On by default when that app is loaded.
- The STRING panel has desktop's switches for all three. They are app
  settings, as on desktop, and restyle the current network.
- The style keeps desktop's mappings (custom graphics 1 from
  `stringdb::STRING style`, 3 from `stringdb::enhancedLabel Passthrough`,
  and STITCH's compound sizes and shapes), so it round-trips.

## Differences from desktop

- The search bar is one line, so terms are split on spaces as well as
  newlines, commas, semicolons and tabs.
- Ambiguous terms take STRING's best match; desktop's "Resolve Ambiguous
  Terms" dialog is not ported yet. Terms STRING cannot match are listed after
  the query.
- The app keeps species, confidence and network type in its own network data
  (`appData`, exported with the network). Cytoscape Web apps cannot yet write
  the network table, so after changing the confidence the `confidence score`
  network attribute keeps the value from the query.
- Cytoscape Web apps have no bottom-panel slot yet, so enrichment is a
  right-panel tab rather than desktop's bottom table panel.
- Enrichment results are not written as Cytoscape tables
  ("STRING Enrichment: All") or to the network-table PPI columns, which
  web apps cannot create; they live in the app's network data instead.
- No enrichment map network yet, and the palette is fixed to ColorBrewer
  Paired (desktop's default).
- STITCH's own name lookup (stitch.embl.de, now stitch-db.org) does not
  allow calls from a web page, so compounds are found with the Jensen Lab
  `EntityQuery`, which desktop already uses after STITCH.
- Jensen Lab calls go to `api12b.jensenlab.org`, the server desktop
  stringApp 2.3's configuration names.
- Whole-species networks over 250,000 edges are refused, to keep the
  browser responsive; STRING itself sends nothing for the whole human
  network. Desktop has no limit.
- Cross-species networks cannot be expanded or have their confidence
  lowered.
- The glass ball, enhancedGraphics charts and STRING-style labels all draw
  on the same nodes only on a host with the `compose` node graphics feature
  (cytoscape-web branch `feat/node-graphics-compose`). Without it, the first
  app to draw a node is the only one drawn.
- STRING's structure images do not allow fetching from a web page, so they
  are not stored in `stringdb::STRING style` as desktop stores them. The
  node shows the image from `stringdb::imageurl` instead, which leaves it
  out of PNG exports, and tints it a little less than desktop.
- The glass ball's drop shadow is left out.
- A STRING network made elsewhere (for example in Cytoscape Desktop) is
  recognized from its node table; its confidence and network type are
  assumed (0.40, full network) until changed here.

## Development

Needs a Cytoscape Web host with the app API's search-bar slot (the
`development` branch of cytoscape/cytoscape-web, December 2026).

```bash
npm install        # npm 11; npm 10 crashes resolving these dependencies
npm test
npm run typecheck
npm run dev        # serves remoteEntry.js on http://localhost:5480
```

Register the app in the host's `src/assets/apps.local.json`. The entry needs
an `http(s)` `repository` URL, or the host skips it.

```json
{
  "id": "stringApp",
  "name": "stringApp",
  "url": "http://localhost:5480/remoteEntry.js",
  "author": "RBVI",
  "description": "Query STRING for protein networks",
  "version": "0.1.0",
  "tags": ["networks", "string"],
  "license": "BSD-2-Clause",
  "repository": "https://github.com/RBVI/stringAppWeb"
}
```

## Layout

```text
src/
  StringApp.tsx         app config; registers the search provider and the panel
  query.ts              the protein query: resolve, fetch, build, create, lay out
  actions.ts            change confidence, expand network
  networkMeta.ts        per-network data (species, confidence, type) in appData
  settings.ts           query options, saved between sessions
  api/                  STRING and Jensen Lab requests
  model/columns.ts      desktop stringApp's column names
  model/buildNetwork.ts STRING responses -> nodes and edges
  model/style.ts        the STRING style as CX2
  model/cx2.ts          nodes, edges and style -> one CX2 document
  model/species.ts      desktop's species_v12.0.tsv
  ui/                   search options, STRING panel
```

Desktop sources these come from are in `RBVI/stringApp`: `tasks/LoadInteractions`,
`tasks/StringSearchTaskFactory`, `utils/JSONUtils`, `utils/ViewUtils`,
`utils/ColumnNames`, `ui/SearchOptionsPanel` and `ui/StringCytoPanel`.
