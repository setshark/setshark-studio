// SetShark Studio inventory: pure logic (stock, reservations, auto-build). No DOM here.
//
// Stock model: item.qty = units received in total. Sets link rows to items with row.invId.
//   sold   = sum of Sold on every linked row (any set, finished or not)
//   onHand = qty − sold
//   inSets = sum of (row qty − sold) on linked rows of sets that aren't finished
//   free   = onHand − inSets  (can go negative: more promised to sets than you have)
// So Sold counts typed in the set builder or applied from the live tool update stock with no extra step.

import { newCode } from './labels.js?v=202612312205';
export const CATEGORIES = ['Coins', 'Bullion', 'Currency', 'Cards', 'Collectibles', 'Other'];
const n = v => { const x = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? x : 0; };
const i0 = v => Math.max(0, Math.round(n(v)));
/* ---------- slab cert numbers ----------
   NGC's label barcode is 12 digits: the 7+3 digit cert (8386676-500) followed by 2 more digits, so a barcode
   and the printed number are compared on the cert part. certKey gives one form for comparing. */
export function certFromBarcode(b) {
  const d = String(b || '').replace(/\D/g, '');
  return /^\d{12}$/.test(d) ? `${d.slice(0, 7)}-${d.slice(7, 10)}` : String(b || '').toUpperCase();
}
export const certKey = c => { const t = String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, ''); return /^\d{12}$/.test(t) ? t.slice(0, 10) : t; };
export const hasCert = (list, c) => { const k = certKey(c); return !!k && (list || []).some(x => certKey(x) === k); };
/* ---------- units that hold pieces (a roll of 50 wheat cents) ----------
   item.per = pieces in one unit (blank/1 = the item is the piece). item.unit = what one unit is called ("roll").
   item.piece = what one piece is called in sets ("Wheat cent"). Inventory counts units (rolls, may become 2.6 after
   pieces sell); sets, the picker and auto-build count pieces, at cost and value ÷ per. */
// A hit is anything worth at least this many times the spot price; floors are worth less.
export const HIT_X = 1;
export const CHASE_X = 3;
export const perOf = it => Math.max(1, i0(it && it.per));
export const qtyU = v => Math.max(0, Math.round(n(v) * 1000) / 1000);           // unit counts can be fractional (2.6 rolls)
export const pieceName = it => (it.piece && String(it.piece).trim()) || String(it.name || '').replace(/\b(rolls?|tubes?|bags?|boxes?|lots?|sleeves?)\b(\s+of)?/ig, ' ').replace(/\s+/g, ' ').trim() || it.name || '';
export const pieceCost = it => (it.cost === '' || it.cost === null || it.cost === undefined) ? '' : Math.round(n(it.cost) / perOf(it) * 10000) / 10000;
export const pieceVal = it => (it.val === '' || it.val === null || it.val === undefined) ? '' : Math.round(n(it.val) / perOf(it) * 10000) / 10000;
// Common roll and tube sizes, to fill "pieces per unit" in for you.
export function guessPer(name) {
  const t = String(name || '').toLowerCase();
  if (!/\b(roll|tube)\b/.test(t)) return 0;
  if (/\b(cent|cents|penny|pennies|wheat|wheaties|lincoln|indian head)\b/.test(t)) return 50;
  if (/\b(nickel|nickels|buffalo|jefferson)\b/.test(t)) return 40;
  if (/\b(dime|dimes|mercury|roosevelt)\b/.test(t)) return 50;
  if (/\b(quarter|quarters|washington)\b/.test(t)) return 40;
  if (/\b(half|halves|kennedy|franklin|walking liberty)\b/.test(t)) return 20;
  if (/\b(dollar|dollars|sacagawea|presidential|ike)\b/.test(t)) return 25;
  if (/\b(silver eagle|eagles|maple|britannia|philharmonic)\b/.test(t)) return /\bmaple|philharmonic\b/.test(t) ? 25 : 20;
  return 0;
}
export function fmtUnits(it, units) {
  const per = perOf(it); const u = Math.max(0, units);
  if (per <= 1) return String(Math.round(u * 100) / 100);
  const pcs = Math.round(u * per), whole = Math.floor(pcs / per), rest = pcs - whole * per, unit = it.unit || 'unit';
  return `${whole} ${unit}${whole === 1 ? '' : 's'}${rest ? ` + ${rest}` : ''}`;
}
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
/* ---------- "is this the same item?" ----------
   The scanner words the same thing differently each time ("Adalbert Geiger 5g silver bar" / "5g Adalbert Geiger silver bar"),
   so rows match on meaning, not exact text: the words mostly overlap, and the details that make items different must agree.
   Must agree exactly: years (with mint mark), grades (MS65, PF70), grader, finish/condition words.
   Weights, purity and other numbers: one item's numbers must all appear in the other's (one may leave purity out). */
const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'in', 'with', 'for', 'on', 'fine', 'silver', 'gold', 'coin', 'bar', 'round', 'original', 'sealed', 'capsule', 'card', 'assay', 'germany', 'usa', 'us', 'united', 'states', 'mint', 'piece']);
const STRICT_WORDS = new Set(['proof', 'pf', 'pr', 'bu', 'unc', 'uncirculated', 'burnished', 'reverse', 'colorized', 'colourized', 'gilded', 'antique', 'enamel', 'raw', 'pcgs', 'ngc', 'anacs', 'icg', 'cacg', 'psa', 'bgs', 'cgc', 'sgc', 'ms', 'dmpl', 'pl', 'cameo', 'dcam', 'ucam', 'poor', 'fair', 'good', 'circulated', 'cull', 'damaged', 'cleaned', 'replica', 'copy', 'sealed-box', 'box', 'pack', 'single']);
export function itemTokens(name, desc) {
  let t = (String(name || '') + ' ' + String(desc || '')).toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/\b(\d{4})\s*-\s*([a-z]{1,2})\b/g, '$1$2').replace(/\b(1[6-9]\d{2}|20\d{2})\s+(cc|d|s|p|w|o)\b/g, '$1$2')   // 1921-D, 1921 D -> 1921d
    .replace(/\b(grams?|gr)\b/g, 'g').replace(/\b(ounces?|ozt|troy)\b/g, m => (m === 'troy' ? '' : 'oz'))
    .replace(/(\d)(g|oz|kg)\b/g, '$1 $2')                               // 5g -> 5 g
    .replace(/\b(ms|pf|pr|sp|au|xf|ef|vf|vg)\s*-?\s*(\d{1,2})\b/g, '$1$2')   // MS 65, MS-65 -> ms65
    .replace(/\.(\d{3,4})\b/g, '$1')                                     // .999 -> 999
    .replace(/[^a-z0-9/ ]+/g, ' ');
  return t.split(/\s+/).filter(w => w && !STOP.has(w));
}
const isYear = w => /^(1[6-9]|20)\d{2}[a-z]{0,2}$/.test(w);
export const yearKey = w => w.replace(/p$/, '');   // 1887-P is the plain 1887 (Philadelphia)
const isGrade = w => /^(ms|pf|pr|sp|au|xf|ef|vf|vg)\d{1,2}$/.test(w);
export function sameItem(a, b) {
  const A = itemTokens(a.name, a.desc), B = itemTokens(b.name, b.desc);
  if (!A.length || !B.length) return false;
  const strict = L => [...new Set(L.filter(w => isYear(w) || isGrade(w) || STRICT_WORDS.has(w)))].sort().join(' ');
  if (strict(A) !== strict(B)) return false;
  const nums = L => new Set(L.filter(w => /\d/.test(w) && !isYear(w) && !isGrade(w)));
  const nA = nums(A), nB = nums(B);
  const sub = (x, y) => [...x].every(v => y.has(v));
  if (!(sub(nA, nB) || sub(nB, nA))) return false;
  const amounts = x => [...x].filter(v => !/^9{3,4}$/.test(v));            // weights, denominations (purity left out)
  if ((amounts(nA).length === 0) !== (amounts(nB).length === 0)) return false;     // a weight on one side only
  const jac = (x, y) => { const a = new Set(x), b = new Set(y); const i = [...a].filter(w => b.has(w)).length; return i / (new Set([...a, ...b]).size || 1); };
  // The names must mostly agree (Mercury dime ≠ Roosevelt dime), and everything together must overlap well.
  return jac(itemTokens(a.name, ''), itemTokens(b.name, '')) >= 0.5 && jac(A, B) >= 0.55;
}
export const keyOf = (name, desc) => ((name || '') + '|' + (desc || '')).toLowerCase().replace(/\s+/g, ' ').trim();

export function emptyInv() { return { items: {}, order: [] }; }
export function newItem(d = {}) {
  const t = Date.now();
  return { id: uid(), code: newCode(), name: '', desc: '', cat: '', tags: '', qty: 0, cost: '', val: '', loc: '', notes: '', photo: null, comp: null, added: t, updated: t, ...d };
}

export function stock(inv, sets) {
  // Counts are in pieces (for a roll item: single coins); onHandU / freeU are the same in units (rolls).
  const out = {};
  for (const id of inv.order) out[id] = { sold: 0, inSets: 0, sets: [], per: perOf(inv.items[id]) };
  for (const s of Object.values(sets || {})) {
    for (const r of s.rows || []) {
      const st = r.invId && out[r.invId];
      if (!st) continue;
      const q = i0(r.qty), sold = Math.min(i0(r.sold), q);
      st.sold += sold;
      if (!s.done) { st.inSets += q - sold; if (q - sold > 0 && !st.sets.includes(s.name)) st.sets.push(s.name); }
    }
  }
  // A set row with a bigger qty than its linked inventory line (same coin split over several lines, e.g. one
  // line per slab) takes the extra from the other lines of the same item: same name/grade/weight, same pieces per unit.
  const cap = id => Math.round(qtyU(inv.items[id].qty) * out[id].per);
  const spare = id => cap(id) - out[id].sold - out[id].inSets;
  for (const id of inv.order) {
    let over = -spare(id);
    if (over <= 0 || !inv.items[id]) continue;
    const it = inv.items[id];
    const twins = inv.order.filter(o => o !== id && inv.items[o] && !inv.items[o].noSets && out[o].per === out[id].per
      && spare(o) > 0 && (keyOf(inv.items[o].name, inv.items[o].desc) === keyOf(it.name, it.desc) || sameItem(inv.items[o], it)));
    for (const o of twins) {
      if (over <= 0) break;
      const st = out[id], tw = out[o];
      const m = Math.min(over, spare(o));
      const mi = Math.min(m, st.inSets), ms = m - mi;           // move promised pieces first, then sold ones
      st.inSets -= mi; tw.inSets += mi; st.sold -= ms; tw.sold += ms; over -= m;
      for (const nm of st.sets) if (!tw.sets.includes(nm)) tw.sets.push(nm);
      (st.sharedWith = st.sharedWith || []).push(o); (tw.sharedWith = tw.sharedWith || []).push(id);
    }
  }
  for (const id of inv.order) {
    const it = inv.items[id], st = out[id];
    st.onHand = Math.round(qtyU(it.qty) * st.per) - st.sold;
    st.free = st.onHand - st.inSets;
    st.onHandU = st.onHand / st.per; st.freeU = st.free / st.per; st.noSets = !!it.noSets;
  }
  return out;
}
export function invTotals(inv, st) {
  const t = { items: 0, units: 0, cost: 0, val: 0, free: 0, inSets: 0, short: 0 };
  for (const id of inv.order) {
    const it = inv.items[id], s = st[id];
    if (!it || (!it.name && !i0(it.qty))) continue;
    t.items++;
    const u = Math.max(0, s.onHandU);
    t.units += u; t.cost += u * n(it.cost); t.val += u * (n(it.val) || n(it.cost));
    if (!it.noSets) t.free += Math.max(0, s.freeU); t.inSets += s.inSets / s.per;
    if (s.free < 0) t.short++;
  }
  return t;
}

// Add a scanned (or typed) item: same name + description adds to that item's quantity.
export function addToInv(inv, d) {
  const k = keyOf(d.name, d.desc);
  const all = inv.order.map(id => inv.items[id]).filter(Boolean);
  const hit = all.find(it => keyOf(it.name, it.desc) === k && k !== '|') || (d.fuzzy !== false && k !== '|' ? all.find(it => it.name && sameItem(it, d)) : null);
  if (hit) {
    // Same slab again (its cert is already on this row): never count it twice.
    if (d.cert && hasCert(hit.certs, d.cert)) return { item: hit, merged: true, repeat: true };
    const add = qtyU(d.qty) || 1, had = qtyU(hit.qty);
    if (d.cost !== '' && d.cost !== undefined && d.cost !== null) {
      // Average the cost over everything received, so true-cost purchases blend in correctly.
      hit.cost = hit.cost === '' || !had ? n(d.cost) : Math.round(((had * n(hit.cost)) + add * n(d.cost)) / (had + add) * 100) / 100;
    }
    hit.qty = had + add;
    if (d.cert) hit.certs = [...new Set([...(hit.certs || []), String(d.cert).toUpperCase()])];
    if (hit.val === '' && d.val !== '' && d.val !== undefined) hit.val = d.val;
    if (!hit.photo && d.photo) hit.photo = d.photo;
    if (!hit.photoBack && d.photoBack) hit.photoBack = d.photoBack;
    if (d.comp) hit.comp = d.comp;
    hit.updated = Date.now();
    return { item: hit, merged: true };
  }
  const it = newItem({ name: d.name || '', desc: d.desc || '', cat: d.cat || guessCat(d.name + ' ' + (d.desc || '')), qty: qtyU(d.qty) || 1, per: d.per || guessPer(d.name) || '', unit: d.unit || (guessPer(d.name) ? (/tube/i.test(d.name) ? 'tube' : 'roll') : ''), cost: d.cost ?? '', val: d.val ?? '', photo: d.photo || null, ...(d.photoBack ? { photoBack: d.photoBack } : {}), comp: d.comp || null, certs: d.cert ? [String(d.cert).toUpperCase()] : [] });
  inv.items[it.id] = it; inv.order.unshift(it.id);
  return { item: it, merged: false };
}

export function guessCat(t) {
  t = String(t || '').toLowerCase();
  if (/\b(note|bill|currency|certificate|federal reserve)\b/.test(t)) return 'Currency';
  if (/\b(bar|round|oz|bullion|ingot)\b/.test(t) && !/\b(proof|ms\d|pf\d|pr\d|pcgs|ngc)\b/.test(t)) return 'Bullion';
  if (/\b(cent|penny|nickel|dime|quarter|half|dollar|eagle|morgan|peace|coin|maple|libertad|krugerrand|sovereign)\b/.test(t)) return 'Coins';
  if (/\b(card|psa|bgs|cgc|pokemon|pokémon|rookie|tcg)\b/.test(t)) return 'Cards';
  if (/\b(funko|figure|figurine|toy|pin|pins|comic|cartridge|nes|snes|memorabilia|autograph|signed photo|lego|hot wheels|collectible|collectibles|veefriends|challenge coin|medal|token|display)\b/.test(t)) return 'Collectibles';
  return '';
}

/* ---------- filters built from the stock itself ----------
 Only traits that some item actually has are offered, so a coin seller and a card seller see different filters. */
const TRAITS = [
  ['Graded', /\b(pcgs|ngc|anacs|icg|cac|psa|bgs|beckett|cgc|sgc|tag)\b|\bslab(bed)?\b|\bgraded\b/i],
  ['Proof', /\bproof\b|\bpf\s?\d{2}|\bpr\s?\d{2}|reverse proof/i],
  ['Gold', /\bgold\b/i], ['Silver', /\bsilver\b/i], ['Platinum', /\bplatinum\b/i], ['Palladium', /\bpalladium\b/i], ['Copper', /\bcopper\b/i],
  ['Sealed', /\bsealed\b|\bbooster\b|\betb\b|elite trainer|\bbox\b|\bpack\b|\btin\b/i],
  ['Autograph', /\bauto(graph)?\b|\bsigned\b/i], ['Rookie', /\brookie\b|\brc\b/i], ['Numbered', /\bnumbered\b|\bserial(ed)?\b/i],
  ['Bullion', /\bbullion\b|\bbar\b|\bround\b|\bingot\b/i]
];
const GRADERS = ['PCGS', 'NGC', 'ANACS', 'ICG', 'CAC', 'PSA', 'BGS', 'CGC', 'SGC'];
export function traitsOf(it) {
  const t = `${it.name || ''} ${it.desc || ''}`;
  const out = TRAITS.filter(([, rx]) => rx.test(t)).map(([k]) => k);
  for (const g of GRADERS) if (new RegExp('\\b' + g + '\\b', 'i').test(t)) out.push(g);
  if (!out.includes('Graded') && /\braw\b|\bungraded\b/i.test(t)) out.push('Raw');
  for (const tag of String(it.tags || '').split(',').map(x => x.trim()).filter(Boolean)) if (!out.includes(tag)) out.push(tag);
  return out;
}
export const BANDS = [[0, 5, 'Under $5'], [5, 20, '$5–20'], [20, 50, '$20–50'], [50, 100, '$50–100'], [100, 250, '$100–250'], [250, 1000, '$250–1,000'], [1000, Infinity, '$1,000+']];
export const valueOf = it => n(it.val) || n(it.cost);
export const bandOf = it => { const v = valueOf(it); if (!v) return 'No value'; const b = BANDS.find(([lo, hi]) => v >= lo && v < hi); return b ? b[2] : 'No value'; };
export const STOCK_STATES = ['Free to use', 'In sets', 'Short', 'Out of stock', 'Kept out of sets'];
export function stockStates(st) {
  const out = [];
  if (st.free > 0 && !st.noSets) out.push('Free to use');
  if (st.inSets > 0) out.push('In sets');
  if (st.free < 0) out.push('Short');
  if (st.onHand <= 0) out.push('Out of stock');
  if (st.noSets) out.push('Kept out of sets');
  return out;
}
// What each filter group can offer, with counts, from the current stock.
export function filterOptions(inv, st) {
  const groups = { cat: new Map(), band: new Map(), trait: new Map(), stock: new Map(), loc: new Map() };
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  for (const id of inv.order) {
    const it = inv.items[id]; if (!it || !it.name) continue;
    bump(groups.cat, it.cat || 'Uncategorized');
    bump(groups.band, bandOf(it));
    traitsOf(it).forEach(t => bump(groups.trait, t));
    stockStates(st[id]).forEach(s => bump(groups.stock, s));
    if (it.loc) bump(groups.loc, it.loc);
  }
  const bandOrder = [...BANDS.map(b => b[2]), 'No value'];
  return {
    cat: [...groups.cat].sort((a, b) => b[1] - a[1]),
    band: [...groups.band].sort((a, b) => bandOrder.indexOf(a[0]) - bandOrder.indexOf(b[0])),
    trait: [...groups.trait].sort((a, b) => b[1] - a[1]),
    stock: STOCK_STATES.filter(s => groups.stock.has(s)).map(s => [s, groups.stock.get(s)]),
    loc: [...groups.loc].sort((a, b) => a[0].localeCompare(b[0]))
  };
}
// f = {q, cat:[], band:[], trait:[], stock:[], loc:[]}: OR within a group, AND across groups.
export function matches(it, st, f) {
  if (!it) return false;
  const q = (f.q || '').toLowerCase().trim();
  if (q && !(`${it.name} ${it.desc} ${it.cat} ${it.loc} ${it.tags || ''} ${(it.certs || []).join(' ')}`).toLowerCase().includes(q)) return false;
  if (f.cat && f.cat.length && !f.cat.includes(it.cat || 'Uncategorized')) return false;
  if (f.band && f.band.length && !f.band.includes(bandOf(it))) return false;
  if (f.trait && f.trait.length) { const t = traitsOf(it); if (!f.trait.some(x => t.includes(x))) return false; }
  if (f.stock && f.stock.length) { const s = stockStates(st); if (!f.stock.some(x => s.includes(x))) return false; }
  if (f.loc && f.loc.length && !f.loc.includes(it.loc)) return false;
  return true;
}

// Fold a deleted set's sold counts into stock so on-hand doesn't jump back up.
export function bakeSold(inv, set) {
  for (const r of set.rows || []) {
    const it = r.invId && inv.items[r.invId];
    if (it) it.qty = qtyU(qtyU(it.qty) - Math.min(i0(r.sold), i0(r.qty)) / perOf(it));
  }
}

/* ---------------- auto-build ----------------
 opts: spots, price, fee ('coin'|'std'), st (sell-through %), margin (profit goal %), hits, chases,
       cats (array or empty = all), onlyFree (bool), seed (number, for Shuffle)
 Budget: cost the set may recover so that, at this spot price and sell-through, profit ≥ goal.
   sold = spots × st;  net = sold × (price × keep − 0.30);  recover ≤ net / (1 + goal)
   recover = all hits' cost + cost of the floors that sell (unsold floors go back to stock).
 Floors: cheapest stock worth less than the spot price. Hits: worth ≥ the spot price (HIT_X); chases: worth ≥ 3× price.
 Hits are picked to use the hit budget evenly (chases get up to 60% of it), never overspending. */
export const PROC_PCT = 0.029, PROC_FIX = 0.30, FEES = { coin: 0.04, std: 0.08 };

function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; }

export function autoBuild(inv, sets, opts) {
  const o = { spots: 100, price: 25, fee: 'coin', st: 85, margin: 15, hits: 10, chases: 3, floorMix: 3, cats: [], only: null, onlyFree: true, seed: 1, basis: 'value', ...opts };
  const rand = rng(o.seed);
  const spots = i0(o.spots), price = n(o.price), tierP = Math.max(1, Math.floor(n(o.price))), hitsWanted = Math.min(i0(o.hits), spots), chasesWanted = Math.min(i0(o.chases), hitsWanted);
  const warn = [];
  if (!spots || !price) return { rows: [], warn: ['Enter spots and a spot price.'] };
  const keep = 1 - (FEES[o.fee] ?? 0.04) - PROC_PCT;
  const st = Math.min(100, Math.max(1, n(o.st) || 100)) / 100;
  const sold = Math.max(1, Math.round(spots * st));
  const net = sold * (price * keep - PROC_FIX);
  const budget = net / (1 + n(o.margin) / 100);

  const S = stock(inv, sets);
  const pool = inv.order.map(id => inv.items[id]).filter(it => it && it.name && !it.noSets && (!o.cats.length || o.cats.includes(it.cat || 'Other')) && (!o.only || o.only.has(it.id)))
    .map(it => { const pc = n(pieceCost(it)), pv = n(pieceVal(it)) || pc; return { it, cost: o.basis === 'cost' ? pc : pv, val: pv, left: Math.max(0, o.onlyFree ? S[it.id].free : S[it.id].onHand) }; })
    .filter(x => x.left > 0 && (x.cost > 0 || x.val > 0));
  if (!pool.length) return { rows: [], warn: ['No stock to build from. Add items with a cost or value first' + (o.cats.length || o.only ? ', or loosen the filters.' : '.')] };

  // Floors first: cheapest items worth less than the spot price.
  const floorsWanted = spots - hitsWanted;
  const floorPool = pool.filter(x => x.val < tierP).sort((a, b) => a.cost - b.cost || b.left - a.left);
  const take = new Map(); // id -> {qty, type}
  const put = (x, type, q) => { const k = x.it.id + ':' + type; const t = take.get(k) || { x, type, qty: 0 }; t.qty += q; take.set(k, t); x.left -= q; };
  // Spread floors over the cheapest few items (floorMix), then top up from the next cheapest.
  let floorsGot = 0;
  const mix = floorPool.slice(0, Math.max(1, i0(o.floorMix) || 1));
  let need = floorsWanted;
  for (let k = 0; k < mix.length && need > 0; k++) {
    const share = Math.ceil(need / (mix.length - k));
    const q = Math.min(mix[k].left, share);
    if (q > 0) { put(mix[k], 'Floor', q); floorsGot += q; need -= q; }
  }
  for (const x of floorPool) {
    if (floorsGot >= floorsWanted) break;
    const q = Math.min(x.left, floorsWanted - floorsGot);
    if (q > 0) { put(x, 'Floor', q); floorsGot += q; }
  }
  if (floorsGot < floorsWanted) warn.push(`Only ${floorsGot} floor items worth under $${price} are available; ${floorsWanted - floorsGot} spots are short.`);
  const floorUnits = [...take.values()].filter(t => t.type === 'Floor');
  const floorCost = floorUnits.reduce((a, t) => a + t.qty * t.x.cost, 0);
  const avgFloor = floorsGot ? floorCost / floorsGot : 0;
  const floorsSold = Math.max(0, Math.min(floorsGot, sold - hitsWanted));
  let hitBudget = budget - floorsSold * avgFloor;
  if (hitBudget <= 0) warn.push('Floors alone use up the budget at this price. Raise the spot price, lower the profit goal or use cheaper floors.');

  // Hits and chases within the budget.
  const units = () => pool.filter(x => x.left > 0);
  const pick = (cands, target, maxCost) => {
    const ok = cands.filter(x => x.cost <= maxCost + 1e-9);
    if (!ok.length) return null;
    ok.sort((a, b) => Math.abs(a.cost - target) - Math.abs(b.cost - target) || b.val - a.val);
    return ok[Math.min(ok.length - 1, Math.floor(rand() * Math.min(3, ok.length)))];
  };
  let remaining = Math.max(0, hitBudget), left = hitsWanted;
  const minCost = () => { const c = units().filter(x => x.val >= tierP).map(x => x.cost); return c.length ? Math.min(...c) : 0; };
  let chasesGot = 0, hitsGot = 0;
  const chaseShare = Math.max(0, hitBudget) * 0.6;
  for (let k = 0; k < chasesWanted; k++) {
    const maxCost = remaining - (left - 1) * minCost();
    const cands = units().filter(x => x.val >= tierP * CHASE_X);
    const x = pick(cands.length ? cands : units().filter(x => x.val >= tierP * HIT_X), chaseShare / chasesWanted, maxCost);
    if (!x) break;
    put(x, 'Chase', 1); remaining -= x.cost; left--; chasesGot++;
  }
  if (chasesGot < chasesWanted) warn.push(`Only ${chasesGot} of ${chasesWanted} chases fit the budget or stock.`);
  for (let k = left; k > 0; k--) {
    const maxCost = remaining - (k - 1) * minCost();
    let cands = units().filter(x => x.val >= tierP * HIT_X);
    if (!cands.length) cands = units().filter(x => x.val >= tierP);
    // Keep chase items as chases only (one row per item reads cleaner on Whatnot), unless nothing else fits.
    const notChase = cands.filter(x => !take.has(x.it.id + ':Chase'));
    if (notChase.some(x => x.cost <= maxCost + 1e-9)) cands = notChase;
    const x = pick(cands, remaining / k, maxCost);
    if (!x) break;
    put(x, 'Hit', 1); remaining -= x.cost; hitsGot++;
  }
  const short = hitsWanted - chasesGot - hitsGot;
  if (short > 0) warn.push(`${short} hit${short > 1 ? 's' : ''} didn't fit the budget or stock. Lower the hit count, raise the price or add stock.`);

  if (hitBudget > 0 && remaining > hitBudget * 0.2 && remaining > price) warn.push(`$${Math.round(remaining)} of the hit budget is unused (not enough pricier stock). Add hits, or the set will run above your profit goal.`);
  // Short on hits: fill with more floors so the spot count stays right.
  let spare = spots - floorsGot - chasesGot - hitsGot;
  for (const x of floorPool) { if (spare <= 0) break; const q = Math.min(x.left, spare); if (q > 0) { put(x, 'Floor', q); spare -= q; } }

  const order = { Chase: 0, Hit: 1, Floor: 2 };
  // One row per item: if an item ended up under two types, it goes under the higher one.
  const byItem = new Map();
  for (const t of take.values()) {
    if (!t.qty) continue;
    const b = byItem.get(t.x.it.id);
    if (!b) byItem.set(t.x.it.id, { ...t });
    else { b.qty += t.qty; if (order[t.type] < order[b.type]) b.type = t.type; }
  }
  const rows = [...byItem.values()]
    .sort((a, b) => order[a.type] - order[b.type] || b.x.val - a.x.val)
    .map(t => ({ invId: t.x.it.id, name: perOf(t.x.it) > 1 ? pieceName(t.x.it) : t.x.it.name, desc: t.x.it.desc, qty: t.qty, cost: pieceCost(t.x.it), val: pieceVal(t.x.it), type: t.type }));
  return { rows, warn, budget, hitBudget, opts: o };
}

/* ---------- swap one item in a set for another from stock ----------
   Alternatives: usable in sets, enough free stock for the row's quantity, same tier as the row
   (floor under the spot price, hit at or over it, chase well over it), closest in value first. */
export function swapOptions(inv, sets, row, { price = 0, exclude = new Set(), onlyFree = true, limit = 6 } = {}) {
  const S = stock(inv, sets);
  const want = n(row.val) || n(row.cost), qty = Math.max(1, i0(row.qty));
  const fp = Math.floor(price); const tierOk = pv => !fp ? true : row.type === 'Floor' ? pv < fp : row.type === 'Chase' ? pv >= fp * 2 : pv >= fp;
  return inv.order.map(id => inv.items[id])
    .filter(it => it && it.name && !it.noSets && it.id !== row.invId && !exclude.has(it.id))
    .map(it => { const pc = n(pieceCost(it)), pv = n(pieceVal(it)) || pc; return { it, pc, pv, left: onlyFree ? S[it.id].free : S[it.id].onHand }; })
    .filter(x => x.left >= qty && (x.pv > 0 || x.pc > 0) && tierOk(x.pv))
    .sort((a, b) => Math.abs(a.pv - want) - Math.abs(b.pv - want))
    .slice(0, limit);
}
export const swapRow = (row, it) => ({ ...row, invId: it.id, name: perOf(it) > 1 ? pieceName(it) : it.name, desc: it.desc, cost: pieceCost(it), val: pieceVal(it) });

// A small menu under a button: alternatives to pick from, plus extra actions.
export function swapMenu(h, anchor, opts, onPick, extras = []) {
  document.querySelectorAll('.swapmenu').forEach(m => m.remove());
  const money = x => '$' + (+x).toLocaleString('en-US', { minimumFractionDigits: +x % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const m = h('div', { class: 'swapmenu', role: 'menu' },
    h('div', { class: 'note', style: 'padding:4px 8px' }, opts.length ? 'Swap for (closest value first):' : 'Nothing else in stock fits this spot.'),
    ...opts.map(o => h('button', { class: 'swapopt', role: 'menuitem', onclick: () => { m.remove(); onPick(o.it); } },
      h('span', { style: 'flex:1;min-width:0;text-align:left' }, h('b', {}, perOf(o.it) > 1 ? pieceName(o.it) : o.it.name), o.it.desc ? h('span', { class: 'note' }, ' · ' + o.it.desc) : ''),
      h('span', { class: 'note' }, `${money(o.pv)} · ${o.left} free`))),
    ...extras.map(x => h('button', { class: 'swapopt extra', role: 'menuitem', onclick: () => { m.remove(); x.run(); } }, x.label)));
  const r = anchor.getBoundingClientRect();
  m.style.top = (window.scrollY + r.bottom + 4) + 'px';
  m.style.left = Math.max(8, Math.min(window.scrollX + r.right - 360, window.innerWidth - 370)) + 'px';
  document.body.append(m);
  const off = e => { if (!m.contains(e.target) && e.target !== anchor) { m.remove(); document.removeEventListener('mousedown', off); } };
  setTimeout(() => document.addEventListener('mousedown', off), 0);
}
