'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Alert, Box, ButtonBase, CircularProgress, Container, Switch, TextField, Typography } from '@mui/material';
import { IconCheck, IconCircleCheck, IconLeaf } from '@tabler/icons-react';
import CalendarField from './CalendarField';
import AddressField from './AddressField';
import TimeField from './TimeField';
import { LIMITS, contactRulesOf, isEmail, pickHint, cleanPhone, type CateringForm, type CateringQuestion } from '@/lib/catering';

const INK = '#1F1712';
const MUTED = '#6B5D4D';
const GOLD = '#B8893B';
const CREAM = '#FBF7F0';
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';

type Answers = Record<string, string | string[]>;

/** a section card: thin tinted shell around a white core (same look as the Preferences sheet) */
function Card({ id, error, children }: { id?: string; error?: boolean; children: ReactNode }) {
  return (
    <Box id={id} sx={{ p: '4px', borderRadius: '22px', background: error ? 'rgba(192,57,43,0.35)' : 'rgba(60,40,15,0.05)', scrollMarginTop: 96 }}>
      <Box sx={{ borderRadius: '18px', backgroundColor: '#fff', boxShadow: '0 1px 2px rgba(60,40,15,0.06)', p: { xs: 2, sm: 2.5 } }}>{children}</Box>
    </Box>
  );
}

function Label({ htmlFor, text, required, hint, help }: { htmlFor?: string; text: string; required?: boolean; hint?: string; help?: string }) {
  return (
    <Box sx={{ mb: 1.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
        <Typography component={htmlFor ? 'label' : 'h2'} htmlFor={htmlFor} sx={{ fontWeight: 700, fontSize: 16.5, color: INK, lineHeight: 1.3 }}>
          {text}
          {required && <Box component="span" aria-hidden sx={{ color: '#C0392B', ml: 0.5 }}>*</Box>}
        </Typography>
        {hint && <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#8A6420', whiteSpace: 'nowrap' }}>{hint}</Typography>}
      </Box>
      {help && <Typography sx={{ fontSize: 13, color: MUTED, mt: 0.25 }}>{help}</Typography>}
    </Box>
  );
}

const fieldSx = { '& .MuiOutlinedInput-root': { borderRadius: '14px', backgroundColor: '#fff', fontSize: 16 } } as const;
const Err = ({ text }: { text?: string }) => (text ? <Typography role="alert" sx={{ color: '#C0392B', fontSize: 13, mt: 1 }}>{text}</Typography> : null);

/** The usual Indian food mark: a square with a dot, green for veg, red for non-veg. */
function FoodMark({ mark }: { mark: 'veg' | 'nonveg' }) {
  const color = mark === 'veg' ? '#1E8E3E' : '#B3261E';
  return (
    <Box
      component="span"
      role="img"
      aria-label={mark === 'veg' ? 'Veg' : 'Non-veg'}
      sx={{ width: 14, height: 14, flexShrink: 0, ml: 'auto', border: `1.5px solid ${color}`, borderRadius: '3px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: color }} />
    </Box>
  );
}

/** The menu options of one section as tappable pills. One pick replaces the other; at the limit the rest wait. */
function Choices({ question, value, onChange }: { question: CateringQuestion; value: string[]; onChange: (v: string[]) => void }) {
  const max = question.maxPicks ?? null;
  const full = max !== null && max > 1 && value.length >= max;
  return (
    <Box role="group" aria-label={question.label} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' }, gap: 1 }}>
      {(question.options ?? []).map((option) => {
        const on = value.includes(option);
        const waiting = full && !on;
        return (
          <ButtonBase
            key={option}
            role={max === 1 ? 'radio' : 'checkbox'}
            aria-checked={on}
            aria-disabled={waiting}
            onClick={() => {
              if (on) onChange(value.filter((v) => v !== option));
              else if (max === 1) onChange([option]);
              else if (!waiting) onChange([...value, option]);
            }}
            sx={{
              width: '100%',
              justifyContent: 'flex-start',
              alignItems: 'center',
              textAlign: 'left',
              gap: 1.25,
              px: 1.25,
              py: 1,
              minHeight: 48,
              borderRadius: '12px',
              fontSize: 14.5,
              fontWeight: on ? 600 : 500,
              lineHeight: 1.35,
              color: INK,
              backgroundColor: on ? '#FBF1DA' : '#fff',
              border: `1.5px solid ${on ? GOLD : 'rgba(31,23,18,0.12)'}`,
              '&:hover': { borderColor: waiting ? 'rgba(31,23,18,0.12)' : on ? GOLD : 'rgba(31,23,18,0.35)' },
              opacity: waiting ? 0.45 : 1,
              transition: `all 250ms ${EASE}`,
              '&:active': { transform: waiting ? 'none' : 'scale(0.97)' },
              '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 2 },
            }}
          >
            <Box sx={{ width: 22, height: 22, flexShrink: 0, borderRadius: max === 1 ? '50%' : '6px', backgroundColor: on ? INK : '#fff', border: on ? 'none' : '1.5px solid rgba(31,23,18,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: `background-color 200ms ${EASE}` }}>
              {on && <IconCheck size={14} color="#F6D58E" stroke={3} />}
            </Box>
            <span>{option}</span>
            {question.optionMarks?.[option] && <FoodMark mark={question.optionMarks[option]} />}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/**
 * The catering request page (www.nikfoods.com/catering), made to be shared with customers.
 * Everything on it comes from the form the team sets up in the admin (Catering > Form).
 */
export default function CateringClient({ form, today }: { form: CateringForm; today: string }) {
  const rules = contactRulesOf(form);
  const [contact, setContact] = useState({ name: '', phone: '', email: '' });
  const [answers, setAnswers] = useState<Answers>({});
  // Veg only: non-veg menu items are hidden (and unpicked); a section left with nothing is hidden
  const [vegOnly, setVegOnly] = useState(false);
  const hasNonVeg = form.questions.some((q) => Object.values(q.optionMarks ?? {}).includes('nonveg'));
  const shown: CateringForm = vegOnly
    ? {
        ...form,
        questions: form.questions.flatMap((q) => {
          if (q.type !== 'choice' || !q.optionMarks) return [q];
          const options = (q.options ?? []).filter((o) => q.optionMarks?.[o] !== 'nonveg');
          return options.length ? [{ ...q, options }] : [];
        }),
      }
    : form;
  const changeVegOnly = (on: boolean) => {
    setVegOnly(on);
    if (!on) return;
    setAnswers((a) => {
      const next: Answers = { ...a };
      for (const q of form.questions) {
        const v = next[q.id];
        if (Array.isArray(v) && q.optionMarks) next[q.id] = v.filter((o) => q.optionMarks?.[o] !== 'nonveg');
      }
      return next;
    });
  };
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState('');
  const [done, setDone] = useState<{ requestNo: string } | null>(null);
  const honeypot = useRef<HTMLInputElement>(null);

  const setAnswer = (id: string, v: string | string[]) => {
    setAnswers((a) => ({ ...a, [id]: v }));
    if (errors[id]) setErrors(({ [id]: _, ...rest }) => rest);
  };
  const setContactField = (key: 'name' | 'phone' | 'email', v: string) => {
    setContact((c) => ({ ...c, [key]: v }));
    if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };

  const check = (): Record<string, string> => {
    const e: Record<string, string> = {};
    const name = contact.name.trim();
    if ((rules.name && name.length < 2) || (!rules.name && name.length === 1)) e.name = 'Enter your name.';
    const phone = contact.phone.trim();
    if ((rules.phone && !phone) || (phone && !cleanPhone(phone))) e.phone = 'Enter a 10-digit phone number.';
    const email = contact.email.trim();
    if ((rules.email && !email) || (email && !isEmail(email))) e.email = 'Enter a valid email.';
    if (!e.phone && !e.email && !phone && !email) e.phone = 'Enter a phone number or an email.';
    for (const q of shown.questions) {
      const v = answers[q.id];
      const empty = Array.isArray(v) ? v.length === 0 : !String(v ?? '').trim();
      if (q.required && empty) e[q.id] = q.type === 'choice' ? (q.maxPicks === 1 ? 'Pick one.' : 'Pick at least one.') : q.type === 'date' ? 'Pick a date.' : q.type === 'time' ? 'Pick a time.' : 'This is needed.';
    }
    return e;
  };

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const submit = async () => {
    setFailure('');
    const found = check();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      scrollTo(['name', 'phone', 'email'].includes(first) ? 'catering-contact' : `q-${first}`);
      return;
    }
    setSending(true);
    try {
      const res = await fetch('/api/catering/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact, answers, website: honeypot.current?.value ?? '' }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: { requestNo: string }; error?: string; field?: string };
      if (!res.ok || !json.data) {
        if (json.field) {
          setErrors({ [json.field]: json.error ?? 'Please check this.' });
          scrollTo(['name', 'phone', 'email'].includes(json.field) ? 'catering-contact' : `q-${json.field}`);
        } else setFailure(json.error ?? 'Something went wrong. Please try again.');
        return;
      }
      setDone(json.data);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      setFailure('No connection. Please try again.');
    } finally {
      setSending(false);
    }
  };

  if (done) {
    return (
      <Container maxWidth="sm" sx={{ py: { xs: 6, md: 10 }, px: 2, textAlign: 'center' }}>
        <Box sx={{ width: 72, height: 72, mx: 'auto', mb: 2.5, borderRadius: '50%', backgroundColor: '#E8F3EA', color: '#2E7D32', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <IconCircleCheck size={40} stroke={1.75} />
        </Box>
        <Typography component="h1" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: { xs: 30, md: 38 }, color: INK, mb: 1 }}>
          Thank you{contact.name.trim() ? `, ${contact.name.trim().split(' ')[0]}` : ''}!
        </Typography>
        <Typography sx={{ color: MUTED, fontSize: 16 }}>We&rsquo;ll be in touch soon.</Typography>
        <Typography sx={{ color: MUTED, fontSize: 13.5, mt: 2 }}>Request {done.requestNo}</Typography>
      </Container>
    );
  }

  const introParts = form.intro.split(/\n{2,}/);

  return (
    <Box sx={{ backgroundColor: CREAM, minHeight: '100dvh' }}>
      <Container maxWidth="md" sx={{ py: { xs: 4, md: 7 }, px: { xs: 2, sm: 3 } }}>
        <Box sx={{ textAlign: 'center', mb: { xs: 3, md: 5 }, maxWidth: 620, mx: 'auto' }}>
          <Typography component="h1" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 600, fontSize: { xs: 34, md: 48 }, letterSpacing: '-0.01em', color: INK, lineHeight: 1.1, mb: 1.5 }}>
            {form.title}
          </Typography>
          {introParts.map((p, i) => (
            <Typography key={i} sx={{ color: i === 0 && introParts.length > 1 ? GOLD : MUTED, fontWeight: i === 0 && introParts.length > 1 ? 600 : 400, fontSize: { xs: 15, md: 16.5 }, lineHeight: 1.6, whiteSpace: 'pre-line', textWrap: 'pretty', mt: i ? 1 : 0 }}>
              {p}
            </Typography>
          ))}
        </Box>

        <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {/* bots fill every box; people never see this one */}
          <Box aria-hidden sx={{ position: 'absolute', left: -10000, width: 1, height: 1, overflow: 'hidden' }}>
            <input ref={honeypot} name="website" tabIndex={-1} autoComplete="off" />
          </Box>

          {hasNonVeg && (
            <Box
              component="label"
              sx={{ alignSelf: 'center', display: 'inline-flex', alignItems: 'center', gap: 1, pl: 1.5, pr: 0.5, py: 0.5, mb: 0.5, borderRadius: 999, cursor: 'pointer', backgroundColor: vegOnly ? '#E8F3EA' : '#fff', border: `1px solid ${vegOnly ? '#1E8E3E' : 'rgba(31,23,18,0.14)'}`, transition: `all 250ms ${EASE}` }}
            >
              <IconLeaf size={18} color="#1E8E3E" stroke={1.9} />
              <Typography component="span" sx={{ fontWeight: 600, fontSize: 15, color: INK }}>Veg only</Typography>
              <Switch checked={vegOnly} onChange={(e) => changeVegOnly(e.target.checked)} inputProps={{ 'aria-label': 'Veg only' }} sx={{ '& .MuiSwitch-switchBase.Mui-checked': { color: '#1E8E3E' }, '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { backgroundColor: '#1E8E3E' } }} />
            </Box>
          )}

          <Card id="catering-contact" error={Boolean(errors.name || errors.phone || errors.email)}>
            <Label text="Your details" />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
              <TextField
                label="Name"
                required={rules.name}
                value={contact.name}
                onChange={(e) => setContactField('name', e.target.value)}
                error={Boolean(errors.name)}
                helperText={errors.name}
                autoComplete="name"
                inputProps={{ maxLength: LIMITS.name }}
                sx={{ ...fieldSx, gridColumn: { sm: '1 / -1' } }}
              />
              <TextField
                label="Phone"
                required={rules.phone}
                value={contact.phone}
                onChange={(e) => setContactField('phone', e.target.value)}
                error={Boolean(errors.phone)}
                helperText={errors.phone}
                type="tel"
                autoComplete="tel"
                inputProps={{ maxLength: 20, inputMode: 'tel' }}
                sx={fieldSx}
              />
              <TextField
                label="Email"
                required={rules.email}
                value={contact.email}
                onChange={(e) => setContactField('email', e.target.value)}
                error={Boolean(errors.email)}
                helperText={errors.email}
                type="email"
                autoComplete="email"
                inputProps={{ maxLength: LIMITS.email, inputMode: 'email' }}
                sx={fieldSx}
              />
            </Box>
          </Card>

          {shown.questions.map((q, index) => {
            const v = answers[q.id];
            const err = errors[q.id];
            const fieldId = `field-${q.id}`;
            const prev = shown.questions[index - 1];
            const next = shown.questions[index + 1];
            // a time question right after a date question is shown inside the date's card
            if (q.type === 'time' && prev?.type === 'date') return null;
            const pairedTime = q.type === 'date' && next?.type === 'time' ? next : null;
            if (pairedTime) {
              const tv = answers[pairedTime.id];
              const terr = errors[pairedTime.id];
              return (
                <Card key={q.id} id={`q-${q.id}`} error={Boolean(err || terr)}>
                  <Box id={`q-${pairedTime.id}`} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: 2, scrollMarginTop: 96 }}>
                    <Box>
                      <Label htmlFor={fieldId} text={q.label} required={q.required} help={q.help} />
                      <CalendarField id={fieldId} label={q.label} value={typeof v === 'string' ? v : ''} min={today} required={q.required} error={err} onChange={(day) => setAnswer(q.id, day)} />
                      <Err text={err} />
                    </Box>
                    <Box>
                      <Label htmlFor={`field-${pairedTime.id}`} text={pairedTime.label} required={pairedTime.required} help={pairedTime.help} />
                      <TimeField id={`field-${pairedTime.id}`} label={pairedTime.label} value={typeof tv === 'string' ? tv : ''} required={pairedTime.required} error={terr} onChange={(t) => setAnswer(pairedTime.id, t)} />
                      <Err text={terr} />
                    </Box>
                  </Box>
                </Card>
              );
            }
            return (
              <Card key={q.id} id={`q-${q.id}`} error={Boolean(err)}>
                {q.type === 'choice' ? (
                  <>
                    <Label text={q.label} required={q.required} help={q.help} hint={[pickHint(q), Array.isArray(v) && v.length ? `${v.length} picked` : ''].filter(Boolean).join(' · ')} />
                    <Choices question={q} value={Array.isArray(v) ? v : []} onChange={(next) => setAnswer(q.id, next)} />
                  </>
                ) : q.type === 'date' ? (
                  <>
                    <Label htmlFor={fieldId} text={q.label} required={q.required} help={q.help} />
                    <CalendarField id={fieldId} label={q.label} value={typeof v === 'string' ? v : ''} min={today} required={q.required} error={err} onChange={(day) => setAnswer(q.id, day)} />
                  </>
                ) : q.type === 'time' ? (
                  <>
                    <Label htmlFor={fieldId} text={q.label} required={q.required} help={q.help} />
                    <TimeField id={fieldId} label={q.label} value={typeof v === 'string' ? v : ''} required={q.required} error={err} onChange={(t) => setAnswer(q.id, t)} />
                  </>
                ) : q.type === 'address' ? (
                  <>
                    <Label htmlFor={fieldId} text={q.label} required={q.required} help={q.help} />
                    <AddressField id={fieldId} value={typeof v === 'string' ? v : ''} error={Boolean(err)} onChange={(text) => setAnswer(q.id, text)} />
                  </>
                ) : (
                  <>
                    <Label htmlFor={fieldId} text={q.label} required={q.required} help={q.help} />
                    <TextField
                      id={fieldId}
                      fullWidth
                      multiline={q.type === 'paragraph'}
                      minRows={q.type === 'paragraph' ? 3 : undefined}
                      value={typeof v === 'string' ? v : ''}
                      onChange={(e) => setAnswer(q.id, e.target.value)}
                      error={Boolean(err)}
                      inputProps={{ maxLength: q.type === 'paragraph' ? LIMITS.paragraph : LIMITS.text, 'aria-required': q.required }}
                      sx={fieldSx}
                    />
                  </>
                )}
                <Err text={err} />
              </Card>
            );
          })}

          {failure && <Alert severity="error" sx={{ borderRadius: '14px' }}>{failure}</Alert>}

          <ButtonBase
            type="submit"
            disabled={sending}
            sx={{
              mt: 1,
              alignSelf: 'center',
              width: { xs: '100%', sm: 'auto' },
              minWidth: { sm: 280 },
              height: 54,
              px: 4,
              borderRadius: 999,
              backgroundColor: INK,
              color: '#FBF1DA',
              fontSize: 16.5,
              fontWeight: 600,
              boxShadow: '0 14px 26px -12px rgba(40,26,10,0.6)',
              transition: `transform 300ms ${EASE}`,
              '&:active': { transform: 'scale(0.98)' },
              '&.Mui-focusVisible': { outline: `2px solid ${GOLD}`, outlineOffset: 3 },
              '&.Mui-disabled': { opacity: 0.7, color: '#FBF1DA' },
            }}
          >
            {sending ? <CircularProgress size={22} sx={{ color: '#FBF1DA' }} /> : 'Send request'}
          </ButtonBase>
        </Box>
      </Container>
    </Box>
  );
}
