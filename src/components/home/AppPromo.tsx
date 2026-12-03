'use client';

import { forwardRef, useEffect, useState, type ReactElement, type Ref } from 'react';
import { Box, ButtonBase, Dialog, IconButton, Slide, Typography, useMediaQuery, useTheme } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import { IconX } from '@tabler/icons-react';
import { useSearchParams } from 'next/navigation';
import { trackEvent } from '@/lib/analytics';
import { APP_PROMO_STORES, APP_STORE_URL, PLAY_STORE_URL, platformFromUserAgent, storeUrlFor, type AppPlatform } from '@/lib/appStore';

const INK = '#1F1712';
const CREAM = '#FBF7F0';
const GOLD = '#B8893B';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** browser key: when the popup may show again (ms); closing it or tapping a store waits 14 days */
const SNOOZE_KEY = 'nikfoods_app_promo_until';
const SNOOZE_DAYS = 14;
/** wait this long on the home page first, so the menu is seen before the app is offered */
const DELAY_MS = 6000;

function snoozed(): boolean {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY) || 0) > Date.now();
  } catch {
    return false;
  }
}
function snooze() {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 864e5));
  } catch {
    // storage blocked: it may show again next visit, nothing breaks
  }
}

/**
 * Whether the signed-in customer already uses the app (opened it signed in, or ordered in it, in the last 60 days). Signed out or any
 * error = false. A plain request on purpose: the site's usual helper signs the customer out on an expired session, which a background
 * check must never do.
 */
async function usesApp(): Promise<boolean> {
  let token: string | null = null;
  try {
    token = localStorage.getItem('accessToken');
  } catch {
    return false;
  }
  if (!token) return false;
  try {
    const r = await fetch('/api/account/app-usage', { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return false;
    const j = await r.json();
    return j?.data?.usesApp === true;
  } catch {
    return false;
  }
}

const SheetSlide = forwardRef(function SheetSlide(props: TransitionProps & { children: ReactElement }, ref: Ref<unknown>) {
  return <Slide direction="up" ref={ref} easing={{ enter: EASE, exit: EASE }} {...props} />;
});

/**
 * "Get the NikFoods app": once every 14 days on the home page. A computer sees a QR code (it opens /app, which sends each phone to its
 * store) and both store badges; a phone sees one button for its own store. Never on checkout or the cart (only the home page mounts it),
 * and never for a signed-in customer who already uses the app.
 * Which apps it offers is set in APP_PROMO_STORES (src/lib/appStore.ts): Android phones see nothing until the Android app is switched on.
 */
export default function AppPromo() {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<AppPlatform>('other');

  useEffect(() => {
    const p = platformFromUserAgent(navigator.userAgent);
    setPlatform(p);
    // a phone whose app is not offered yet (Android until it is on Google Play) sees nothing
    if (p !== 'other' && !storeUrlFor(p)) return;
    // /app on a computer lands here with ?getapp=1: show it at once
    if (params.get('getapp') === '1') {
      setOpen(true);
      trackEvent('app_promo_view', { reason: 'link' });
      return;
    }
    if (snoozed()) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let waited = 0;
    // never on top of something the customer is doing: another dialog, sheet or menu is open, or they are typing
    const busy = () => {
      if (document.querySelector('.MuiModal-root, [role="dialog"], [role="menu"], [role="listbox"]')) return true;
      const el = document.activeElement as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const tryShow = () => {
      if (cancelled) return;
      if (busy()) {
        // check again shortly; after two minutes of activity leave it for another visit
        waited += 1500;
        if (waited < 120000) retry = setTimeout(tryShow, 1500);
        return;
      }
      setOpen(true);
      trackEvent('app_promo_view', { reason: 'timer' });
    };
    const t = setTimeout(async () => {
      // a signed-in customer who already uses the app does not need the offer
      if (await usesApp()) return;
      tryShow();
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
      if (retry) clearTimeout(retry);
    };
  }, [params]);

  const close = (how: 'close' | 'web') => {
    snooze();
    setOpen(false);
    trackEvent('app_promo_dismiss', { how });
  };
  const store = (which: 'ios' | 'android') => {
    snooze();
    trackEvent('app_promo_click', { store: which });
  };

  if (!open) return null;

  // phones: one store, a bottom sheet
  if (!desktop) {
    const mine = storeUrlFor(platform);
    return (
      <Dialog
        open
        onClose={() => close('close')}
        TransitionComponent={SheetSlide}
        PaperProps={{ sx: { m: 0, position: 'fixed', bottom: 0, left: 0, right: 0, width: '100%', maxWidth: '100%', borderRadius: '28px 28px 0 0', backgroundColor: CREAM, px: 2.5, pt: 1.25, pb: 'max(20px, env(safe-area-inset-bottom))' } }}
        aria-labelledby="app-promo-title"
      >
        <Box sx={{ width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(31,23,18,0.18)', mx: 'auto', mb: 2 }} />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/apple-touch-icon-v2.png" alt="" width={60} height={60} style={{ borderRadius: 14, flexShrink: 0, boxShadow: '0 6px 16px -8px rgba(31,23,18,0.45)' }} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography id="app-promo-title" component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: 24, lineHeight: 1.1, color: INK }}>
              Get the NikFoods app
            </Typography>
            <Typography sx={{ mt: 0.5, fontSize: 14, color: '#5C4F40' }}>Order faster. Track your delivery.</Typography>
          </Box>
          <IconButton onClick={() => close('close')} aria-label="Close" sx={{ alignSelf: 'flex-start', mt: -0.5, mr: -1 }}>
            <IconX size={18} color={INK} />
          </IconButton>
        </Box>
        <Box sx={{ mt: 2.5 }}>
          {mine ? (
            <ButtonBase
              component="a"
              href={mine}
              target="_blank"
              rel="noopener"
              onClick={() => store(platform === 'ios' ? 'ios' : 'android')}
              sx={{ width: '100%', height: 54, borderRadius: '999px', backgroundColor: INK, color: '#fff', fontSize: 16, fontWeight: 600, '&:active': { transform: 'scale(0.98)' } }}
            >
              {platform === 'ios' ? 'Get it on the App Store' : 'Get it on Google Play'}
            </ButtonBase>
          ) : (
            <StoreBadges onPick={store} />
          )}
          <ButtonBase onClick={() => close('web')} sx={{ width: '100%', mt: 1, height: 44, borderRadius: '999px', fontSize: 14, fontWeight: 600, color: '#5C4F40' }}>
            Not now
          </ButtonBase>
        </Box>
      </Dialog>
    );
  }

  // computers: QR code + both badges
  return (
    <Dialog
      open
      onClose={() => close('close')}
      maxWidth={false}
      PaperProps={{ sx: { width: 460, borderRadius: '32px', backgroundColor: CREAM, overflow: 'visible', boxShadow: '0 40px 80px -30px rgba(31,23,18,0.55)' } }}
      slotProps={{ backdrop: { sx: { backgroundColor: 'rgba(31,23,18,0.55)', backdropFilter: 'blur(6px)' } } }}
      aria-labelledby="app-promo-title"
    >
      <IconButton onClick={() => close('close')} aria-label="Close" sx={{ position: 'absolute', top: 16, right: 16, backgroundColor: '#fff', '&:hover': { backgroundColor: '#fff' } }}>
        <IconX size={18} color={INK} />
      </IconButton>
      <Box sx={{ px: 5, pt: 5, pb: 4, textAlign: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/apple-touch-icon-v2.png" alt="" width={64} height={64} style={{ borderRadius: 16, boxShadow: '0 10px 24px -12px rgba(31,23,18,0.5)' }} />
        <Typography id="app-promo-title" component="h2" sx={{ mt: 2, fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: 32, lineHeight: 1.1, letterSpacing: '-0.01em', color: INK }}>
          Get the NikFoods app
        </Typography>
        <Typography sx={{ mt: 1, fontSize: 15, color: '#5C4F40' }}>{APP_PROMO_STORES.android ? 'Scan with your phone\u2019s camera.' : 'Scan with your iPhone camera.'}</Typography>

        {/* the QR code in a two-layer frame: a gold hairline shell around a white core */}
        <Box sx={{ mt: 3, mx: 'auto', width: 216, p: '5px', borderRadius: '30px', background: `linear-gradient(135deg, rgba(226,188,106,0.9), rgba(184,137,59,0.25) 45%, rgba(226,188,106,0.75))` }}>
          <Box sx={{ position: 'relative', backgroundColor: '#fff', borderRadius: '25px', p: 2.25, boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.8)' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/app-qr.svg" alt="QR code to download the NikFoods app" width={170} height={170} style={{ display: 'block', width: '100%', height: 'auto' }} />
            {/* the logo in the middle (the code uses the highest error correction, so it still scans) */}
            <Box sx={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', width: 44, height: 44, borderRadius: '12px', backgroundColor: '#fff', p: '4px' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/apple-touch-icon-v2.png" alt="" width={36} height={36} style={{ display: 'block', width: '100%', height: '100%', borderRadius: 9 }} />
            </Box>
          </Box>
        </Box>

        <Box sx={{ mt: 3.5 }}>
          <StoreBadges onPick={store} />
        </Box>
        <ButtonBase onClick={() => close('web')} sx={{ mt: 2, px: 1.5, py: 0.75, borderRadius: 2, fontSize: 14, fontWeight: 600, color: '#5C4F40', textDecoration: 'underline', textUnderlineOffset: 3, '&:hover': { color: INK } }}>
          Continue on web
        </ButtonBase>
      </Box>
    </Dialog>
  );
}

function StoreBadges({ onPick }: { onPick: (store: 'ios' | 'android') => void }) {
  const badge = {
    display: 'inline-flex',
    borderRadius: '10px',
    transition: `transform 300ms ${EASE}`,
    '&:hover': { transform: 'translateY(-1px)' },
    '&:active': { transform: 'scale(0.98)' },
    '&:focus-visible': { outline: `2px solid ${GOLD}`, outlineOffset: 3 },
  } as const;
  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
      {APP_PROMO_STORES.ios && (
        <Box component="a" href={APP_STORE_URL} target="_blank" rel="noopener" aria-label="Download on the App Store" onClick={() => onPick('ios')} sx={badge}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/app-store-badge.png" alt="Download on the App Store" width={360} height={120} style={{ display: 'block', height: 48, width: 'auto' }} />
        </Box>
      )}
      {APP_PROMO_STORES.android && (
        <Box component="a" href={PLAY_STORE_URL} target="_blank" rel="noopener" aria-label="Get it on Google Play" onClick={() => onPick('android')} sx={badge}>
          <GooglePlayBadge />
        </Box>
      )}
    </Box>
  );
}

/** "GET IT ON Google Play" in the same black style and height as the App Store badge. */
function GooglePlayBadge() {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '10px', height: 48, px: '14px', borderRadius: '10px', backgroundColor: '#000', border: '1px solid #A6A6A6', color: '#fff' }}>
      <svg width="24" height="26" viewBox="0 0 24 26" aria-hidden focusable="false">
        <path d="M1.1.5 13.6 13 1.1 25.5C.7 25.2.4 24.7.4 24V2C.4 1.3.7.8 1.1.5Z" fill="#00D7FE" />
        <path d="M17.8 8.8 13.6 13 1.1.5c.4-.3 1-.3 1.6 0l15.1 8.3Z" fill="#00F076" />
        <path d="M17.8 17.2 2.7 25.5c-.6.3-1.2.3-1.6 0L13.6 13l4.2 4.2Z" fill="#FF3A44" />
        <path d="M22.6 11.4c1.1.6 1.1 2.6 0 3.2l-4.8 2.6-4.2-4.2 4.2-4.2 4.8 2.6Z" fill="#FFD400" />
      </svg>
      <Box component="span" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1 }}>
        <Box component="span" sx={{ fontSize: 9.5, letterSpacing: '0.04em', textTransform: 'uppercase' }}>Get it on</Box>
        <Box component="span" sx={{ fontSize: 19, fontWeight: 500, letterSpacing: '-0.01em', mt: '2px' }}>Google Play</Box>
      </Box>
    </Box>
  );
}
