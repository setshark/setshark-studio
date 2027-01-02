// Show overlay settings: how the on-stream overlay looks. Saved in db.overlay (synced to the account with everything
// else) as templates; each set can pick one, otherwise the default template is used. The extension's Overlay tab
// reads the same settings during a show.

export const EFFECTS = [
  ['brackets', 'Corner brackets'], ['glow', 'Soft glow'], ['scan', 'Scanning line'],
  ['fire', 'Fire'], ['gold', 'Gold shimmer'], ['electric', 'Electric'], ['holo', 'Holo rainbow'], ['burst', 'Confetti burst'],
  ['tag', 'Name tag only'], ['none', 'Nothing'],
];
export const TIERS = ['Chase', 'Hit', 'Floor'];
export const STYLES = [['glass', 'Clean glass'], ['score', 'Scoreboard'], ['arcade', 'Arcade'], ['ticker', 'Minimal ticker']];

// On-screen info widgets. x/y = top-left corner as % of the 9:16 stream.
export const WIDGETS = [
  ['odds', 'Next-spot odds'], ['fiar', 'F.I.A.R.'], ['hits', 'Hits left'], ['chases', 'Chases left'],
  ['spots', 'Spots left'], ['pace', 'Chase pace'], ['last', 'Last chase hit'], ['gw', 'Giveaway entries'],
];
// Where viewers can't see: Whatnot's header (top) and chat + buttons (bottom), and on phones the sides. The app fits
// the 9:16 stream to the phone's height, so a narrower phone (iPhone ~19.5:9) loses ~9% each side; tall Androids ~10%.
export const SAFE = { side: 10, top: 9, bottom: 25 };   // % of the stream
// Defaults sit inside the safe area and clear of the held item (middle) and its name tag:
// odds + F.I.A.R. across the top, the three counts in a row under them, the optional three below the name tag.
export const W0 = {
  fiar: { on: true, x: 11, y: 10, when: 'near', within: 1 },
  odds: { on: true, x: 58, y: 10, fmt: 'odds' },
  hits: { on: true, x: 11, y: 21.5 },
  chases: { on: true, x: 38, y: 21.5 },
  spots: { on: true, x: 65, y: 21.5 },
  pace: { on: false, x: 10, y: 40 },
  last: { on: false, x: 68, y: 40 },
  gw: { on: false, x: 68, y: 50 },
};
const OLD_W0 = { odds: [70, 10], hits: [70, 17.5], chases: [70, 25], spots: [70, 32.5], fiar: [3, 10], pace: [3, 18.5], last: [3, 25], gw: [3, 31.5] };

export function newTemplate(name) {
  return {
    name: name || 'My overlay',
    effects: { Chase: 'fire', Hit: 'gold', Floor: 'brackets' },
    nameTag: true, tierTag: true,
    brand: 'setshark', shopName: '', accent: '#14B8A6',
    style: 'glass',
    widgets: JSON.parse(JSON.stringify(W0)),
    mode: 'surprise', pinOnHold: false,
    tuning: { onPct: 65, fall: 'normal', hands: true },
    safeV: 2,
    updated: Date.now(),
  };
}

const uid = () => Math.random().toString(36).slice(2, 10);

// Make sure db.overlay exists and every template has every field (older saves, new widgets).
export function ensureOverlay(db) {
  let changed = false;
  if (!db.overlay || typeof db.overlay !== 'object') { db.overlay = { templates: {}, tOrder: [], def: null }; changed = true; }
  const O = db.overlay;
  O.templates = O.templates || {}; O.tOrder = Array.isArray(O.tOrder) ? O.tOrder : [];
  if (!O.tOrder.length || !O.tOrder.some(id => O.templates[id])) {
    const id = uid(); O.templates[id] = newTemplate('My overlay'); O.tOrder = [id]; O.def = id; changed = true;
  }
  O.tOrder = O.tOrder.filter(id => O.templates[id]);
  for (const id of Object.keys(O.templates)) if (!O.tOrder.includes(id)) O.tOrder.push(id);
  if (!O.templates[O.def]) { O.def = O.tOrder[0]; changed = true; }
  const base = newTemplate();
  for (const t of Object.values(O.templates)) {
    for (const [k, v] of Object.entries(base)) if (t[k] === undefined && k !== 'safeV') { t[k] = JSON.parse(JSON.stringify(v)); changed = true; }
    for (const tier of TIERS) if (!t.effects[tier]) { t.effects[tier] = base.effects[tier]; changed = true; }
    for (const [k] of WIDGETS) {
      if (!t.widgets[k]) { t.widgets[k] = { ...W0[k], s: 1 }; changed = true; }
      if (t.widgets[k].s === undefined) { t.widgets[k].s = 1; changed = true; }
      if (t.widgets[k].fit === undefined) { t.widgets[k].fit = false; changed = true; }
      for (const [kk, vv] of Object.entries(W0[k])) if (t.widgets[k][kk] === undefined) { t.widgets[k][kk] = vv; changed = true; }
    }
    t.tuning = { ...base.tuning, ...(t.tuning || {}) };
    // Boxes still at the first defaults (some past the phone's cut-off edge) move to the safe-area defaults.
    if (t.safeV !== 2) { for (const [k, xy] of Object.entries(OLD_W0)) { const w = t.widgets[k]; if (w && w.x === xy[0] && w.y === xy[1]) { w.x = W0[k].x; w.y = W0[k].y; w.s = 1; } } t.safeV = 2; t.updated = Date.now(); changed = true; }
  }
  return changed;
}
export function addTemplate(db, from) {
  const id = uid();
  db.overlay.templates[id] = from ? { ...JSON.parse(JSON.stringify(from)), name: (from.name || 'Overlay') + ' copy', updated: Date.now() } : newTemplate('New overlay');
  db.overlay.tOrder.push(id);
  return id;
}
// The template a set uses: its own pick, else the default.
export const templateFor = (db, set) => {
  const O = db.overlay; const id = set && set.overlayTpl && O.templates[set.overlayTpl] ? set.overlayTpl : O.def;
  return { id, t: O.templates[id] };
};

// Effect for one row: its own override (row.fx), else its tier's effect.
export const tierOf = r => /chase/i.test(r.type || '') ? 'Chase' : /hit/i.test(r.type || '') ? 'Hit' : 'Floor';
export const effectFor = (t, r) => (r && r.fx) || t.effects[tierOf(r || {})] || 'brackets';

// Live numbers for the widgets, from the set itself (exact, not estimates).
export function setStats(set, dry) {
  const rows = (set && set.rows) || [];
  let spots = 0, left = 0, chases = 0, chasesLeft = 0, hits = 0, hitsLeft = 0;
  for (const r of rows) {
    const q = Math.max(0, parseInt(r.qty, 10) || 0), s = Math.min(q, Math.max(0, parseInt(r.sold, 10) || 0));
    spots += q; left += q - s;
    const tier = tierOf(r);
    if (tier === 'Chase') { chases += q; chasesLeft += q - s; }
    if (tier === 'Hit') { hits += q; hitsLeft += q - s; }
  }
  const sold = spots - left;
  const chasesOut = chases - chasesLeft;
  const p = left ? chasesLeft / left : 0;                        // chance the next spot is a chase
  const fair = chasesLeft ? Math.max(1, Math.round(left / chasesLeft)) : null;   // the fair gap between chases now
  const expected = spots ? Math.round(sold * chases / spots) : 0;
  return { spots, left, sold, chases, chasesLeft, chasesOut, hits, hitsLeft, p, fair, dry: dry || 0, expected };
}
export const oddsText = (p, fmt) => !p ? '—' : fmt === 'pct' ? (p * 100 >= 10 ? Math.round(p * 100) : (p * 100).toFixed(1)) + '%' : '1 in ' + Math.max(1, Math.round(1 / p));
// F.I.A.R. shows by itself once the dry run is within N spots of fair, and stays up while overdue.
export const fiarShows = (w, st) => w.when === 'always' || (st.fair != null && st.dry >= st.fair - (Math.max(0, +w.within || 0)));
