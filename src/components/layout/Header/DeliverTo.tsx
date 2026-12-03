'use client';

import { forwardRef, useRef, useState, type ReactElement, type Ref } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Box, ButtonBase, CircularProgress, Dialog, InputBase, Popover, Slide, Typography } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import { IconArrowRight, IconCheck, IconMapPin, IconPlus, IconTruckDelivery } from '@tabler/icons-react';
import { useDeliveryLocation } from '@/hooks/useDeliveryLocation';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
const SHELL_ON = 'linear-gradient(135deg, rgba(226,188,106,0.9), rgba(184,137,59,0.3) 50%, rgba(226,188,106,0.75))';
const SHELL_OFF = 'rgba(60,40,15,0.05)';
const CORE_SHADOW = 'inset 0 1px 0 rgba(255,255,255,0.9), 0 1px 2px rgba(60,40,15,0.06)';
const GOLD = '#B8893B';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const SheetSlide = forwardRef(function SheetSlide(props: TransitionProps & { children: ReactElement }, ref: Ref<unknown>) {
  return <Slide direction="up" ref={ref} easing={{ enter: EASE, exit: EASE }} {...props} />;
});

/** after a zip code is set on the home page, bring the menu into view (as the old address box did) */
function scrollToMenu() {
  window.setTimeout(() => {
    const target = document.getElementById('menu-sections') ?? document.getElementById('menu-search');
    if (!target) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const header = (document.querySelector('header') as HTMLElement | null)?.offsetHeight ?? 0;
    const top = target.getBoundingClientRect().top + window.scrollY - header - 8;
    window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' });
  }, 350);
}

/**
 * "Deliver to Ritu / Sammamish 98074" next to the logo in the header (Amazon style), instead of a big address card on the home page.
 * Computer: opens a small panel under it. Phone (compact): smaller text, opens a bottom sheet.
 * The panel lists the saved addresses (signed in) or asks for a zip code (signed out), with the minimum daily order.
 */
export default function DeliverTo({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const loc = useDeliveryLocation(() => {
    setOpen(false);
    if (pathname === '/') scrollToMenu();
  });

  const first = (loc.user?.name ?? '').trim().split(/\s+/)[0];
  // a phone has no room for the name: the address matters more
  const line1 = first && !compact ? `Deliver to ${first}` : 'Deliver to';
  const line2 = loc.selected ? `${loc.selected.city} ${loc.selected.postal_code}`.trim() : loc.savedZip || (compact ? 'Enter zip' : 'Enter zip code');
  const panel = <DeliverPanel loc={loc} onPicked={() => setOpen(false)} />;

  return (
    <>
      <ButtonBase
        ref={anchor}
        onClick={() => setOpen(true)}
        aria-label={`${line1}: ${line2}. Change`}
        aria-haspopup="dialog"
        sx={{
          ml: compact ? 0.5 : 2,
          px: compact ? 0.5 : 1.25,
          py: 0.75,
          gap: compact ? 0.4 : 0.75,
          minWidth: 0,
          flex: compact ? '0 1 auto' : 'none',
          borderRadius: '12px',
          alignItems: 'center',
          textAlign: 'left',
          maxWidth: compact ? 'none' : 240,
          border: '1px solid transparent',
          transition: `border-color 200ms ${EASE}, background-color 200ms ${EASE}`,
          '&:hover': { borderColor: 'rgba(184,137,59,0.45)', backgroundColor: 'rgba(247,240,227,0.6)' },
          '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 },
        }}
      >
        <IconMapPin size={compact ? 17 : 20} color={GOLD} style={{ flexShrink: 0, alignSelf: 'flex-end', marginBottom: 2 }} />
        <Box sx={{ minWidth: 0 }}>
          <Typography noWrap sx={{ fontSize: compact ? 11 : 12, lineHeight: 1.2, color: MUTED }}>{line1}</Typography>
          <Typography noWrap sx={{ fontSize: compact ? 13 : 14.5, lineHeight: 1.25, fontWeight: 700, color: INK }}>
            {loc.selected ? (
              <>
                {loc.selected.city}
                {/* narrow phones show the city only (the full address is in the panel) */}
                <Box component="span" sx={compact ? { '@media (max-width: 419px)': { display: 'none' } } : undefined}>
                  {' '}
                  {loc.selected.postal_code}
                </Box>
              </>
            ) : (
              line2
            )}
          </Typography>
        </Box>
      </ButtonBase>
      {compact ? (
        <Dialog
          open={open}
          onClose={() => setOpen(false)}
          TransitionComponent={SheetSlide}
          PaperProps={{ sx: { m: 0, position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%', maxWidth: '100%', maxHeight: '85dvh', borderRadius: '28px 28px 0 0', backgroundColor: '#FBF7F0', px: 2.5, pt: 1.25, pb: 'max(20px, env(safe-area-inset-bottom))' } }}
          aria-label="Delivery address"
        >
          <Box sx={{ width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(31,23,18,0.18)', mx: 'auto', mb: 2 }} />
          {panel}
        </Dialog>
      ) : (
        <Popover
          open={open}
          anchorEl={anchor.current}
          onClose={() => setOpen(false)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          transformOrigin={{ vertical: 'top', horizontal: 'left' }}
          slotProps={{ paper: { sx: { mt: 1.25, width: 420, p: 3, borderRadius: '28px', backgroundColor: '#FBF7F0', boxShadow: '0 40px 80px -30px rgba(31,23,18,0.5), 0 0 0 1px rgba(184,137,59,0.2)' } } }}
        >
          {panel}
        </Popover>
      )}
    </>
  );
}

function DeliverPanel({ loc, onPicked }: { loc: ReturnType<typeof useDeliveryLocation>; onPicked: () => void }) {
  const min = loc.minOrderValue && loc.minOrderValue > 0 ? `$${loc.minOrderValue.toFixed(2)}` : null;
  return (
    <Box>
      <Typography component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: 26, letterSpacing: '-0.01em', color: INK, mb: 2 }}>
        {loc.hasSavedAddresses ? 'Deliver to' : 'Where to?'}
      </Typography>

      {loc.user && loc.isLoadingAddresses ? (
        <Box sx={{ py: 3, display: 'flex', justifyContent: 'center' }}>
          <CircularProgress size={22} sx={{ color: GOLD }} />
        </Box>
      ) : loc.hasSavedAddresses ? (
        <Box role="radiogroup" aria-label="Saved addresses" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, maxHeight: '46dvh', overflowY: 'auto', p: '2px' }}>
          {loc.addresses.map((a) => {
            const id = a._id?.toString() ?? '';
            const on = id === loc.selectedAddressId;
            return (
              // two layers: a tinted shell (gold when chosen) around a white card
              <Box key={id} sx={{ p: '4px', borderRadius: '22px', background: on ? SHELL_ON : SHELL_OFF, transition: `background 400ms ${EASE}` }}>
                <ButtonBase
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    loc.selectAddress(id);
                    onPicked();
                  }}
                  sx={{ width: '100%', justifyContent: 'flex-start', textAlign: 'left', gap: 1.5, px: 1.75, py: 1.5, borderRadius: '18px', backgroundColor: '#fff', boxShadow: CORE_SHADOW, '&:active': { transform: 'scale(0.99)' } }}
                >
                  <Box sx={{ width: 42, height: 42, borderRadius: '13px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: on ? INK : '#F6EBD3', color: on ? '#F6D58E' : '#8A6420', transition: `all 300ms ${EASE}` }}>
                    <IconMapPin size={21} stroke={1.75} />
                  </Box>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography noWrap sx={{ fontWeight: 600, fontSize: 15.5, color: INK, lineHeight: 1.25 }}>{a.name}</Typography>
                    <Typography sx={{ fontSize: 13, color: MUTED, lineHeight: 1.35, mt: 0.25 }}>
                      {a.street_address}, {a.city} {a.postal_code}
                    </Typography>
                  </Box>
                  <Box sx={{ width: 24, height: 24, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: on ? GOLD : 'transparent', border: on ? 'none' : '1.5px solid rgba(31,23,18,0.2)', transition: `all 300ms ${EASE}` }}>
                    {on && <IconCheck size={15} color="#fff" stroke={3} />}
                  </Box>
                </ButtonBase>
              </Box>
            );
          })}
          <ButtonBase
            component={Link}
            href="/account/addresses"
            onClick={onPicked}
            sx={{ justifyContent: 'flex-start', gap: 1.5, px: 2, py: 1.5, borderRadius: '20px', border: '1.5px dashed rgba(184,137,59,0.5)', color: '#8A6420', fontWeight: 600, fontSize: 14.5, '&:hover': { backgroundColor: 'rgba(247,240,227,0.7)' } }}
          >
            <Box sx={{ width: 30, height: 30, borderRadius: '50%', backgroundColor: '#F6EBD3', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <IconPlus size={17} stroke={2.25} />
            </Box>
            Add or change addresses
          </ButtonBase>
        </Box>
      ) : (
        <Box>
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void loc.submitZipcode();
            }}
            sx={{ p: '4px', borderRadius: 999, background: loc.zipcodeError ? 'rgba(192,57,43,0.25)' : SHELL_ON }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', height: 54, pl: 1.75, pr: '5px', gap: 1, borderRadius: 999, backgroundColor: '#fff', boxShadow: 'inset 0 1px 2px rgba(60,35,10,0.06)' }}>
              <IconMapPin size={20} color={GOLD} stroke={1.75} style={{ flexShrink: 0 }} />
              <InputBase
                autoFocus
                fullWidth
                placeholder="Zip code"
                value={loc.zipcodeInput}
                onChange={(e) => loc.setZipcodeInput(e.target.value)}
                disabled={loc.isValidatingZipcode}
                inputProps={{ inputMode: 'numeric', autoComplete: 'postal-code', 'aria-label': 'Delivery zip code', 'aria-invalid': !!loc.zipcodeError, maxLength: 10, style: { fontSize: 17, fontWeight: 600, letterSpacing: '0.04em' } }}
                sx={{ color: INK, '& input::placeholder': { color: '#A39682', fontWeight: 500, letterSpacing: 0, opacity: 1 } }}
              />
              <Box
                component="button"
                type="submit"
                aria-label="Set zip code"
                disabled={loc.isValidatingZipcode || !loc.zipLooksValid}
                sx={{ flexShrink: 0, height: 44, pl: 2.25, pr: '5px', gap: 1, display: 'inline-flex', alignItems: 'center', border: 0, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 15, fontWeight: 600, color: '#FBF1DA', backgroundColor: INK, transition: `all 300ms ${EASE}`, '&:disabled': { cursor: 'default', backgroundColor: '#ECE6DA', color: '#A39682' }, '&:not(:disabled):hover .zipArrow': { transform: 'translateX(2px)' }, '&:not(:disabled):active': { transform: 'scale(0.97)' }, '&:focus-visible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 } }}
              >
                {loc.isValidatingZipcode ? (
                  <Box sx={{ px: 1.5, display: 'flex' }}>
                    <CircularProgress size={16} sx={{ color: '#FBF1DA' }} />
                  </Box>
                ) : (
                  <>
                    Set
                    <Box className="zipArrow" sx={{ width: 34, height: 34, borderRadius: '50%', backgroundColor: 'rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: `transform 300ms ${EASE}` }}>
                      <IconArrowRight size={17} />
                    </Box>
                  </>
                )}
              </Box>
            </Box>
          </Box>
          {loc.zipcodeError && (
            <Typography role="alert" sx={{ mt: 1.25, px: 1, fontSize: 13, color: '#C0392B', fontWeight: 500 }}>
              {loc.zipcodeError}
            </Typography>
          )}
        </Box>
      )}

      <Box sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 1.25, px: 1.75, py: 1.25, borderRadius: '16px', backgroundColor: 'rgba(246,235,211,0.6)', border: '1px solid rgba(184,137,59,0.18)' }}>
        <IconTruckDelivery size={20} color="#8A6420" stroke={1.75} style={{ flexShrink: 0 }} />
        <Typography sx={{ flex: 1, fontSize: 13.5, color: MUTED }}>Min. daily order</Typography>
        <Typography sx={{ fontSize: 14.5, fontWeight: 700, color: min ? INK : '#A39682' }}>{min ?? '—'}</Typography>
      </Box>
    </Box>
  );
}
