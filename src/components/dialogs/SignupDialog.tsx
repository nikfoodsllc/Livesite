'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Dialog, Box, Typography, IconButton, ButtonBase, CircularProgress, useTheme, useMediaQuery } from '@mui/material';
import { IconEye, IconEyeOff, IconX, IconCheck } from '@tabler/icons-react';
import { useAuth } from '@/contexts/AuthContext';
import { trackAuth } from '@/lib/analytics';
import { passwordProblem } from '@/lib/password';

/**
 * Create account: the same screen as the iPhone app (app/signup.tsx), same words, order and look.
 * Keep the two in step when either changes.
 */

// the app's colours (nikfoods-mobile constants/theme.ts)
const C = {
  bg: '#FAF7F2',
  surface: '#F3EEE6',
  ink: '#1A1410',
  ivory: '#FBF8F2',
  body: '#463E37',
  muted: '#857C72',
  faint: '#B2A99F',
  line: '#E8E1D6',
  brand: '#f89c35',
  brandDark: '#B4690E',
  onBrand: '#2A1700',
  red: '#DC2626',
  redBg: '#FEF2F2',
  white: '#FFFFFF',
};

interface SignupDialogProps {
  open: boolean;
  onClose: () => void;
  onSwitchToLogin?: () => void;
}

function Field({
  label,
  value,
  onChange,
  error,
  type = 'text',
  secure,
  autoComplete,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  secure?: boolean;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
}) {
  const [focus, setFocus] = useState(false);
  const [hidden, setHidden] = useState(true);
  const id = `signup-${label.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <Box sx={{ mb: 2, minWidth: 0 }}>
      <Typography component="label" htmlFor={id} sx={{ display: 'block', fontWeight: 600, fontSize: 14, color: C.body, mb: '6px' }}>
        {label}
      </Typography>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          height: 54,
          borderRadius: '14px',
          border: `1.5px solid ${error ? C.red : focus ? C.brand : C.line}`,
          backgroundColor: C.white,
          px: 2,
        }}
      >
        <Box
          component="input"
          id={id}
          type={secure ? (hidden ? 'password' : 'text') : type}
          value={value}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          autoComplete={autoComplete}
          inputMode={inputMode}
          autoCapitalize={type === 'email' || secure ? 'none' : undefined}
          spellCheck={false}
          aria-invalid={!!error}
          sx={{
            flex: 1,
            minWidth: 0,
            width: '100%',
            border: 0,
            outline: 0,
            background: 'transparent',
            fontFamily: 'var(--font-inter)',
            fontWeight: 500,
            fontSize: 17,
            color: C.ink,
            height: '100%',
          }}
        />
        {secure && (
          <IconButton
            onClick={() => setHidden((h) => !h)}
            aria-label={hidden ? 'Show password' : 'Hide password'}
            size="small"
            sx={{ color: C.muted, mr: -1 }}
          >
            {hidden ? <IconEye size={22} /> : <IconEyeOff size={22} />}
          </IconButton>
        )}
      </Box>
      {!!error && <Typography sx={{ fontSize: 13, color: C.red, mt: '6px' }}>{error}</Typography>}
    </Box>
  );
}

function Check({ on, onToggle, error, children }: { on: boolean; onToggle: () => void; error?: boolean; children: React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: '12px', alignItems: 'flex-start', mb: '14px' }}>
      <ButtonBase
        role="checkbox"
        aria-checked={on}
        onClick={onToggle}
        sx={{
          flex: '0 0 auto',
          width: 24,
          height: 24,
          mt: '1px',
          borderRadius: '7px',
          border: `2px solid ${on ? C.brand : error ? C.red : '#D1D5DB'}`,
          backgroundColor: on ? C.brand : C.white,
        }}
      >
        {on && <IconCheck size={16} stroke={3} color={C.onBrand} />}
      </ButtonBase>
      <Box sx={{ flex: 1, cursor: 'pointer' }} onClick={onToggle}>
        {children}
      </Box>
    </Box>
  );
}

export default function SignupDialog({ open, onClose, onSwitchToLogin }: SignupDialogProps) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const { login } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [privacy, setPrivacy] = useState(false);
  const [notify, setNotify] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // the same checks and messages as the app
  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!firstName.trim()) e.firstName = 'First name is required';
    if (!lastName.trim()) e.lastName = 'Last name is required';
    if (!email.trim()) e.email = 'Email is required';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'Enter a valid email';
    if (!password) e.password = 'Password is required';
    else if (password.length < 8) e.password = 'At least 8 characters';
    else if (passwordProblem(password)) e.password = 'Password is too long';
    if (phone.trim() && phone.replace(/\D/g, '').length !== 10) e.phone = 'Enter a 10 digit phone number';
    if (!privacy) e.privacy = 'Please accept the Privacy Policy';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy || !validate()) return;
    setBusy(true);
    try {
      const response = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: `${firstName} ${lastName}`.trim(),
          email: email.trim(),
          password,
          phone: phone.replace(/\D/g, ''),
          acceptPrivacyPolicy: privacy,
          acceptNotifications: notify,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setErrors({ general: data.error || 'Signup failed' });
        return;
      }
      const { user, token, refreshToken } = data.data;
      login(user, token, refreshToken);
      trackAuth('sign_up', 'password');
      // kept for older code that reads them directly
      localStorage.setItem('accessToken', token);
      localStorage.setItem('refreshToken', refreshToken);
      localStorage.setItem('user', JSON.stringify(user));
      onClose();
    } catch {
      setErrors({ general: 'Network error. Please try again.' });
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setPrivacy(false);
    setNotify(false);
    setErrors({});
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSwitchToLogin = () => {
    handleClose();
    onSwitchToLogin?.();
  };

  const clear = (key: string) => setErrors((e) => (e[key] ? { ...e, [key]: '' } : e));
  const linkSx = { fontWeight: 600, color: C.brandDark, textDecoration: 'none', '&:hover': { textDecoration: 'underline' } };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      fullScreen={isMobile}
      maxWidth="sm"
      PaperProps={{ sx: { borderRadius: isMobile ? 0 : '20px', width: '100%', maxWidth: '480px', m: isMobile ? 0 : 2, backgroundColor: C.bg } }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 3, pr: '12px', pt: '16px' }}>
        <Image src="/images/logo.png" alt="NikFoods" width={341} height={136} priority style={{ width: 'auto', height: 60, maxWidth: '70%', objectFit: 'contain', objectPosition: 'left' }} />
        <IconButton onClick={handleClose} aria-label="Close" sx={{ width: 36, height: 36, backgroundColor: C.surface, color: C.ink, '&:hover': { backgroundColor: C.line } }}>
          <IconX size={20} />
        </IconButton>
      </Box>

      <Box component="form" onSubmit={submit} noValidate sx={{ px: 3, pb: 1, overflowY: 'auto' }}>
        <Typography component="h2" sx={{ fontFamily: 'var(--font-display), Georgia, serif', fontWeight: 700, fontSize: 34, lineHeight: 1.15, color: C.ink, mt: 2, mb: 3 }}>
          Create your account
        </Typography>

        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '12px' }}>
          <Field label="First name" value={firstName} onChange={(v) => { setFirstName(v); clear('firstName'); }} error={errors.firstName} autoComplete="given-name" />
          <Field label="Last name" value={lastName} onChange={(v) => { setLastName(v); clear('lastName'); }} error={errors.lastName} autoComplete="family-name" />
        </Box>
        <Field label="Email" type="email" value={email} onChange={(v) => { setEmail(v); clear('email'); }} error={errors.email} autoComplete="email" inputMode="email" />
        <Field label="Phone (optional)" type="tel" value={phone} onChange={(v) => { setPhone(v); clear('phone'); }} error={errors.phone} autoComplete="tel" inputMode="tel" />
        <Field label="Password" secure value={password} onChange={(v) => { setPassword(v); clear('password'); }} error={errors.password} autoComplete="new-password" />

        <Check on={privacy} onToggle={() => { setPrivacy((v) => !v); clear('privacy'); }} error={!!errors.privacy}>
          <Typography sx={{ fontSize: 14, color: C.body }}>
            I accept the{' '}
            <Box component="a" href="/privacy" target="_blank" rel="noopener" onClick={(e: React.MouseEvent) => e.stopPropagation()} sx={linkSx}>Privacy Policy</Box>
            {' '}and{' '}
            <Box component="a" href="/terms" target="_blank" rel="noopener" onClick={(e: React.MouseEvent) => e.stopPropagation()} sx={linkSx}>Terms</Box>
          </Typography>
          {!!errors.privacy && <Typography sx={{ fontSize: 13, color: C.red, mt: '4px' }}>{errors.privacy}</Typography>}
        </Check>
        <Check on={notify} onToggle={() => setNotify((v) => !v)}>
          <Typography sx={{ fontSize: 14, color: C.body }}>Send me menu and order updates</Typography>
        </Check>

        {!!errors.general && (
          <Box sx={{ p: '12px', borderRadius: '12px', backgroundColor: C.redBg, mb: 2 }}>
            <Typography sx={{ fontSize: 14, color: C.red }}>{errors.general}</Typography>
          </Box>
        )}

        <ButtonBase
          type="submit"
          disabled={busy}
          sx={{
            width: '100%',
            minHeight: 56,
            borderRadius: 999,
            backgroundColor: C.ink,
            color: C.ivory,
            fontFamily: 'var(--font-inter)',
            fontWeight: 600,
            fontSize: 16,
            letterSpacing: 0.2,
            gap: 1,
            boxShadow: '0 6px 14px rgba(59,42,20,0.07)',
            '&:hover': { opacity: 0.92 },
          }}
        >
          {busy && <CircularProgress size={18} sx={{ color: C.ivory }} />}
          Create account
        </ButtonBase>

        <Box sx={{ display: 'flex', justifyContent: 'center', gap: '6px', py: '18px' }}>
          <Typography sx={{ fontSize: 15, color: C.muted }}>Have an account?</Typography>
          <ButtonBase onClick={handleSwitchToLogin} sx={{ fontSize: 15, fontWeight: 700, color: C.brandDark, fontFamily: 'var(--font-inter)' }}>
            Log in
          </ButtonBase>
        </Box>
      </Box>
    </Dialog>
  );
}
