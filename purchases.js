// SetShark Studio: purchases you make as a buyer, and their TRUE cost. Pure logic, no DOM.
//
// An "order" here = what you bought in one show (Whatnot ships per show), however it got in:
// logged live by the extension, read from your Whatnot purchases, or typed in.
//
// True cost (user's rule, Dec 10): everything spent chasing in a set goes on the hit you were
// chasing, minus what the floors you got along the way are worth.
//   1. Shipping, tax and fees on the order are spread over its items by price paid.
//   2. Per set, in the order you bought them, spots are grouped into runs that end at a hit.
//      Hit cost = everything spent in the run − value of the floors in the run (never below $0).
//      Floors in the run cost what they're worth (their value), so nothing is lost or double counted.
//      If the floors are worth more than the run cost, the run is split by value instead.
//   3. Spots after your last hit (no hit yet) split their cost over those items by value.
//   Items not from a surprise set cost what you paid plus their share of shipping/tax.

const n = v => { const x = parseFloat(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? x : 0; };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const r2 = x => Math.round(x * 100) / 100;

export const STATUS = { on_the_way: 'On the way', delivered: 'Delivered', added: 'In inventory' };
export function emptyBuys() { return { orders: {}, order: [], seen: {} }; }
export function newOrder(d = {}) {
  return { id: uid(), src: 'manual', at: Date.now(), show: '', seller: '', status: 'on_the_way', deliveredAt: null, addedAt: null,
    shipping: '', tax: '', fees: '', items: [], notes: '', ...d };
}
export function newBuyItem(d = {}) {
  return { id: uid(), title: '', desc: '', price: '', value: '', hit: null, received: false, set: '', spotId: null, at: Date.now(), qty: 1, ...d };
}

// Hit or floor: the seller's own call wins; otherwise worth at least 2× the average spot price paid in that set.
export function isHit(it, avgSpot) {
  if (it.hit === true || it.hit === false) return it.hit;
  const v = n(it.value);
  return !!it.set && v > 0 && avgSpot > 0 && v >= avgSpot * 2;
}

export function trueCosts(order) {
  const items = order.items;
  const out = {}; // id -> {paid, extra, cost, note, hit, run}
  const extras = n(order.shipping) + n(order.tax) + n(order.fees);
  const live = items.filter(it => it.fixedCost === undefined || it.fixedCost === null);
  const paidSum = live.reduce((a, it) => a + n(it.price) * (+it.qty || 1), 0);
  for (const it of items) {
    const q = +it.qty || 1, p = n(it.price) * q;
    const isLive = it.fixedCost === undefined || it.fixedCost === null;
    const extra = extras && isLive ? (paidSum ? extras * p / paidSum : extras / live.length) : 0;
    out[it.id] = { paid: p, extra, spend: p + extra, cost: p + extra, note: '', hit: false };
  }
  // Group surprise-set spots by set, in buying order.
  const sets = new Map();
  for (const it of [...items].sort((a, b) => (a.at || 0) - (b.at || 0))) {
    if (!it.set) continue;
    if (!sets.has(it.set)) sets.set(it.set, []);
    sets.get(it.set).push(it);
  }
  // Items split off into a "still to arrive" order keep the cost worked out with the rest of their run.
  for (const it of items) if (it.fixedCost !== undefined && it.fixedCost !== null) { out[it.id].cost = n(it.fixedCost); out[it.id].note = 'worked out with the rest of its order'; out[it.id].fixed = true; }
  for (const [, list0] of sets) {
    const list = list0.filter(it => !out[it.id].fixed);
    if (!list.length) continue;
    const avg = list.reduce((a, it) => a + n(it.price), 0) / list.length;
    let run = [];
    const close = (hit) => {
      const spend = run.reduce((a, it) => a + out[it.id].spend, 0);
      const floors = run.filter(it => it !== hit);
      const floorVal = floors.reduce((a, it) => a + n(it.value) * (+it.qty || 1), 0);
      if (hit && spend - floorVal >= 0) {
        for (const f of floors) { out[f.id].cost = n(f.value) * (+f.qty || 1); out[f.id].note = 'floor at its value'; }
        out[hit.id].cost = spend - floorVal; out[hit.id].hit = true;
        out[hit.id].note = `${run.length} spot${run.length > 1 ? 's' : ''} ${r2(spend).toFixed(2)}` + (floorVal ? ` − floors ${r2(floorVal).toFixed(2)}` : '');
        out[hit.id].run = run.length;
      } else {
        // No hit yet, or floors worth more than the run: split by value (evenly when nothing has a value).
        const vals = run.map(it => n(it.value) * (+it.qty || 1));
        const tv = vals.reduce((a, b) => a + b, 0);
        run.forEach((it, k) => { out[it.id].cost = tv ? spend * vals[k] / tv : spend / run.length; out[it.id].note = hit ? 'split by value' : 'no hit yet: split by value'; });
        if (hit) out[hit.id].hit = true;
      }
      run = [];
    };
    for (const it of list) {
      run.push(it);
      if (isHit(it, avg)) close(it);
    }
    if (run.length) close(null);
  }
  for (const id in out) out[id].cost = r2(Math.max(0, out[id].cost));
  return out;
}

export function orderTotals(order) {
  const C = trueCosts(order);
  const t = { items: order.items.length, received: 0, paid: 0, extras: n(order.shipping) + n(order.tax) + n(order.fees), value: 0, hits: 0 };
  for (const it of order.items) {
    t.paid += C[it.id].paid; t.value += n(it.value) * (+it.qty || 1);
    if (it.received) t.received++;
    if (C[it.id].hit) t.hits++;
  }
  t.total = t.paid + t.extras;
  return t;
}

// Wins logged live by the extension -> orders, one per show. Already-imported wins are skipped.
export function importWins(buys, wins) {
  let added = 0;
  for (const w of wins) {
    const key = w.id || `${w.show}|${w.spotId}|${w.at}`;
    if (buys.seen[key]) continue;
    buys.seen[key] = 1;
    const day = new Date(w.at).toDateString();
    let o = buys.order.map(id => buys.orders[id]).find(x => x.src === 'live' && x.showKey === w.showKey && new Date(x.at).toDateString() === day && x.status === 'on_the_way');
    if (!o) { o = newOrder({ src: 'live', at: w.at, show: w.show || 'Whatnot show', showKey: w.showKey || '' }); buys.orders[o.id] = o; buys.order.unshift(o.id); }
    o.items.push(newBuyItem({ title: w.title || '(not revealed yet)', price: w.price ?? '', set: w.set || '', spotId: w.spotId || null, at: w.at }));
    added++;
  }
  return added;
}
