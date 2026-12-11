// SetShark Studio: precious-metal content (troy oz) read from item names, with per-item overrides from inventory.
// metalOf(name, desc, item?) → { metal: 'silver'|'gold'|'platinum'|'palladium'|null, ozt: number, how: 'set'|'weight'|'coin'|'' }
//   item.metal: '' (auto) | 'silver' | 'gold' | 'platinum' | 'palladium' | 'none';  item.ozt: troy oz per piece (override)

const G = 31.1034768; // grams per troy oz
const FRAC = s => { const m = /^(\d+)\/(\d+)$/.exec(s); return m ? +m[1] / +m[2] : parseFloat(s); };

function metalWord(t) {
  if (/\bcopper\b|\bclad\b|\bbronze\b|\bbrass\b/.test(t) && !/\b(silver|gold)\b/.test(t)) return 'none';
  if (/\bplatinum\b/.test(t)) return 'platinum';
  if (/\bpalladium\b/.test(t)) return 'palladium';
  if (/\bgold\b|\bkrugerrand\b|\b24k\b|\b22k\b/.test(t)) return 'gold';
  if (/\bsilver\b|\.999\b|\b999\b|\bsterling\b/.test(t)) return 'silver';
  return null;
}

// Weight written in the name: "1 oz", "1/10 oz", "10oz", "2 ozt", "5 g", "1/2 gram", "1 kilo", "quarter pound".
function weightOf(t) {
  let m = /(\d+\/\d+|\d+(?:\.\d+)?)\s*-?\s*(?:troy\s*)?(oz|ozt|ounces?|toz)\b/.exec(t);
  if (m) return FRAC(m[1]);
  m = /(\d+\/\d+|\d+(?:\.\d+)?)\s*-?\s*(g|gr|grams?|gram)\b/.exec(t);
  if (m) return FRAC(m[1]) / G;
  m = /(\d+(?:\.\d+)?)\s*-?\s*(kilo|kilos|kg)\b/.exec(t);
  if (m) return parseFloat(m[1]) * 1000 / G;
  if (/\bkilo\b/.test(t)) return 1000 / G;
  if (/\bquarter\s*(pound|lb)\b/.test(t)) return 4;
  if (/\bhalf\s*(pound|lb)\b/.test(t)) return 8;
  return 0;
}

// US 90% / 40% / 35% silver coins and common 1 oz bullion coins (weight not usually in the name).
function coinOf(t) {
  const y = (/\b(1[789]\d\d|20\d\d)\b/.exec(t) || [])[1]; const yr = y ? +y : 0;
  const old = yr && yr <= 1964;
  if (/\b(morgan|peace|trade)\b.*\bdollar|\b(morgan|peace)\b/.test(t)) return ['silver', 0.7734];
  if (/\bsilver dollar\b|\bcommemorative dollar\b/.test(t)) return ['silver', 0.7734];
  if (/\bseated\b.*\bdollar\b/.test(t)) return ['silver', 0.7734];
  if (/\beisenhower\b|\bike dollar\b/.test(t)) return /\b40%|\bsilver\b|\bs\b/.test(t) && yr >= 1971 && yr <= 1976 ? ['silver', 0.3161] : null;
  if (/\b(walking liberty|walker|franklin|barber|seated)\b.*\bhalf|\b(walking liberty|franklin) half/.test(t)) return ['silver', 0.3617];
  if (/\bkennedy\b/.test(t)) return yr === 1964 ? ['silver', 0.3617] : yr >= 1965 && yr <= 1970 ? ['silver', 0.1479] : null;
  if (/\b(standing liberty|barber|seated)\b.*\bquarter\b/.test(t)) return ['silver', 0.1808];
  if (/\bwashington\b.*\bquarter\b|\bquarter\b.*\bwashington\b/.test(t)) return old ? ['silver', 0.1808] : null;
  if (/\b(mercury|barber|seated)\b.*\bdime\b|\bmercury dime/.test(t)) return ['silver', 0.0723];
  if (/\broosevelt\b.*\bdime\b/.test(t)) return old ? ['silver', 0.0723] : null;
  if (/\bwar nickel|\bsilver nickel|\bjefferson\b.*\b194[2-5]\b|\b194[2-5]\b.*\bjefferson\b/.test(t) && /nickel|jefferson/.test(t)) return ['silver', 0.0563];
  if (/\bsilver eagle\b|\bsilver maple\b|\bbritannia\b|\bkookaburra\b|\bkoala\b|\bphilharmonic\b|\bsilver buffalo\b/.test(t)) return ['silver', 1];
  if (/\blibertad\b/.test(t)) return [/\bgold\b/.test(t) ? 'gold' : 'silver', 1];
  if (/\bkrugerrand\b|\bgold (eagle|buffalo|maple|britannia|philharmonic)\b|\bamerican buffalo\b.*\bgold\b/.test(t)) return ['gold', 1];
  return null;
}

export function metalOf(name, desc, item) {
  if (item && item.metal === 'none') return { metal: null, ozt: 0, how: 'set' };
  const t = (' ' + (name || '') + ' ' + (desc || '') + ' ').toLowerCase().replace(/[“”"]/g, ' ');
  const ov = item && item.ozt !== undefined && item.ozt !== '' && !isNaN(+item.ozt) ? +item.ozt : null;
  const word = item && item.metal ? item.metal : metalWord(t);
  if (ov !== null) return { metal: word && word !== 'none' ? word : 'silver', ozt: ov, how: 'set' };
  if (word === 'none') return { metal: null, ozt: 0, how: '' };
  const w = weightOf(t);
  if (w > 0) return { metal: word || 'silver', ozt: w, how: 'weight' };
  const c = coinOf(t);
  if (c) return { metal: word && word !== c[0] && item && item.metal ? word : c[0], ozt: c[1], how: 'coin' };
  return { metal: word, ozt: 0, how: '' };                    // metal named but no weight found
}

// Totals for a set's rows. rowItem(r) returns the linked inventory item (for overrides) or null.
export function setMetal(rows, rowItem) {
  const tot = {}, left = {}, missing = [];
  for (const r of rows) {
    if (!String(r.name || '').trim()) continue;
    const q = Math.max(0, Math.round(+r.qty || 0)); if (!q) continue;
    const sold = Math.min(q, Math.max(0, Math.round(+r.sold || 0)));
    const m = metalOf(r.name, r.desc, rowItem(r));
    if (!m.metal || !m.ozt) { if (m.metal) missing.push(r.name); continue; }
    tot[m.metal] = (tot[m.metal] || 0) + m.ozt * q;
    left[m.metal] = (left[m.metal] || 0) + m.ozt * (q - sold);
  }
  return { tot, left, missing };
}

export const fmtOz = x => (+x).toLocaleString('en-US', { maximumFractionDigits: x >= 100 ? 1 : x >= 10 ? 2 : 3 }) + ' oz';
