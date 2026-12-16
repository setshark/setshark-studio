// SetShark Studio: Shows. A show holds several sets (often a run of mini sets built from inventory),
// in the order they'll run. Shows can be saved as templates and stamped out again.
export function emptyShows() { return { items: {}, order: [], templates: {}, tOrder: [] }; }

// Whatnot settings for a set (Shows page and Set builder share these). Show defaults, each set can override.
// Options come from the SetShark Studio extension (your own Whatnot lists) once it has them; until then, the known ones.
// Shipping: Whatnot's shipping profiles are its weight classes ("Coin in Holder/Flip - 2oz"), so this is the set's shipping weight.
export function wnKit(h, L) {
  L = L || {};
  const CATS = (L.cats && L.cats.length ? L.cats : [{ key: '245', categoryId: '245', productAttributeValues: [{ id: 'UHJvZHVjdEF0dHJpYnV0ZU5vZGU6MzQ4', value: 'Coins, U.S. currency' }], label: 'Coins › U.S. currency' }]);
  const SHIPS = (L.ships && L.ships.length ? L.ships : [{ id: 'U2hpcHBpbmdQcm9maWxlTm9kZTo3MTA3MDM=', label: 'Coin in Holder/Flip - 2oz' }]);
  const DEF = { type: 'AUCTION_SET', random: true, cat: CATS[0].key, ship: SHIPS[0].id, offers: true };
  const wnOf = (sh, st) => ({ ...DEF, ...(sh && sh.wn || {}), ...(st && st.wn || {}) });
  const sel = (label, value, opts, on, title) => h('label', { class: 'wnf', title: title || null }, h('span', {}, label), h('select', { class: 'txt', 'aria-label': label, onchange: e => on(e.target.value) }, ...opts.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) ? true : null }, t))));
  const wnFields = (W, on) => [
    sel('Type', W.type, [['AUCTION_SET', 'Auction'], ['BIN_INSTANT', 'Buy it now']], v => on({ type: v })),
    sel('Randomizer', W.random ? 'on' : 'off', [['on', 'ON'], ['off', 'OFF']], v => on({ random: v === 'on' }), 'ON: each spot gets its item when it sells. OFF: sell the spots first, randomize later.'),
    sel('Category', W.cat, CATS.map(c => [c.key, c.label]), v => on({ cat: v })),
    sel('Shipping / weight', W.ship, SHIPS.map(c => [c.id, c.label]), v => on({ ship: v }), 'Whatnot\'s shipping profile for the set: it sets the package weight buyers pay shipping on.'),
    sel('Offers', W.offers ? 'on' : 'off', [['on', 'On'], ['off', 'Off']], v => on({ offers: v === 'on' }))];
  // What the extension gets for each set (it prefills its Load to Whatnot from this).
  const wnPayload = (sh, st) => { const W = wnOf(sh, st); const c = CATS.find(x => x.key === W.cat) || CATS[0]; const sp = SHIPS.find(x => x.id === W.ship); return { type: W.type, random: W.random, price: +st.spotPrice || 0, categoryId: c.categoryId, productAttributeValues: c.productAttributeValues, shippingProfileId: W.ship, shippingLabel: sp ? sp.label : null, offers: W.offers }; };
  return { CATS, SHIPS, DEF, wnOf, wnFields, wnPayload };
}

export function showsPage(ctx) {
  const { db, h, toast, persist, render, U } = ctx;
  const S = db.shows;
  const money = v => '$' + (Math.round((+v || 0) * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money0 = v => ((+v || 0) < 0 ? '−$' : '$') + Math.abs(Math.round(+v || 0)).toLocaleString('en-US');
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  if (!U.sel || !S.items[U.sel]) U.sel = S.order[0] || null;

  function newShow(name) {
    const sh = { id: uid(), name: name || 'New show', when: '', notes: '', sets: [], created: Date.now(), updated: Date.now() };
    S.items[sh.id] = sh; S.order.unshift(sh.id); U.sel = sh.id; persist(true); render();
    return sh;
  }
  // Names in one show must differ, so they can be told apart on Whatnot (and by the extension).
  function uniqueName(base, taken) {
    const clean = String(base || 'Set').replace(/\s+\d+$/, '').trim();
    if (!taken.has(base)) return base;
    for (let i = 2; i < 999; i++) { const n = `${clean} ${i}`; if (!taken.has(n)) return n; }
    return clean + ' ' + Date.now();
  }
  // "Mini Set 1, 5, 2, 3" → "Mini Set 1, 2, 3, 4" in run order, for every group of names that end in a number.
  function renumber(sh) {
    const groups = {};
    for (const id of sh.sets) { const st = db.sets[id]; const m = st && /^(.*\S)\s+\d+$/.exec(st.name); if (m) (groups[m[1]] = groups[m[1]] || []).push(st); }
    for (const [base, list] of Object.entries(groups)) if (list.length > 1) list.forEach((st, i) => { st.name = `${base} ${i + 1}`; st.updated = Date.now(); });
  }
  const namesIn = sh => new Set(sh.sets.map(id => db.sets[id] && db.sets[id].name).filter(Boolean));
  const showOf = setId => S.order.map(id => S.items[id]).find(sh => sh.sets.includes(setId));

  function copySet(src, name) {
    const c = JSON.parse(JSON.stringify(src));
    c.id = uid(); c.name = name; c.created = c.updated = Date.now(); c.from = src.id; c.done = false;
    c.rows = c.rows.map(r => ({ ...r, id: uid(), sold: '' }));
    db.sets[c.id] = c; db.order.unshift(c.id);
    return c;
  }
  function duplicate(sh, setId, n) {
    const src = db.sets[setId]; if (!src) return;
    const taken = namesIn(sh);
    const base = src.name.replace(/\s+\d+$/, '');
    if (!/\s\d+$/.test(src.name) && n > 0) {   // number the original too: "Mini Set" → "Mini Set 1"
      const first = uniqueName(base + ' 1', new Set([...taken].filter(x => x !== src.name)));
      taken.delete(src.name); src.name = first; taken.add(first);
    }
    const at = sh.sets.indexOf(setId);
    const made = [];
    for (let i = 0; i < n; i++) { const c = copySet(src, uniqueName(base + ' 2', taken)); taken.add(c.name); made.push(c.id); }
    sh.sets.splice(at + 1, 0, ...made);
    renumber(sh);
    persist(true); render();
    const short = shortRows(made);
    toast(`Made ${n} cop${n === 1 ? 'y' : 'ies'}.` + (short ? ` ${short} item${short > 1 ? 's' : ''} now short in inventory; see the set builder.` : ''));
  }
  function shortRows(ids) {
    const st = ctx.stock(db.inv, db.sets); let n = 0;
    for (const id of ids) for (const r of (db.sets[id] || { rows: [] }).rows) if (r.invId && st[r.invId] && st[r.invId].free < 0) n++;
    return n;
  }
  function buildMinis(sh, A) {
    const taken = namesIn(sh); let made = 0; const warn = [];
    for (let i = 0; i < A.count; i++) {
      const res = ctx.autoBuild(db.inv, db.sets, { ...A, seed: Date.now() % 9973 + i * 17 });
      if (!res.rows.length) { warn.push(`Mini ${i + 1}: not enough free stock left.`); break; }
      const name = uniqueName(`${A.base || 'Mini Set'} ${i + 1}`, taken); taken.add(name);
      const id = ctx.makeSet(res, A, name);
      sh.sets.push(id); made++;
      if (res.warn) warn.push(`${name}: ${res.warn}`);
    }
    renumber(sh);
    persist(true); render();
    toast(made ? `Built ${made} mini set${made > 1 ? 's' : ''} from inventory.${warn.length ? ' ' + warn[0] : ''}` : (warn[0] || 'Nothing could be built from free stock.'));
  }
  function saveTemplate(sh) {
    const t = { id: uid(), name: sh.name, created: Date.now(), sets: sh.sets.map(id => db.sets[id]).filter(Boolean).map(s => { const c = JSON.parse(JSON.stringify(s)); delete c.id; c.rows = c.rows.map(r => ({ ...r, sold: '' })); return c; }) };
    S.templates[t.id] = t; S.tOrder.unshift(t.id); persist(true); render();
    toast(`Saved "${t.name}" as a template (${t.sets.length} set${t.sets.length === 1 ? '' : 's'}).`);
  }
  function fromTemplate(t) {
    const sh = newShow(t.name);
    for (const snap of t.sets) { const c = copySet({ ...snap, id: 'tmpl' }, snap.name); sh.sets.push(c.id); }
    persist(true); render();
    const short = shortRows(sh.sets);
    toast(`New show from "${t.name}".` + (short ? ` ${short} item${short > 1 ? 's are' : ' is'} short in inventory; check each set.` : ''));
  }

  /* ---------- Whatnot settings: show defaults, each set can override ---------- */
  // Options come from the SetShark Studio extension (your own Whatnot lists) once it has them; until then, the known ones.
  const { wnOf, wnFields, wnPayload } = wnKit(h, ctx.wnLists && ctx.wnLists());
  ctx.wnPayload = wnPayload;

  const sh = U.sel && S.items[U.sel];
  const fmtWhen = w => w ? new Date(w).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'No date set';

  /* ---------- left lane: the show and its lineup ---------- */
  const showPicker = h('div', { class: 'row', style: 'gap:6px' },
    h('select', { class: 'txt', style: 'flex:1;min-width:0', 'aria-label': 'Show', onchange: e => { U.sel = e.target.value || null; U.setSel = null; render(); } },
      ...(S.order.length ? S.order.map(id => S.items[id]).map(x => h('option', { value: x.id, selected: x.id === U.sel ? true : null }, `${x.name || 'Show'} · ${x.sets.length} set${x.sets.length === 1 ? '' : 's'}`)) : [h('option', { value: '' }, 'No shows yet')])),
    h('button', { class: 'btn small primary', onclick: () => newShow() }, '+ New show'));
  const templates = h('details', { class: 'card tplbox' }, h('summary', {}, h('b', {}, 'Templates'), h('span', { class: 'note' }, S.tOrder.length ? ` · ${S.tOrder.length}` : '')),
    ...(S.tOrder.length ? S.tOrder.map(id => S.templates[id]).map(t => h('div', { class: 'tplrow' },
      h('span', { style: 'flex:1;min-width:0' }, h('b', {}, t.name), h('span', { class: 'note' }, ` · ${t.sets.length} set${t.sets.length === 1 ? '' : 's'}`)),
      h('button', { class: 'btn small', title: 'Make a new show with fresh copies of these sets', onclick: () => fromTemplate(t) }, 'Use'),
      h('button', { class: 'btn small', 'aria-label': 'Delete template ' + t.name, onclick: () => { delete S.templates[t.id]; S.tOrder = S.tOrder.filter(x => x !== t.id); persist(true); render(); } }, '✕')))
      : [h('div', { class: 'note' }, 'Save a show as a template to reuse its lineup, e.g. every Friday.')]));

  if (!sh) {
    return h('div', { class: 'wrap showwrap' }, h('div', { class: 'lane' }, h('div', { class: 'card' }, showPicker), templates),
      h('div', { class: 'main' }, h('div', { class: 'card' }, h('h3', {}, 'Build a show'),
        h('div', { class: 'note' }, 'A show holds the sets you\'ll run, in order: build several mini sets from inventory at once, copy a set a few times, or add sets you already made. Each set keeps its own items, price and Whatnot settings; the show adds them up.'),
        h('button', { class: 'btn primary', style: 'margin-top:8px', onclick: () => newShow() }, '+ New show'))));
  }
  const set = (k, v) => { sh[k] = v; sh.updated = Date.now(); persist(); };
  const sets = sh.sets.map(id => db.sets[id]).filter(Boolean);
  if (U.setSel && !sh.sets.includes(U.setSel)) U.setSel = null;
  if (!U.setSel && sets.length && U.pane !== 'mini') U.setSel = sets[0].id;
  const T = { spots: 0, cost: 0, val: 0, profit: 0 };
  const est = s => {
    const t = ctx.totals(s), p = ctx.pricing(s);
    const price = +s.spotPrice || (p.ok ? p.target : 0);
    const sellSpots = t.spots * (+s.st || 85) / 100;
    const net = price * sellSpots * (1 - ({ coin: 0.04, std: 0.08 }[s.fee] || 0.04) - 0.029) - 0.3 * sellSpots;
    return { t, p, price, profit: price ? net - t.basis * (+s.st || 85) / 100 : null };
  };
  const E = {}; sets.forEach(s => { const e = E[s.id] = est(s); T.spots += e.t.spots; T.cost += e.t.cost; T.val += e.t.val; if (e.profit != null) T.profit += e.profit; });
  const dupNames = new Set(); { const seen = new Set(); sets.forEach(s => { if (seen.has(s.name)) dupNames.add(s.name); seen.add(s.name); }); }
  const status = s => s.done ? ['done', 'Finished'] : s.live && s.live.at && !s.live.finished && Date.now() - s.live.at < 12 * 3600e3 ? ['live', '● Live in show'] : s.sentAt && s.sentAt >= (s.updated || 0) - 1000 ? ['sent', 'Sent to extension'] : s.sentAt ? ['changed', 'Changed since sent'] : ['draft', 'Draft'];
  let dragFrom = null;
  const card = (s, i) => {
    const e = E[s.id], W = wnOf(sh, s), [sc, stxt] = status(s);
    return h('div', { class: 'scard' + (s.id === U.setSel ? ' on' : ''), draggable: 'true',
      ondragstart: () => { dragFrom = i; }, ondragover: ev => ev.preventDefault(),
      ondrop: ev => { ev.preventDefault(); if (dragFrom == null || dragFrom === i) return; const id = sh.sets.splice(dragFrom, 1)[0]; sh.sets.splice(i, 0, id); dragFrom = null; persist(); render(); },
      onclick: () => { U.setSel = s.id; U.pane = 'set'; render(); } },
      h('div', { class: 'row', style: 'justify-content:space-between;gap:6px;flex-wrap:nowrap' },
        h('span', { style: 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, h('span', { class: 'grip', title: 'Drag to reorder' }, '⠿ '), h('b', { style: dupNames.has(s.name) ? 'color:#B45309' : null }, `${i + 1}. ${s.name}`)),
        h('span', { class: e.profit != null && e.profit < 0 ? 'neg' : 'pos' }, e.profit != null ? money0(e.profit) : '—')),
      h('div', { class: 'note' }, `${e.t.spots} spots · ${e.price ? money(e.price) : 'no price'} · ${W.type === 'AUCTION_SET' ? 'Auction' : 'Buy it now'}${W.random ? '' : ' · randomizer off'}`),
      h('div', {}, h('span', { class: 'stchip ' + sc }, stxt)));
  };
  const others = db.order.map(id => db.sets[id]).filter(x => x && !sh.sets.includes(x.id));
  const addSel = h('select', { class: 'txt', style: 'flex:1;min-width:0', 'aria-label': 'Add a set you already made' }, h('option', { value: '' }, others.length ? 'Add a set you made…' : 'No other sets yet'),
    ...others.map(x => { const o = showOf(x.id); return h('option', { value: x.id }, x.name + (o ? ` (in ${o.name})` : '')); }));
  const lane = h('div', { class: 'lane' },
    h('div', { class: 'card', style: 'display:flex;flex-direction:column;gap:8px' }, showPicker,
      h('input', { class: 'txt showname', value: sh.name, 'aria-label': 'Show name', oninput: e => set('name', e.target.value), onchange: () => render() }),
      h('input', { class: 'txt', type: 'datetime-local', value: sh.when || '', 'aria-label': 'Show date and time', onchange: e => { set('when', e.target.value); render(); } }),
      h('div', { class: 'showsum' }, ...[['Sets', sets.length], ['Spots', T.spots.toLocaleString()], ['Cost', money0(T.cost)], ['Value', money0(T.val)], ['Est.', money0(T.profit)]].map(([a, b]) => h('div', {}, h('span', {}, a), h('b', { class: a === 'Est.' && T.profit < 0 ? 'neg' : null }, String(b))))),
      ctx.liveExt && ctx.liveExt()
        ? h('button', { class: 'btn primary', title: 'Sends every set in this show (with its Whatnot settings) to the SetShark Studio extension, ready to load into your Whatnot show', onclick: () => ctx.sendShow(sh, sets, ctx.wnPayload) }, `Send show to extension (${sets.length})`)
        : h('div', { class: 'note' }, 'Install the SetShark Studio extension to send this show\'s sets to Whatnot.'),
      h('details', { class: 'more' }, h('summary', { class: 'note' }, 'Show options'),
        h('div', { class: 'note', style: 'margin:6px 0 4px' }, 'Defaults for every set in this show (a set can change its own):'),
        h('div', { class: 'wngrid' }, ...wnFields(wnOf(sh, null), patch => { sh.wn = { ...(sh.wn || {}), ...patch }; sh.updated = Date.now(); persist(); render(); })),
        h('div', { class: 'row', style: 'gap:6px;margin-top:8px' },
          h('button', { class: 'btn small', title: 'Number sets that share a name (Mini Set 1, 2, 3…) in run order', onclick: () => { renumber(sh); persist(true); render(); toast('Renumbered in run order.'); } }, 'Renumber names'),
          h('button', { class: 'btn small', onclick: () => saveTemplate(sh) }, 'Save as template'),
          h('button', { class: 'btn small danger', onclick: () => { if (!confirm(`Delete the show "${sh.name}"? Its sets are kept.`)) return; delete S.items[sh.id]; S.order = S.order.filter(x => x !== sh.id); U.sel = S.order[0] || null; persist(true); render(); toast('Show deleted. Its sets are still in the set builder.'); } }, 'Delete show')),
        h('textarea', { class: 'txt', rows: 2, style: 'width:100%;margin-top:8px', placeholder: 'Notes', 'aria-label': 'Show notes', oninput: e => set('notes', e.target.value) }, sh.notes || ''))),
    dupNames.size ? h('div', { class: 'chk warn' }, `Two sets share a name (${[...dupNames].join(', ')}). Give each its own name so they can be told apart on Whatnot.`) : null,
    ...sets.map(card),
    h('div', { class: 'row', style: 'gap:6px' },
      h('button', { class: 'btn small primary', style: 'flex:1', onclick: () => { const ns = ctx.blankSet(uniqueName('New set', namesIn(sh))); sh.sets.push(ns.id); U.setSel = ns.id; U.pane = 'set'; persist(true); render(); } }, '+ New set'),
      h('button', { class: 'btn small', style: 'flex:1', onclick: () => { U.pane = 'mini'; U.setSel = null; render(); } }, 'Build mini sets')),
    h('div', { class: 'row', style: 'gap:6px' }, addSel, h('button', { class: 'btn small', onclick: () => { const id = addSel.value; if (!id) return; sh.sets.push(id); U.setSel = id; persist(); render(); } }, 'Add')),
    templates);

  /* ---------- right pane: the selected set (or the mini-set builder) ---------- */
  let pane;
  const cur = U.setSel && db.sets[U.setSel];
  if (U.pane === 'mini' || !cur) {
    const M = U.mini = U.mini || { count: 5, base: 'Mini Set', spots: 20, price: 10, hits: 3, chases: 1, fee: 'coin', st: 85, margin: 15, floorMix: 3, basis: 'value', onlyFree: true };
    const num = (k, label, w = 62) => h('label', { class: 'lab' }, label, h('input', { class: 'txt', style: `width:${w}px`, value: M[k], inputmode: 'decimal', 'aria-label': label, oninput: e => { M[k] = e.target.value; } }));
    pane = h('div', { class: 'card' },
      h('h3', {}, sets.length ? 'Build mini sets from inventory' : 'Fill this show'),
      h('div', { class: 'note' }, 'Makes several sets in one go. Each one takes from what\'s still free, so no item is promised twice. Hits from the spot price, chases from 3×. Or press + New set on the left.'),
      h('div', { class: 'row', style: 'flex-wrap:wrap;gap:10px;margin-top:8px' },
        num('count', 'How many', 50), h('label', { class: 'lab' }, 'Name', h('input', { class: 'txt', style: 'width:120px', value: M.base, 'aria-label': 'Base name', oninput: e => { M.base = e.target.value; } })),
        num('spots', 'Spots each'), num('price', 'Spot price $'), num('hits', 'Hits each', 50), num('chases', 'Chases each', 50), num('margin', 'Profit goal %', 50)),
      h('div', { class: 'row', style: 'gap:8px;margin-top:8px' },
        h('button', { class: 'btn primary', onclick: () => { U.pane = 'set'; buildMinis(sh, { ...M, count: Math.max(1, Math.min(30, parseInt(M.count, 10) || 1)), spots: +M.spots, price: +M.price, hits: +M.hits, chases: +M.chases, margin: +M.margin, st: +M.st }); } }, 'Build the mini sets'),
        sets.length ? h('button', { class: 'btn', onclick: () => { U.pane = 'set'; render(); } }, 'Cancel') : null,
        h('span', { class: 'note' }, 'You can swap items and fix anything in each set afterwards.')));
  } else {
    const s = cur, e = E[s.id] || est(s), W = wnOf(sh, s), [sc, stxt] = status(s);
    const touch = (rerender) => { s.updated = Date.now(); persist(); if (rerender) render(); };
    const setWn = patch => { s.wn = { ...(s.wn || {}), ...patch }; touch(true); };
    const custom = s.wn && Object.keys(s.wn).length;
    const TYPES = [['Chase', 'Chase'], ['Hit', 'Hit'], ['Floor', 'Filler']];
    const cell = (r, k, opts = {}) => h('input', { class: 'cell' + (opts.r ? ' r' : ''), value: r[k] ?? '', inputmode: opts.num ? 'decimal' : null, 'aria-label': opts.label || k, onchange: ev => { r[k] = ev.target.value; touch(true); } });
    const dupIn = h('input', { class: 'txt', value: 1, inputmode: 'numeric', style: 'width:40px', 'aria-label': 'How many copies' });
    const i = sh.sets.indexOf(s.id);
    pane = h('div', { class: 'card seted' },
      h('div', { class: 'row', style: 'gap:8px;justify-content:space-between' },
        h('input', { class: 'txt setname', value: s.name, 'aria-label': 'Set name', onchange: ev => { s.name = ev.target.value.trim() || s.name; touch(true); } }),
        h('span', { class: 'row', style: 'gap:6px' },
          h('span', { class: 'stchip ' + sc }, stxt),
          h('button', { class: 'btn small', title: 'Open this same set in the Set builder (everything you change there shows here too)', onclick: () => ctx.openSet(s.id) }, 'Open in Set builder ↗'))),
      h('div', { class: 'wnbox' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('b', {}, 'On Whatnot'), custom ? h('button', { class: 'x lk', title: 'Use the show\'s defaults again', onclick: () => { delete s.wn; touch(true); } }, 'Use show defaults') : h('span', { class: 'note' }, 'show defaults')),
        h('div', { class: 'wngrid' },
          h('label', { class: 'wnf' }, h('span', {}, W.type === 'AUCTION_SET' ? 'Start $' : 'Price $'), h('input', { class: 'txt', style: 'width:70px', value: s.spotPrice ?? '', inputmode: 'decimal', placeholder: e.p && e.p.ok ? String(Math.round(e.p.target * 100) / 100) : '', 'aria-label': 'Start price', onchange: ev => { s.spotPrice = ev.target.value; touch(true); } })),
          ...wnFields(W, setWn))),
      s.live && s.live.at ? h('div', { class: 'note', style: 'margin:6px 2px 0;color:' + (s.live.finished ? 'inherit' : '#B91C1C') },
        (s.live.finished ? 'Pulled in your show: ' : '● Live in your show: ') + s.rows.filter(r => (s.live.last || {})[r.id]).map(r => `${r.name} ${s.live.last[r.id]}`).join(' · ') +
        ` · updated ${new Date(s.live.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Sold counts in the Set builder follow along.`) : null,
      h('table', { class: 'itemgrid' }, h('colgroup', {}, h('col', { style: 'width:30%' }), h('col', { style: 'width:24%' }), h('col', { style: 'width:8%' }), h('col', { style: 'width:10%' }), h('col', { style: 'width:10%' }), h('col', { style: 'width:14%' }), h('col', { style: 'width:4%' })),
        h('thead', {}, h('tr', {}, h('th', {}, 'Item (A)'), h('th', {}, 'Description (B)'), h('th', { class: 'r' }, 'Qty (C)'), h('th', { class: 'r' }, 'Cost each'), h('th', { class: 'r' }, 'Value each'), h('th', {}, 'Type'), h('th'))),
        h('tbody', {}, ...s.rows.map((r, ri) => h('tr', {},
          h('td', {}, cell(r, 'name', { label: 'Item' })), h('td', {}, cell(r, 'desc', { label: 'Description' })),
          h('td', { class: 'r' }, cell(r, 'qty', { r: 1, num: 1, label: 'Qty' })), h('td', { class: 'r' }, cell(r, 'cost', { r: 1, num: 1, label: 'Cost each' })), h('td', { class: 'r' }, cell(r, 'val', { r: 1, num: 1, label: 'Value each' })),
          h('td', {}, h('select', { class: 'cell ty-' + (r.type || 'Floor'), 'aria-label': 'Type', onchange: ev => { r.type = ev.target.value; touch(true); } }, ...TYPES.map(([v, t]) => h('option', { value: v, selected: r.type === v ? true : null }, t)))),
          h('td', {}, h('button', { class: 'x', title: 'Delete row', onclick: () => { s.rows.splice(ri, 1); touch(true); } }, '×')))))),
      h('div', { class: 'row', style: 'gap:6px;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => { s.rows.push({ id: uid(), name: '', desc: '', qty: '', cost: '', val: '', type: 'Floor', sold: '', num: false, env: false }); touch(true); } }, '+ Add row'),
        h('button', { class: 'btn small', title: 'Inventory picks, numbering, envelopes, swaps and the rest are in the Set builder', onclick: () => ctx.openSet(s.id) }, '+ From inventory ↗'),
        h('span', { style: 'flex:1' }),
        h('span', { class: 'note' }, `${e.t.spots} spots · cost ${money0(e.t.cost)} · value ${money0(e.t.val)}${e.p && e.p.ok ? ` · suggested ${money(e.p.target)}` : ''}${e.profit != null ? ` · est. ${money0(e.profit)}` : ''}`)),
      h('div', { class: 'row', style: 'gap:6px;margin-top:10px;border-top:1px solid var(--line2);padding-top:10px' },
        h('button', { class: 'btn small', disabled: i <= 0 ? true : null, onclick: () => { sh.sets.splice(i, 1); sh.sets.splice(i - 1, 0, s.id); persist(); render(); } }, '↑ Earlier'),
        h('button', { class: 'btn small', disabled: i >= sh.sets.length - 1 ? true : null, onclick: () => { sh.sets.splice(i, 1); sh.sets.splice(i + 1, 0, s.id); persist(); render(); } }, '↓ Later'),
        h('span', { class: 'dupgrp' }, h('button', { class: 'btn small', title: 'Make copies of this set (same items, each pulled from inventory)', onclick: () => duplicate(sh, s.id, Math.max(1, Math.min(20, parseInt(dupIn.value, 10) || 1))) }, '⧉ Copy ×'), dupIn),
        h('span', { style: 'flex:1' }),
        h('button', { class: 'btn small', title: 'Take this set out of the show (the set itself is kept)', onclick: () => { sh.sets = sh.sets.filter(x => x !== s.id); U.setSel = null; persist(); render(); } }, 'Remove from show')));
  }
  return h('div', { class: 'wrap showwrap' }, lane, h('div', { class: 'main' }, pane));
}
