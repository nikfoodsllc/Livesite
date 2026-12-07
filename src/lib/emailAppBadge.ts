import { APP_PROMO_STORES, PLAY_STORE_URL } from '@/lib/appStore';

/**
 * Apple's black "Download on the App Store" badge (360x120 PNG, shown 120px wide) embedded in the email as an inline image
 * (src="cid:app-store-badge"), the same way as the logo (see lib/emailLogo.ts): Apple Mail hides hosted images until the reader taps
 * "Load External Images", an attached inline image shows right away.
 */
export const APP_STORE_URL = 'https://apps.apple.com/us/app/id6767141830';
export const EMAIL_BADGE_CID = 'app-store-badge';
export const EMAIL_BADGE_FILENAME = 'app-store-badge.png';
export const EMAIL_BADGE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAWgAAAB4CAYAAADfRGj6AAAQAElEQVR4nOydCbxUVRnADw8UcUFNlESxxDWsrHBJiRJTVFILTRQw'+
  'd81dMKHczVxKUQhFUjFD1pAUMzGskCBNTHJJWhAx11ARAQmVBLv/o2d+5513zp17583Mvfe97//7zZt5s9z9fuc739pONYNJkybt'+
  'Ez31+vDDD7dr06bNltHzltHzVuZZCYIgtA5ejx5vRo83osfSSAa+EcnAl6LHnAEDBsxTFdJGpWTChAk9o5WeF73sGz1vpARBEIQ4'+
  'VkWPGZG8vD4S1k+k+WFiAT1lypQ+a9euvSZaSY+4761evVqtWLFCrVy5UkXfV4IgCC2Ztm3bqo4dO6pNN91UbbjhhrHfjTTrx6Kn'+
  'KwYNGjRTJaCsgJ44cWK3SCiPjF4eZr+/Zs0a9eyzz6pnnnlGLV68WL399tvqrbfeUoIgCK2ZTp06qc0331x169ZN7b777uoLX/iC'+
  '72sPRMJ6SCSon4tbVqyAjswZh0bC+e7osQH/I5Qfe+wxNW/ePPXkk08qQRAEIZ711ltPff7zn1d77bWX6tWrl/3R+5GQPjoS0veF'+
  'fhsU0JMnTz41+vGtfCd6VnPnzlVTp05Vy5YtU4IgCEJ6tt12WzV48GDVpUsX81YkXj88KxLSY3zf9wroyKxxWqQ1I5zVunXr1E03'+
  '3aS1ZkEQBKF5tG/fXh133HGqd+/e9tunDhw4cKz73SYCOhLOfaOn+yMB3SDCWRAEoTbsscce6vTTTzeOxbWRJn1gpEk/bH+nkYCe'+
  'NGlSp+hLiyPhvAn/jxs3Ts2cmcjZKAiCIKRk5513VpdffrmKZC7/Lu3QocNO/fr1W24+b3C+P8II59/97ncinAVBEGrIwoUL1f33'+
  '32/+7bR69erh9uclAR05BfeNno7l9UsvvaR+8YtfKEEQBKG23H333VrmQqQgn/yxLNaUBHRkb76K5w8++ECNGjUK16ISBEEQagsJ'+
  'fchcZC9Esvdq85kW0BMmTOgeSW7tUpw9e7Z67bXXlCAIglAfkLkPP1zyD+43fvz4HXmhBXQknM82n4jdWRAEof7g9zM0NDSco58/'+
  '/r8/f1555RX16quvKkEQBKG+IH+N9SJSmo/kuWHKlCk7RP9swT9/+9vflCAIgpANCxYsMC+3iZyFXUlG2ce8IwJaEAQhOyhAZ4ic'+
  'hfu0i553NW+8+OKLShAEQciGF154ofQ6EtDdG6I/2/MPad2UDBUEQRCygZLNVh39bg2R/VkL6CVLlihBEAQhO8g/Wbp0qX6NbEaD'+
  '7sw/dEARBEEQssWSxZ3bmb6C7733nhIEQRCy5d133zUvN8JJqAU03VIEQRCEbHn//ffNSy2g1+eVyQMXBEEQssM4CSPzc/uSgJYO'+
  '3IIgCLliXbvSq3XrlCAUEfq8nXLKKfo1tWT+/Oc/q6JAx+dvfetb+vXEiRPVc889p1oLdBIZNmyYfk0z6t/+9rdKUKVKopF/cMN2'+
  'StBwk++///66+y758DfeeKPKG1dddZX6yle+4v0MHwI39z/+8Q/1yCOPtKqu6127dtVdKeCdd94plID+4he/WNr2v/zlL61KQG+0'+
  '0Ualfafcpgjoj7CsGWtbvYA+7LDD1BlnnKEOPvhg03Ymt80KPvvZz6qvfe1rwc8PPPBA/cwI/KMf/Uj98Ic/lJmRkAkoO5dddpl+'+
  'jRD+4x//qIR0RPdxm1YroLfeemstiPv06dPksyLY49ES7cgbepuxT8BAw83Rs2dPdcQRR0iMu1B3ttpqq5IywWshPTTublCtkP32'+
  '20/985//9ApnMO1n8gyCl/0wjy5duqhPf/rT6uabby595+tf/7q65pprlCAIxcGe9bY6DRozAE0a27dvH/zO/PnzVRGh2NU555yj'+
  'nnrqKTV27Fj93llnnaVnCk888UTwd5tuuqnq0aOH2n333XWaKfZrbNm+mcTee++tOnTooP773/9qm6kLy9lkk03UqlWrvOvcc889'+
  'te3R/T3aFpo/9cixw26++eZq3333VV/60pf0TOHvf/+7dgA2N14fXwN231133VU9//zzel/tAjVx7LTTTmqPPfbQNm+SCajfSwei'+
  'JDVsunXrpn+744476vPDDIjf2a3lmmOO4nhx7PGhvP7663q/UEJCy/zEJz6hvwvPPPOMWrZsmd62L3/5y/r5zTff1Mt49NFHVRo+'+
  '9alPqe23315179699B6vUSLg6aefLh0ve9/Na65Fc94J/eU6fPDBB9X//ve/2PU2RLrmZz7zGf07jjXXyaRJkwpfAK5VCWhukBkz'+
  'Zqh27eJ3G49y3jH2ch933HGHFoTf/e539f8///nPtfB1+0yut9562lY9dOhQfYHbLF68WB1zzDFNhPBFF12kDj/8cJ15iiC24+c5'+
  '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'+
  'AABJRU5ErkJggg==';


/**
 * The black "GET IT ON Google Play" badge (405x120 PNG, shown 135x40), drawn like the one on the website (components/home/AppPromo.tsx)
 * and attached the same way as the App Store badge (src="cid:google-play-badge"). Shown only while Android is switched on in
 * APP_PROMO_STORES (lib/appStore.ts).
 */
export { PLAY_STORE_URL };
export const PLAY_BADGE_CID = 'google-play-badge';
export const PLAY_BADGE_FILENAME = 'google-play-badge.png';
export const PLAY_BADGE_PNG_BASE64 =
  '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' +
  'X5WvSTdJ/ZNmYf5KGO3oEaAoSjgomUEJDgoRqqAoUaFCA2VzKCWUqYIC1ExzQE9Ktm3bliYVdlU/6tTk5OSIoiiKogTBSsvVNGxd' +
  'u3btZjkpv4nVSqY4hxRFUZSiJUkvxvKPLSqWT+VJ59EmTZrYsfeKoiiKYoLqEo0bN3Y/ZGd12qLSoUOHzy1hedV+oGTJjEi4URRF' +
  'UYqOzp07uxN+x7Rv334+G4mKd6VKlbrL+s8u1k8/BnpiKIqiKEoy1CqrW7euc3eXtSjp5dxJiIrlsF9k/Zdo1EzfcL/OdYqiKErx' +
  'o06dOnLNNdck7luCMsSydi1z7uerzV26dOk7rQMW2DssM1jPnj3tbnqKoiiKUrVqVenRo4e7rcNcSzPyVV7dqwLeCy+8UNkyhX1m' +
  '2cqqc5+Wp/RhphWsoiiKUjxhhYKgUI0bLDFZvmvXrlMsH/wP7uM8y6qOHDmyliUqU63NSs5jQ4cOtYviKYqiKMULWmzjmHewBOWH' +
  '3bt3n9GxY8fFyccaa3WPGDEix1riUPu7jvPYrFmzEBxZtWqVKIqiKNkN5i6igevXr+9+eJ4lKM2vvvrqlV7P8W0AMWbMmAN37tw5' +
  '2tq8yP34pEmTZNy4cbJ27VpRFEVRsovKlStLq1atvKKAx1qa0N4Smi2m5/p3Ffoda3XSwfrvYcfP4rBs2TKZPXu2XYWV2kdbtmyx' +
  'K20qiqIo8YfiluXKlbNvFLisV6+enVJSvXr15EOXWuP/39u1azc66DVDiQpYq5YyO3bs6GZt3mO9+MGiKIqiZDWW72SDNd73KV26' +
  '9JNt2rT5NcxzQouKgyUuFS1xucb6Q5dZdxuLoiiKklVYYvKh9d8r1u3FDh06ROpQF1lU3OTm5h5miUtry2lzwu+msRrWm6lubWsL' +
  'SUVRlJhjjdf0bFhmjdnL+d+6P8fafrV9+/brJEX+DwAA//9+dGDQAAAABklEQVQDAHSEAZkky/VYAAAAAElFTkSuQmCC';

/** Whether the emails offer the Android app (follows the website's switch). */
export const EMAIL_SHOWS_PLAY_BADGE: boolean = APP_PROMO_STORES.android;

/** The two store badges side by side (the Google Play one only while Android is on), each a link around its attached picture. */
export function appBadgesHtml(): string {
  const apple = `<a href="${APP_STORE_URL}" style="display:inline-block;margin:0 4px;"><img src="cid:${EMAIL_BADGE_CID}" alt="Download on the App Store" width="120" height="40" style="display:inline-block;border:0;width:120px;height:40px;"></a>`;
  const play = EMAIL_SHOWS_PLAY_BADGE
    ? `<a href="${PLAY_STORE_URL}" style="display:inline-block;margin:0 4px;"><img src="cid:${PLAY_BADGE_CID}" alt="Get it on Google Play" width="135" height="40" style="display:inline-block;border:0;width:135px;height:40px;"></a>`
    : '';
  return apple + play;
}

/** The store badges as a centred block. */
export const APP_BADGE_BLOCK = `<div style="padding:10px 12px 6px;text-align:center;">${appBadgesHtml()}</div>`;

/**
 * Every Communication email carries the store badges. A design that already has a badge keeps it; a badge it lacks is added just
 * above the end of the page (so a design saved with only the App Store badge also gets the Google Play one while Android is on).
 */
export function withAppBadge(html: string): string {
  const hasApple = html.includes(`cid:${EMAIL_BADGE_CID}`) || html.includes('apps.apple.com');
  const hasPlay = html.includes(`cid:${PLAY_BADGE_CID}`) || html.includes('play.google.com');
  let block = '';
  if (!hasApple && !hasPlay) block = APP_BADGE_BLOCK;
  else if (hasApple && !hasPlay && EMAIL_SHOWS_PLAY_BADGE)
    block = `<div style="padding:4px 12px 6px;text-align:center;"><a href="${PLAY_STORE_URL}" style="display:inline-block;"><img src="cid:${PLAY_BADGE_CID}" alt="Get it on Google Play" width="135" height="40" style="display:inline-block;border:0;width:135px;height:40px;"></a></div>`;
  else if (!hasApple && hasPlay)
    block = `<div style="padding:4px 12px 6px;text-align:center;"><a href="${APP_STORE_URL}" style="display:inline-block;"><img src="cid:${EMAIL_BADGE_CID}" alt="Download on the App Store" width="120" height="40" style="display:inline-block;border:0;width:120px;height:40px;"></a></div>`;
  if (!block) return html;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${block}</body>`) : html + block;
}
