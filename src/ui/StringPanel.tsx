/**
 * The STRING results panel (desktop's StringCytoPanel with its Nodes and
 * Edges tabs, trimmed to what the core port supports): network settings,
 * change confidence, expand, and details of the selected nodes and edges.
 */
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  FormControlLabel,
  LinearProgress,
  Link,
  MenuItem,
  Slider,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material'
import type { AppContextApis, IdType, ValueType } from 'cyweb/ApiTypes'
import { useCyWebEvent } from 'cyweb/EventBus'
import { useCallback, useEffect, useState } from 'react'

import { changeConfidence, expandNetwork } from '../actions'
import { useApis } from './useApis'
import { Col, EVIDENCE } from '../model/columns'
import { displayableDataUrl } from '../model/jensenNetwork'
import { databaseOf, getNetworkMeta, isInferred, type StringNetworkMeta } from '../networkMeta'
import { networkTypeLabel } from '../query'
import { applyDisplay, enhancedLabelsOn } from '../graphics/display'
import type { NodeDesign } from '../graphics/designs'
import { setSettings, useSettings } from '../settings'

type Row = Record<string, ValueType>
const MAX_SHOWN = 50

function currentNetwork(apis: AppContextApis): IdType | null {
  const r = apis.workspace.getCurrentNetworkId()
  return r.success ? r.data.networkId : null
}

/** Re-render on anything that can change what the panel shows. */
function useNetworkState(apis: AppContextApis) {
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((t) => t + 1), [])
  useCyWebEvent('network:switched', bump)
  useCyWebEvent('network:loaded', bump)
  useCyWebEvent('network:changed', bump)
  useCyWebEvent('selection:changed', bump)
  useCyWebEvent('data:changed', bump)

  const networkId = currentNetwork(apis)
  const meta = networkId ? getNetworkMeta(apis, networkId) : null
  let selection = { nodes: [] as IdType[], edges: [] as IdType[] }
  if (networkId) {
    const s = apis.selection.getSelection(networkId)
    if (s.success) selection = { nodes: s.data.selectedNodes, edges: s.data.selectedEdges }
  }
  return { networkId, meta, selection, tick, refresh: bump }
}

export default function StringPanel() {
  const apis = useApis()
  const { networkId, meta, selection, tick, refresh } = useNetworkState(apis)
  const [tab, setTab] = useState(0)

  if (!networkId) return <Empty text="No network. Search STRING from the search bar to make one." />
  if (!meta) return <Empty text="The current network is not a STRING network." />

  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <NetworkSection key={`${networkId}`} apis={apis} networkId={networkId} meta={meta} onChange={refresh} selection={selection.nodes} />
      <Divider />
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="fullWidth" sx={{ minHeight: 36 }}>
        <Tab sx={{ minHeight: 36 }} label={`Nodes (${selection.nodes.length})`} />
        <Tab sx={{ minHeight: 36 }} label={`Edges (${selection.edges.length})`} />
      </Tabs>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 1 }}>
        {tab === 0 ? (
          <NodeDetails apis={apis} networkId={networkId} ids={selection.nodes} tick={tick} />
        ) : (
          <EdgeDetails apis={apis} networkId={networkId} ids={selection.edges} tick={tick} />
        )}
      </Box>
    </Stack>
  )
}

function Empty({ text }: { text: string }) {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
      {text}
    </Typography>
  )
}

function NetworkSection(props: {
  apis: AppContextApis
  networkId: IdType
  meta: StringNetworkMeta
  selection: IdType[]
  onChange: () => void
}) {
  const { apis, networkId, meta, selection, onChange } = props
  const [confidence, setConfidence] = useState(meta.confidence)
  const [additional, setAdditional] = useState(10)
  const [fromSelected, setFromSelected] = useState(false)
  const [kind, setKind] = useState<'proteins' | 'compounds'>('proteins')
  const database = databaseOf(meta)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => setConfidence(meta.confidence), [meta.confidence])

  const run = async (what: () => Promise<string>) => {
    setBusy(true)
    setMessage(null)
    try {
      setMessage({ ok: true, text: await what() })
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
      onChange()
    }
  }

  return (
    <Stack spacing={1} sx={{ p: 1.5 }}>
      <Typography variant="subtitle2">
        {meta.species.name} · {networkTypeLabel(meta.networkType)}
        {meta.dataVersion ? ` · STRING ${meta.dataVersion}` : ''}
        {database === 'stitch' ? ' · STITCH' : database === 'string' ? ' · cross-species' : ''}
      </Typography>
      {isInferred(meta) && (
        <Typography variant="caption" color="text.secondary">
          Made outside stringApp for Cytoscape Web; confidence and type are assumed.
        </Typography>
      )}

      <Box>
        <Typography variant="body2">Confidence cutoff: {(confidence / 100).toFixed(2)}</Typography>
        <Stack direction="row" spacing={2} alignItems="center">
          <Slider
            size="small"
            min={0}
            max={100}
            step={1}
            value={confidence}
            disabled={busy}
            onChange={(_, v) => setConfidence(v as number)}
          />
          <Button
            size="small"
            variant="outlined"
            disabled={busy || confidence === meta.confidence}
            onClick={() =>
              run(async () => {
                const r = await changeConfidence(apis, networkId, confidence)
                return `Confidence ${(confidence / 100).toFixed(2)}: ${r.added} edges added, ${r.removed} removed`
              })
            }
          >
            Apply
          </Button>
        </Stack>
      </Box>

      {database === 'string' ? null : (
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <TextField
            size="small"
            type="number"
            label="Add interactors"
            sx={{ width: 130 }}
            inputProps={{ min: 1, max: 100 }}
            value={additional}
            disabled={busy}
            onChange={(e) => setAdditional(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
          />
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={fromSelected}
                disabled={busy || !selection.length}
                onChange={(e) => setFromSelected(e.target.checked)}
              />
            }
            label={<Typography variant="body2">to selected</Typography>}
          />
          {database === 'stitch' && (
            <TextField
              select
              size="small"
              label="Add"
              value={kind}
              disabled={busy}
              onChange={(e) => setKind(e.target.value as 'proteins' | 'compounds')}
              sx={{ width: 120 }}
            >
              <MenuItem value="proteins">proteins</MenuItem>
              <MenuItem value="compounds">compounds</MenuItem>
            </TextField>
          )}
          <Button
            size="small"
            variant="outlined"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const n = await expandNetwork(apis, networkId, {
                  additionalNodes: additional,
                  fromNodeIds: fromSelected ? selection : undefined,
                  kind,
                })
                return n ? `Added ${n} interactors` : 'STRING found no more interactors at this confidence'
              })
            }
          >
            Expand
          </Button>
        </Stack>
      )}

      {busy && <LinearProgress />}
      {message && (
        <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ py: 0 }}>
          {message.text}
        </Alert>
      )}
      <DisplaySection apis={apis} networkId={networkId} />
    </Stack>
  )
}

/**
 * Desktop's display checkboxes. They are app settings, as on desktop; a
 * change restyles the current network, and others as they are shown.
 */
function DisplaySection({ apis, networkId }: { apis: AppContextApis; networkId: IdType }) {
  const settings = useSettings()
  const labels = enhancedLabelsOn(settings)
  const update = (patch: Parameters<typeof setSettings>[0]) => {
    setSettings(patch)
    applyDisplay(apis, networkId, { ...settings, ...patch })
  }
  const check = (label: string, checked: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <FormControlLabel
      control={
        <Checkbox size="small" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      }
      label={<Typography variant="body2">{label}</Typography>}
    />
  )
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <TextField
        select
        size="small"
        label="Node design"
        value={settings.nodeDesign}
        onChange={(e) => update({ nodeDesign: e.target.value as NodeDesign })}
        sx={{ width: 130 }}
      >
        <MenuItem value="flat">flat</MenuItem>
        <MenuItem value="glass">glass ball</MenuItem>
        <MenuItem value="plain">plain</MenuItem>
      </TextField>
      {check(
        'structure images',
        settings.structureImages,
        (v) => update({ structureImages: v }),
        settings.nodeDesign === 'plain',
      )}
      {check('STRING-style labels', labels, (v) => update({ enhancedLabels: v }))}
    </Stack>
  )
}

function rows(apis: AppContextApis, networkId: IdType, type: 'node' | 'edge', ids: IdType[]): Row[] {
  return ids.slice(0, MAX_SHOWN).flatMap((id) => {
    const r = apis.table.getRow(networkId, type, id)
    return r.success ? [r.data.row] : []
  })
}

const str = (v: ValueType | undefined) => (v === undefined || v === null ? '' : String(v))

function NodeDetails({ apis, networkId, ids }: { apis: AppContextApis; networkId: IdType; ids: IdType[]; tick: number }) {
  if (!ids.length) return <Empty text="Select nodes to see their STRING details." />
  const list = rows(apis, networkId, 'node', ids)
  return (
    <Stack spacing={1.5} divider={<Divider />}>
      {list.map((r) => (
        <NodeCard key={str(r[Col.stringId]) || str(r[Col.name])} row={r} />
      ))}
      {ids.length > MAX_SHOWN && <Empty text={`…and ${ids.length - MAX_SHOWN} more`} />}
    </Stack>
  )
}

function NodeCard({ row }: { row: Row }) {
  const stringId = str(row[Col.stringId])
  const uniprot = str(row[Col.canonical])
  const name = str(row[Col.display]) || str(row[Col.name])
  const compound = str(row[Col.nodeType]) === 'compound'
  // Compounds carry their structure drawing in the STRING style column (string:data:image/...).
  const style = str(row[Col.style])
  const image =
    str(row[Col.image]) || (style.startsWith('string:data:') ? displayableDataUrl(style.slice('string:'.length)) : '')
  const cid = compound ? Number(stringId.replace(/^CID[ms]/, '')) : 0
  const scores = [
    [Col.diseaseScore, 'Disease score'],
    [Col.tmScore, 'Text mining score'],
    [Col.tmForeground, 'Abstracts mentioning it'],
    [Col.interactorScore, 'Interactor score'],
  ].filter(([c]) => typeof row[c] === 'number')
  return (
    <Stack direction="row" spacing={1}>
      {image && (
        <Box component="img" src={image} alt="" sx={{ width: 64, height: 64, objectFit: 'contain', flexShrink: 0 }} />
      )}
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2">
          {name}
          {row[Col.queryTerm] && row[Col.queryTerm] !== name ? (
            <Typography component="span" variant="caption" color="text.secondary">
              {' '}
              (query: {str(row[Col.queryTerm])})
            </Typography>
          ) : null}
        </Typography>
        <Typography variant="caption" color="text.secondary" component="div">
          {compound ? 'compound' : str(row[Col.species])}
          {row[Col.fullName] ? ` · ${str(row[Col.fullName])}` : ''}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ my: 0.5, flexWrap: 'wrap' }}>
          {cid > 0 && (
            <Link variant="caption" target="_blank" rel="noopener" href={`https://pubchem.ncbi.nlm.nih.gov/compound/${cid}`}>
              PubChem
            </Link>
          )}
          {stringId && !compound && (
            <Link variant="caption" target="_blank" rel="noopener" href={`https://string-db.org/network/${encodeURIComponent(stringId)}`}>
              STRING
            </Link>
          )}
          {uniprot && (
            <Link variant="caption" target="_blank" rel="noopener" href={`https://www.uniprot.org/uniprotkb/${encodeURIComponent(uniprot)}`}>
              UniProt
            </Link>
          )}
          {str(row[Col.species]) === 'Homo sapiens' && (
            <Link variant="caption" target="_blank" rel="noopener" href={`https://www.genecards.org/cgi-bin/carddisp.pl?gene=${encodeURIComponent(name)}`}>
              GeneCards
            </Link>
          )}
        </Stack>
        {scores.length > 0 && (
          <Typography variant="caption" component="div" sx={{ mb: 0.5 }}>
            {scores.map(([c, label]) => `${label}: ${Number(row[c]).toLocaleString(undefined, { maximumFractionDigits: 3 })}`).join(' · ')}
          </Typography>
        )}
        {row[Col.description] && (
          <Typography variant="body2" sx={{ fontSize: 12 }}>
            {str(row[Col.description])}
          </Typography>
        )}
        {row[Col.smiles] && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mt: 0.5 }}>
            {str(row[Col.smiles])}
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

function EdgeDetails({ apis, networkId, ids }: { apis: AppContextApis; networkId: IdType; ids: IdType[]; tick: number }) {
  if (!ids.length) return <Empty text="Select edges to see their evidence." />
  const list = rows(apis, networkId, 'edge', ids)
  const display = (nodeId: IdType) => {
    const r = apis.table.getValue(networkId, 'node', nodeId, Col.display)
    return r.success ? str(r.data.value) : nodeId
  }
  const titles = ids.slice(0, MAX_SHOWN).map((id) => {
    const e = apis.element.getEdge(networkId, id)
    return e.success ? `${display(e.data.sourceId)} — ${display(e.data.targetId)}` : ''
  })
  return (
    <Stack spacing={1.5} divider={<Divider />}>
      {list.map((r, i) => (
        <EdgeCard key={str(r[Col.name]) || i} row={r} title={titles[i]} />
      ))}
      {ids.length > MAX_SHOWN && <Empty text={`…and ${ids.length - MAX_SHOWN} more`} />}
    </Stack>
  )
}

function EdgeCard({ row, title }: { row: Row; title?: string }) {
  const score = Number(row[Col.score] ?? 0)
  const sign = str(row[Col.regulationSign])
  return (
    <Box>
      <Typography variant="subtitle2" sx={{ wordBreak: 'break-word' }}>
        {title || str(row[Col.name])}
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Combined score {score.toFixed(3)}
        {sign ? ` · regulation ${sign}` : ''}
      </Typography>
      <Stack spacing={0.25} sx={{ mt: 0.5 }}>
        {EVIDENCE.map((c) => {
          const v = Number(row[c.column] ?? 0)
          return (
            <Stack key={c.key} direction="row" spacing={1} alignItems="center">
              <Typography variant="caption" sx={{ width: 90, flexShrink: 0 }}>
                {c.label}
              </Typography>
              <Box sx={{ flex: 1, height: 8, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Box sx={{ width: `${v * 100}%`, height: '100%', bgcolor: c.color, borderRadius: 1 }} />
              </Box>
              <Typography variant="caption" sx={{ width: 36, textAlign: 'right' }}>
                {v ? v.toFixed(3) : ''}
              </Typography>
            </Stack>
          )
        })}
      </Stack>
    </Box>
  )
}
