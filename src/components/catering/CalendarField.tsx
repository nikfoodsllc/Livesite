'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Box, ButtonBase, ClickAwayListener, Collapse, IconButton, Typography } from '@mui/material';
import { IconCalendarEvent, IconChevronDown, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
const GOLD = '#B8893B';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** YYYY-MM-DD helpers on plain calendar days (UTC noon, so no time zone can shift a day) */
const toDay = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12)).toISOString().slice(0, 10);
const parts = (day: string) => ({ y: Number(day.slice(0, 4)), m: Number(day.slice(5, 7)) - 1, d: Number(day.slice(8, 10)) });
const addDays = (day: string, n: number) => {
  const { y, m, d } = parts(day);
  return toDay(y, m, d + n);
};
const monthLabel = (y: number, m: number) => new Date(Date.UTC(y, m, 1, 12)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const longLabel = (day: string) => {
  const { y, m, d } = parts(day);
  return new Date(Date.UTC(y, m, d, 12)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

interface Props {
  id: string;
  label: string;
  value: string;
  onChange: (day: string) => void;
  /** first day that can be picked (YYYY-MM-DD) */
  min: string;
  required?: boolean;
  error?: string;
}

/**
 * A date box that opens a month calendar under it. Days before `min` are greyed out.
 * Keyboard: arrows move a day/week, PageUp/PageDown a month, Enter picks, Escape closes.
 */
export default function CalendarField({ id, label, value, onChange, min, required, error }: Props) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const start = value || min;
  const [view, setView] = useState(() => ({ y: parts(start).y, m: parts(start).m }));
  const [focusDay, setFocusDay] = useState(start);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const s = value || min;
    setView({ y: parts(s).y, m: parts(s).m });
    setFocusDay(s);
  }, [open, value, min]);

  // keep keyboard focus on the focused day
  useEffect(() => {
    if (!open) return;
    const f = window.requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)?.focus());
    return () => window.cancelAnimationFrame(f);
  }, [open, focusDay, view]);

  const cells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(view.y, view.m, 1, 12)).getUTCDay();
    const days = new Date(Date.UTC(view.y, view.m + 1, 0, 12)).getUTCDate();
    return [...Array(firstWeekday).fill(null), ...Array.from({ length: days }, (_, i) => toDay(view.y, view.m, i + 1))] as Array<string | null>;
  }, [view]);

  const minMonth = parts(min);
  const canGoBack = view.y > minMonth.y || (view.y === minMonth.y && view.m > minMonth.m);
  const shiftMonth = (n: number) => setView((v) => ({ y: new Date(Date.UTC(v.y, v.m + n, 1)).getUTCFullYear(), m: new Date(Date.UTC(v.y, v.m + n, 1)).getUTCMonth() }));

  const moveFocus = (day: string) => {
    const next = day < min ? min : day;
    setFocusDay(next);
    const p = parts(next);
    if (p.y !== view.y || p.m !== view.m) setView({ y: p.y, m: p.m });
  };

  const pick = (day: string) => {
    onChange(day);
    setOpen(false);
    anchor.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in step) {
      e.preventDefault();
      moveFocus(addDays(focusDay, step[e.key]));
    } else if (e.key === 'Enter' || e.key === ' ') {
      // pick the day the calendar is on (the browser focus can be a moment behind fast arrow presses)
      e.preventDefault();
      if (focusDay >= min) pick(focusDay);
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const { y, m, d } = parts(focusDay);
      const n = e.key === 'PageUp' ? -1 : 1;
      const last = new Date(Date.UTC(y, m + n + 1, 0, 12)).getUTCDate();
      moveFocus(toDay(y, m + n, Math.min(d, last)));
    }
  };

  return (
    <ClickAwayListener onClickAway={() => setOpen(false)}>
    <Box
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          anchor.current?.focus();
        }
      }}
    >
      <ButtonBase
        ref={anchor}
        id={id}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={Boolean(error)}
        aria-label={`${label}${required ? ' (required)' : ''}: ${value ? longLabel(value) : 'not picked'}`}
        sx={{
          width: '100%',
          justifyContent: 'flex-start',
          gap: 1.5,
          px: 1.75,
          height: 56,
          borderRadius: '14px',
          backgroundColor: '#fff',
          border: `1px solid ${error ? '#C0392B' : open ? INK : 'rgba(31,23,18,0.16)'}`,
          boxShadow: open ? `0 0 0 3px rgba(184,137,59,0.25)` : 'none',
          transition: `border-color 250ms ${EASE}, box-shadow 250ms ${EASE}`,
          textAlign: 'left',
          '&:hover': { borderColor: INK },
          '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 },
        }}
      >
        <Box sx={{ width: 36, height: 36, borderRadius: '10px', backgroundColor: '#F6EBD3', color: '#8A6420', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          <IconCalendarEvent size={20} stroke={1.75} />
        </Box>
        <Typography sx={{ flex: 1, fontSize: 16, fontWeight: value ? 600 : 400, color: value ? INK : MUTED, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {value ? longLabel(value) : 'Pick a date'}
        </Typography>
        <IconChevronDown size={18} color={MUTED} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: `transform 300ms ${EASE}` }} />
      </ButtonBase>

      {/* opens in the page under the box (not floating), pushing the questions below down */}
      <Collapse
        in={open}
        unmountOnExit
        timeout={250}
        onEntered={(node) => (node as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' })}
      >
        <Box role="dialog" aria-label={`${label} calendar`} sx={{ mt: 1, p: 2, width: '100%', maxWidth: 360, borderRadius: '20px', backgroundColor: '#fff', border: '1px solid rgba(31,23,18,0.1)', boxShadow: '0 12px 28px -16px rgba(40,26,10,0.3)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
          <IconButton size="small" onClick={() => shiftMonth(-1)} disabled={!canGoBack} aria-label="Previous month" sx={{ width: 36, height: 36, border: '1px solid rgba(31,23,18,0.1)' }}>
            <IconChevronLeft size={18} />
          </IconButton>
          <Typography aria-live="polite" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontSize: 18, fontWeight: 600, color: INK }}>
            {monthLabel(view.y, view.m)}
          </Typography>
          <IconButton size="small" onClick={() => shiftMonth(1)} aria-label="Next month" sx={{ width: 36, height: 36, border: '1px solid rgba(31,23,18,0.1)' }}>
            <IconChevronRight size={18} />
          </IconButton>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', mb: 0.5 }} aria-hidden>
          {WEEKDAYS.map((w, i) => (
            <Typography key={i} sx={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: MUTED, py: 0.5 }}>{w}</Typography>
          ))}
        </Box>

        <Box ref={grid} role="grid" onKeyDown={onKey} sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: 0.5 }}>
          {cells.map((day, i) => {
            if (!day) return <Box key={`e${i}`} />;
            const past = day < min;
            const selected = day === value;
            const isToday = day === min;
            return (
              <ButtonBase
                key={day}
                data-day={day}
                role="gridcell"
                tabIndex={day === focusDay ? 0 : -1}
                disabled={past}
                aria-selected={selected}
                aria-label={longLabel(day)}
                onClick={() => pick(day)}
                onFocus={() => setFocusDay(day)}
                sx={{
                  mx: 'auto',
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  fontSize: 14.5,
                  fontWeight: selected ? 700 : 500,
                  color: past ? 'rgba(31,23,18,0.25)' : selected ? '#F6D58E' : INK,
                  backgroundColor: selected ? INK : 'transparent',
                  border: isToday && !selected ? `1.5px solid ${GOLD}` : '1.5px solid transparent',
                  transition: `background-color 200ms ${EASE}, transform 200ms ${EASE}`,
                  '&:hover': { backgroundColor: selected ? INK : 'rgba(184,137,59,0.14)' },
                  '&:active': { transform: 'scale(0.94)' },
                  '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 1 },
                }}
              >
                {Number(day.slice(8))}
              </ButtonBase>
            );
          })}
        </Box>
        </Box>
      </Collapse>
    </Box>
    </ClickAwayListener>
  );
}
