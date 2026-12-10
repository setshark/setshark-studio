// SetShark Studio: learnings from your own buyer SetShark history (its backup file). Pure logic + the page.
//
// Backup format (buyer SetShark ≥ 7.9, from its code): {app:'ChaseCast', at, data:{sst1:'<JSON string>', ...}}.
// sst1.hist is a list of pull rows {chase, p, wait, paid, ev, t, bids} with an end marker {end:true, seller, set, at}
// after each finished set. p = chance of a chase on that spot at the time (so Σp = hits fair odds expected),
// ev = average value of what was left in the set just before that spot, paid = price paid for the spot.
// Only per-set summaries are kept here. The history has no buyer names; nothing from S.pulls (which can) is read.

const med = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;

export function parseBackup(text) {
  let j; try { j = JSON.parse(text); } catch { throw new Error('That file isn\'t JSON.'); }
  const raw = j && j.data && j.data.sst1;
  if (!raw) throw new Error('That isn\'t a SetShark backup (no saved sets in it).');
  let S; try { S = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw new Error('The saved sets in that backup can\'t be read.'); }
  const hist = Array.isArray(S.hist) ? S.hist : [];
  const sets = [];
  let rows = [];
  for (const r of hist) {
    if (r && r.end) { if (rows.length) sets.push(summarize(rows, r)); rows = []; }
    else if (r) rows.push(r);
  }
  return { at: j.at || null, sets };
}

export function summarize(rows, end) {
  const n = rows.length, hits = rows.filter(r => r.chase).length;
  const exp = rows.reduce((a, r) => a + (typeof r.p === 'number' && r.p > 0 && r.p < 1 ? r.p : 0), 0);
  const paid = rows.map(r => r.paid).filter(v => typeof v === 'number' && v > 0);
  const ev = rows.map(r => r.ev).filter(v => typeof v === 'number' && v >= 0);
  const pairs = rows.filter(r => typeof r.paid === 'number' && r.paid > 0 && typeof r.ev === 'number');
  const waits = rows.map(r => r.wait).filter(v => typeof v === 'number' && v > 0 && v < 30 * 60e3);
  const ts = rows.map(r => r.t).filter(Boolean);
  return {
    seller: String(end.seller || '').trim() || 'Unknown seller', set: String(end.set || '').trim(), at: end.at || (ts.length ? Math.max(...ts) : null),
    spots: n, hits, expHits: exp || null,
    avgPaid: avg(paid), avgEv: avg(ev),
    valueRatio: pairs.length ? pairs.reduce((a, r) => a + r.ev, 0) / pairs.reduce((a, r) => a + r.paid, 0) : null,
    secPerSpot: med(waits) != null ? med(waits) / 1000 : null,
    minutes: ts.length > 1 ? (Math.max(...ts) - Math.min(...ts)) / 60e3 : null
  };
}

// Totals over sets: odds, prices, value for money, pace.
export function rollup(sets) {
  const s = sets.filter(x => x.spots > 0);
  const spots = s.reduce((a, x) => a + x.spots, 0), hits = s.reduce((a, x) => a + x.hits, 0);
  const exp = s.reduce((a, x) => a + (x.expHits || 0), 0);
  const w = (k) => { const v = s.filter(x => x[k] != null); const sp = v.reduce((a, x) => a + x.spots, 0); return sp ? v.reduce((a, x) => a + x[k] * x.spots, 0) / sp : null; };
  return { sets: s.length, spots, hits, oneIn: hits ? spots / hits : null, luck: exp ? hits / exp : null, avgPaid: w('avgPaid'), avgEv: w('avgEv'), valueRatio: w('valueRatio'), secPerSpot: med(s.map(x => x.secPerSpot).filter(v => v != null)) };
}

export function bySeller(sets) {
  const m = new Map();
  for (const x of sets) { const k = x.seller.toLowerCase(); if (!m.has(k)) m.set(k, { seller: x.seller, sets: [] }); m.get(k).sets.push(x); }
  return [...m.values()].map(g => ({ seller: g.seller, last: Math.max(...g.sets.map(x => x.at || 0)), ...rollup(g.sets) }));
}

// Merge a new import into what's saved (same seller + set + time = same set).
export function mergeSets(old, add) {
  const key = x => `${x.seller}|${x.set}|${x.at}|${x.spots}`;
  const have = new Set(old.map(key));
  const out = old.slice(); let added = 0;
  for (const x of add) if (!have.has(key(x))) { out.push(x); added++; }
  out.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { sets: out, added };
}

/* ---------------- page ---------------- */
const $2 = x => x == null ? '—' : '$' + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = x => x == null ? '—' : Math.round(x * 100) + '%';
const odds = x => x == null ? '—' : '1 in ' + (x < 10 ? x.toFixed(1) : Math.round(x));
const pace = x => x == null ? '—' : x < 90 ? Math.round(x) + ' s/spot' : (x / 60).toFixed(1) + ' min/spot';

export function insightsPage(ctx) {
  const { db, h, persist, toast } = ctx;
  const L = db.learn || (db.learn = { sets: [], importedAt: null });
  const U = ctx.ui; U.sort = U.sort || 'spots'; U.days = U.days ?? 0;
  const cutoff = U.days ? Date.now() - U.days * 864e5 : 0;
  const sets = L.sets.filter(x => !cutoff || (x.at || 0) >= cutoff);
  const R = rollup(sets);
  const importBtn = h('button', { class: 'btn primary', onclick: () => ctx.pickFile('.json', text => {
    try {
      const b = parseBackup(text);
      const m = mergeSets(L.sets, b.sets);
      L.sets = m.sets; L.importedAt = Date.now();
      persist(true); ctx.render();
      toast(m.added ? `Imported ${m.added} finished set${m.added > 1 ? 's' : ''} from SetShark.` : 'No new sets in that backup.');
    } catch (e) { toast(e.message); }
  }) }, L.sets.length ? 'Import a newer backup' : 'Import SetShark backup');

  const head = h('div', { class: 'row' },
    h('b', { style: 'font-size:15px;margin-right:4px' }, 'Insights'),
    h('span', { class: 'note' }, 'From the sets your buyer SetShark has tracked'),
    h('span', { style: 'flex:1' }),
    h('div', { class: 'seg' }, ...[[0, 'All time'], [90, '90 days'], [30, '30 days']].map(([d, l]) => h('button', { class: U.days === d ? 'on' : '', onclick: () => { U.days = d; ctx.render(); } }, l))),
    importBtn);

  if (!L.sets.length) {
    return h('div', { class: 'wrap' }, h('div', { class: 'main', style: 'flex-basis:100%' }, head,
      h('div', { class: 'card' },
        h('h3', {}, 'Bring in what you\'ve learned as a buyer'),
        h('div', { class: 'note' }, 'SetShark saves a backup after every finished set: Downloads → ChaseCast → ChaseCast-backup.json (or use Back up data in SetShark). Import it here to see the odds, prices, value and pace of the sets you\'ve watched, by seller.'),
        h('div', { class: 'note', style: 'margin-top:6px' }, 'Only per-set totals are kept here. The history has no buyer names, and nothing leaves this browser.'))));
  }

  const tile = (l, v, f) => h('div', {}, h('div', { class: 'l' }, l), h('div', { class: 'v' }, v), h('div', { class: 'l' }, f));
  const tiles = h('div', { class: 'invtiles' },
    tile('Average odds', odds(R.oneIn), `${R.hits} hits in ${R.spots.toLocaleString()} spots`),
    tile('Hits vs fair odds', R.luck == null ? '—' : R.luck.toFixed(2) + '×', R.luck == null ? '' : R.luck > 1.1 ? 'more hits than the checklists promised' : R.luck < 0.9 ? 'fewer hits than the checklists promised' : 'about what the checklists promised'),
    tile('Average spot price', $2(R.avgPaid), `value left per spot ${$2(R.avgEv)}`),
    tile('Value for money', pct(R.valueRatio), `of the price, in value · pace ${pace(R.secPerSpot)}`));

  const sellers = bySeller(sets);
  const keyFn = { spots: x => -x.spots, sets: x => -x.sets, odds: x => x.oneIn ?? 1e9, value: x => -(x.valueRatio ?? -1), price: x => -(x.avgPaid ?? -1), pace: x => x.secPerSpot ?? 1e9, last: x => -x.last }[U.sort];
  sellers.sort((a, b) => keyFn(a) - keyFn(b));
  const th = (l, k, cls) => h('th', { class: (cls || '') + ' sortable' + (U.sort === k ? ' on' : ''), onclick: () => { U.sort = k; ctx.render(); } }, l + (U.sort === k ? ' ▼' : ''));
  const table = h('div', { class: 'sheet' }, h('table', { class: 'grid insgrid' },
    h('thead', {}, h('tr', { class: 'names' }, h('th', {}, 'Seller'), th('Sets', 'sets', 'r'), th('Spots', 'spots', 'r'), th('Odds', 'odds', 'r'), h('th', { class: 'r' }, 'vs fair'), th('Avg price', 'price', 'r'), th('Value', 'value', 'r'), th('Pace', 'pace', 'r'), th('Last seen', 'last', 'r'))),
    h('tbody', {}, ...sellers.map(x => h('tr', {},
      h('td', {}, x.seller), h('td', { class: 'r' }, x.sets), h('td', { class: 'r' }, x.spots), h('td', { class: 'r' }, odds(x.oneIn)),
      h('td', { class: 'r ' + (x.luck == null ? '' : x.luck > 1.15 ? 'pos' : x.luck < 0.85 ? 'neg' : '') }, x.luck == null ? '—' : x.luck.toFixed(2) + '×'),
      h('td', { class: 'r' }, $2(x.avgPaid)), h('td', { class: 'r ' + (x.valueRatio == null ? '' : x.valueRatio >= 1 ? 'pos' : x.valueRatio < 0.7 ? 'neg' : '') }, pct(x.valueRatio)),
      h('td', { class: 'r' }, pace(x.secPerSpot)), h('td', { class: 'r' }, x.last ? new Date(x.last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'))))));

  const recent = h('details', { class: 'card' }, h('summary', {}, `Sets (${sets.length})`),
    h('div', { class: 'sheet', style: 'margin-top:8px' }, h('table', { class: 'grid insgrid' },
      h('thead', {}, h('tr', { class: 'names' }, h('th', {}, 'Date'), h('th', {}, 'Seller'), h('th', {}, 'Set'), h('th', { class: 'r' }, 'Spots'), h('th', { class: 'r' }, 'Hits'), h('th', { class: 'r' }, 'Odds'), h('th', { class: 'r' }, 'Avg price'), h('th', { class: 'r' }, 'Value'), h('th', { class: 'r' }, 'Pace'))),
      h('tbody', {}, ...sets.slice(0, 200).map(x => h('tr', {},
        h('td', {}, x.at ? new Date(x.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'), h('td', {}, x.seller), h('td', {}, x.set || '—'),
        h('td', { class: 'r' }, x.spots), h('td', { class: 'r' }, x.hits), h('td', { class: 'r' }, odds(x.hits ? x.spots / x.hits : null)),
        h('td', { class: 'r' }, $2(x.avgPaid)), h('td', { class: 'r' }, pct(x.valueRatio)), h('td', { class: 'r' }, pace(x.secPerSpot))))))));

  return h('div', { class: 'wrap' }, h('div', { class: 'main', style: 'flex-basis:100%' }, head, tiles,
    h('div', { class: 'note' }, 'Value = average value left per spot (by your comps) ÷ price paid. "vs fair" = hits seen ÷ hits the checklist odds predicted (1.00× is fair). Small samples swing a lot; treat sellers with few sets as a hint, not a verdict.'),
    table, recent,
    h('div', { class: 'note' }, `Imported ${L.importedAt ? new Date(L.importedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}. The auto-builder uses your average odds as a guide.`)));
}
