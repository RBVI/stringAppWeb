/** Dialogs for the disease query (DiseaseQueryPanel) and the cross-species query (CrossSpeciesPanel). */
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  DialogActions,
  DialogContent,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Slider,
  Stack,
  TextField,
  Typography,
  createFilterOptions,
} from '@mui/material'
import type { AppContextApis, IdType } from 'cyweb/ApiTypes'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { Entity } from '../api/jensenlab'
import { loadSpecies, type Species } from '../model/species'
import { loadPairs, speciesQuery } from '../queries'
import { getSettings } from '../settings'

/**
 * Ask which disease to use. Resolves null when the dialog is closed without
 * a choice (Cancel, the host's X or Escape all unmount the body).
 */
export function pickDisease(apis: AppContextApis, query: string, matches: Entity[]): Promise<Entity | null> {
  return new Promise((resolve) => {
    apis.dialog.open({
      id: 'stringapp-disease',
      title: `Diseases matching "${query}"`,
      maxWidth: 'sm',
      fullWidth: true,
      render: ({ close }) => (
        <DiseasePicker
          matches={matches}
          onDone={(m) => {
            resolve(m)
            close()
          }}
        />
      ),
    })
  })
}

function DiseasePicker({ matches, onDone }: { matches: Entity[]; onDone: (m: Entity | null) => void }) {
  // Closing by the X or Escape unmounts us without a choice. The ref keeps the
  // latest callback; the check waits a tick because React's StrictMode
  // unmounts and remounts once in development.
  const done = useRef(onDone)
  done.current = onDone
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      setTimeout(() => {
        if (!mounted.current) done.current(null)
      }, 0)
    }
  }, [])
  return (
    <>
      <DialogContent dividers sx={{ p: 0, maxHeight: 420 }}>
        <List dense>
          {matches.map((m) => (
            <ListItemButton key={m.id} onClick={() => onDone(m)}>
              <ListItemText
                primary={
                  <>
                    {m.primary}
                    {m.matched.toLowerCase() !== m.primary.toLowerCase() && (
                      <Typography component="span" variant="caption" color="text.secondary">
                        {' '}
                        (matched "{m.matched}")
                      </Typography>
                    )}
                    <Typography component="span" variant="caption" color="text.secondary">
                      {' '}
                      {m.id}
                    </Typography>
                  </>
                }
                secondary={m.description}
                secondaryTypographyProps={{ sx: { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }}
              />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onDone(null)}>Cancel</Button>
      </DialogActions>
    </>
  )
}

const speciesFilter = createFilterOptions<Species>({
  limit: 100,
  stringify: (s) => `${s.name} ${s.officialName} ${s.alias ?? ''} ${s.taxId}`,
})

export function openCrossSpecies(apis: AppContextApis, onCreated: (networkId: IdType) => void): void {
  apis.dialog.open({
    id: 'stringapp-cross-species',
    title: 'STRING: species network',
    maxWidth: 'sm',
    fullWidth: true,
    render: ({ close }) => (
      <CrossSpecies
        apis={apis}
        onCreated={(id) => {
          close()
          onCreated(id)
        }}
        onCancel={close}
      />
    ),
  })
}

function CrossSpecies(props: { apis: AppContextApis; onCreated: (id: IdType) => void; onCancel: () => void }) {
  const [all, setAll] = useState<Species[]>([])
  const [pairs, setPairs] = useState<Map<number, number[]>>(new Map())
  const [species1, setSpecies1] = useState<Species>(getSettings().species)
  const [species2, setSpecies2] = useState<Species | null>(null)
  const [confidence, setConfidence] = useState(Math.max(getSettings().confidence, 70))
  const [networkType, setNetworkType] = useState<'functional' | 'physical'>('physical')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    Promise.all([loadSpecies(), loadPairs()]).then(([s, p]) => {
      if (!live) return
      setAll(s)
      setPairs(p)
    })
    return () => {
      live = false
    }
  }, [])

  const partners = useMemo(() => {
    const ids = new Set(pairs.get(species1.taxId) ?? [])
    return all.filter((s) => ids.has(s.taxId))
  }, [all, pairs, species1])

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      props.onCreated(await speciesQuery(props.apis, { species1, species2, confidence, networkType }))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            Every interaction STRING has within a species, or between a host and a pathogen. Whole-species networks
            are large: start with a high cutoff.
          </Typography>
          <Autocomplete
            size="small"
            options={all.length ? all : [species1]}
            value={species1}
            filterOptions={speciesFilter}
            getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.taxId === b.taxId}
            groupBy={(o) => (o.type === 'core' ? 'Core species' : o.type === 'virus' ? 'Viruses' : 'Other species')}
            disabled={busy}
            onChange={(_, v) => {
              if (!v) return
              setSpecies1(v)
              setSpecies2(null)
            }}
            renderInput={(params) => <TextField {...params} label="Species" />}
          />
          <Autocomplete
            size="small"
            options={partners}
            value={species2}
            filterOptions={speciesFilter}
            getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.taxId === b.taxId}
            disabled={busy || !partners.length}
            onChange={(_, v) => setSpecies2(v)}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Second species (optional)"
                helperText={
                  partners.length
                    ? `${partners.length} species have interactions with ${species1.name}`
                    : `STRING has no other species paired with ${species1.name}`
                }
              />
            )}
          />
          <Box>
            <Typography variant="body2" fontWeight="bold">
              Confidence (score) cutoff: {(confidence / 100).toFixed(2)}
            </Typography>
            <Slider
              size="small"
              min={0}
              max={100}
              step={5}
              value={confidence}
              disabled={busy}
              onChange={(_, v) => setConfidence(v as number)}
              marks={[
                { value: 15, label: 'low' },
                { value: 40, label: 'medium' },
                { value: 70, label: 'high' },
                { value: 90, label: 'highest' },
              ]}
            />
          </Box>
          <TextField
            select
            size="small"
            label="Network type"
            value={networkType}
            disabled={busy}
            onChange={(e) => setNetworkType(e.target.value as 'functional' | 'physical')}
          >
            <MenuItem value="functional">full STRING network</MenuItem>
            <MenuItem value="physical">physical subnetwork</MenuItem>
          </TextField>
          {busy && <LinearProgress />}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="contained" onClick={run} disabled={busy}>
          Import
        </Button>
      </DialogActions>
    </>
  )
}
