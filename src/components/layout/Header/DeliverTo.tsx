'use client';

import { forwardRef, useRef, useState, type ReactElement, type Ref } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Box, ButtonBase, CircularProgress, Dialog, InputBase, Popover, Slide, Typography } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import { IconCheck, IconMapPin } from '@tabler/icons-react';
import { useDeliveryLocation } from '@/hooks/useDeliveryLocation';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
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
  const line2 = loc.selected ? `${loc.selected.city} ${loc.selected.postal_code}`.trim() : loc.savedZip || 'Enter zip code';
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
          PaperProps={{ sx: { m: 0, position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%', maxWidth: '100%', maxHeight: '80dvh', borderRadius: '24px 24px 0 0', backgroundColor: '#FBF7F0', px: 2.5, pt: 1.25, pb: 'max(20px, env(safe-area-inset-bottom))' } }}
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
          slotProps={{ paper: { sx: { mt: 1, width: 380, p: 2.5, borderRadius: '20px', backgroundColor: '#FBF7F0', boxShadow: '0 24px 48px -20px rgba(31,23,18,0.45)', border: '1px solid rgba(184,137,59,0.22)' } } }}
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
      <Typography component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: 22, color: INK, mb: 1.5 }}>
        {loc.hasSavedAddresses ? 'Deliver to' : 'Your zip code'}
      </Typography>

      {loc.user && loc.isLoadingAddresses ? (
        <CircularProgress size={20} sx={{ color: GOLD }} />
      ) : loc.hasSavedAddresses ? (
        <Box role="radiogroup" aria-label="Saved addresses" sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxHeight: '46dvh', overflowY: 'auto', pr: 0.25 }}>
          {loc.addresses.map((a) => {
            const id = a._id?.toString() ?? '';
            const on = id === loc.selectedAddressId;
            return (
              <ButtonBase
                key={id}
                role="radio"
                aria-checked={on}
                onClick={() => {
                  loc.selectAddress(id);
                  onPicked();
                }}
                sx={{ justifyContent: 'flex-start', textAlign: 'left', gap: 1.25, p: 1.5, borderRadius: '14px', backgroundColor: '#fff', border: `1.5px solid ${on ? GOLD : 'rgba(31,23,18,0.08)'}`, transition: `border-color 200ms ${EASE}`, '&:hover': { borderColor: on ? GOLD : 'rgba(184,137,59,0.5)' } }}
              >
                <Box sx={{ width: 20, height: 20, borderRadius: '50%', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: on ? GOLD : 'transparent', border: on ? 'none' : '1.5px solid rgba(31,23,18,0.25)' }}>
                  {on && <IconCheck size={13} color="#fff" stroke={3} />}
                </Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography noWrap sx={{ fontWeight: 700, fontSize: 14, color: INK }}>{a.name}</Typography>
                  <Typography sx={{ fontSize: 13, color: MUTED, lineHeight: 1.35 }}>
                    {a.street_address}, {a.city} {a.postal_code}
                  </Typography>
                </Box>
              </ButtonBase>
            );
          })}
          <Link href="/account/addresses" onClick={onPicked} style={{ color: GOLD, fontWeight: 600, fontSize: 14, marginTop: 4, textDecoration: 'none' }}>
            Add or change addresses
          </Link>
        </Box>
      ) : (
        <Box>
          <Box
            component="form"
            onSubmit={(e) => {
              e.preventDefault();
              void loc.submitZipcode();
            }}
            sx={{ display: 'flex', alignItems: 'center', height: 50, pl: 2, pr: '5px', borderRadius: 999, backgroundColor: '#fff', border: `1px solid ${loc.zipcodeError ? '#C0392B' : 'rgba(184,137,59,0.45)'}`, '&:focus-within': { borderColor: loc.zipcodeError ? '#C0392B' : GOLD, boxShadow: '0 0 0 4px rgba(184,137,59,0.14)' } }}
          >
            <InputBase
              autoFocus
              fullWidth
              placeholder="e.g. 98074"
              value={loc.zipcodeInput}
              onChange={(e) => loc.setZipcodeInput(e.target.value)}
              disabled={loc.isValidatingZipcode}
              inputProps={{ inputMode: 'numeric', autoComplete: 'postal-code', 'aria-label': 'Delivery zip code', 'aria-invalid': !!loc.zipcodeError, maxLength: 10, style: { fontSize: 16 } }}
              sx={{ color: INK }}
            />
            <Box
              component="button"
              type="submit"
              disabled={loc.isValidatingZipcode || !loc.zipLooksValid}
              sx={{ flexShrink: 0, height: 40, px: 2.25, border: 0, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 14.5, fontWeight: 600, color: '#FBF1DA', backgroundColor: INK, '&:disabled': { cursor: 'default', backgroundColor: '#ECE6DA', color: '#A39682' }, '&:focus-visible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 } }}
            >
              {loc.isValidatingZipcode ? <CircularProgress size={16} sx={{ color: '#FBF1DA' }} /> : 'Set'}
            </Box>
          </Box>
          {loc.zipcodeError && (
            <Typography role="alert" sx={{ mt: 1, fontSize: 13, color: '#C0392B' }}>
              {loc.zipcodeError}
            </Typography>
          )}
        </Box>
      )}

      <Typography sx={{ mt: 2, pt: 1.5, borderTop: '1px solid rgba(31,23,18,0.08)', fontSize: 13, color: MUTED }}>
        Min. daily order{' '}
        <Box component="span" sx={{ fontWeight: 700, color: INK }}>
          {min ?? (loc.hasSavedAddresses ? 'after you pick an address' : 'after you set a zip code')}
        </Box>
      </Typography>
    </Box>
  );
}
