// Studio cloud sync: your sets, shows and inventory saved to your SetShark account (Firestore), photos to
// Cloud Storage. The browser copy stays the working copy; the cloud is a backup and keeps every device in step.
//
// Records: one Firestore doc per set, show, inventory item, plus small "meta" docs for lists and order.
//   studio/{uid}/rec/{key}  { k: key, d: JSON text, u: ms, dev: device id, del?: true }
//   Storage: studio/{uid}/photos/{photoId}
// Merging: each record carries the time it last changed. A change made here since the last sync is kept
// and sent; otherwise the cloud's newer copy is taken. Same record changed on two devices: the newer wins.
// Buyer names are never in Studio's data, so nothing about buyers goes to the cloud.

const hash = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0).toString(36) + ':' + s.length; };

// Split Studio's data into records, and put records back together.
export function toRecords(db) {
  const R = {};
  const { sets = {}, order = [], current = null, inv = {}, shows = {}, ...rest } = db;
  R.meta = { order };                       // which set is open stays per device
  for (const [id, s] of Object.entries(sets)) R['set:' + id] = s;
  const { items: showItems = {}, ...showRest } = shows;
  R.shows = showRest;
  for (const [id, s] of Object.entries(showItems)) R['show:' + id] = s;
  const { items: invItems = {}, ...invRest } = inv;
  R.inv = invRest;
  for (const [id, it] of Object.entries(invItems)) R['inv:' + id] = it;
  for (const [k, v] of Object.entries(rest)) R['x:' + k] = v;
  return R;
}
export function fromRecords(R) {
  const db = { sets: {}, order: [], current: null, inv: { items: {} }, shows: { items: {} } };
  for (const [key, v] of Object.entries(R)) {
    if (key === 'meta') { db.order = v.order || []; }
    else if (key === 'shows') Object.assign(db.shows, v, { items: db.shows.items });
    else if (key === 'inv') Object.assign(db.inv, v, { items: db.inv.items });
    else if (key.startsWith('set:')) db.sets[key.slice(4)] = v;
    else if (key.startsWith('show:')) db.shows.items[key.slice(5)] = v;
    else if (key.startsWith('inv:')) db.inv.items[key.slice(4)] = v;
    else if (key.startsWith('x:')) db[key.slice(2)] = v;
  }
  // Lists only name what exists; anything that exists but isn't listed is added at the end (nothing goes missing).
  db.order = db.order.filter(id => db.sets[id]); for (const id of Object.keys(db.sets)) if (!db.order.includes(id)) db.order.push(id);
  if (Array.isArray(db.shows.order)) { db.shows.order = db.shows.order.filter(id => db.shows.items[id]); for (const id of Object.keys(db.shows.items)) if (!db.shows.order.includes(id)) db.shows.order.push(id); }
  if (Array.isArray(db.inv.order)) { db.inv.order = db.inv.order.filter(id => db.inv.items[id]); for (const id of Object.keys(db.inv.items)) if (!db.inv.order.includes(id)) db.inv.order.push(id); }
  if (!db.sets[db.current]) db.current = db.order[0] || null;
  return db;
}
const photoIds = v => { const out = new Set(); const walk = o => { if (!o || typeof o !== 'object') return; for (const [k, x] of Object.entries(o)) { if ((k === 'photo' || k === 'photoBack') && typeof x === 'string' && x) out.add(x); else if (x && typeof x === 'object') walk(x); } }; walk(v); return out; };

// adapter: { uid, list(sinceMs) -> [{k,d,u,dev,del}], write([{k,d?,u,dev,del?}]), listen(sinceMs, cb) -> unsubscribe,
//            putPhoto(id, dataUrl), getPhoto(id) -> dataUrl|null }
// app: { getDb(), setDb(db, why), localPhoto(id), savePhoto(id, dataUrl), status(text, bad), busy() -> bool }
export function makeSync(adapter, app, opts = {}) {
  const KEY = 'ssStudio.cloud.' + adapter.uid;
  const dev = (() => { let d = localStorage.getItem('ssStudio.dev'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('ssStudio.dev', d); } return d; })();
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null') || { seen: {}, photos: {}, since: 0 }; } catch { return { seen: {}, photos: {}, since: 0 }; } };
  let S = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* full: sync still works this session */ } };
  let timer = null, running = false, again = false, unsub = null, pendingRemote = [], lastOk = 0, failed = false;
  const now = () => Date.now();
  const delay = opts.delay ?? 2500;

  // Take cloud records into the local copy. Returns how many changed here.
  function apply(remote) {
    if (!remote.length) return 0;
    const R = toRecords(app.getDb());
    let changed = 0;
    for (const r of remote) {
      if (r.u > S.since) S.since = r.u;
      const local = R[r.k], seen = S.seen[r.k];
      const localJ = local === undefined ? null : JSON.stringify(local);
      const localDirty = seen ? (localJ === null ? !seen.del : hash(localJ) !== seen.h) : localJ !== null;
      if (seen && r.u <= seen.u) continue;                                   // already have this one
      if (localDirty && seen && r.u <= (seen.lu || 0)) continue;             // our edit is newer: keep it, it gets sent
      if (localDirty && !seen && localJ !== null && !r.del) {
        // First sync on this device and both have it: keep whichever changed last.
        const lu = +(local && (local.updated || local.added)) || 0;
        if (lu > r.u) continue;
      }
      if (r.del) { if (local !== undefined) { delete R[r.k]; changed++; } S.seen[r.k] = { h: null, u: r.u, del: true }; }
      else {
        let v; try { v = JSON.parse(r.d); } catch { continue; }
        if (localJ !== r.d) { R[r.k] = v; changed++; }
        S.seen[r.k] = { h: hash(r.d), u: r.u };
      }
    }
    if (changed) app.setDb(fromRecords(R), 'cloud');
    save();
    return changed;
  }

  // Send what changed here since the last sync.
  async function push() {
    const R = toRecords(app.getDb());
    const out = [], t = now();
    for (const [k, v] of Object.entries(R)) {
      const j = JSON.stringify(v), hh = hash(j), seen = S.seen[k];
      if (seen && !seen.del && seen.h === hh) continue;
      out.push({ k, d: j, u: t, dev, _h: hh });
    }
    for (const [k, seen] of Object.entries(S.seen)) if (!seen.del && !(k in R)) out.push({ k, u: t, dev, del: true });
    if (out.length) {
      await adapter.write(out.map(({ _h, ...x }) => x));
      for (const x of out) S.seen[x.k] = x.del ? { h: null, u: x.u, del: true } : { h: x._h, u: x.u, lu: x.u };
      if (t > S.since) S.since = t;
      save();
    }
    // Photos: send any this device has that the cloud doesn't, fetch any the cloud has that we don't.
    const want = new Set(); for (const v of Object.values(R)) for (const id of photoIds(v)) want.add(id);
    for (const id of want) {
      if (S.photos[id] === 'up') continue;
      const mine = await app.localPhoto(id);
      if (mine) { try { await adapter.putPhoto(id, mine); S.photos[id] = 'up'; save(); } catch { /* next time */ } }
      else { try { const got = await adapter.getPhoto(id); if (got) { await app.savePhoto(id, got); S.photos[id] = 'up'; save(); } } catch { /* next time */ } }
    }
    return out.length;
  }

  async function run() {
    if (running) { again = true; return; }
    running = true;
    try {
      if (!navigator.onLine) throw new Error('offline');
      apply(await adapter.list(S.since));
      const n = await push();
      lastOk = now(); failed = false;
      app.status(n ? 'Saved to your account' : 'Saved · synced', false, 'cloud');
    } catch (e) {
      failed = true;
      if (e && /permission-denied|unauthenticated/.test(e.code || e.message || '')) { app.status('Saved here · cloud save isn\'t switched on for this account yet', false, 'cloud'); return; }
      app.status(e && e.message === 'offline' ? 'Saved here · offline, syncs when you\'re back' : 'Saved here · couldn\'t reach your account, retrying', false, 'cloud');
      clearTimeout(timer); timer = setTimeout(run, 30000);
    } finally {
      running = false;
      if (again) { again = false; queue(); }
    }
  }
  function queue() { clearTimeout(timer); timer = setTimeout(run, delay); }

  // Changes from your other devices, as they happen. Held back while you're typing, then taken in.
  function onRemote(list) {
    const theirs = list.filter(r => r.dev !== dev);
    if (!theirs.length) return;
    pendingRemote.push(...theirs);
    flushRemote();
  }
  function flushRemote() {
    if (!pendingRemote.length) return;
    if (app.busy && app.busy()) { setTimeout(flushRemote, 1500); return; }
    const l = pendingRemote; pendingRemote = [];
    if (apply(l)) app.status('Updated from your other device', false, 'cloud');
  }

  // Restore points: the whole Studio copy saved as one file in your account. Once a day automatically
  // (the first sync of the day), whenever you ask, and just before a restore. Kept: the newest 30.
  const KEEP = 30;
  const stamp = (kind, t = new Date()) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}_${String(t.getHours()).padStart(2, '0')}${String(t.getMinutes()).padStart(2, '0')}${String(t.getSeconds()).padStart(2, '0')}_${kind}.json`;
  const today = () => stamp('x').slice(0, 10);
  async function snapSave(kind) {
    if (!adapter.putSnap) return null;
    const name = stamp(kind);
    await adapter.putSnap(name, JSON.stringify({ app: 'SetShark Studio', v: 1, at: Date.now(), kind, ...app.getDb() }));
    if (kind === 'daily') { S.snapDay = today(); save(); }
    try { const all = (await adapter.listSnaps()).sort().reverse(); for (const old of all.slice(KEEP)) await adapter.delSnap(old); } catch { /* tidy next time */ }
    return name;
  }
  async function snapDaily() { if (S.snapDay !== today()) { try { await snapSave('daily'); } catch { /* try again later */ } } }
  const snapshots = {
    async list() {
      const names = (await adapter.listSnaps()).sort().reverse();
      return names.map(n => { const m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})_(\w+)\.json$/.exec(n); return { name: n, at: m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() : 0, kind: m ? m[7] : '' }; });
    },
    save: () => snapSave('manual'),
    async restore(name) {
      const text = await adapter.getSnap(name);
      const d = JSON.parse(text);
      if (!d || !d.sets || !d.order) throw new Error('That restore point can\'t be read.');
      await snapSave('before-restore');                      // so the restore itself can be undone
      const { app: _a, v: _v, at: _t, kind: _k, ...db } = d;
      app.setDb(db, 'restore');
      await run();                                           // sends the restored copy to your account and other devices
      return true;
    }
  };

  return {
    snapshots,
    async start() {
      await run();
      snapDaily();
      try { unsub = adapter.listen(Math.max(S.since, now() - 60000), onRemote); } catch { /* sync still runs on each save */ }
      window.addEventListener('online', () => queue());
    },
    queue,
    syncNow: run,
    stop() { clearTimeout(timer); if (unsub) unsub(); },
    state: () => ({ lastOk, failed, records: Object.keys(S.seen).length, photos: Object.keys(S.photos).length }),
    _S: () => S
  };
}
