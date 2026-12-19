/** The search bar's "More Options": desktop's SearchOptionsPanel. */
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Slider,
  Stack,
  TextField,
  Typography,
  createFilterOptions,
} from '@mui/material'
import type { NetworkSearchOptionsHostProps } from 'cyweb/ApiTypes'
import { useEffect, useState } from 'react'

import { NETWORK_TYPES, type NetworkType } from '../api/string'
import { loadSpecies, type Species } from '../model/species'
import { DEFAULTS, setSettings, useSettings } from '../settings'

const filter = createFilterOptions<Species>({
  limit: 100,
  stringify: (s) => `${s.name} ${s.officialName} ${s.alias ?? ''} ${s.taxId}`,
})

/**
 * What the options apply to: a protein query, a compound query (no
 * regulatory network) or a disease / PubMed query (a maximum number of
 * proteins instead of additional interactors).
 */
export type QueryKind = 'protein' | 'compound' | 'textmining'

export function ProteinOptions(props: NetworkSearchOptionsHostProps) {
  return <SearchOptions {...props} kind="protein" />
}

export function CompoundOptions(props: NetworkSearchOptionsHostProps) {
  return <SearchOptions {...props} kind="compound" />
}

export function TextMiningOptions(props: NetworkSearchOptionsHostProps) {
  return <SearchOptions {...props} kind="textmining" />
}

export default function SearchOptions({ requestClose, kind = 'protein' }: NetworkSearchOptionsHostProps & { kind?: QueryKind }) {
  const s = useSettings()
  const types = kind === 'compound' ? NETWORK_TYPES.filter((t) => t.value !== 'regulatory') : NETWORK_TYPES
  const [species, setSpecies] = useState<Species[]>([s.species])
  useEffect(() => {
    let live = true
    loadSpecies().then((list) => live && setSpecies(list))
    return () => {
      live = false
    }
  }, [])

  return (
    <Stack spacing={2} sx={{ p: 2, width: 380 }}>
      <Autocomplete
        size="small"
        options={species}
        value={s.species}
        filterOptions={filter}
        getOptionLabel={(o) => o.name}
        isOptionEqualToValue={(a, b) => a.taxId === b.taxId}
        groupBy={(o) => (o.type === 'core' ? 'Core species' : o.type === 'virus' ? 'Viruses' : 'Other species')}
        onChange={(_, v) => v && setSettings({ species: v })}
        renderInput={(params) => <TextField {...params} label="Species" />}
      />

      <Box>
        <Typography variant="body2" fontWeight="bold">
          Confidence (score) cutoff: {(s.confidence / 100).toFixed(2)}
        </Typography>
        <Slider
          size="small"
          min={0}
          max={100}
          step={5}
          value={s.confidence}
          onChange={(_, v) => setSettings({ confidence: v as number })}
          marks={[
            { value: 15, label: 'low' },
            { value: 40, label: 'medium' },
            { value: 70, label: 'high' },
            { value: 90, label: 'highest' },
          ]}
        />
      </Box>

      {kind === 'textmining' ? (
        <TextField
          size="small"
          type="number"
          label="Maximum number of proteins"
          inputProps={{ min: 1, max: 2000 }}
          value={s.maxProteins}
          onChange={(e) => setSettings({ maxProteins: Math.max(1, Math.min(2000, Number(e.target.value) || 1)) })}
        />
      ) : (
        <TextField
          size="small"
          type="number"
          label="Maximum additional interactors"
          helperText={`A single ${kind === 'compound' ? 'term' : 'protein'} with 0 gets 10, as on the STRING site`}
          inputProps={{ min: 0, max: 500 }}
          value={s.additionalNodes}
          onChange={(e) => setSettings({ additionalNodes: Math.max(0, Math.min(500, Number(e.target.value) || 0)) })}
        />
      )}

      <TextField
        size="small"
        select
        label="Network type"
        value={kind === 'compound' && s.networkType === 'regulatory' ? 'functional' : s.networkType}
        onChange={(e) => setSettings({ networkType: e.target.value as NetworkType })}
      >
        {types.map((t) => (
          <MenuItem key={t.value} value={t.value}>
            {t.label}
          </MenuItem>
        ))}
      </TextField>

      <FormControlLabel
        control={
          <Checkbox size="small" checked={s.stringColors} onChange={(e) => setSettings({ stringColors: e.target.checked })} />
        }
        label="Color nodes with STRING colors"
      />

      <Stack direction="row" justifyContent="space-between">
        <Button size="small" onClick={() => setSettings({ ...DEFAULTS, species: s.species })}>
          Reset to defaults
        </Button>
        <Button size="small" variant="contained" onClick={requestClose}>
          Done
        </Button>
      </Stack>
    </Stack>
  )
}
