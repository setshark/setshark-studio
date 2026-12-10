// SetShark Studio: Orders page (what you bought as a buyer). Track On the way → Delivered,
// check items in (by tap or by scanning them with the camera), then add them to inventory at true cost.
import { STATUS, newOrder, newBuyItem, trueCosts, orderTotals } from './purchases.js?v=202612101308';
import { addToInv } from './inventory.js?v=202612101308';
import { getPhoto } from './scan.js?v=202612101308';

const n = v => { const x = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? x : 0; };
const $2 = x => (x < 0 ? '−$' : '$') + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $0 = x => (x < 0 ? '−$' : '$') + Math.round(Math.abs(x)).toLocaleString('en-US');
const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const words = s => new Set(norm(s).split(' ').filter(w => w.length > 1 || /\d/.test(w)));

// Find the open order item a scanned item most likely is (not yet received). Exported for tests.
export function matchScan(buys, d) {
  const sw = words(`${d.name} ${d.desc || ''}`);
  let best = null, bestScore = 0;
  for (const id of buys.order) {
    const o = buys.orders[id];
    if (o.status === 'added' || o.unmatched) continue;
    for (const it of o.items) {
      if (it.received) continue;
      const iw = words(`${it.title} ${it.desc || ''}`);
      let inter = 0; for (const w of sw) if (iw.has(w)) inter++;
      const score = inter / Math.max(1, Math.min(sw.size, iw.size));
      if (score > bestScore + 1e-9 || (Math.abs(score - bestScore) < 1e-9 && best && o.at < best.o.at)) { best = { o, it }; bestScore = score; }
    }
  }
  return bestScore >= 0.6 ? best : null;
}

export function ordPage(ctx) {
  const { db, h, persist, toast } = ctx;
  const buys = db.buys;
  const U = ctx.ui;
  U.tab = U.tab || 'open';

  const list = buys.order.map(id => buys.orders[id]).filter(Boolean);
  const open = list.filter(o => o.status === 'on_the_way'), arrived = list.filter(o => o.status === 'delivered'), done = list.filter(o => o.status === 'added');
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const spentMonth = list.filter(o => o.at >= +month).reduce((a, o) => a + orderTotals(o).total, 0);
  const notIn = list.filter(o => o.status !== 'added').reduce((a, o) => a + o.items.filter(i => !i.received).length, 0);

  const tile = (l, v, f, cls) => h('div', {}, h('div', { class: 'l' }, l), h('div', { class: 'v ' + (cls || '') }, String(v)), h('div', { class: 'l' }, f));
  const tiles = h('div', { class: 'invtiles' },
    tile('On the way', open.length, `${open.reduce((a, o) => a + o.items.length, 0)} items`),
    tile('Delivered', arrived.length, 'waiting to go into inventory'),
    tile('Not checked in', notIn, 'items not marked received', notIn ? '' : ''),
    tile('Spent this month', $0(spentMonth), 'incl. shipping and tax'));

  const tabs = h('div', { class: 'seg' }, ...[['open', `Open (${open.length + arrived.length})`], ['done', `In inventory (${done.length})`], ['all', 'All']].map(([k, l]) =>
    h('button', { class: U.tab === k ? 'on' : '', onclick: () => { U.tab = k; ctx.render(); } }, l)));
  const shown = U.tab === 'open' ? [...arrived, ...open] : U.tab === 'done' ? done : list;

  const toolbar = h('div', { class: 'row' },
    h('b', { style: 'font-size:15px;margin-right:4px' }, 'Orders'), tabs, h('span', { style: 'flex:1' }),
    h('button', { class: 'btn', onclick: () => { const o = newOrder({ show: 'New order' }); o.items.push(newBuyItem()); buys.orders[o.id] = o; buys.order.unshift(o.id); U.tab = 'open'; persist(true); ctx.render(); } }, '+ Add order'),
    ctx.scanButton());

  const cards = shown.length ? shown.map(card) : [h('div', { class: 'card note', style: 'text-align:center;padding:22px' },
    list.length ? 'Nothing here.' : 'No orders yet. Wins you make in shows come in from the SetShark Studio extension; you can also add an order by hand.')];

  function card(o) {
    const C = trueCosts(o), T = orderTotals(o);
    const save = () => { persist(); };
    const repaint = () => { persist(); ctx.render(); };
    const field = (k, label, w) => h('label', { class: 'lab' }, label, h('input', { class: 'txt', value: o[k], inputmode: 'decimal', placeholder: '$0', style: `width:${w}`, onchange: e => { o[k] = e.target.value; repaint(); } }));
    const pill = h('span', { class: 'pill s-' + o.status }, o.unmatched ? 'Received, not matched' : STATUS[o.status]);
    const rows = o.items.map(it => {
      const c = C[it.id];
      const img = h('img', { class: 'thumb', alt: '' });
      if (it.photo) getPhoto(it.photo).then(src => { if (src) img.src = src; else img.remove(); }).catch(() => img.remove()); else img.remove();
      const ti = (k, ph, extra = {}) => h('input', { value: it[k] ?? '', placeholder: ph, oninput: e => { it[k] = e.target.value; save(); }, onchange: () => ctx.render(), ...extra });
      return h('tr', { class: it.received ? 'got' : '' },
        h('td', { class: 'ck' }, h('input', { type: 'checkbox', checked: it.received ? true : null, title: 'Received', disabled: o.status === 'added' ? true : null, onchange: e => { it.received = e.target.checked; repaint(); } })),
        h('td', { class: 'ph' }, it.photo ? img : ''),
        h('td', {}, ti('title', 'Item'), it.set ? h('div', { class: 'sub' }, 'Set: ' + it.set) : null),
        h('td', {}, ti('desc', 'Description / condition')),
        h('td', {}, ti('price', '$', { class: 'r', inputmode: 'decimal' })),
        h('td', { title: it.comp && it.comp.estimate !== undefined ? `Comp ${$2(+it.comp.estimate || 0)}` : null }, ti('value', '$', { class: 'r', inputmode: 'decimal' })),
        h('td', { class: 'c' }, it.set ? h('button', { class: 'star' + (c.hit ? ' on' : ''), title: it.hit === null ? 'Auto: a hit when worth 2× the average spot price. Tap to set it yourself.' : 'Set by you. Tap to change.', onclick: () => { it.hit = !c.hit; repaint(); } }, c.hit ? '★' : '☆') : ''),
        h('td', { class: 'r tc', title: c.note || null }, $2(c.cost), c.note && c.hit ? h('div', { class: 'sub' }, c.note) : null),
        h('td', {}, o.status === 'added' ? '' : h('button', { class: 'del', title: 'Remove', onclick: () => { o.items = o.items.filter(x => x !== it); repaint(); } }, '×')));
    });
    const missing = o.items.filter(i => !i.received).length;
    return h('div', { class: 'card ocard' },
      h('div', { class: 'row', style: 'justify-content:space-between' },
        h('div', { class: 'row', style: 'gap:8px' },
          h('input', { class: 'txt oname', value: o.show, placeholder: 'Show / seller', onchange: e => { o.show = e.target.value; save(); } }),
          h('span', { class: 'note' }, new Date(o.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + (o.src === 'live' ? ' · logged live' : o.src === 'history' ? ' · from Whatnot' : '')),
          pill),
        h('div', { class: 'note' }, `${T.items} item${T.items === 1 ? '' : 's'} · paid ${$2(T.paid)}${T.extras ? ' + ' + $2(T.extras) + ' ship/tax' : ''} · worth ${$0(T.value)}`)),
      h('div', { class: 'sheet', style: 'margin-top:8px' }, h('table', { class: 'grid ogrid' },
        h('thead', {}, h('tr', { class: 'names' }, h('th', { style: 'width:30px', title: 'Received' }, '✓'), h('th', { style: 'width:42px' }), h('th', {}, 'Item'), h('th', {}, 'Description'), h('th', { class: 'r', style: 'width:76px' }, 'Paid'), h('th', { class: 'r', style: 'width:76px' }, 'Value'), h('th', { style: 'width:44px', title: 'Hit' }, 'Hit'), h('th', { class: 'r', style: 'width:110px' }, 'True cost'), h('th', { style: 'width:30px' }))),
        h('tbody', {}, ...rows))),
      h('div', { class: 'row', style: 'margin-top:8px' },
        o.status === 'added' ? null : h('button', { class: 'btn small', onclick: () => { o.items.push(newBuyItem({ set: o.items.length && o.items[o.items.length - 1].set || '' })); repaint(); } }, '+ Item'),
        field('shipping', 'Shipping', '64px'), field('tax', 'Tax', '58px'), field('fees', 'Fees', '58px'),
        h('span', { style: 'flex:1' }),
        o.status === 'on_the_way' ? h('button', { class: 'btn', onclick: () => { o.status = 'delivered'; o.deliveredAt = Date.now(); repaint(); toast('Marked delivered. Check items in, then add them to inventory.'); } }, 'Mark delivered') : null,
        o.status === 'delivered' && !o.unmatched ? h('button', { class: 'btn small', onclick: () => { o.status = 'on_the_way'; repaint(); } }, 'Not yet') : null,
        o.status !== 'added' ? h('button', { class: 'btn primary', onclick: () => addOrder(o) }, missing && o.items.length - missing ? `Add ${o.items.length - missing} received to inventory` : 'Add to inventory') : null,
        o.status === 'added' ? h('span', { class: 'note' }, 'Added ' + new Date(o.addedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })) : null,
        h('button', { class: 'btn small danger', onclick: () => { if (!confirm('Delete this order? Items already added to inventory stay there.')) return; delete buys.orders[o.id]; buys.order = buys.order.filter(x => x !== o.id); repaint(); } }, 'Delete')),
      missing && o.status === 'delivered' ? h('div', { class: 'chk warn', style: 'margin-top:8px' }, `${missing} item${missing > 1 ? 's' : ''} not checked in yet. Scan them or tick them when you have them; anything missing can be raised with the seller.`) : null);
  }

  function addOrder(o) {
    const C = trueCosts(o);
    const got = o.items.filter(i => i.received);
    if (!got.length) { if (!confirm('No items are ticked as received. Add all of them anyway?')) return; o.items.forEach(i => { i.received = true; }); return addOrder(o); }
    for (const it of got) {
      if (it.invItemId) continue;
      const r = addToInv(db.inv, { name: it.title, desc: it.desc, qty: +it.qty || 1, cost: C[it.id].cost, val: it.value === '' ? '' : n(it.value), photo: it.photo || null, comp: it.comp || null, cert: it.cert || '' });
      it.invItemId = r.item.id;
    }
    const left = o.items.filter(i => !i.received);
    if (left.length) {
      left.forEach(i => { i.fixedCost = C[i.id].cost; });
      // Keep what hasn't arrived in an open order so it can still be checked in.
      const rest = newOrder({ ...o, id: undefined, items: left, status: 'on_the_way', shipping: '', tax: '', fees: '', show: o.show + ' (still to arrive)' });
      delete rest.id; rest.id = Math.random().toString(36).slice(2, 10);
      buys.orders[rest.id] = rest; buys.order.unshift(rest.id);
      o.items = got;
    }
    o.status = 'added'; o.addedAt = Date.now();
    persist(true); ctx.render();
    toast(`Added ${got.length} item${got.length > 1 ? 's' : ''} to inventory at true cost.`);
  }

  return h('div', { class: 'wrap' },
    h('div', { class: 'main', style: 'flex-basis:100%' }, toolbar, tiles, ctx.scanArea(),
      ...cards,
      h('div', { class: 'note' }, 'True cost: in a surprise set, everything you spent chasing goes on the hit (★), less what the floors you got along the way are worth; floors go in at their value. Shipping, tax and fees are spread over the order by price. Hover a cost to see the working.')));
}

// Scanner hand-off for the Orders page: check the matching item in, or keep it as received-not-matched.
export function scanIntoOrders(db, d) {
  const m = matchScan(db.buys, d);
  if (m) {
    m.it.received = true;
    if (d.cert) m.it.cert = String(d.cert).toUpperCase();
    if (d.photo) m.it.photo = d.photo;
    if ((m.it.value === '' || m.it.value === null) && d.val !== '' && d.val !== undefined) m.it.value = d.val;
    if (d.comp) m.it.comp = d.comp;
    if (!m.it.desc && d.desc) m.it.desc = d.desc;
    if (m.o.status === 'on_the_way') { m.o.status = 'delivered'; m.o.deliveredAt = Date.now(); }
    return { matched: true, order: m.o, item: m.it };
  }
  let o = db.buys.order.map(id => db.buys.orders[id]).find(x => x.unmatched && x.status !== 'added');
  if (!o) { o = newOrder({ show: 'Received, not matched', unmatched: true, status: 'delivered', src: 'scan' }); db.buys.orders[o.id] = o; db.buys.order.unshift(o.id); }
  o.items.push(newBuyItem({ title: d.name || '', desc: d.desc || '', value: d.val ?? '', photo: d.photo || null, comp: d.comp || null, received: true, cert: d.cert ? String(d.cert).toUpperCase() : '' }));
  return { matched: false, order: o };
}
