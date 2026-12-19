/**
 * Table column names, the same as desktop stringApp's ColumnNames, so a
 * network made here opens in Cytoscape Desktop as a STRING network and one
 * made there works here.
 */
const NS = 'stringdb::'

export const Col = {
  // node
  name: 'name',
  display: 'display name',
  queryTerm: 'query term',
  id: '@id',
  canonical: `${NS}canonical name`,
  color: `${NS}node color`,
  description: `${NS}description`,
  fullName: `${NS}full name`,
  image: `${NS}imageurl`,
  namespace: `${NS}namespace`,
  nodeType: `${NS}node type`,
  sequence: `${NS}sequence`,
  species: `${NS}species`,
  stringId: `${NS}database identifier`,
  structures: `${NS}structures`,
  style: `${NS}STRING style`,
  enhancedLabel: `${NS}enhancedLabel Passthrough`,
  smiles: `${NS}smiles`,
  interactorScore: `${NS}interactor score`,
  tmForeground: `${NS}textmining foreground`,
  tmBackground: `${NS}textmining background`,
  tmScore: `${NS}textmining score`,
  diseaseScore: `${NS}disease score`,

  // edge
  interaction: 'interaction',
  score: `${NS}score`,
  interspecies: `${NS}interspecies`,
  regulationSign: `${NS}regulation sign`,
  physicalInteraction: `${NS}physical interaction`,

  // network
  confidence: 'confidence score',
  networkType: 'network type',
  database: 'database',
  netSpecies: 'species',
  dataVersion: 'data version',
  uri: 'uri',
  hasImages: 'has images',
} as const

/** Extra node data namespaces from the Jensen Lab `nodes` endpoint. */
export const TARGET_NS = 'target::'
export const TISSUE_NS = 'tissue::'
export const COMPARTMENT_NS = 'compartment::'

/** STRING evidence channels: edge column suffix, API key, and STRING's color. */
export const EVIDENCE = [
  { key: 'nscore', column: `${NS}neighborhood`, label: 'Neighborhood', color: '#1c8c1e' },
  { key: 'fscore', column: `${NS}fusion`, label: 'Gene fusion', color: '#b2df8a' },
  { key: 'pscore', column: `${NS}cooccurrence`, label: 'Co-occurrence', color: '#76c962' },
  { key: 'ascore', column: `${NS}coexpression`, label: 'Co-expression', color: '#feb24c' },
  { key: 'escore', column: `${NS}experiments`, label: 'Experiments', color: '#e31a1c' },
  { key: 'dscore', column: `${NS}databases`, label: 'Databases', color: '#1f78b4' },
  { key: 'tscore', column: `${NS}textmining`, label: 'Text mining', color: '#a6cee3' },
] as const

/** Regulatory network edges carry named channel scores instead. */
export const REGULATORY_EVIDENCE = [
  { key: 'experimental_score', column: `${NS}experiments` },
  { key: 'database_score', column: `${NS}databases` },
  { key: 'textmining_score', column: `${NS}textmining` },
] as const

/** The label desktop writes for enhancedGraphics' `label` (STRING-style labels). */
export const ENHANCED_LABEL =
  'label: attribute="display name" labelsize=12 labelAlignment=left position=northeast ' +
  'outline=true outlineColor=white outlineTransparency=95 outlineWidth=10 ' +
  'background=false color=black dropShadow=false'

/** Compounds get the label centered above the node. */
export const ENHANCED_LABEL_COMPOUND =
  'label: attribute="display name" labelsize=12 labelAlignment=middle position=north ' +
  'outline=true outlineColor=white outlineTransparency=95 outlineWidth=10 ' +
  'background=false color=black dropShadow=false'

/** Columns desktop creates as Integer; everything numeric else is Double. */
export const INTEGER_COLUMNS = [`${NS}textmining foreground`, `${NS}textmining background`]
