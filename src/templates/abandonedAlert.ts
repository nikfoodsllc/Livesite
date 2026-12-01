import { EMAIL_LOGO_CID } from '@/lib/emailLogo';

/**
 * "Admin Alert - Abandoned Checkout": tells the team someone left checkout without paying, with everything needed to act at once
 * (call, text or email them): who, how to reach them, where they live, what happened at payment and what was in the cart.
 */
export interface AbandonedAlertItem {
  date: string;
  name: string;
  quantity: number;
  lineTotal: number;
  portion?: string;
  spice?: string;
  eco?: boolean;
  choices?: string[];
  note?: string;
}

export interface AbandonedAlertInfo {
  name: string;
  phone: string;
  email: string;
  /** address lines, already worded; empty when none is saved */
  addressLines: string[];
  gateCode?: string;
  instructions?: string;
  /** 'Pressed Pay, payment did not go through' or 'Left checkout without pressing Pay' */
  status: string;
  /** why the payment failed, when known */
  reason?: string;
  /** 'iPhone app' / 'Android app' / 'Website' */
  channel: string;
  /** 'Left 12 minutes ago (8:41 PM)' */
  leftText: string;
  total: number;
  itemCount: number;
  items: AbandonedAlertItem[];
  adminUrl: string;
}

export const ABANDONED_ALERT_SUBJECT = 'Admin Alert - Abandoned Checkout';

const esc = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const money = (n: number) => `$${(Math.round((Number(n) || 0) * 100) / 100).toFixed(2)}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayTitle = (d: string) => {
  const t = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(t.getTime()) ? d : `${DAYS[t.getUTCDay()]}, ${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`;
};
const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`;

const C = { page: '#F3EBDD', card: '#FFFBF5', line: '#EADBC3', text: '#2B1D0E', muted: '#76664F', strip: '#1E1409', brand: '#F89C35', alert: '#B42318', alertBg: '#FEECEB', panel: '#FBF1E1' };

function row(label: string, valueHtml: string): string {
  return `<tr><td style="padding:6px 0;width:96px;vertical-align:top;font-size:13px;color:${C.muted};">${label}</td><td style="padding:6px 0;font-size:15px;color:${C.text};font-weight:600;word-break:break-word;">${valueHtml}</td></tr>`;
}

export function getAbandonedAlertEmailTemplate(info: AbandonedAlertInfo): string {
  const byDay = new Map<string, AbandonedAlertItem[]>();
  for (const it of info.items) byDay.set(it.date, [...(byDay.get(it.date) ?? []), it]);
  const days = [...byDay.keys()].sort();
  const itemsHtml = days
    .map((d) => {
      const list = byDay.get(d)!;
      const lines = list
        .map((it) => {
          const tags = [it.portion, it.spice, it.eco ? 'Eco' : ''].filter(Boolean).map((t) => esc(String(t))).join(' · ');
          const extra = [...(it.choices ?? []).map(esc), ...(it.note ? [`Note: ${esc(it.note)}`] : [])];
          return `<tr><td style="padding:7px 0;border-top:1px solid ${C.line};font-size:14px;color:${C.text};">
              <strong>${it.quantity} × ${esc(it.name)}</strong>${tags ? `<div style="font-size:12px;color:${C.muted};margin-top:2px;">${tags}</div>` : ''}${extra.map((e) => `<div style="font-size:12px;color:${C.muted};margin-top:2px;">${e}</div>`).join('')}
            </td><td align="right" style="padding:7px 0;border-top:1px solid ${C.line};font-size:14px;color:${C.text};white-space:nowrap;vertical-align:top;">${money(it.lineTotal)}</td></tr>`;
        })
        .join('');
      const dayTotal = list.reduce((s, it) => s + (Number(it.lineTotal) || 0), 0);
      return `<tr><td colspan="2" style="padding:14px 0 4px;font-size:12px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#A85A00;">${esc(dayTitle(d))}</td></tr>${lines}
        <tr><td style="padding:6px 0 0;font-size:12px;color:${C.muted};">Day total</td><td align="right" style="padding:6px 0 0;font-size:13px;font-weight:700;color:${C.text};">${money(dayTotal)}</td></tr>`;
    })
    .join('');

  const address = info.addressLines.length ? info.addressLines.map(esc).join('<br>') : `<span style="color:${C.muted};font-weight:400;">No saved address</span>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${ABANDONED_ALERT_SUBJECT}</title></head>
<body style="margin:0;padding:0;background:${C.page};font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.page}" style="background:${C.page};"><tr><td align="center" style="padding:16px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.card};border-radius:14px;overflow:hidden;border:1px solid ${C.line};">
  <tr><td align="center" bgcolor="${C.strip}" style="padding:12px;background:${C.strip};"><img src="cid:${EMAIL_LOGO_CID}" alt="NikFoods" width="110" style="display:block;border:0;width:110px;height:auto;font-size:22px;font-weight:800;color:${C.brand};"></td></tr>
  <tr><td style="padding:18px 22px 6px;">
    <div style="font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:${C.alert};">Admin alert</div>
    <div style="font-size:22px;font-weight:800;color:${C.text};margin-top:4px;">Abandoned checkout · ${money(info.total)}</div>
    <div style="font-size:13px;color:${C.muted};margin-top:4px;">${esc(info.leftText)} · ${esc(info.channel)} · ${info.itemCount} item${info.itemCount === 1 ? '' : 's'}</div>
  </td></tr>
  <tr><td style="padding:10px 22px 0;"><div style="background:${C.alertBg};border-radius:10px;padding:10px 12px;font-size:14px;color:${C.alert};font-weight:700;">${esc(info.status)}${info.reason ? `<div style="font-weight:400;margin-top:3px;">${esc(info.reason)}</div>` : ''}</div></td></tr>
  <tr><td style="padding:14px 22px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row('Name', esc(info.name || 'Not given'))}
      ${row('Phone', info.phone ? `<a href="${telHref(info.phone)}" style="color:${C.text};">${esc(info.phone)}</a>` : `<span style="color:${C.muted};font-weight:400;">Not given</span>`)}
      ${row('Email', info.email ? `<a href="mailto:${esc(info.email)}" style="color:${C.text};">${esc(info.email)}</a>` : `<span style="color:${C.muted};font-weight:400;">Not given</span>`)}
      ${row('Address', address)}
      ${info.gateCode ? row('Gate code', esc(info.gateCode)) : ''}
      ${info.instructions ? row('Instructions', esc(info.instructions)) : ''}
    </table>
  </td></tr>
  <tr><td style="padding:10px 22px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemsHtml}
    <tr><td style="padding:12px 0 0;border-top:2px solid ${C.line};font-size:15px;font-weight:800;color:${C.text};">Cart total</td><td align="right" style="padding:12px 0 0;border-top:2px solid ${C.line};font-size:15px;font-weight:800;color:${C.text};">${money(info.total)}</td></tr>
  </table></td></tr>
  <tr><td align="center" style="padding:20px 22px 22px;">
    ${info.phone ? `<a href="${telHref(info.phone)}" style="display:inline-block;background:${C.brand};color:#1A1106;text-decoration:none;font-weight:700;font-size:15px;padding:10px 22px;border-radius:999px;margin:4px;">Call ${esc(info.phone)}</a>` : ''}
    <a href="${esc(info.adminUrl)}" style="display:inline-block;background:${C.panel};color:${C.text};text-decoration:none;font-weight:700;font-size:15px;padding:10px 22px;border-radius:999px;border:1px solid ${C.line};margin:4px;">Open Abandoned Checkout</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}
