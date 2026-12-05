'use client';

import { useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, ClickAwayListener, Collapse, Typography } from '@mui/material';
import { IconChevronDown, IconClock } from '@tabler/icons-react';
import { formatTime } from '@/lib/catering';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
const GOLD = '#B8893B';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

/** 6:00 AM to 11:45 PM, every 15 minutes, grouped for scanning */
const GROUPS: Array<{ label: string; times: string[] }> = (() => {
  const all: string[] = [];
  for (let m = 6 * 60; m < 24 * 60; m += 15) all.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return [
    { label: 'Morning', times: all.filter((t) => t < '12:00') },
    { label: 'Afternoon', times: all.filter((t) => t >= '12:00' && t < '17:00') },
    { label: 'Evening', times: all.filter((t) => t >= '17:00') },
  ];
})();

/**
 * A time box that opens a list of times under it, inside the page (not floating), like the calendar.
 * Value is HH:MM (24-hour); shown as "6:30 PM".
 */
export default function TimeField({ id, label, value, onChange, required, error }: { id: string; label: string; value: string; onChange: (v: string) => void; required?: boolean; error?: string }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  // open on the chosen time, or on 12:00 PM
  useEffect(() => {
    if (!open) return;
    const f = window.requestAnimationFrame(() => {
      const target = list.current?.querySelector<HTMLButtonElement>(`[data-time="${value || '12:00'}"]`);
      if (target && list.current) list.current.scrollTop = target.offsetTop - list.current.offsetTop - 60;
      target?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(f);
  }, [open, value]);

  const pick = (t: string) => {
    onChange(t);
    setOpen(false);
    anchor.current?.focus();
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
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-invalid={Boolean(error)}
          aria-label={`${label}${required ? ' (required)' : ''}: ${value ? formatTime(value) : 'not picked'}`}
          sx={{
            width: '100%',
            justifyContent: 'flex-start',
            gap: 1.5,
            px: 1.75,
            height: 56,
            borderRadius: '14px',
            backgroundColor: '#fff',
            border: `1px solid ${error ? '#C0392B' : open ? INK : 'rgba(31,23,18,0.16)'}`,
            boxShadow: open ? '0 0 0 3px rgba(184,137,59,0.25)' : 'none',
            transition: `border-color 250ms ${EASE}, box-shadow 250ms ${EASE}`,
            textAlign: 'left',
            '&:hover': { borderColor: INK },
            '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 },
          }}
        >
          <Box sx={{ width: 36, height: 36, borderRadius: '10px', backgroundColor: '#F6EBD3', color: '#8A6420', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <IconClock size={20} stroke={1.75} />
          </Box>
          <Typography sx={{ flex: 1, fontSize: 16, fontWeight: value ? 600 : 400, color: value ? INK : MUTED }}>{value ? formatTime(value) : 'Pick a time'}</Typography>
          <IconChevronDown size={18} color={MUTED} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: `transform 300ms ${EASE}` }} />
        </ButtonBase>

        <Collapse in={open} unmountOnExit timeout={250} onEntered={(node) => (node as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' })}>
          <Box
            ref={list}
            role="listbox"
            aria-label={`${label} times`}
            sx={{ mt: 1, p: 1.5, maxHeight: 300, overflowY: 'auto', borderRadius: '20px', backgroundColor: '#fff', border: '1px solid rgba(31,23,18,0.1)', boxShadow: '0 12px 28px -16px rgba(40,26,10,0.3)' }}
          >
            {GROUPS.map((g) => (
              <Box key={g.label} sx={{ mb: 1 }}>
                <Typography sx={{ fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: MUTED, mb: 0.75, px: 0.5 }}>{g.label}</Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 0.75 }}>
                  {g.times.map((t) => {
                    const on = t === value;
                    return (
                      <ButtonBase
                        key={t}
                        data-time={t}
                        role="option"
                        aria-selected={on}
                        onClick={() => pick(t)}
                        sx={{
                          height: 40,
                          borderRadius: '10px',
                          fontSize: 13.5,
                          fontWeight: on ? 700 : 500,
                          color: on ? '#F6D58E' : INK,
                          backgroundColor: on ? INK : '#FBF7F0',
                          border: `1px solid ${on ? INK : 'rgba(31,23,18,0.08)'}`,
                          transition: `background-color 200ms ${EASE}`,
                          '&:hover': { backgroundColor: on ? INK : 'rgba(184,137,59,0.14)' },
                          '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 1 },
                        }}
                      >
                        {formatTime(t)}
                      </ButtonBase>
                    );
                  })}
                </Box>
              </Box>
            ))}
          </Box>
        </Collapse>
      </Box>
    </ClickAwayListener>
  );
}
