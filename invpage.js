// SetShark Studio: Inventory page (stock table + auto-build a set). Uses the shared db from app.js.
import { stock, invTotals, addToInv, newItem, autoBuild, CATEGORIES, guessCat, filterOptions, matches, traitsOf, perOf, qtyU, fmtUnits, guessPer, pieceName, swapOptions, swapRow, swapMenu } from './inventory.js?v=202612111006';
import { pricing } from './app.js?v=202612111006';
import { getPhoto, openEbay } from './scan.js?v=202612111006';
import { ebayQuery, soldUrl } from './ebay.js?v=202612111006';
import { resizableColumns } from './cols.js?v=202612111006';
import { rollup } from './insights.js?v=202612111006';
import { metalOf, fmtOz } from './metal.js?v=202612111006';

const n = v => { const x = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? x : 0; };
const i0 = v => Math.max(0, Math.round(n(v)));
const $ = x => (x < 0 ? '−$' : '$') + Math.round(Math.abs(x)).toLocaleString('en-US');
const $2 = x => (x < 0 ? '−$' : '$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const csvCell = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };

export function invPage(ctx) {
  const { db, h, persist, toast } = ctx;
  const inv = db.inv;
  const U = ctx.ui; // per-page UI state kept by app.js between renders
  U.sort = U.sort || 'name'; U.dir = U.dir || 1;
  U.f = U.f || { q: '', cat: [], band: [], trait: [], stock: [], loc: [] };
  U.ab = U.ab || { basis: 'value', spots: 100, price: 25, hits: 10, chases: 3, st: 85, margin: 15, fee: 'coin', floorMix: 3, cats: null, useFilters: false, onlyFree: true, seed: 1 };
  if (!U.ab.basis) U.ab.basis = 'value';

  let S = stock(inv, db.sets);
  const cats = [...new Set([...CATEGORIES, ...inv.order.map(id => inv.items[id].cat).filter(Boolean)])];

  /* ---------- tiles ---------- */
  const tiles = h('div', { class: 'invtiles' });
  function paintTiles() {
    S = stock(inv, db.sets);
    const T = invTotals(inv, S);
    tiles.replaceChildren(
      tile('Items', T.items, 'different items'),
      tile('On hand', (Math.round(T.units * 100) / 100).toLocaleString(), 'units'),
      tile('Cost on hand', $(T.cost), 'value ' + $(T.val)),
      tile('Free to use', (Math.round(T.free * 100) / 100).toLocaleString(), `${(Math.round(T.inSets * 100) / 100).toLocaleString()} in sets${T.short ? ` · ${T.short} short` : ''}`, T.short ? 'neg' : ''));
  }
  const tile = (l, v, f, cls) => h('div', {}, h('div', { class: 'l' }, l), h('div', { class: 'v ' + (cls || '') }, String(v)), h('div', { class: 'l' }, f));

  /* ---------- table ---------- */
  const tbody = h('tbody', { onkeydown: e => { if (e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') moveIn(e); } });
  const visible = () => {
    const list = inv.order.map(id => inv.items[id]).filter(it => it && (!it.name || matches(it, S[it.id], U.f)) && (it.name || !anyFilter()));
    const key = { name: it => (it.name || '').toLowerCase(), cat: it => (it.cat || '').toLowerCase(), onHand: it => S[it.id].onHand, free: it => S[it.id].free, cost: it => n(it.cost), val: it => n(it.val), added: it => -it.added }[U.sort];
    if (key) list.sort((a, b) => { const x = key(a), y = key(b); return (x > y ? 1 : x < y ? -1 : 0) * U.dir; });
    return list;
  };
  function paintRows() {
    S = stock(inv, db.sets);
    const list = visible();
    tbody.replaceChildren(...list.map(row));
    if (!inv.order.length) tbody.append(h('tr', {}, h('td', { colspan: 13, class: 'empty' }, 'No stock yet. Add items, scan them with the camera, or paste rows from a spreadsheet (Item, Description, Qty, Cost, Value).')));
    else if (!list.length) tbody.append(h('tr', {}, h('td', { colspan: 13, class: 'empty' }, 'Nothing matches that search.')));
  }
  const compTip = it => {
    const c = it.comp; if (!c) return null;
    const lines = [`Comp ${c.estimate === null || c.estimate === undefined ? 'none' : $2(+c.estimate)}${c.low || c.high ? ` (range ${$2(+c.low || 0)}–${$2(+c.high || 0)})` : ''} · ${c.basis === 'ebay_sold' ? 'eBay sold' : c.basis || ''} · ${c.confidence || ''} confidence`];
    if (c.at) lines.push('Checked ' + new Date(c.at).toLocaleDateString());
    for (const x of (c.sources || []).slice(0, 5)) if (x.price) lines.push(`${$2(+x.price)} ${x.venue || ''}${x.date ? ' · ' + x.date : ''}`);
    if (c.note) lines.push(c.note);
    return lines.join('\n');
  };
  // Re-check comps for one row: a fresh lookup (recent sales first); the new estimate replaces Value.
  async function recheck(it, btn) {
    if (btn.disabled) return;
    btn.disabled = true; btn.textContent = '…'; btn.classList.add('busy');
    try {
      const prev = n(it.val) ? $2(n(it.val)) : '';
      const r = await ctx.api.comps({ name: it.name, description: it.desc, search_query: `${it.name} ${it.desc || ''}`.trim(), category: it.cat || '', recheck: prev ? `${prev}${it.comp && it.comp.basis ? ' (' + it.comp.basis + ')' : ''}` : '' });
      it.comp = r ? { estimate: r.estimate, low: r.low, high: r.high, basis: r.basis, confidence: r.confidence, note: r.note, link: r.link || null, at: Date.now(), sources: (r.sources || []).slice(0, 6) } : it.comp;
      if (r && r.estimate !== null && r.estimate !== undefined) { it.val = r.estimate; toast(`${it.name}: ${$2(r.estimate)}${r.low || r.high ? ` (range ${$2(+r.low || 0)}–${$2(+r.high || 0)})` : ''} · ${r.basis === 'ebay_sold' ? `average of ${r.count} eBay sold` : r.basis}. Was ${prev || 'blank'}.`); }
      else toast(`${it.name}: no reliable comps found. Value left as is.`);
      it.updated = Date.now(); persist(); paintTiles(); paintRows(); if (U.openId === it.id) paintDetail();
    } catch (e) { toast((e && e.message) || 'Couldn\'t re-check comps.'); btn.disabled = false; btn.textContent = '↻'; btn.classList.remove('busy'); }
  }
  function moveIn(e) {
    if (!(e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp')) return;
    const td = e.target.closest('td'), tr = e.target.closest('tr');
    if (!td || !tr) return;
    const col = [...tr.children].indexOf(td), to = e.key === 'ArrowUp' ? tr.previousElementSibling : tr.nextElementSibling;
    e.preventDefault();
    if (e.key === 'Enter') e.target.dispatchEvent(new Event('change', { bubbles: true }));
    const next = to && to.children[col] && to.children[col].querySelector('input:not([type=checkbox])');
    if (next) { next.focus(); next.select(); }
  }
  function row(it) {
    const st = S[it.id];
    const set = (k, v) => { it[k] = v; it.updated = Date.now(); persist(); };
    const inp = (k, extra = {}) => h('input', { value: it[k] ?? '', 'aria-label': k, oninput: e => { set(k, e.target.value); if (k === 'cost' || k === 'val') paintTiles(); }, ...extra });
    const free = h('td', { class: 'r ' + (st.free < 0 ? 'neg' : ''), title: st.free < 0 ? 'More of this is promised to sets than you have on hand.' : null }, String(st.free) + (st.per > 1 ? ' pcs' : ''));
    const img = h('img', { alt: '', class: 'thumb' });
    if (it.photo) getPhoto(it.photo).then(src => { if (src) img.src = src; else img.remove(); }).catch(() => img.remove()); else img.remove();
    return h('tr', { 'data-inv': it.id, class: [U.openId === it.id ? 'open' : '', it.noSets ? 'nosets' : ''].join(' ').trim() || null },
      h('td', { class: 'ph' }, h('button', { class: 'openbtn', title: 'Open details', 'aria-label': 'Open details for ' + (it.name || 'item'), onclick: () => openDetail(it.id) }, it.photo ? img : '›')),
      h('td', { title: (it.certs || []).length ? 'Cert' + (it.certs.length > 1 ? 's ' : ' ') + it.certs.join(', ') : null }, inp('name', { placeholder: 'Item' }), (it.certs || []).length ? h('div', { class: 'certline' }, (it.certs.length > 2 ? it.certs.slice(0, 2).join(', ') + ` +${it.certs.length - 2}` : it.certs.join(', '))) : null),
      h('td', {}, inp('desc', { placeholder: 'Description / condition' })),
      h('td', {}, inp('cat', { list: 'invcats', placeholder: '—' })),
      h('td', {}, h('input', { class: 'r', value: Math.round(st.onHandU * 1000) / 1000, inputmode: 'decimal', 'aria-label': 'On hand', title: [st.per > 1 ? `${fmtUnits(it, st.onHandU)} = ${st.onHand} pcs` : '', st.sold ? `${st.sold}${st.per > 1 ? ' pcs' : ''} sold through sets so far` : ''].filter(Boolean).join(' · ') || null,
        onchange: e => { const v = qtyU(e.target.value); set('qty', qtyU(v + st.sold / st.per)); paintRows(); paintTiles(); } }),
        st.per > 1 ? h('div', { class: 'certline' }, `${it.unit || 'unit'}s · ${st.onHand} pcs`) : null),
      h('td', { class: 'r muted', title: st.sets.length ? 'In: ' + st.sets.join(', ') : null }, st.inSets ? String(st.inSets) + (st.per > 1 ? ' pcs' : '') : '—'),
      free,
      h('td', {}, inp('cost', { class: 'r', inputmode: 'decimal', placeholder: '$' })),
      h('td', { title: compTip(it) }, h('div', { class: 'valcell' }, inp('val', { class: 'r', inputmode: 'decimal', placeholder: '$' }),
        it.comp && it.comp.link ? h('button', { class: 'recomp', title: 'See the eBay sales (opens in its own window)', 'aria-label': 'See eBay sales for ' + (it.name || 'item'), onclick: () => openEbay(it.comp.link) }, '↗') : null,
        ctx.api ? h('button', { class: 'recomp', title: 'Re-check comps (recent sold prices)', 'aria-label': 'Re-check comps for ' + (it.name || 'item'), onclick: e => recheck(it, e.currentTarget) }, '↻') : null)),
      h('td', { title: (() => { const t = traitsOf({ ...it, tags: '' }); return t.length ? 'Detected: ' + t.join(', ') : null; })() }, inp('tags', { placeholder: 'tags, comma' })),
      h('td', {}, inp('loc', { placeholder: 'Bin / box' })),
      h('td', { class: 'c' }, h('input', { type: 'checkbox', checked: it.noSets ? null : true, 'aria-label': 'Use ' + (it.name || 'item') + ' in sets', title: it.noSets ? 'Kept out of sets' : 'Can be used in sets', onchange: e => { set('noSets', !e.target.checked); paintRows(); paintTiles(); if (U.openId === it.id) paintDetail(); } })),
      h('td', {}, h('button', { class: 'del', title: 'Delete item', onclick: () => {
        if (st.inSets && !confirm(`${it.name} is in ${st.sets.join(', ')}. Delete it anyway? Those rows stay in the sets but stop counting against stock.`)) return;
        if (!st.inSets && !confirm(`Delete ${it.name || 'this item'}?`)) return;
        delete inv.items[it.id]; inv.order = inv.order.filter(x => x !== it.id);
        for (const s of Object.values(db.sets)) for (const r of s.rows) if (r.invId === it.id) delete r.invId;
        persist(true); paintRows(); paintTiles();
      } }, '×')));
  }
  const th = (label, key, cls) => h('th', { class: (cls || '') + (key ? ' sortable' : '') + (U.sort === key ? ' on' : ''), onclick: key ? () => { if (U.sort === key) U.dir = -U.dir; else { U.sort = key; U.dir = key === 'name' || key === 'cat' ? 1 : -1; } ctx.render(); } : null },
    label, U.sort === key ? (U.dir > 0 ? ' ▲' : ' ▼') : '');
  const table = h('table', { class: 'grid invgrid' },
    h('thead', {}, h('tr', { class: 'names' },
      h('th', { style: 'width:44px' }), th('Item', 'name'), th('Description / condition'), th('Category', 'cat', 'w90'),
      th('On hand', 'onHand', 'w70 r'), h('th', { class: 'w64 r' }, 'In sets'), th('Free', 'free', 'w64 r'), th('Cost each', 'cost', 'w80 r'), th('Value each', 'val', 'w80 r'), h('th', { class: 'w110' }, 'Tags'), h('th', { class: 'w90' }, 'Location'), h('th', { class: 'w50 c', title: 'Untick to keep an item out of sets (Auto-build and Add from inventory skip it)' }, 'Sets'), h('th', { style: 'width:34px' }))),
    tbody);
  resizableColumns(table, 'inv');
  table.addEventListener('paste', e => {
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text || !/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const rows = ctx.rowsFromTable(ctx.parseTable(text));
    if (!rows.length) { toast('Nothing to paste.'); return; }
    rows.forEach(r => addToInv(inv, { name: r.name, desc: r.desc, qty: i0(r.qty) || 1, cost: r.cost, val: r.val, fuzzy: false }));
    persist(true); ctx.render(); toast(`Added ${rows.length} rows to inventory.`);
  });

  /* ---------- filters (built from what's in stock) ---------- */
  function anyFilter() { const f = U.f; return !!(f.q || f.cat.length || f.band.length || f.trait.length || f.stock.length || f.loc.length); }
  const filterNote = h('span', { class: 'note' });
  function paintFilterNote() {
    const shown = visible().filter(it => it.name).length, all = inv.order.filter(id => inv.items[id].name).length;
    filterNote.replaceChildren(anyFilter() ? `Showing ${shown} of ${all} items · ` : '', anyFilter() ? h('a', { href: '#', onclick: e => { e.preventDefault(); U.f = { q: '', cat: [], band: [], trait: [], stock: [], loc: [] }; ctx.render(); } }, 'Clear filters') : '');
  }
  function filters() {
    const F = filterOptions(inv, S);
    const group = (key, label, opts) => opts.length < 2 && !U.f[key].length ? null : h('div', { class: 'fgroup' },
      h('span', { class: 'flabel' }, label),
      ...opts.map(([v, c]) => h('button', { class: 'chip' + (U.f[key].includes(v) ? ' on' : ''), onclick: () => {
        U.f[key] = U.f[key].includes(v) ? U.f[key].filter(x => x !== v) : [...U.f[key], v];
        ctx.render();
      } }, v, h('span', { class: 'cnt' }, c))));
    const groups = [group('cat', 'Category', F.cat), group('band', 'Value', F.band), group('trait', 'Traits & tags', F.trait), group('stock', 'Stock', F.stock), group('loc', 'Location', F.loc)].filter(Boolean);
    return groups.length ? h('div', { class: 'filters' }, ...groups) : null;
  }

  /* ---------- item details (opens on the right) ---------- */
  const detail = h('div', { class: 'card detail' });
  function openDetail(id) { U.openId = U.openId === id ? null : id; ctx.render(); }
  function paintDetail() {
    const it = inv.items[U.openId];
    if (!it) { detail.replaceChildren(h('div', { class: 'note' }, 'Item not found.')); return; }
    const st = stock(inv, db.sets)[it.id] || { onHand: 0, inSets: 0, free: 0, sets: [], sold: 0 };
    const set = (k, v) => { it[k] = v; it.updated = Date.now(); persist(); paintRows(); paintTiles(); };
    const fld = (k, label, attrs = {}) => h('label', { class: 'dfield' + (attrs.full ? ' full' : '') }, label,
      attrs.area ? h('textarea', { class: 'txt', rows: 3, 'aria-label': label, oninput: e => set(k, e.target.value) }, it[k] || '')
        : h('input', { class: 'txt', value: it[k] ?? '', 'aria-label': label, list: attrs.list || null, inputmode: attrs.mode || null, placeholder: attrs.ph || '', oninput: e => set(k, e.target.value) }));
    const photo = h('div', { class: 'dphoto' });
    if (it.photo) getPhoto(it.photo).then(src => { if (src) photo.replaceChildren(h('img', { src, alt: it.name || 'Item photo' })); });
    const q = ebayQuery({ name: it.name, description: it.desc });
    const c = it.comp;
    const basisName = b => ({ ebay_sold: 'eBay sold', sold: 'sold', auction: 'auction', price_guide: 'price guide', retail_ask: 'asking prices', melt: 'melt' })[b] || b || '';
    const btnRe = h('button', { class: 'btn small', onclick: e => recheck(it, e.currentTarget) }, '↻ Re-check comps');
    detail.replaceChildren(...[
      h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1;min-width:0' }, it.name || 'Item'), h('button', { class: 'btn small', 'aria-label': 'Close details', onclick: () => { U.openId = null; ctx.render(); } }, '✕')),
      it.photo ? photo : null,
      h('div', { class: 'dgrid' },
        fld('name', 'Item', { full: 1 }), fld('desc', 'Description / condition', { full: 1 }),
        fld('cat', 'Category', { list: 'invcats' }),
        h('label', { class: 'dfield' }, perOf(it) > 1 ? `On hand (${it.unit || 'unit'}s)` : 'On hand', h('input', { class: 'txt', value: Math.round(st.onHandU * 1000) / 1000, inputmode: 'decimal', 'aria-label': 'On hand', onchange: e => { set('qty', qtyU(qtyU(e.target.value) + (st.sold || 0) / st.per)); paintDetail(); } })),
        fld('cost', 'Cost each $', { mode: 'decimal' }), fld('val', 'Value each $', { mode: 'decimal' }),
        fld('loc', 'Location', { ph: 'Bin / box' }), fld('tags', 'Tags', { ph: 'comma separated' }),
        fld('notes', 'Notes', { full: 1, area: 1 })),
      h('label', { class: 'lab' }, h('input', { type: 'checkbox', checked: it.noSets ? null : true, onchange: e => { set('noSets', !e.target.checked); paintDetail(); } }), 'Use in sets', h('span', { class: 'note' }, ' (untick to keep it out of Auto-build and Add from inventory)')),
      h('div', { class: 'dpieces' },
        h('b', {}, 'Sold as single pieces?'),
        h('div', { class: 'note' }, 'For rolls, tubes and lots: inventory counts the ' + (it.unit || 'unit') + 's, sets use single pieces at cost and value ÷ pieces.'),
        h('div', { class: 'dgrid' },
          h('label', { class: 'dfield' }, 'Pieces in one', h('input', { class: 'txt', value: it.per || '', inputmode: 'numeric', placeholder: guessPer(it.name) ? String(guessPer(it.name)) : '1 = not split', 'aria-label': 'Pieces per unit', onchange: e => { set('per', i0(e.target.value) > 1 ? i0(e.target.value) : ''); if (!it.unit && perOf(it) > 1) it.unit = /tube/i.test(it.name) ? 'tube' : 'roll'; paintDetail(); } })),
          h('label', { class: 'dfield' }, 'One is a', h('input', { class: 'txt', value: it.unit || '', placeholder: 'roll', 'aria-label': 'Unit name', oninput: e => set('unit', e.target.value.trim()) })),
          h('label', { class: 'dfield full' }, 'Each piece is called (in sets)', h('input', { class: 'txt', value: it.piece || '', placeholder: pieceName(it), 'aria-label': 'Piece name', oninput: e => set('piece', e.target.value) }))),
        perOf(it) > 1 ? h('div', { class: 'note' }, `${fmtUnits(it, st.onHandU)} on hand = ${st.onHand} pieces · each piece costs ${it.cost !== '' ? $2(n(it.cost) / perOf(it)) : '—'}, worth ${it.val !== '' ? $2(n(it.val) / perOf(it)) : '—'}`) : null),
      (() => { const g = metalOf(it.name, it.desc, { metal: it.metal || '', ozt: it.ozt }), auto = metalOf(it.name, it.desc);
        return h('div', { class: 'dpieces' },
          h('b', {}, 'Metal content'),
          h('div', { class: 'note' }, g.metal && g.ozt ? `${fmtOz(g.ozt)} of ${g.metal} per ${perOf(it) > 1 ? 'piece' : 'item'}` + (it.metal || (it.ozt !== undefined && it.ozt !== '') ? ' (set by you)' : ' (read from the name)') : g.metal ? `Looks like ${g.metal}, but there's no weight in the name. Set troy oz here.` : 'No silver or gold found in the name. Set it here if it has some.'),
          h('div', { class: 'dgrid' },
            h('label', { class: 'dfield' }, 'Metal', h('select', { class: 'txt', 'aria-label': 'Metal', onchange: e => { set('metal', e.target.value); paintDetail(); } },
              ...[['', 'Auto' + (auto.metal ? ` (${auto.metal})` : '')], ['silver', 'Silver'], ['gold', 'Gold'], ['platinum', 'Platinum'], ['palladium', 'Palladium'], ['none', 'None']].map(([v, l]) => h('option', { value: v, selected: (it.metal || '') === v ? true : null }, l)))),
            h('label', { class: 'dfield' }, `Troy oz per ${perOf(it) > 1 ? 'piece' : 'item'}`, h('input', { class: 'txt', inputmode: 'decimal', value: it.ozt ?? '', placeholder: auto.ozt ? String(+auto.ozt.toFixed(4)) : 'e.g. 1', 'aria-label': 'Troy oz per piece', onchange: e => { const v = e.target.value.trim(); set('ozt', v === '' || isNaN(+v) ? '' : +v); paintDetail(); } }))));
      })(),
      (it.certs || []).length ? h('div', { class: 'note' }, 'Cert' + (it.certs.length > 1 ? 's: ' : ': ') + it.certs.join(', ')) : null,
      h('div', { class: 'note' }, `In sets: ${st.inSets || 0}${st.per > 1 ? ' pcs' : ''}${st.sets.length ? ' (' + st.sets.join(', ') + ')' : ''} · Free: ${st.free}${st.per > 1 ? ' pcs' : ''}${st.sold ? ` · Sold through sets: ${st.sold}` : ''}`),
      h('div', { class: 'dcomps' },
        h('div', { class: 'row' }, h('b', { style: 'flex:1' }, 'Comps'), btnRe),
        c && c.estimate !== null && c.estimate !== undefined ? h('div', {},
          h('div', { style: 'font-size:18px' }, h('b', {}, $2(+c.estimate)), c.low || c.high ? h('span', { class: 'note' }, `  range ${$2(+c.low || 0)}–${$2(+c.high || 0)}`) : null),
          h('div', { class: 'note' }, `${basisName(c.basis)} · ${c.confidence || ''} confidence${c.at ? ' · checked ' + new Date(c.at).toLocaleDateString() : ''}`),
          c.note ? h('div', { class: 'note' }, c.note) : null,
          (c.sources || []).length ? h('div', { class: 'dsrc' }, ...c.sources.slice(0, 8).map(x => h('a', { href: x.url || '#', title: x.title || '', onclick: e => { e.preventDefault(); if (x.url) (/ebay\./.test(x.url) ? openEbay(x.url) : window.open(x.url, '_blank', 'noopener')); } },
            h('b', {}, x.price ? $2(+x.price) : '—'), ' ', x.venue || '', x.date ? ' · ' + x.date : '', x.title ? h('div', { class: 'note' }, x.title) : null))) : null)
          : h('div', { class: 'note' }, c ? (c.note || 'No reliable comps found yet.') : 'No comps yet. Re-check to look them up.'),
        h('div', { class: 'row', style: 'gap:6px;margin-top:6px' },
          h('button', { class: 'btn small primary', title: 'eBay sold listings for this item, in their own window', onclick: () => openEbay(c && c.link ? c.link : soldUrl(q)) }, 'eBay sold ↗'),
          h('button', { class: 'btn small', title: 'eBay listings for sale now', onclick: () => openEbay(`https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&_sop=15`) }, 'eBay for sale ↗'),
          h('button', { class: 'btn small', onclick: () => openEbay(`https://www.pricecharting.com/search-products?type=prices&q=${encodeURIComponent(q)}`) }, 'PriceCharting ↗')))].filter(Boolean));
  }

  /* ---------- quick add ---------- */
  // A small window for typing items in fast: fill the line, Enter adds it and clears for the next one.
  // Same item and description as an existing row adds to its quantity. Optional: find the value from eBay sold.
  function quickAdd() {
    const recent = [];
    let lookup = ctx.api ? localStorage.getItem('ssStudio.qaLookup') !== '0' : false;
    const f = {};
    const field = (k, label, attrs = {}) => (f[k] = h('input', { class: 'txt', 'aria-label': label, placeholder: label, ...attrs, onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); addOne(); } } }));
    const catSel = h('select', { class: 'txt', 'aria-label': 'Category' }, h('option', { value: '' }, 'Category (auto)'), ...cats.map(c => h('option', { value: c }, c)));
    const list = h('div', { class: 'qalist' });
    const msg = h('div', { class: 'note', 'aria-live': 'polite' }, 'Enter adds the item and starts the next one. Esc closes.');
    const box = h('div', { class: 'qabox', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Quick add to inventory' },
      h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1' }, 'Quick add'), h('button', { class: 'btn small', onclick: () => close() }, 'Done')),
      h('div', { class: 'qagrid' },
        h('label', { class: 'qafull' }, 'Item', field('name', 'Item, e.g. 2024 Silver Eagle')),
        h('label', { class: 'qafull' }, 'Description / condition', field('desc', 'e.g. BU, 1 oz .999 silver')),
        h('label', {}, 'Qty', field('qty', 'Qty', { inputmode: 'numeric', value: '1' })),
        h('label', {}, 'Cost each $', field('cost', 'Cost each', { inputmode: 'decimal' })),
        h('label', {}, 'Value each $', field('val', 'Value each (blank = look it up)', { inputmode: 'decimal' })),
        h('label', {}, 'Category', catSel),
        h('label', {}, 'Location', field('loc', 'Bin / box'))),
      ctx.api ? h('label', { class: 'lab' }, h('input', { type: 'checkbox', checked: lookup ? true : null, onchange: e => { lookup = e.target.checked; localStorage.setItem('ssStudio.qaLookup', lookup ? '1' : '0'); } }), 'When Value is blank, find it from recent sold prices') : null,
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => addOne() }, 'Add (Enter)'), msg),
      list);
    const veil = h('div', { class: 'qaveil', onclick: e => { if (e.target === veil) close(); } }, box);
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    document.body.append(veil); f.name.focus();
    function close() { document.removeEventListener('keydown', onKey); veil.remove(); ctx.render(); }
    function paintList() {
      list.replaceChildren(...recent.slice(0, 10).map(r => h('div', { class: 'qarow' },
        h('span', { style: 'flex:1;min-width:0' }, h('b', {}, r.qty + '× '), r.name, r.desc ? h('span', { class: 'note' }, ' · ' + r.desc) : null),
        h('span', { class: 'note' }, r.status),
        h('button', { class: 'btn small', title: 'Take this back out', onclick: () => undoOne(r) }, '✕'))));
    }
    function undoOne(r) {
      const it = inv.items[r.id];
      if (it) {
        if (r.merged) { it.qty = Math.max(0, i0(it.qty) - r.qty); }
        else { delete inv.items[r.id]; inv.order = inv.order.filter(x => x !== r.id); }
        persist(); paintTiles(); paintRows();
      }
      recent.splice(recent.indexOf(r), 1); paintList();
    }
    function addOne() {
      const name = f.name.value.trim(); if (!name) { f.name.focus(); return; }
      const d = { name, desc: f.desc.value.trim(), qty: i0(f.qty.value) || 1, cost: f.cost.value.trim() === '' ? '' : n(f.cost.value), val: f.val.value.trim() === '' ? '' : n(f.val.value), cat: catSel.value || '', fuzzy: false };
      const res = addToInv(inv, d);
      if (f.loc.value.trim() && !res.item.loc) res.item.loc = f.loc.value.trim();
      const r = { id: res.item.id, name: res.item.name, desc: res.item.desc, qty: d.qty, merged: res.merged, status: res.merged ? `added to existing (now ${res.item.qty})` : 'added' };
      recent.unshift(r); paintList();
      persist(); paintTiles(); paintRows();
      if (lookup && d.val === '' && ctx.api) {
        r.status += ' · finding value…'; paintList();
        const it = res.item;
        ctx.api.comps({ name: it.name, description: it.desc, search_query: `${it.name} ${it.desc || ''}`.trim(), category: it.cat || '' }).then(c => {
          if (c && c.estimate !== null && c.estimate !== undefined) {
            if (it.val === '' || it.val === null || it.val === undefined) it.val = c.estimate;
            it.comp = { estimate: c.estimate, low: c.low, high: c.high, basis: c.basis, confidence: c.confidence, note: c.note, at: Date.now(), sources: (c.sources || []).slice(0, 6), link: c.link || null };
            r.status = r.status.replace(' · finding value…', ` · ${$2(c.estimate)} (${c.basis === 'ebay_sold' ? 'eBay sold' : c.basis})`);
          } else r.status = r.status.replace(' · finding value…', ' · no value found');
          persist(); paintTiles(); paintRows(); paintList();
        }).catch(() => { r.status = r.status.replace(' · finding value…', ' · lookup failed'); paintList(); });
      }
      for (const k of ['name', 'desc', 'cost', 'val']) f[k].value = '';
      f.qty.value = '1'; f.name.focus();
      msg.textContent = `Added ${name}. Next one.`;
    }
  }

  /* ---------- toolbar ---------- */
  const search = h('input', { class: 'txt', placeholder: 'Search stock', value: U.f.q, style: 'width:200px', oninput: e => { U.f.q = e.target.value; paintRows(); paintFilterNote(); } });
  const toolbar = h('div', { class: 'row' },
    h('b', { style: 'font-size:15px;margin-right:4px' }, 'Inventory'), search,
    h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', onclick: () => { const it = newItem(); inv.items[it.id] = it; inv.order.unshift(it.id); U.sort = 'added'; U.f = { q: '', cat: [], band: [], trait: [], stock: [], loc: [] }; persist(); ctx.render(); setTimeout(() => { const el = document.querySelector(`tr[data-inv="${it.id}"] input`); if (el) el.focus(); }, 30); } }, '+ Add item'),
    h('button', { class: 'btn primary', title: 'Type items in one after another (Enter adds and starts the next)', onclick: () => quickAdd() }, '⚡ Quick add'),
    ctx.scanButton(),
    !ctx.scanning() ? h('button', { class: 'btn' + (U.showAB ? ' primary' : ''), onclick: () => { U.showAB = !U.showAB; ctx.render(); } }, U.showAB ? 'Close auto-build' : 'Auto-build a set') : null,
    h('button', { class: 'btn', onclick: () => ctx.pickFile('.csv,.tsv,.txt', text => {
      const rows = ctx.rowsFromTable(ctx.parseTable(text));
      if (!rows.length) { toast('Nothing to import in that file.'); return; }
      rows.forEach(r => addToInv(inv, { name: r.name, desc: r.desc, qty: i0(r.qty) || 1, cost: r.cost, val: r.val, fuzzy: false }));
      persist(true); ctx.render(); toast(`Imported ${rows.length} rows (matching items added to their quantity).`);
    }) }, 'Import CSV'),
    h('button', { class: 'btn', onclick: () => {
      const head = ['Item', 'Description', 'Category', 'On hand', 'In sets', 'Free', 'Cost each', 'Value each', 'Location'];
      const lines = [head.join(',')].concat(inv.order.map(id => { const it = inv.items[id], s = S[id]; return [it.name, it.desc, it.cat, Math.round(s.onHandU * 1000) / 1000, s.inSets, s.free, it.cost, it.val, it.loc].map(csvCell).join(','); }));
      ctx.download('SetShark-inventory-' + new Date().toISOString().slice(0, 10) + '.csv', lines.join('\n'), 'text/csv');
    } }, 'Download CSV'));

  /* ---------- auto-build ---------- */
  const A = U.ab;
  // Categories that actually have stock, biggest first; default to the biggest so a build doesn't mix categories.
  const catCount = {};
  for (const id of inv.order) { const it = inv.items[id]; if (it.name && it.cat) catCount[it.cat] = (catCount[it.cat] || 0) + Math.max(0, S[id].onHandU); }
  const stockCats = Object.keys(catCount).sort((a, b) => catCount[b] - catCount[a]);
  if (!A.catPicked) A.cat = stockCats.length > 1 ? stockCats[0] : '';
  const out = h('div');
  const numIn = (k, label, w, extra = {}) => h('label', { class: 'lab abf' }, label, h('input', { class: 'txt', value: A[k], inputmode: 'decimal', style: `width:${w}`, oninput: e => { A[k] = e.target.value; }, ...extra }));
  const feeBtn = (k, l) => h('button', { class: A.fee === k ? 'on' : '', onclick: e => { A.fee = k; e.target.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === e.target)); } }, l);
  function build(reshuffle) {
    if (reshuffle) A.seed = (A.seed || 1) + 1;
    const only = A.useFilters && anyFilter() ? new Set(visible().map(it => it.id)) : null;
    const res = autoBuild(inv, db.sets, { ...A, only, cats: A.cat ? [A.cat] : [], spots: i0(A.spots), price: n(A.price), hits: i0(A.hits), chases: i0(A.chases), st: n(A.st), margin: n(A.margin), floorMix: i0(A.floorMix) });
    U.built = res; paintBuilt();
  }
  function paintBuilt() {
    const res = U.built;
    if (!res) { out.replaceChildren(); return; }
    if (!res.rows.length) { out.replaceChildren(...res.warn.map(w => h('div', { class: 'chk warn' }, w))); return; }
    const set = { rows: res.rows.map(r => ({ ...r, sold: '', num: false, env: false })), fee: A.fee, st: A.st, margin: A.margin, spotPrice: A.price, basis: A.basis || 'value' };
    const P = pricing(set), t = P.t;
    const at = P.at;
    out.replaceChildren(
      h('div', { class: 'built' },
        h('div', {}, h('b', {}, `${t.spots} spots · ${t.hits} hits · ${t.chases} chases`), h('span', { class: 'note' }, t.hits ? ` · 1 in ${(t.spots / t.hits).toFixed(1)}` : '')),
        h('div', { class: 'note' }, `Cost ${$(t.cost)} · value ${$(t.val)} · break-even ${$2(P.be)} at ${A.st}% sold`),
        at ? h('div', {}, `At ${$2(n(A.price))}: `, h('b', { class: at.profit >= 0 ? 'pos' : 'neg' }, (at.profit >= 0 ? '+' : '') + $(at.profit)), ` profit (${Math.round(at.margin * 100)}%) if ${A.st}% sells`) : null,
        h('div', { class: 'note' }, `Price for your ${A.margin}% goal: ${$2(P.target)}`)),
      ...res.warn.map(w => h('div', { class: 'chk warn' }, w)),
      h('table', { class: 'mini' }, ...res.rows.map((r, i) => h('tr', {},
        h('td', { class: 'tag t-' + r.type }, r.type), h('td', { class: 'r' }, r.qty + '×'), h('td', {}, r.name, r.desc ? h('span', { class: 'note' }, ' · ' + r.desc) : ''),
        h('td', { class: 'r', title: 'Value each' }, $(n(r.val) || n(r.cost))),
        h('td', { class: 'r', style: 'white-space:nowrap' },
          h('button', { class: 'recomp', title: 'Swap for another item', 'aria-label': 'Swap ' + r.name, onclick: e => {
            const used = new Set(res.rows.map(x => x.invId));
            swapMenu(h, e.currentTarget, swapOptions(inv, db.sets, r, { price: n(A.price), exclude: used }), it => { res.rows[i] = swapRow(r, it); paintBuilt(); }, [
              { label: `Keep ${r.name} out of sets and swap`, run: () => { const it0 = inv.items[r.invId]; if (it0) { it0.noSets = true; persist(); paintRows(); } const alt = swapOptions(inv, db.sets, r, { price: n(A.price), exclude: used })[0]; if (alt) res.rows[i] = swapRow(r, alt.it); else res.rows.splice(i, 1); paintBuilt(); } }]);
          } }, '⇄'),
          h('button', { class: 'recomp', title: 'Take this out of the set', 'aria-label': 'Remove ' + r.name, onclick: () => { res.rows.splice(i, 1); paintBuilt(); } }, '✕'))))),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn primary', onclick: () => ctx.createSet(res, A) }, 'Open in set builder'),
        h('button', { class: 'btn', onclick: () => build(true) }, 'Shuffle hits')));
  }
  // Guide from Insights: the odds of the sets you've watched as a buyer.
  function oddsHint() {
    const L = db.learn && db.learn.sets && db.learn.sets.length ? rollup(db.learn.sets) : null;
    if (!L || !L.oneIn || L.spots < 50) return null;
    const sug = Math.max(1, Math.round(i0(A.spots) / L.oneIn));
    return h('div', { class: 'note', style: 'margin-top:6px' }, `Sets you've watched average ${L.oneIn < 10 ? L.oneIn.toFixed(1) : Math.round(L.oneIn)} spots per hit (${L.sets} sets): about ${sug} hits for ${i0(A.spots)} spots. `,
      h('a', { href: '#', onclick: e => { e.preventDefault(); A.hits = sug; if (i0(A.chases) > sug) A.chases = Math.max(1, Math.round(sug / 4)); ctx.render(); } }, 'Use that'));
  }
  const ab = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1' }, 'Auto-build a set'), h('button', { class: 'btn small', 'aria-label': 'Close auto-build', onclick: () => { U.showAB = false; ctx.render(); } }, '✕')),
    h('div', { class: 'note', style: 'margin-bottom:8px' }, 'Picks hits, chases and floors from your stock to hit your price and profit goal.'),
    h('div', { class: 'abgrid' },
      numIn('spots', 'Spots', '70px'), numIn('price', 'Spot price $', '70px'),
      numIn('hits', 'Hits (incl. chases)', '60px'), numIn('chases', 'Chases', '60px'),
      numIn('st', 'Sells through %', '60px'), numIn('margin', 'Profit goal %', '60px'),
      numIn('floorMix', 'Floor items to mix', '60px')),
    oddsHint(),
    h('div', { class: 'feeopts', style: 'margin:8px 0' }, feeBtn('coin', 'Coins & Money 4%'), feeBtn('std', 'Standard 8%')),
    h('div', { class: 'kv', style: 'align-items:center;margin-bottom:6px' }, h('span', {}, 'Budget from'),
      h('div', { class: 'feeopts', style: 'margin:0' },
        h('button', { class: (U.ab.basis || 'value') === 'value' ? 'on' : '', title: 'Build to your profit goal using what the items are worth', onclick: () => { U.ab.basis = 'value'; ctx.render(); } }, 'Item value'),
        h('button', { class: U.ab.basis === 'cost' ? 'on' : '', onclick: () => { U.ab.basis = 'cost'; ctx.render(); } }, 'What I paid'))),
    stockCats.length > 1 ? h('label', { class: 'lab abf', style: 'margin:4px 0' }, 'Build from',
      h('select', { class: 'txt', onchange: e => { A.cat = e.target.value; A.catPicked = true; } }, h('option', { value: '' }, 'All categories'),
        ...stockCats.map(c => h('option', { value: c, selected: A.cat === c ? true : null }, c)))) : null,
    stockCats.length > 1 && !A.cat ? h('div', { class: 'note' }, 'Tip: Whatnot sets usually stay in one category (coins can\'t mix with cards or paper money).') : null,
    h('label', { class: 'lab', style: 'margin:4px 0' }, h('input', { type: 'checkbox', checked: A.useFilters ? true : null, onchange: e => { A.useFilters = e.target.checked; } }), 'Only use items shown by the inventory filters'),
    h('label', { class: 'lab', style: 'margin:6px 0' }, h('input', { type: 'checkbox', checked: A.onlyFree ? true : null, onchange: e => { A.onlyFree = e.target.checked; } }), 'Only stock not already in other sets'),
    h('button', { class: 'btn primary', style: 'width:100%', onclick: () => build(false) }, 'Build it'),
    h('div', { class: 'note', style: 'margin-top:6px' }, 'Hits are worth at least the spot price, chases 3×, floors less than the spot price (by Value, or Cost when there\'s no value).'),
    out);

  paintTiles(); paintRows(); paintBuilt(); paintFilterNote();
  // While scanning, the side column shows the Scanned list instead of Auto-build, so new items stay in view.
  function addGrip(side, key = 'ssStudio.trayW', def = () => Math.round(window.innerWidth * 0.5)) {
    // Drag the left edge of the Scanned panel to make it wider or narrower; the camera takes the rest. Width is remembered.
      const clampW = w => Math.max(300, Math.min(window.innerWidth - 380, w));
      let w = clampW(parseInt(localStorage.getItem(key), 10) || def());
      side.style.width = w + 'px';
      const grip = h('div', { class: 'grip', title: 'Drag to resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Resize the Scanned panel', tabindex: 0,
        onkeydown: e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { w = clampW(w + (e.key === 'ArrowLeft' ? 40 : -40)); side.style.width = w + 'px'; localStorage.setItem(key, String(w)); e.preventDefault(); } },
        onpointerdown: e => {
          e.preventDefault(); grip.setPointerCapture(e.pointerId);
          const x0 = e.clientX, w0 = w;
          const move = ev => { w = clampW(w0 + (x0 - ev.clientX)); side.style.width = w + 'px'; };
          const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); localStorage.setItem(key, String(w)); };
          grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
        } });
    side.append(grip);
  }
  const scanning = ctx.scanning();
  const side = h('div', { class: 'side' + (scanning ? ' scanside' : '') });
  if (scanning) {
    addGrip(side);
    ctx.dockScan(side);
  } else { if (ctx.dockScan) ctx.dockScan(null); if (U.showAB && !U.openId) side.append(ab); }
  if (U.openId && inv.items[U.openId]) {
    // Details replace whatever is on the right (the Scanned list goes back into the scanner card while they're open).
    if (scanning) ctx.dockScan(null);
    [...side.children].forEach(ch => { if (!ch.classList.contains('grip')) ch.remove(); });
    side.classList.add('scanside');
    side.querySelector('.grip') && side.querySelector('.grip').remove();
    addGrip(side, 'ssStudio.detailW', () => Math.min(560, Math.round(window.innerWidth * 0.4)));
    paintDetail(); side.append(detail);
  } else if (U.openId) U.openId = null;
  return h('div', { class: 'wrap' + (scanning || U.openId ? ' scanwrap' : '') },
    h('div', { class: 'main' }, toolbar, tiles, filters(), filterNote, ctx.scanArea(), h('div', { class: 'sheet' }, table),
      h('datalist', { id: 'invcats' }, ...cats.map(c => h('option', { value: c }))),
      h('div', { class: 'note' }, 'Click any cell to edit it. On hand goes down by itself as Sold is filled in on sets (typed or from the live tool). Free = on hand minus what unfinished sets still hold. Cost on hand = what you paid × on hand; value = Value each × on hand. Paste rows from a spreadsheet straight into the table.')),
    (scanning || U.showAB || U.openId) ? side : null);
}

export { guessCat };
