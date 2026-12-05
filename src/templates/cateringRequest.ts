import { getSiteUrl } from '@/lib/siteUrl';
import { EMAIL_LOGO_CID } from '@/lib/emailLogo';
import { answerByRole, answerText, formatDay, formatPhone, pickedItems, type CateringAnswer, type CateringContact } from '@/lib/catering';

/** What the team email about a new catering request shows. */
export interface CateringRequestEmailInfo {
  requestNo: string;
  contact: CateringContact;
  eventDate: string;
  answers: CateringAnswer[];
  /** the admin's Catering page (team email only) */
  adminUrl?: string;
}

export type CateringEmailAudience = 'team' | 'customer';

export function getCateringCustomerEmailSubject(): string {
  return 'We got your catering request - NikFoods';
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const lines = (value: string) => escapeHtml(value).replace(/\n/g, '<br>');

export function getCateringRequestEmailSubject(info: Pick<CateringRequestEmailInfo, 'requestNo' | 'contact' | 'eventDate'>): string {
  const who = info.contact.name || info.contact.email || formatPhone(info.contact.phone);
  return `New catering request ${info.requestNo}: ${who}${info.eventDate ? ` - ${formatDay(info.eventDate)}` : ''}`;
}

const C = {
  page: '#F3EBDD',
  card: '#FFFBF5',
  surface: '#FBF1E1',
  line: '#EADBC3',
  text: '#2B1D0E',
  body: '#54442F',
  muted: '#76664F',
  brand: '#F89C35',
  brandText: '#A85A00',
  onBrand: '#1A1106',
  strip: '#1E1409',
  chip: '#FFE7C2',
};

function logoStrip(logoUrl: string, w: number, pad: string): string {
  return `<tr><td align="center" bgcolor="${C.strip}" style="padding:${pad};background:${C.strip};">
    <img src="${logoUrl}" alt="NikFoods" width="${w}" style="display:block;border:0;outline:none;width:${w}px;height:auto;max-width:100%;margin:0 auto;text-align:center;font-family:Arial,sans-serif;font-size:26px;font-weight:800;color:${C.brand};">
  </td></tr>`;
}

const box = (title: string, inner: string) => `<tr><td class="px" bgcolor="${C.card}" style="padding:12px 32px 0;background:${C.card};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.surface}" style="background:${C.surface};border:1px solid ${C.line};border-radius:16px;border-collapse:separate;"><tr><td style="padding:12px 16px;">
      <div style="font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${C.brandText};margin-bottom:6px;">${title}</div>
      ${inner}
    </td></tr></table>
  </td></tr>`;

const row = (label: string, value: string) =>
  `<tr><td valign="top" style="padding:3px 12px 3px 0;font-size:13px;color:${C.muted};white-space:nowrap;">${escapeHtml(label)}</td><td valign="top" style="padding:3px 0;font-size:14px;line-height:20px;color:${C.text};font-weight:600;word-break:break-word;">${value}</td></tr>`;

/**
 * The email the team gets when a customer sends the catering form. Light first, coloured blocks are table cells with a bgcolor,
 * the logo sits on its own dark strip (like the other NikFoods emails). Empty answers are left out.
 */
export function getCateringRequestEmailTemplate(info: CateringRequestEmailInfo, audience: CateringEmailAudience = 'team'): string {
  const forCustomer = audience === 'customer';
  const logoUrl = `cid:${EMAIL_LOGO_CID}`;
  const siteUrl = getSiteUrl();
  const { contact } = info;
  const contactRows = [
    contact.name ? row('Name', escapeHtml(contact.name)) : '',
    contact.phone ? row('Phone', `<a href="tel:+1${contact.phone}" style="color:${C.brandText};">${escapeHtml(formatPhone(contact.phone))}</a>`) : '',
    contact.email ? row('Email', `<a href="mailto:${escapeHtml(contact.email)}" style="color:${C.brandText};">${escapeHtml(contact.email)}</a>`) : '',
  ].join('');

  // event details: every non-menu answer (dates, times, text, address) and the Delivery or pickup choice
  const details = info.answers
    .filter((a) => (a.type !== 'choice' || a.role === 'service') && answerText(a))
    .map((a) => row(a.label, lines(answerText(a))))
    .join('');

  const picks = info.answers
    .filter((a) => a.type === 'choice' && a.role !== 'service' && Array.isArray(a.value) && a.value.length > 0)
    .map(
      (a) => `<div style="margin:0 0 10px;">
        <div style="font-size:13px;font-weight:800;color:${C.text};margin-bottom:4px;">${escapeHtml(a.label)}</div>
        ${(a.value as string[])
          .map((v) => `<div style="font-size:14px;line-height:20px;color:${C.body};padding-left:12px;">&bull; ${escapeHtml(v)}</div>`)
          .join('')}
      </div>`
    )
    .join('');

  const time = answerByRole(info.answers, 'eventTime');
  const when = info.eventDate ? `${formatDay(info.eventDate)}${time ? ` at ${time}` : ''}` : '';
  const firstName = (contact.name || '').trim().split(/\s+/)[0] || '';
  const preview = forCustomer
    ? `We got your catering request${when ? ` for ${when}` : ''}. Here is what you picked.`
    : `${contact.name || 'A customer'} asked for catering${when ? ` on ${when}` : ''}.`;
  const pickCount = pickedItems(info.answers).length;

  return `<!DOCTYPE html>
<html lang="en" style="color-scheme:light dark;supported-color-schemes:light dark;">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(forCustomer ? getCateringCustomerEmailSubject() : getCateringRequestEmailSubject(info))}</title>
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  table { border-collapse:collapse; }
  a { text-decoration:none; }
  @media only screen and (max-width: 620px) {
    .wrap { width:100% !important; border-radius:0 !important; }
    .px { padding-left:16px !important; padding-right:16px !important; }
    .hero-h { font-size:24px !important; line-height:29px !important; }
    .btn a { display:block !important; }
    .outer { padding:0 !important; }
  }
</style>
</head>
<body bgcolor="${C.page}" style="margin:0;padding:0;background:${C.page};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${C.text};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${escapeHtml(preview)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${C.page}" style="background:${C.page};">
<tr><td class="outer" align="center" style="padding:16px 12px;">

<table role="presentation" class="wrap" width="640" cellpadding="0" cellspacing="0" bgcolor="${C.card}" style="width:640px;max-width:640px;background:${C.card};border-radius:24px;overflow:hidden;border:1px solid ${C.line};border-collapse:separate;">
  <tr><td height="5" bgcolor="${C.brand}" style="height:5px;line-height:5px;font-size:1px;background:${C.brand};">&nbsp;</td></tr>
  ${logoStrip(logoUrl, 150, '14px 32px')}

  <tr><td class="px" align="center" bgcolor="${C.card}" style="padding:16px 32px 4px;background:${C.card};">
    <div style="font-size:12px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:${C.brandText};margin-bottom:4px;">Catering request ${escapeHtml(info.requestNo)}</div>
    ${
      forCustomer
        ? `<div class="hero-h" style="font-size:28px;line-height:34px;font-weight:800;color:${C.text};">Thank you${firstName ? `, ${escapeHtml(firstName)}` : ''}!</div>
    <div style="font-size:15px;line-height:22px;color:${C.body};margin-top:4px;">We got your request and will be in touch soon. Here is what you sent us.</div>`
        : `<div class="hero-h" style="font-size:28px;line-height:34px;font-weight:800;color:${C.text};">${escapeHtml(contact.name || 'New request')}</div>
    ${when ? `<div style="font-size:15px;line-height:22px;color:${C.body};margin-top:4px;">Event on <strong style="color:${C.text};">${escapeHtml(when)}</strong></div>` : ''}`
    }
  </td></tr>

  ${box(forCustomer ? 'Your details' : 'Contact', `<table role="presentation" cellpadding="0" cellspacing="0">${contactRows}</table>`)}
  ${details ? box('Event', `<table role="presentation" cellpadding="0" cellspacing="0">${details}</table>`) : ''}
  ${box(forCustomer ? `Your menu picks${pickCount ? ` (${pickCount})` : ''}` : 'Menu picks', picks || `<div style="font-size:14px;color:${C.muted};">No menu items picked.</div>`)}

  ${
    forCustomer
      ? `<tr><td class="px" align="center" bgcolor="${C.card}" style="padding:16px 32px 4px;background:${C.card};">
    <div style="font-size:14px;line-height:21px;color:${C.body};">Questions or changes? Write to <a href="mailto:support@nikfoods.com" style="color:${C.brandText};font-weight:700;">support@nikfoods.com</a></div>
  </td></tr>`
      : `  <tr><td class="px" align="center" bgcolor="${C.card}" style="padding:16px 32px 4px;background:${C.card};">
    <table role="presentation" class="btn" cellpadding="0" cellspacing="0" style="border-collapse:separate;"><tr>
      <td align="center" bgcolor="${C.brand}" style="border-radius:14px;background:${C.brand};border:2px solid ${C.brand};">
        <a href="${escapeHtml(info.adminUrl ?? '')}" style="display:inline-block;padding:10px 30px;font-size:16px;font-weight:800;color:${C.onBrand};border-radius:14px;">Open in admin &rarr;</a>
      </td>
    </tr></table>
  </td></tr>`
  }
  ${logoStrip(logoUrl, 100, '18px 32px 4px')}
  <tr><td class="px" align="center" bgcolor="${C.card}" style="padding:6px 32px 12px;background:${C.card};">
    <div style="font-size:12px;color:${C.muted};">${forCustomer ? 'NikFoods catering' : 'NikFoods team notice'} &middot; <a href="${siteUrl}" style="color:${C.brandText};">nikfoods.com</a></div>
  </td></tr>
</table>

</td></tr>
</table>
</body>
</html>`;
}
