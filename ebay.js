// SetShark Studio: eBay sold prices, read through the Studio extension in the seller's own Chrome.
// The extension fetches eBay's public "Sold items" search page (the same page you'd open yourself);
// this file reads the listings, keeps the sales that are really this item, and averages the recent ones.
import { itemTokens, yearKey } from './inventory.js?v=202612101310';

const pending = new Map();
let seq = 0;
window.addEventListener('message', ev => {
  if (ev.source !== window || !ev.data || ev.data.__ssLive !== 1 || ev.data.type !== 'ebaySoldResult') return;
  const p = pending.get(ev.data.id); if (!p) return;
  pending.delete(ev.data.id); clearTimeout(p.t);
  p.res(ev.data);
});
function askExtension(q) {
  return new Promise(res => {
    const id = 'e' + (++seq) + Date.now().toString(36);
    const t = setTimeout(() => { pending.delete(id); res({ ok: false, error: 'timeout' }); }, 25000);
    pending.set(id, { res, t });
    window.postMessage({ __ssStudioApp: 1, type: 'ebaySold', id, q }, location.origin);
  });
}

export const ebayQuery = item => String(item.search_query || `${item.name || ''} ${item.description || item.desc || ''}`)
  .replace(/\(?\s*cert(ificate)?\s*(no\.?|#|number)?\s*[:#]?\s*[0-9A-Z-]{6,}\)?/ig, ' ')
  .replace(/[^\w\s/.$-]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ')
  .filter((w, i, a) => a.findIndex(x => x.toLowerCase() === w.toLowerCase()) === i && !/^(raw|in|with|and|the)$/i.test(w)).join(' ').slice(0, 120);
export const soldUrl = q => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&LH_Sold=1&LH_Complete=1&_sop=13&_ipg=120`;

/* ---------- reading the page ---------- */
export function parseSold(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  for (const li of doc.querySelectorAll('ul.srp-results > li[data-listingid], ul.srp-results > li.s-item')) {
    const id = li.getAttribute('data-listingid') || '';
    const txt = s => (s && s.textContent || '').replace(/\s+/g, ' ').trim();
    let title = txt(li.querySelector('.s-card__title, .s-item__title, [role="heading"]')) || txt(li.querySelector('.su-styled-text.default.clamped'));
    title = title.replace(/^new listing\s*/i, '').replace(/\s*opens in a new window or tab$/i, '');
    if (!title || /^shop on ebay$/i.test(title)) continue;
    const soldTxt = txt(li.querySelector('.s-card__caption, .s-item__caption, .signal, .s-item__title--tagblock'));
    const m = /sold\s+([A-Za-z]{3,9}\.? \d{1,2},? \d{4})/i.exec(soldTxt) || /sold\s+([A-Za-z]{3,9}\.? \d{1,2},? \d{4})/i.exec(txt(li));
    const date = m ? new Date(m[1].replace('.', '')) : null;
    const priceTxt = txt(li.querySelector('.su-item-card__price, .s-card__price, .s-item__price'));
    if (!/^\$[\d,]+(\.\d{2})?$/.test(priceTxt)) continue;            // skip ranges ("$10 to $20") and other currencies
    const price = +priceTxt.replace(/[$,]/g, '');
    const all = txt(li);
    out.push({ id, title, price, date: date && !isNaN(date) ? date.toISOString().slice(0, 10) : null, bestOffer: /or best offer|best offer accepted/i.test(all), url: id ? `https://www.ebay.com/itm/${id}` : null });
  }
  return out;
}

/* ---------- which sales are really this item ---------- */
const GRADERS = new Set(['pcgs', 'ngc', 'anacs', 'icg', 'cacg', 'psa', 'bgs', 'cgc', 'sgc']);
const isYear = w => /^(1[6-9]|20)\d{2}[a-z]{0,2}$/.test(w);
const isGrade = w => /^(ms|pf|pr|sp|au|xf|ef|vf|vg)\d{1,2}$/.test(w);
const LOT = /\b(lot|lots|set of|bundle|roll|x\s?\d{1,3}|\d{1,3}\s?x|\d{1,3}\s?(pcs|pieces|coins|bars|rounds))\b/i;
export function relevant(item, title) {
  const I = itemTokens(item.name, item.description || item.desc), N = itemTokens(item.name, ''), T = new Set(itemTokens(title, ''));
  const proof = L => L.some(w => w === 'proof' || w === 'pf' || w === 'pr');
  const proofItem = proof(I);
  const TY = new Set([...T].filter(isYear).map(yearKey));
  // a year matches with the same mint mark, or when the title leaves the mint mark out ("2010-W" item, "2010" title)
  const TB = new Set([...T].filter(isYear).map(w => w.replace(/[a-z]+$/, '')));
  const has = w => T.has(w) || (isYear(w) && (TY.has(yearKey(w)) || (proofItem && TY.has(w.replace(/[a-z]+$/, ''))) || (!/[a-z]$/.test(yearKey(w)) && TB.has(w))));
  // years, grades and grader in the item must be in the title
  for (const w of new Set(I)) if ((isYear(w) || isGrade(w) || GRADERS.has(w)) && !has(w)) return false;
  // a title with another year, grade or grader is a different item
  for (const w of T) {
    if (isGrade(w) && !I.includes(w)) return false;
    if (GRADERS.has(w) && !I.includes(w)) return false;
    if (isYear(w)) {
      // A plain year in the item means no mint mark (or P); a title with another mint mark is another coin,
      // except proofs, which are often struck at W or S and listed with or without the letter.
      const base = w.replace(/[a-z]+$/, ''), mk = yearKey(w).slice(base.length);
      const ok = I.some(x => isYear(x) && x.replace(/[a-z]+$/, '') === base && (yearKey(x) === yearKey(w) || !mk || (yearKey(x) === base && proofItem && /^(w|s)$/.test(mk))));
      if (!ok) return false;
    }
  }
  if (proof(I) !== proof([...T])) return false;
  // weights must match: with a unit in the item (oz, g, 1/10), its amounts must all be in the title
  const amounts = [...new Set(I)].filter(w => /^\d+(\/\d+)?$/.test(w) && !isYear(w) && !/^9{2,4}$/.test(w) && w !== '90');
  if ((I.includes('oz') || I.includes('g') || amounts.some(a => a.includes('/'))) && amounts.some(a => !T.has(a))) return false;
  if (LOT.test(title) && !LOT.test(`${item.name} ${item.description || item.desc || ''}`)) return false;
  // most of the item's name words must be in the title
  const nameWords = [...new Set(N)].filter(w => !/^\d+$/.test(w));
  if (nameWords.length) { const hit = nameWords.filter(w => T.has(w)).length; if (hit / nameWords.length < 0.6) return false; }
  return true;
}

/* ---------- the price ---------- */
export function soldStats(sales, now = Date.now()) {
  const DAY = 864e5;
  const within = d => sales.filter(s => s.date && now - Date.parse(s.date) <= d * DAY);
  let use = within(90), days = 90;
  if (use.length < 3) { use = within(180); days = 180; }
  if (!use.length) return null;
  const ps = use.map(s => s.price).sort((a, b) => a - b);
  const median = a => a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  const m = median(ps);
  let kept = use.filter(s => s.price >= m * 0.5 && s.price <= m * 2);
  let estimate, note = '';
  if (use.length === 2 && ps[1] > ps[0] * 2) {
    // Two sales far apart: "Best Offer" listings show the asking price, not what it sold for, so take the lower.
    kept = [use.find(s => s.price === ps[0])]; estimate = ps[0];
    note = `Only 2 sales and far apart (${ps.map(p => '$' + p).join(', ')}); used the lower. Check it.`;
  } else {
    if (!kept.length) kept = use;
    const k = kept.map(s => s.price).sort((a, b) => a - b);
    // A few sales: the median is steadier than the average.
    estimate = k.length >= 4 ? k.reduce((a, b) => a + b, 0) / k.length : median(k);
  }
  const k = kept.map(s => s.price);
  const left = use.length - kept.length;
  const n = kept.length;
  return {
    estimate: Math.round(estimate * 100) / 100, low: Math.min(...k), high: Math.max(...k), basis: 'ebay_sold',
    confidence: n >= 8 ? 'high' : n >= 4 ? 'medium' : 'low',
    note: note || `${n >= 4 ? 'Average' : 'Middle'} of ${n} eBay sold in the last ${days} days${left ? ` (${left} far-off price${left > 1 ? 's' : ''} left out)` : ''}.`,
    count: n, days,
    sources: kept.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 6).map(s => ({ url: s.url, title: s.title, price: s.price, venue: 'eBay sold' + (s.bestOffer ? ' (best offer)' : ''), date: s.date }))
  };
}

// Returns a comp from eBay sold listings, or null when the extension isn't there or too few sales match.
export async function ebayComp(item, { min = 2 } = {}) {
  const q = ebayQuery(item); if (!q) return null;
  const r = await askExtension(q);
  if (!r || !r.ok || !r.html) return null;
  const sales = parseSold(r.html).filter(s => relevant(item, s.title));
  if (sales.length < min) return null;
  const st = soldStats(sales);
  return st && st.count >= 1 ? { ...st, query: q, link: soldUrl(q) } : null;
}
