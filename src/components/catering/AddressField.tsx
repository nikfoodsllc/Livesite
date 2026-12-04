'use client';

import { useEffect, useRef, useState } from 'react';
import { Autocomplete, Box, CircularProgress, TextField, Typography } from '@mui/material';
import { IconMapPin } from '@tabler/icons-react';
import type { PlacePrediction } from '@/types/places';
import { LIMITS } from '@/lib/catering';

const INK = '#1F1712';
const MUTED = '#6B5D4D';

/**
 * Address answer on the catering page: Google suggestions while typing (the same /api/places lookup the website's address form uses).
 * Picking one fills the full address; what the customer typed also counts (a zip code, or a place the lookup does not know).
 */
export default function AddressField({ id, value, onChange, error }: { id: string; value: string; onChange: (v: string) => void; error?: boolean }) {
  const [options, setOptions] = useState<PlacePrediction[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const search = (text: string) => {
    if (timer.current) clearTimeout(timer.current);
    if (text.trim().length < 3) {
      setOptions([]);
      setLoading(false);
      return;
    }
    timer.current = setTimeout(async () => {
      const mine = ++seq.current; // only the newest search may fill the list
      setLoading(true);
      try {
        const res = await fetch(`/api/places?input=${encodeURIComponent(text)}`);
        const data = await res.json();
        if (mine === seq.current) setOptions(res.ok ? (data?.data?.data?.predictions ?? []) : []);
      } catch {
        if (mine === seq.current) setOptions([]);
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 300);
  };

  const pick = async (option: PlacePrediction) => {
    onChange(option.description);
    setOptions([]);
    try {
      const res = await fetch(`/api/places/details?place_id=${encodeURIComponent(option.place_id)}`);
      const data = await res.json();
      const full = res.ok ? (data?.data?.full_address as string | undefined) : undefined;
      if (full) onChange(full);
    } catch {
      /* the suggestion text stays */
    }
  };

  return (
    <Autocomplete<PlacePrediction, false, false, true>
      id={id}
      freeSolo
      options={options}
      filterOptions={(o) => o}
      getOptionLabel={(o) => (typeof o === 'string' ? o : o.description)}
      inputValue={value}
      onInputChange={(_, text, reason) => {
        if (reason === 'reset') return;
        onChange(text.slice(0, LIMITS.text));
        search(text);
      }}
      onChange={(_, v) => {
        if (v && typeof v !== 'string') void pick(v);
      }}
      loading={loading}
      noOptionsText="No addresses found"
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder="Start typing an address"
          error={error}
          InputProps={{
            ...params.InputProps,
            startAdornment: <IconMapPin size={20} color={MUTED} style={{ marginLeft: 6, flexShrink: 0 }} />,
            endAdornment: loading ? <CircularProgress size={18} sx={{ color: MUTED }} /> : null,
          }}
          inputProps={{ ...params.inputProps, autoComplete: 'off', maxLength: LIMITS.text }}
          sx={{ '& .MuiOutlinedInput-root': { borderRadius: '14px', backgroundColor: '#fff', fontSize: 16 } }}
        />
      )}
      renderOption={(props, option) => {
        const { key, ...rest } = props as typeof props & { key: string };
        return (
          <Box component="li" key={key} {...rest} sx={{ py: 1.25, display: 'flex', gap: 1, alignItems: 'flex-start' }}>
            <IconMapPin size={18} color={MUTED} style={{ marginTop: 2, flexShrink: 0 }} />
            <Box>
              <Typography sx={{ fontSize: 14.5, fontWeight: 600, color: INK }}>{option.structured_formatting?.main_text ?? option.description}</Typography>
              {option.structured_formatting?.secondary_text && <Typography sx={{ fontSize: 12.5, color: MUTED }}>{option.structured_formatting.secondary_text}</Typography>}
            </Box>
          </Box>
        );
      }}
    />
  );
}
