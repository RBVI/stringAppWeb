/**
 * The STRING Enrichment panel: desktop's EnrichmentCytoPanel in a right-panel
 * tab (Cytoscape Web apps have no bottom-panel slot yet).
 */
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  FormControl,
  FormControlLabel,
  InputLabel,
  LinearProgress,
  ListItemText,
  MenuItem,
  Select,
  Slider,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tabs,
  Tooltip,
  Typography,
  Link,
} from '@mui/material'
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'
import { useCyWebEvent } from 'cyweb/EventBus'
import { useCallback, useMemo, useState } from 'react'

import {
  type EnrichmentResult,
  type EnrichmentSettings,
  downloadTsv,
  drawCharts,
  getEnrichment,
  getEnrichmentStore,
  proteins,
  resetCharts,
  retrieveClusterEnrichment,
  retrieveEnrichment,
  selectTermNodes,
  setCurrentGroup,
  updateSettings,
} from '../enrichment/enrichment'
import {
  CHART_TYPES,
  type ChartType,
  type EnrichmentTerm,
  PAIRED,
  chartedTerms,
  filterTerms,
  presentCategories,
  publicationsTsv,
  splitPublication,
  toTsv,
} from '../enrichment/terms'
import { getNetworkMeta } from '../networkMeta'
import { useApis } from './useApis'

function useTick() {
  const [tick, setTick] = useState(0)
  const bump = useCallback(() => setTick((t) => t + 1), [])
  useCyWebEvent('network:switched', bump)
  useCyWebEvent('network:loaded', bump)
  useCyWebEvent('selection:changed', bump)
  useCyWebEvent('network:changed', bump)
  useCyWebEvent('data:changed', bump)
  return { tick, bump }
}

const fmt = (x: number) => (x < 0.001 ? x.toExponential(2) : x.toFixed(4))

export default function EnrichmentPanel() {
  const apis = useApis()
  const { tick, bump } = useTick()
  const cur = apis.workspace.getCurrentNetworkId()
  const networkId = cur.success ? cur.data.networkId : null
  const meta = networkId ? getNetworkMeta(apis, networkId) : null

  if (!networkId) return <Note text="No network." />
  if (!meta) return <Note text="The current network is not a STRING network." />
  const result = getEnrichment(apis, networkId)
  return <Views apis={apis} networkId={networkId} result={result} bump={bump} tick={tick} />
}

/** Desktop's STRING Enrichment and STRING Publications panels, as two views of one retrieval. */
function Views(props: {
  apis: AppContextApis
  networkId: IdType
  result: EnrichmentResult | null
  bump: () => void
  tick: number
}) {
  const { apis, networkId, result, bump, tick } = props
  const [view, setView] = useState(0)
  return (
    <Stack sx={{ height: '100%', minHeight: 0 }}>
      <RetrieveSection key={networkId} apis={apis} networkId={networkId} result={result} onDone={bump} tick={tick} />
      {result && (
        <>
          <Divider />
          <Tabs value={view} onChange={(_, v) => setView(v)} variant="fullWidth" sx={{ minHeight: 36 }}>
            <Tab sx={{ minHeight: 36 }} label={`Functional enrichment (${result.terms.length})`} />
            <Tab sx={{ minHeight: 36 }} label={`Publications (${result.publications.length})`} />
          </Tabs>
          {view === 0 ? (
            <ResultSection apis={apis} networkId={networkId} result={result} onChange={bump} tick={tick} />
          ) : (
            <PublicationsSection apis={apis} networkId={networkId} result={result} />
          )}
        </>
      )}
    </Stack>
  )
}

function PublicationsSection(props: { apis: AppContextApis; networkId: IdType; result: EnrichmentResult }) {
  const { apis, networkId, result } = props
  const store = getEnrichmentStore(apis, networkId)
  const pubs = result.publications
  if (!pubs.length)
    return <Note text="STRING found no enriched publications. They need enough proteins mentioned together in the literature." />
  return (
    <Stack sx={{ flex: 1, minHeight: 0 }}>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ p: 1.5 }}>
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
          {pubs.length} publications in which these proteins are mentioned more often than expected. Click a row to select
          its proteins.
        </Typography>
        <Button
          size="small"
          onClick={() => downloadTsv(`STRING Publications ${store?.current ?? 'All'}.tsv`, publicationsTsv(pubs))}
        >
          Export
        </Button>
      </Stack>
      <TableContainer sx={{ flex: 1, minHeight: 0 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell>PMID</TableCell>
              <TableCell>Year</TableCell>
              <TableCell>Title</TableCell>
              <TableCell align="right">FDR</TableCell>
              <TableCell align="right">Genes</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {pubs.map((t) => {
              const { year, title } = splitPublication(t.description)
              const pmid = t.name.replace(/^PMID:/, '')
              return (
                <TableRow key={t.name} hover sx={{ cursor: 'pointer' }} onClick={() => selectTermNodes(apis, networkId, [t])}>
                  <TableCell sx={{ fontSize: 12 }} onClick={(e) => e.stopPropagation()}>
                    <Link href={`https://pubmed.ncbi.nlm.nih.gov/${pmid}/`} target="_blank" rel="noopener">
                      {pmid}
                    </Link>
                  </TableCell>
                  <TableCell sx={{ fontSize: 12 }}>{year}</TableCell>
                  <TableCell sx={{ fontSize: 12 }}>
                    <Tooltip title={t.genes.join(', ')}>
                      <span>{title}</span>
                    </Tooltip>
                  </TableCell>
                  <TableCell align="right" sx={{ fontSize: 12 }}>
                    {fmt(t.fdr)}
                  </TableCell>
                  <TableCell align="right" sx={{ fontSize: 12 }}>
                    {t.stringIds.length}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  )
}

function Note({ text }: { text: string }) {
  return (
    <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
      {text}
    </Typography>
  )
}

function RetrieveSection(props: {
  apis: AppContextApis
  networkId: IdType
  result: EnrichmentResult | null
  onDone: () => void
  tick: number
}) {
  const { apis, networkId, result, onDone } = props
  const sel = apis.selection.getSelection(networkId)
  const selected = sel.success ? sel.data.selectedNodes.length : 0
  const [mode, setMode] = useState<'network' | 'groups'>('network')
  const [selectedOnly, setSelectedOnly] = useState(false)
  const [background, setBackground] = useState<string>('genome')
  const [column, setColumn] = useState('')
  const [maxGroups, setMaxGroups] = useState(20)
  const [minSize, setMinSize] = useState(5)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const others = useMemo(() => {
    const r = apis.workspace.getNetworks()
    return r.success ? r.data.networks.filter((n) => n.networkId !== networkId) : []
  }, [apis, networkId])
  const groupColumns = useMemo(() => {
    const r = apis.table.getColumns(networkId, 'node')
    return r.success
      ? r.data.columns.filter((c) => ['string', 'integer', 'long'].includes(c.type)).map((c) => c.name)
      : []
  }, [apis, networkId, props.tick])

  const retrieve = async () => {
    setBusy(true)
    setError(null)
    const backgroundNetworkId = background === 'genome' ? undefined : background
    try {
      if (mode === 'network') {
        await retrieveEnrichment(apis, networkId, { selectedOnly: selectedOnly && selected >= 2, backgroundNetworkId })
      } else {
        if (!column) throw new Error('Choose the column that holds the groups')
        setProgress(0)
        await retrieveClusterEnrichment(
          apis,
          networkId,
          { column, maxGroups, minGroupSize: minSize, backgroundNetworkId },
          (done, total) => setProgress((100 * done) / total),
        )
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
      setProgress(null)
      onDone()
    }
  }

  return (
    <Stack spacing={1} sx={{ p: 1.5 }}>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <TextField
          select
          size="small"
          label="Retrieve for"
          value={mode}
          disabled={busy}
          onChange={(e) => setMode(e.target.value as 'network' | 'groups')}
          sx={{ minWidth: 150 }}
        >
          <MenuItem value="network">the network</MenuItem>
          <MenuItem value="groups">groups in a column</MenuItem>
        </TextField>
        {mode === 'network' ? (
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={selectedOnly && selected >= 2}
                disabled={busy || selected < 2}
                onChange={(e) => setSelectedOnly(e.target.checked)}
              />
            }
            label={<Typography variant="body2">selected nodes only ({selected})</Typography>}
          />
        ) : (
          <>
            <TextField
              select
              size="small"
              label="Column for groups"
              value={column}
              disabled={busy}
              onChange={(e) => setColumn(e.target.value)}
              sx={{ minWidth: 160 }}
            >
              {groupColumns.map((c) => (
                <MenuItem key={c} value={c}>
                  {c}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="number"
              label="Max groups"
              sx={{ width: 100 }}
              value={maxGroups}
              disabled={busy}
              onChange={(e) => setMaxGroups(Math.max(1, Number(e.target.value) || 1))}
            />
            <TextField
              size="small"
              type="number"
              label="Min size"
              sx={{ width: 90 }}
              value={minSize}
              disabled={busy}
              onChange={(e) => setMinSize(Math.max(1, Number(e.target.value) || 1))}
            />
          </>
        )}
        <TextField
          select
          size="small"
          label="Background"
          value={background}
          disabled={busy}
          onChange={(e) => setBackground(e.target.value)}
          sx={{ minWidth: 140 }}
        >
          <MenuItem value="genome">genome</MenuItem>
          {others.map((n) => (
            <MenuItem key={n.networkId} value={n.networkId}>
              {n.name}
            </MenuItem>
          ))}
        </TextField>
        <Button size="small" variant="contained" disabled={busy} onClick={retrieve}>
          Retrieve
        </Button>
      </Stack>
      {busy && <LinearProgress variant={progress === null ? 'indeterminate' : 'determinate'} value={progress ?? 0} />}
      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ py: 0 }}>
          {error}
        </Alert>
      )}
      {result && <Summary result={result} />}
    </Stack>
  )
}

function Summary({ result }: { result: EnrichmentResult }) {
  const p = result.ppi
  return (
    <Typography variant="caption" color="text.secondary" component="div">
      {result.terms.length} terms for {result.analyzed.length} proteins against {result.background}.
      {p && (
        <>
          {' '}
          Edges {p.enrichmentEdges} (expected {p.enrichmentExpectedEdges}), average degree{' '}
          {p.enrichmentAvgDegree.toFixed(2)}, clustering {p.enrichmentClusteringCoeff.toFixed(3)}, PPI enrichment
          p-value <b>{fmt(p.ppiEnrichment)}</b>
        </>
      )}
    </Typography>
  )
}

function ResultSection(props: {
  apis: AppContextApis
  networkId: IdType
  result: EnrichmentResult
  onChange: () => void
  tick: number
}) {
  const { apis, networkId, result, onChange } = props
  const s = result.settings
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const set = (patch: Partial<EnrichmentSettings>) => {
    updateSettings(apis, networkId, patch)
    onChange()
  }

  const categories = useMemo(() => presentCategories(result.terms), [result.terms])
  const selectedStringIds = useMemo(() => {
    if (!s.filterBySelection) return []
    const sel = apis.selection.getSelection(networkId)
    const ids = new Set(sel.success ? sel.data.selectedNodes : [])
    return proteins(apis, networkId)
      .filter((p) => ids.has(p.nodeId))
      .map((p) => p.stringId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apis, networkId, s.filterBySelection, props.tick])
  const shown = useMemo(
    () =>
      filterTerms(result.terms, {
        categories: s.categories,
        removeRedundant: s.removeRedundant,
        overlapCutoff: s.overlapCutoff,
        withAll: selectedStringIds,
      }),
    [result.terms, s.categories, s.removeRedundant, s.overlapCutoff, selectedStringIds],
  )

  const togglePick = (t: EnrichmentTerm) => {
    const picked = { ...s.picked }
    if (picked[t.name]) delete picked[t.name]
    else {
      const used = new Set(Object.values(picked))
      picked[t.name] = PAIRED.find((c) => !used.has(c)) ?? PAIRED[Object.keys(picked).length % PAIRED.length]
    }
    set({ picked })
  }

  const draw = () => {
    try {
      const charted = chartedTerms(shown, s.picked, s.topTerms)
      drawCharts(apis, networkId, charted, s.chartType)
      setMessage({ ok: true, text: `Charted ${charted.length} terms. The enhancedGraphics app draws them.` })
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message })
    }
    onChange()
  }

  const store = getEnrichmentStore(apis, networkId)
  const groups = store ? Object.keys(store.groups) : []

  return (
    <Stack sx={{ flex: 1, minHeight: 0 }}>
      <Stack spacing={1} sx={{ p: 1.5 }}>
        {groups.length > 1 && (
          <TextField
            select
            size="small"
            label="Enrichment table"
            value={store!.current}
            onChange={(e) => {
              setCurrentGroup(apis, networkId, e.target.value)
              onChange()
            }}
          >
            {groups.map((g) => (
              <MenuItem key={g} value={g}>
                {g} ({store!.groups[g].analyzed.length} proteins)
              </MenuItem>
            ))}
          </TextField>
        )}
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <FormControl size="small" sx={{ minWidth: 200, maxWidth: 260 }}>
            <InputLabel shrink>Categories</InputLabel>
            <Select
              multiple
              notched
              label="Categories"
              value={s.categories}
              onChange={(e) => set({ categories: e.target.value as string[] })}
              renderValue={(v) => (v.length ? v.join(', ') : 'All')}
              displayEmpty
            >
              {categories.map((c) => (
                <MenuItem key={c} value={c} dense>
                  <Checkbox size="small" checked={s.categories.includes(c)} />
                  <ListItemText primary={c} />
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControlLabel
            control={
              <Checkbox size="small" checked={s.removeRedundant} onChange={(e) => set({ removeRedundant: e.target.checked })} />
            }
            label={<Typography variant="body2">remove redundant</Typography>}
          />
          {s.removeRedundant && (
            <Tooltip title="Maximum Jaccard similarity with a more significant term">
              <Slider
                size="small"
                sx={{ width: 100 }}
                min={0}
                max={1}
                step={0.05}
                value={s.overlapCutoff}
                valueLabelDisplay="auto"
                onChange={(_, v) => set({ overlapCutoff: v as number })}
              />
            </Tooltip>
          )}
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={s.filterBySelection}
                onChange={(e) => set({ filterBySelection: e.target.checked })}
              />
            }
            label={<Typography variant="body2">only terms with all selected nodes</Typography>}
          />
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <TextField
            select
            size="small"
            label="Chart"
            value={s.chartType}
            onChange={(e) => set({ chartType: e.target.value as ChartType })}
            sx={{ minWidth: 150 }}
          >
            {CHART_TYPES.map((c) => (
              <MenuItem key={c.value} value={c.value}>
                {c.label}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            size="small"
            type="number"
            label="Top terms"
            sx={{ width: 90 }}
            inputProps={{ min: 1, max: 8 }}
            value={s.topTerms}
            onChange={(e) => set({ topTerms: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })}
          />
          <Button size="small" variant="outlined" onClick={draw} disabled={!shown.length}>
            Draw charts
          </Button>
          <Button
            size="small"
            disabled={!groups.some((g) => store!.groups[g].charted)}
            onClick={() => {
              resetCharts(apis, networkId)
              setMessage(null)
              onChange()
            }}
          >
            Reset charts
          </Button>
          <Button
            size="small"
            disabled={!shown.length}
            onClick={() => downloadTsv(`STRING Enrichment ${store?.current ?? 'All'}.tsv`, toTsv(shown))}
          >
            Export
          </Button>
        </Stack>
        <Typography variant="caption" color="text.secondary">
          {shown.length} of {result.terms.length} terms shown. Click a row to select its proteins; click the color box
          to chart a term (otherwise the top {s.topTerms} are charted).
        </Typography>
        {message && (
          <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ py: 0 }}>
            {message.text}
          </Alert>
        )}
      </Stack>

      <TableContainer sx={{ flex: 1, minHeight: 0 }}>
        <Table size="small" stickyHeader>
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox" />
              <TableCell>Category</TableCell>
              <TableCell>Term</TableCell>
              <TableCell>Description</TableCell>
              <TableCell align="right">FDR</TableCell>
              <TableCell align="right">Genes</TableCell>
              <TableCell align="right">Background</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {shown.map((t) => (
              <TableRow key={`${t.category}:${t.name}`} hover sx={{ cursor: 'pointer' }} onClick={() => selectTermNodes(apis, networkId, [t])}>
                <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                  <Tooltip title={s.picked[t.name] ? 'Remove from charts' : 'Add to charts'}>
                    <Box
                      onClick={() => togglePick(t)}
                      sx={{
                        width: 16,
                        height: 16,
                        mx: 'auto',
                        border: 1,
                        borderColor: 'divider',
                        bgcolor: s.picked[t.name] ?? 'transparent',
                      }}
                    />
                  </Tooltip>
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap', fontSize: 12 }}>{t.category}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap', fontSize: 12 }}>{t.name}</TableCell>
                <TableCell sx={{ fontSize: 12 }}>
                  <Tooltip title={t.genes.join(', ')}>
                    <span>{t.description}</span>
                  </Tooltip>
                </TableCell>
                <TableCell align="right" sx={{ fontSize: 12 }}>
                  {fmt(t.fdr)}
                </TableCell>
                <TableCell align="right" sx={{ fontSize: 12 }}>
                  {t.stringIds.length}
                </TableCell>
                <TableCell align="right" sx={{ fontSize: 12 }}>
                  {t.genesBG}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  )
}
