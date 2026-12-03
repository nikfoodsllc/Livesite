'use client';

import { forwardRef, useEffect, useMemo, useRef, useState, type ReactElement, type Ref } from 'react';
import { Box, Button, ButtonBase, Dialog, IconButton, Slide, Typography, useMediaQuery, useTheme } from '@mui/material';
import type { TransitionProps } from '@mui/material/transitions';
import Image from 'next/image';
import { IconArrowRight, IconCheck, IconMinus, IconPlus, IconX } from '@tabler/icons-react';
import FoodDetailsDialog from '@/components/dialogs/FoodDetailsDialog';
import VegIndicator from '@/components/common/VegIndicator';
import { useCart } from '@/contexts/CartContext';
import * as localCart from '@/lib/localStorageCart';
import { trackAddToCart, trackEvent } from '@/lib/analytics';
import { UPSELL_SEEN_KEY, shortDay, upsellPicks, type UpsellMenu, type UpsellPick } from '@/lib/upsell';
import type { DayType } from '@/types/cart';
import type { FoodItem } from '@/types/food';

const GOLD = '#B8893B';
const INK = '#1F1712';
const CREAM = '#FBF7F0';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

const SheetSlide = forwardRef(function SheetSlide(props: TransitionProps & { children: ReactElement }, ref: Ref<unknown>) {
  return <Slide direction="up" ref={ref} easing={{ enter: EASE, exit: EASE }} {...props} />;
});

const money = (n: number) => `$${n.toFixed(2)}`;

function readSeen(): boolean {
  try {
    return sessionStorage.getItem(UPSELL_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}
function markSeen() {
  try {
    sessionStorage.setItem(UPSELL_SEEN_KEY, '1');
  } catch {
    // private mode: the screen may show again, nothing breaks
  }
}

/**
 * "Room for one more?": items the admin marked Upsell that go with the customer's order, shown once when checkout opens.
 * Simple items are added in place (with + / -), items with choices open their usual options sheet. Closing it continues to checkout.
 */
export default function UpsellSheet() {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const { cart, refreshCart } = useCart();
  const [picks, setPicks] = useState<UpsellPick[]>([]);
  const [open, setOpen] = useState(false);
  const [optionsFor, setOptionsFor] = useState<UpsellPick | null>(null);
  /** the day picked on a card that can go on several cart days (item id -> date); missing = its earliest day */
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const checked = useRef(false);

  // decide once, when the cart is known: the list stays the same while the customer adds (added items stay visible)
  useEffect(() => {
    if (checked.current || !cart || cart.days.length === 0) return;
    checked.current = true;
    if (readSeen()) return;
    const cartDays = cart.days.map((d) => ({ date: d.date, day: String(d.day), foodItemIds: d.items.map((i) => i.foodItem?._id).filter(Boolean) as string[] }));
    void (async () => {
      try {
        const r = await fetch('/api/home-menu');
        const j = await r.json();
        const found = upsellPicks((j.data ?? j) as UpsellMenu, cartDays);
        if (found.length === 0) return;
        markSeen();
        setPicks(found);
        setOpen(true);
        trackEvent('upsell_view', { items: found.length });
      } catch {
        // no menu: go straight to checkout
      }
    })();
  }, [cart]);

  const several = useMemo(() => new Set(picks.map((p) => p.date)).size > 1 || (cart?.days.length ?? 0) > 1, [picks, cart]);

  /** the suggestion on the day the customer picked (or its earliest day) */
  const at = (p: UpsellPick): UpsellPick => {
    const day = p.days.find((d) => d.date === chosen[p.item._id]);
    return day ? { ...p, date: day.date, day: day.day } : p;
  };
  /** units of this item on that day in the cart now */
  const qtyOn = (id: string, date: string) =>
    cart?.days.find((d) => d.date === date)?.items.filter((i) => i.foodItem?._id === id).reduce((s, i) => s + i.quantity, 0) ?? 0;
  const qtyOf = (p: UpsellPick) => qtyOn(p.item._id, p.date);
  /** added on any of its days */
  const anyAdded = (p: UpsellPick) => p.days.some((d) => qtyOn(p.item._id, d.date) > 0);
  const addedCount = picks.filter(anyAdded).length;

  const addOne = (p: UpsellPick) => {
    localCart.addItem(p.day as DayType, p.date, p.item as unknown as FoodItem, 1, { addedFrom: 'upsell' });
    trackAddToCart(p.item as unknown as FoodItem, p.fromPrice, 1);
    trackEvent('upsell_add', { item_id: p.item._id, item_name: p.item.name });
    void refreshCart();
  };
  const change = (p: UpsellPick, delta: number) => {
    const line = localCart.getFirstLineForFoodOnDay(p.day as DayType, p.item._id);
    if (!line) return delta > 0 ? addOne(p) : undefined;
    const next = line.quantity + delta;
    if (next <= 0) localCart.removeItem(p.day as DayType, line.lineId);
    else localCart.updateQuantity(p.day as DayType, line.lineId, next);
    void refreshCart();
  };

  const close = () => {
    setOpen(false);
    trackEvent('upsell_continue', { added: addedCount });
  };

  if (picks.length === 0) return null;

  return (
    <>
      <Dialog
        open={open}
        onClose={close}
        fullScreen={phone}
        maxWidth="md"
        fullWidth
        TransitionComponent={phone ? SheetSlide : undefined}
        PaperProps={{ sx: { backgroundColor: CREAM, borderRadius: phone ? 0 : '28px', overflow: 'hidden', display: 'flex', flexDirection: 'column', maxHeight: phone ? '100dvh' : 'min(860px, calc(100dvh - 48px))' } }}
        aria-labelledby="upsell-title"
      >
        {/* header */}
        <Box sx={{ position: 'relative', px: { xs: 2.5, sm: 4 }, pt: { xs: 'max(20px, env(safe-area-inset-top))', sm: 4 }, pb: { xs: 2, sm: 2.5 } }}>
          <IconButton onClick={close} aria-label="Close and continue to checkout" sx={{ position: 'absolute', right: { xs: 12, sm: 20 }, top: { xs: 'max(12px, env(safe-area-inset-top))', sm: 20 }, backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(31,23,18,0.08)', '&:hover': { backgroundColor: '#fff' } }}>
            <IconX size={18} color={INK} />
          </IconButton>
          <Typography id="upsell-title" component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: { xs: 30, sm: 38 }, lineHeight: 1.08, letterSpacing: '-0.01em', color: INK, pr: 6 }}>
            Room for one more?
          </Typography>
          <Typography sx={{ mt: 1, color: '#5C4F40', fontSize: { xs: 15, sm: 16 } }}>Favourites that go with your order.</Typography>
        </Box>

        {/* items */}
        <Box sx={{ flex: 1, overflowY: 'auto', px: { xs: 2, sm: 4 }, pb: 3 }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))', md: 'repeat(4, minmax(0, 1fr))' }, gap: { xs: 1.5, sm: 2 } }}>
            {picks.map((pick, index) => {
              const p = at(pick);
              const qty = qtyOf(p);
              const added = anyAdded(p);
              const choice = p.days.length > 1;
              return (
                <Box
                  key={p.item._id}
                  sx={{
                    backgroundColor: '#fff',
                    borderRadius: '20px',
                    p: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    boxShadow: added ? `0 0 0 2px ${GOLD}` : '0 1px 2px rgba(31,23,18,0.06), 0 8px 24px -12px rgba(31,23,18,0.18)',
                    transition: `box-shadow 300ms ${EASE}, transform 300ms ${EASE}`,
                    animation: `upsellIn 600ms ${EASE} both`,
                    animationDelay: `${Math.min(index, 7) * 50}ms`,
                    '@keyframes upsellIn': { from: { opacity: 0, transform: 'translateY(16px)' }, to: { opacity: 1, transform: 'none' } },
                    '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                  }}
                >
                  <Box sx={{ position: 'relative', aspectRatio: '1 / 1', borderRadius: '14px', overflow: 'hidden', backgroundColor: '#F7F0E3' }}>
                    {typeof p.item.url === 'string' && p.item.url ? (
                      <Image src={p.item.url} alt={p.item.name} fill sizes="(max-width: 600px) 50vw, 220px" style={{ objectFit: 'cover' }} />
                    ) : null}
                    <Box sx={{ position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: '6px', p: '3px' }}>
                      <VegIndicator isVeg={p.item.veg !== false} size={14} />
                    </Box>
                    {added && (
                      <Box sx={{ position: 'absolute', top: 8, right: 8, width: 26, height: 26, borderRadius: '50%', backgroundColor: GOLD, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <IconCheck size={16} color="#fff" stroke={3} />
                      </Box>
                    )}
                  </Box>
                  <Box sx={{ px: 0.75, pt: 1.25, pb: 0.5, flex: 1, display: 'flex', flexDirection: 'column' }}>
                    <Typography sx={{ fontWeight: 600, fontSize: { xs: 14, sm: 15 }, lineHeight: 1.3, color: INK, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minHeight: { xs: 36, sm: 39 } }}>
                      {p.item.name}
                    </Typography>
                    <Typography sx={{ mt: 0.5, fontSize: 13, color: '#5C4F40', fontVariantNumeric: 'tabular-nums' }}>
                      {p.needsOptions && (p.item.portions?.length ?? 0) > 1 ? 'from ' : ''}
                      {money(p.fromPrice)}
                      {several && !choice ? ` · ${shortDay(p.day)}` : ''}
                    </Typography>
                    {/* it can go on several of the cart's days: the customer picks one (the earliest to start with) */}
                    {choice && (
                      <Box role="radiogroup" aria-label={`Delivery day for ${p.item.name}`} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}>
                        {p.days.map((d) => {
                          const on = d.date === p.date;
                          return (
                            <ButtonBase
                              key={d.date}
                              role="radio"
                              aria-checked={on}
                              onClick={() => setChosen((c) => ({ ...c, [p.item._id]: d.date }))}
                              sx={{ px: 1.25, height: 28, borderRadius: '999px', fontSize: 12.5, fontWeight: 600, border: `1px solid ${on ? INK : 'rgba(31,23,18,0.18)'}`, backgroundColor: on ? INK : '#fff', color: on ? '#fff' : INK, transition: `background-color 200ms ${EASE}`, '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 } }}
                            >
                              {shortDay(d.day)}
                            </ButtonBase>
                          );
                        })}
                      </Box>
                    )}
                    <Box sx={{ mt: 'auto', pt: 1.25 }}>
                      {p.needsOptions ? (
                        <PillButton onClick={() => setOptionsFor(p)} filled={added} label={added ? 'Add another' : 'Choose'} aria={`Choose options for ${p.item.name}`} />
                      ) : added ? (
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', backgroundColor: INK, color: '#fff', borderRadius: '999px', height: 40, px: 0.5 }}>
                          <IconButton size="small" onClick={() => change(p, -1)} aria-label={`One less ${p.item.name}`} sx={{ color: '#fff' }}>
                            <IconMinus size={16} />
                          </IconButton>
                          <Typography sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }} aria-live="polite">{qty}</Typography>
                          <IconButton size="small" onClick={() => change(p, 1)} aria-label={`One more ${p.item.name}`} sx={{ color: '#fff' }}>
                            <IconPlus size={16} />
                          </IconButton>
                        </Box>
                      ) : (
                        <PillButton onClick={() => addOne(p)} label="Add" aria={`Add ${p.item.name}`} icon />
                      )}
                    </Box>
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>

        {/* continue */}
        <Box sx={{ px: { xs: 2, sm: 4 }, pt: 1.5, pb: { xs: 'max(16px, env(safe-area-inset-bottom))', sm: 3 }, borderTop: '1px solid rgba(31,23,18,0.08)', backgroundColor: CREAM, display: 'flex', alignItems: 'center', gap: 2 }}>
          {!phone && (
            <Typography sx={{ color: '#5C4F40', fontSize: 14, flex: 1 }}>{addedCount > 0 ? `${addedCount} added to your order` : ''}</Typography>
          )}
          <Button
            onClick={close}
            variant="contained"
            disableElevation
            endIcon={
              <Box sx={{ width: 28, height: 28, borderRadius: '50%', backgroundColor: 'rgba(255,255,255,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: `transform 300ms ${EASE}`, '.MuiButton-root:hover &': { transform: 'translateX(2px)' } }}>
                <IconArrowRight size={16} />
              </Box>
            }
            sx={{ flex: phone ? 1 : 'none', minWidth: phone ? 0 : 280, height: 54, borderRadius: '999px', backgroundColor: INK, color: '#fff', textTransform: 'none', fontSize: 16, fontWeight: 600, pl: 3, pr: 1.25, justifyContent: 'space-between', '&:hover': { backgroundColor: '#000' }, '&:active': { transform: 'scale(0.98)' } }}
          >
            {addedCount > 0 ? 'Continue to checkout' : 'No thanks, check out'}
          </Button>
        </Box>
      </Dialog>

      {optionsFor && (
        <FoodDetailsDialog
          open
          onClose={() => setOptionsFor(null)}
          foodItem={optionsFor.item as unknown as FoodItem}
          dayGroup={{ day: optionsFor.day, date: optionsFor.date }}
          onAddToCart={(food, quantity, customizations, day, date) => {
            localCart.addItem(day as DayType, date, food, quantity, { ...customizations, addedFrom: 'upsell' });
            trackAddToCart(food, optionsFor.fromPrice, quantity);
            trackEvent('upsell_add', { item_id: food._id, item_name: food.name });
            void refreshCart();
          }}
          refreshCart={() => void refreshCart()}
        />
      )}
    </>
  );
}

function PillButton({ onClick, label, aria, filled, icon }: { onClick: () => void; label: string; aria: string; filled?: boolean; icon?: boolean }) {
  return (
    <ButtonBase
      onClick={onClick}
      aria-label={aria}
      sx={{
        width: '100%',
        height: 40,
        borderRadius: '999px',
        border: `1.5px solid ${INK}`,
        backgroundColor: filled ? INK : '#fff',
        color: filled ? '#fff' : INK,
        fontWeight: 600,
        fontSize: 14,
        gap: 0.75,
        transition: `background-color 200ms ${EASE}, transform 200ms ${EASE}`,
        '&:hover': { backgroundColor: filled ? '#000' : '#F7F0E3' },
        '&:active': { transform: 'scale(0.97)' },
        '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 },
      }}
    >
      {icon && <IconPlus size={16} stroke={2.5} />}
      {label}
    </ButtonBase>
  );
}
