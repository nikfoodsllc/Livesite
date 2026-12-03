'use client';

import { forwardRef, useState, type ReactElement, type Ref } from 'react';
import { Badge, Box, ButtonBase, Collapse, Dialog, IconButton, Slide, Switch, Typography } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import { IconAdjustmentsHorizontal, IconAlertTriangle, IconChevronDown, IconLeaf, IconRecycle } from '@tabler/icons-react';
import { useHeader } from '@/contexts/HeaderContext';
import { AllergenChecklist, skipAllergensEnabled } from './SkipAllergensControl';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const SheetSlide = forwardRef(function SheetSlide(props: TransitionProps & { children: ReactElement }, ref: Ref<unknown>) {
  return <Slide direction="up" ref={ref} easing={{ enter: EASE, exit: EASE }} {...props} />;
});

/**
 * Phone header: one "Preferences" button instead of three (Vegetarian, Eco containers, Skip allergens), to free room in the header.
 * The button shows how many are on; it opens a bottom sheet with the two switches and the allergen list (which expands).
 * The computer header keeps its separate controls.
 */
export default function PreferencesControl() {
  const { vegOnly, setVegOnly, ecoPreselect, setEcoPreselect, skipAllergens } = useHeader();
  const allergensOn = skipAllergensEnabled();
  const [open, setOpen] = useState(false);
  const [allergensOpen, setAllergensOpen] = useState(false);
  const active = (vegOnly ? 1 : 0) + (ecoPreselect ? 1 : 0) + (allergensOn && skipAllergens.length > 0 ? 1 : 0);

  const row = (icon: ReactElement, label: string, on: boolean, toggle: () => void, color: string) => (
    <Box component="label" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.25, px: 1.5, borderRadius: '14px', backgroundColor: on ? 'rgba(184,137,59,0.08)' : '#fff', border: `1px solid ${on ? 'rgba(184,137,59,0.35)' : 'rgba(31,23,18,0.08)'}`, cursor: 'pointer' }}>
      <Box sx={{ display: 'flex', color: on ? color : MUTED }}>{icon}</Box>
      <Typography sx={{ flex: 1, fontWeight: 600, fontSize: 15, color: INK }}>{label}</Typography>
      <Switch checked={on} onChange={toggle} inputProps={{ 'aria-label': label }} sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: color } }} />
    </Box>
  );

  return (
    <>
      <IconButton
        onClick={() => setOpen(true)}
        aria-label={active ? `Preferences, ${active} on` : 'Preferences'}
        sx={{ width: 44, height: 44, borderRadius: '8px', color: active ? '#8A6420' : 'text.secondary', backgroundColor: active ? 'rgba(184,137,59,0.12)' : 'rgba(0,0,0,0.04)', border: active ? '1px solid #8A6420' : '1px solid transparent' }}
      >
        <Badge badgeContent={active} color="primary" invisible={!active} sx={{ '& .MuiBadge-badge': { fontSize: '0.65rem', fontWeight: 600, minWidth: 16, height: 16, px: 0.5 } }}>
          <IconAdjustmentsHorizontal size={20} />
        </Badge>
      </IconButton>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        TransitionComponent={SheetSlide}
        PaperProps={{ sx: { m: 0, position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%', maxWidth: '100%', maxHeight: '85dvh', borderRadius: '24px 24px 0 0', backgroundColor: '#FBF7F0', px: 2.5, pt: 1.25, pb: 'max(20px, env(safe-area-inset-bottom))' } }}
        aria-labelledby="prefs-title"
      >
        <Box sx={{ width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(31,23,18,0.18)', mx: 'auto', mb: 2 }} />
        <Typography id="prefs-title" component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: 22, color: INK, mb: 1.5 }}>
          Preferences
        </Typography>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, overflowY: 'auto' }}>
          {row(<IconLeaf size={22} />, 'I am Vegetarian', vegOnly, () => setVegOnly(!vegOnly), '#2E7D32')}
          {row(<IconRecycle size={22} />, 'Eco containers', ecoPreselect, () => setEcoPreselect(!ecoPreselect), '#8A6420')}
          {allergensOn && (
            <Box sx={{ borderRadius: '14px', backgroundColor: '#fff', border: `1px solid ${skipAllergens.length ? 'rgba(180,83,9,0.35)' : 'rgba(31,23,18,0.08)'}` }}>
              <ButtonBase onClick={() => setAllergensOpen((v) => !v)} aria-expanded={allergensOpen} sx={{ width: '100%', justifyContent: 'flex-start', gap: 1.5, py: 1.5, px: 1.5, borderRadius: '14px' }}>
                <IconAlertTriangle size={22} color={skipAllergens.length ? '#B45309' : MUTED} />
                <Typography sx={{ flex: 1, textAlign: 'left', fontWeight: 600, fontSize: 15, color: INK }}>
                  Skip allergens{skipAllergens.length ? ` (${skipAllergens.length})` : ''}
                </Typography>
                <IconChevronDown size={18} color={MUTED} style={{ transform: allergensOpen ? 'rotate(180deg)' : 'none', transition: `transform 250ms ${EASE}` }} />
              </ButtonBase>
              <Collapse in={allergensOpen}>
                <AllergenChecklist />
              </Collapse>
            </Box>
          )}
        </Box>
      </Dialog>
    </>
  );
}
