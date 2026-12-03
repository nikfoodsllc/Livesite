import type { CheckResult, HealthAction } from './rules';

/** The team's health email: plain and short, one block per check that broke, is still broken, or works again. */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const when = (d: Date) => d.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' PT';

const word: Record<Exclude<HealthAction, null>, string> = { alert: 'Problem', reminder: 'Still a problem', recovered: 'Working again' };

export function healthAlertEmail(
  items: Array<{ result: CheckResult; action: Exclude<HealthAction, null>; since: Date }>,
  now: Date,
): { subject: string; html: string; text: string } {
  const problems = items.filter((i) => i.action !== 'recovered');
  const fixed = items.filter((i) => i.action === 'recovered');
  const names = (list: typeof items) => list.map((i) => i.result.label).join(', ');
  const subject = problems.length
    ? `ALERT - NikFoods: ${names(problems)} ${problems.some((p) => p.result.status === 'down') ? 'not working' : 'needs attention'}`
    : `RESOLVED - NikFoods: ${names(fixed)} working again`;
  const ordered = [...problems, ...fixed];
  const color = (i: (typeof items)[number]) => (i.action === 'recovered' ? '#15803D' : i.result.status === 'down' ? '#B91C1C' : '#B45309');
  const blocks = ordered
    .map((i) => `<tr><td style="padding:12px 14px;border:1px solid #E5E7EB;border-left:4px solid ${color(i)};border-radius:6px;background:#FFFFFF">
<div style="font-size:12px;font-weight:700;color:${color(i)};text-transform:uppercase;letter-spacing:.04em">${word[i.action]}${i.action === 'recovered' ? '' : i.result.status === 'down' ? ' · not working' : ' · warning'}</div>
<div style="font-size:16px;font-weight:700;color:#111827;margin-top:2px">${esc(i.result.label)}</div>
<div style="font-size:14px;color:#374151;margin-top:4px;line-height:20px">${esc(i.result.detail)}</div>
<div style="font-size:12px;color:#6B7280;margin-top:6px">${i.action === 'recovered' ? `Working again at ${when(now)}` : `Since ${when(i.since)}`}</div>
</td></tr><tr><td style="height:10px"></td></tr>`)
    .join('');
  const html = `<!doctype html><html><body style="margin:0;padding:16px;background:#F9FAFB;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif" bgcolor="#F9FAFB">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto" cellpadding="0" cellspacing="0">
<tr><td style="font-size:18px;font-weight:700;color:#111827;padding-bottom:12px">NikFoods health check</td></tr>
${blocks}
<tr><td style="font-size:12px;color:#6B7280;padding-top:4px;line-height:18px">Checked every 15 minutes. You get one email when something breaks, a reminder every 12 hours while it stays broken, and one when it works again.</td></tr>
</table></body></html>`;
  const text = ordered
    .map((i) => `${word[i.action]}: ${i.result.label}\n${i.result.detail}\n${i.action === 'recovered' ? `Working again at ${when(now)}` : `Since ${when(i.since)}`}`)
    .join('\n\n');
  return { subject, html, text };
}
