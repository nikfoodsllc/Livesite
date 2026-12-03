'use client';

import { forwardRef, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { Badge, Box, ButtonBase, Collapse, Dialog, IconButton, Slide, Typography } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import { IconAdjustmentsHorizontal, IconAlertTriangle, IconCheck, IconChevronDown, IconLeaf, IconRecycle } from '@tabler/icons-react';
import { useHeader } from '@/contexts/HeaderContext';
import { ALLERGENS } from '@/lib/allergens';
import AllergenIcon from '@/components/common/AllergenIcon';
import { skipAllergensEnabled } from './SkipAllergensControl';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
const GOLD = '#B8893B';
const CREAM = '#FBF7F0';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const SheetSlide = forwardRef(function SheetSlide(props: TransitionProps & { children: ReactElement }, ref: Ref<unknown>) {
  return <Slide direction="up" ref={ref} easing={{ enter: EASE, exit: EASE }} {...props} />;
});

/** a two-layer card: a thin tinted shell (gold when on) around a white core */
function Shell({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <Box
      sx={{
        p: '4px',
        borderRadius: '22px',
        background: on ? 'linear-gradient(135deg, rgba(226,188,106,0.85), rgba(184,137,59,0.3) 50%, rgba(226,188,106,0.7))' : 'rgba(60,40,15,0.05)',
        transition: `background 400ms ${EASE}`,
      }}
    >
      <Box sx={{ borderRadius: '18px', backgroundColor: '#fff', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 2px rgba(60,40,15,0.06)', overflow: 'hidden' }}>{children}</Box>
    </Box>
  );
}

/** a pill switch in the brand colours (espresso track when on) */
function Toggle({ on, onChange, label }: { on: boolean; onChange: () => void; label: string }) {
  return (
    <ButtonBase
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      sx={{ flexShrink: 0, width: 50, height: 30, borderRadius: 999, p: '3px', justifyContent: 'flex-start', backgroundColor: on ? INK : '#E7E1D8', transition: `background-color 300ms ${EASE}`, '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 } }}
    >
      <Box sx={{ width: 24, height: 24, borderRadius: '50%', backgroundColor: on ? '#F6D58E' : '#fff', boxShadow: '0 2px 5px rgba(31,23,18,0.25)', transform: on ? 'translateX(20px)' : 'none', transition: `transform 350ms ${EASE}, background-color 300ms ${EASE}` }} />
    </ButtonBase>
  );
}

function IconTile({ bg, color, children }: { bg: string; color: string; children: ReactNode }) {
  return <Box sx={{ width: 42, height: 42, borderRadius: '13px', backgroundColor: bg, color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{children}</Box>;
}

/**
 * Phone header: one "Preferences" button instead of three (Vegetarian, Eco containers, Skip allergens), to free room in the header.
 * The button shows how many are on; it opens a bottom sheet with the two switches and the allergens (chips, expandable).
 * The computer header keeps its separate controls.
 */
export default function PreferencesControl() {
  const { vegOnly, setVegOnly, ecoPreselect, setEcoPreselect, skipAllergens, setSkipAllergens } = useHeader();
  const allergensOn = skipAllergensEnabled();
  const [open, setOpen] = useState(false);
  const [allergensOpen, setAllergensOpen] = useState(false);
  const skipping = allergensOn && skipAllergens.length > 0;
  const active = (vegOnly ? 1 : 0) + (ecoPreselect ? 1 : 0) + (skipping ? 1 : 0);
  const toggleAllergen = (key: string) => setSkipAllergens(skipAllergens.includes(key) ? skipAllergens.filter((k) => k !== key) : [...skipAllergens, key]);

  const row = (tile: ReactNode, label: string, hint: string, on: boolean, toggle: () => void) => (
    <Shell on={on}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.75, py: 1.5 }}>
        {tile}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, fontSize: 15.5, color: INK, lineHeight: 1.25 }}>{label}</Typography>
          <Typography sx={{ fontSize: 12.5, color: MUTED, lineHeight: 1.3, mt: 0.25 }}>{hint}</Typography>
        </Box>
        <Toggle on={on} onChange={toggle} label={label} />
      </Box>
    </Shell>
  );

  return (
    <>
      <IconButton
        onClick={() => setOpen(true)}
        aria-label={active ? `Preferences, ${active} on` : 'Preferences'}
        sx={{ width: 44, height: 44, borderRadius: '12px', color: active ? '#8A6420' : 'text.secondary', backgroundColor: active ? 'rgba(184,137,59,0.12)' : 'rgba(0,0,0,0.04)', border: active ? '1px solid rgba(138,100,32,0.6)' : '1px solid transparent', transition: `all 250ms ${EASE}` }}
      >
        <Badge badgeContent={active} invisible={!active} sx={{ '& .MuiBadge-badge': { fontSize: '0.65rem', fontWeight: 700, minWidth: 16, height: 16, px: 0.5, backgroundColor: INK, color: '#F6D58E' } }}>
          <IconAdjustmentsHorizontal size={20} stroke={1.75} />
        </Badge>
      </IconButton>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        TransitionComponent={SheetSlide}
        PaperProps={{ sx: { m: 0, position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%', maxWidth: '100%', maxHeight: '88dvh', borderRadius: '28px 28px 0 0', backgroundColor: CREAM, display: 'flex', flexDirection: 'column' } }}
        aria-labelledby="prefs-title"
      >
        <Box sx={{ px: 2.5, pt: 1.25 }}>
          <Box sx={{ width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(31,23,18,0.16)', mx: 'auto', mb: 2 }} />
          <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', mb: 2 }}>
            <Typography id="prefs-title" component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: 26, letterSpacing: '-0.01em', color: INK }}>
              Preferences
            </Typography>
            {active > 0 && (
              <ButtonBase
                onClick={() => {
                  setVegOnly(false);
                  setEcoPreselect(false);
                  if (allergensOn) setSkipAllergens([]);
                }}
                sx={{ fontSize: 13.5, fontWeight: 600, color: MUTED, px: 1, py: 0.5, borderRadius: 2, '&:hover': { color: INK } }}
              >
                Reset
              </ButtonBase>
            )}
          </Box>
        </Box>

        <Box sx={{ px: 2.5, pb: 2, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1.25 }}>
          {row(<IconTile bg="#E8F3EA" color="#2E7D32"><IconLeaf size={22} stroke={1.75} /></IconTile>, 'I am Vegetarian', 'Only vegetarian dishes', vegOnly, () => setVegOnly(!vegOnly))}
          {row(<IconTile bg="#F6EBD3" color="#8A6420"><IconRecycle size={22} stroke={1.75} /></IconTile>, 'Eco containers', 'Ticked on every dish you add', ecoPreselect, () => setEcoPreselect(!ecoPreselect))}
          {allergensOn && (
            <Shell on={skipping}>
              <ButtonBase onClick={() => setAllergensOpen((v) => !v)} aria-expanded={allergensOpen} sx={{ width: '100%', justifyContent: 'flex-start', gap: 1.5, px: 1.75, py: 1.5, textAlign: 'left' }}>
                <IconTile bg="#FDEEDC" color="#B45309"><IconAlertTriangle size={22} stroke={1.75} /></IconTile>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: 15.5, color: INK, lineHeight: 1.25 }}>Skip allergens</Typography>
                  <Typography sx={{ fontSize: 12.5, color: skipping ? '#B45309' : MUTED, lineHeight: 1.3, mt: 0.25, fontWeight: skipping ? 600 : 400 }}>
                    {skipping ? `${skipAllergens.length} hidden from the menu` : 'Hide dishes that contain them'}
                  </Typography>
                </Box>
                <Box sx={{ width: 30, height: 30, borderRadius: '50%', backgroundColor: 'rgba(31,23,18,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <IconChevronDown size={18} color={MUTED} style={{ transform: allergensOpen ? 'rotate(180deg)' : 'none', transition: `transform 350ms ${EASE}` }} />
                </Box>
              </ButtonBase>
              <Collapse in={allergensOpen}>
                <Box sx={{ px: 1.75, pb: 1.75, pt: 0.25, display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                  {ALLERGENS.map((a) => {
                    const on = skipAllergens.includes(a.key);
                    return (
                      <ButtonBase
                        key={a.key}
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggleAllergen(a.key)}
                        sx={{ gap: 0.75, pl: 0.75, pr: 1.5, height: 38, borderRadius: 999, fontSize: 13.5, fontWeight: 600, color: on ? '#fff' : INK, backgroundColor: on ? INK : CREAM, border: `1px solid ${on ? INK : 'rgba(31,23,18,0.12)'}`, transition: `all 250ms ${EASE}`, '&:active': { transform: 'scale(0.97)' } }}
                      >
                        <Box sx={{ width: 26, height: 26, borderRadius: '50%', backgroundColor: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {on ? <IconCheck size={15} color={INK} stroke={3} /> : <AllergenIcon allergen={a.key} size={18} />}
                        </Box>
                        {a.label}
                      </ButtonBase>
                    );
                  })}
                </Box>
              </Collapse>
            </Shell>
          )}
        </Box>

        <Box sx={{ px: 2.5, pt: 1, pb: 'max(18px, env(safe-area-inset-bottom))' }}>
          <ButtonBase onClick={() => setOpen(false)} sx={{ width: '100%', height: 52, borderRadius: 999, backgroundColor: INK, color: '#FBF1DA', fontSize: 16, fontWeight: 600, boxShadow: '0 10px 24px -12px rgba(31,23,18,0.6)', '&:active': { transform: 'scale(0.98)' } }}>
            Done
          </ButtonBase>
        </Box>
      </Dialog>
    </>
  );
}
