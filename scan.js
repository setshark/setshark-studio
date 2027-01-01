import { sameItem, certFromBarcode, certKey } from './inventory.js?v=202612312202';
// SetShark Studio: camera scanner. Place an item in frame; when the picture holds still and differs
// from the empty table (and from the last item), it captures, identifies it, finds sold comps and adds a row.
// The api object is supplied by index.html (Firebase callables); this file makes no network calls itself.

const PHOTO_DB = 'ssStudioPhotos';
const COMP_CACHE = 'ssStudio.compCache';
const COMP_TTL = 30 * 24 * 3600 * 1000;

/* ---------- photos in IndexedDB (localStorage is too small for images) ---------- */
let dbp = null;
function photoDb() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open(PHOTO_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
  return dbp;
}
export async function savePhoto(id, dataUrl) {
  try {
    const db = await photoDb();
    await new Promise((res, rej) => { const tx = db.transaction('photos', 'readwrite'); tx.objectStore('photos').put(dataUrl, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    return true;
  } catch { return false; }
}
export async function getPhoto(id) {
  try {
    const db = await photoDb();
    return await new Promise(res => { const q = db.transaction('photos').objectStore('photos').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
  } catch { return null; }
}

// eBay pages open in one separate window (reused), not a tab in the Studio window.
export function openEbay(url) {
  const w = window.open(url, 'ssEbayComps', 'popup=yes,width=1100,height=900');
  if (w) { try { w.focus(); } catch { /* ignore */ } } else window.open(url, '_blank', 'noopener');
}

/* ---------- comp cache (same item scanned again costs nothing) ---------- */
function cacheGet(key) {
  try { const c = JSON.parse(localStorage.getItem(COMP_CACHE) || '{}')[key]; return c && Date.now() - c.at < COMP_TTL ? c.v : null; } catch { return null; }
}
// The same item worded differently ("5g Geiger bar" / "Geiger 5 g bar") finds the earlier price too.
function cacheFind(I) {
  try {
    const all = JSON.parse(localStorage.getItem(COMP_CACHE) || '{}');
    let best = null;
    for (const k in all) { const c = all[k]; if (!c.n || Date.now() - c.at >= COMP_TTL) continue; if (sameItem({ name: c.n, desc: c.d }, { name: I.name, desc: I.description }) && (!best || c.at > best.at)) best = c; }
    return best ? best.v : null;
  } catch { return null; }
}
function cachePut(key, v, I) {
  try {
    const all = JSON.parse(localStorage.getItem(COMP_CACHE) || '{}');
    all[key] = { at: Date.now(), v, n: I ? I.name || '' : '', d: I ? I.description || '' : '' };
    const keys = Object.keys(all); if (keys.length > 400) keys.sort((a, b) => all[a].at - all[b].at).slice(0, keys.length - 400).forEach(k => delete all[k]);
    localStorage.setItem(COMP_CACHE, JSON.stringify(all));
  } catch { /* ignore */ }
}
export const compKey = it => (it.search_query || `${it.name} ${it.description || ''}`).toLowerCase().replace(/\s+/g, ' ').trim();

/* ---------- motion / stillness detection on a tiny grayscale copy ---------- */
export const SMALL_W = 64, SMALL_H = 48;
export function grayFrom(ctx) {
  const d = ctx.getImageData(0, 0, SMALL_W, SMALL_H).data;
  const g = new Float32Array(SMALL_W * SMALL_H);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return g;
}
// Share of pixels that changed by more than 22 levels (0..1). Robust to small lighting flicker.
// Overall brightness shifts (camera auto-exposure) are taken out first, so only real change counts.
export function diff(a, b) {
  if (!a || !b) return 1;
  let ma = 0, mb = 0; for (let i = 0; i < a.length; i++) { ma += a[i]; mb += b[i]; }
  const off = (ma - mb) / a.length;
  let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i] - off) > 22) n++;
  return n / a.length;
}
// State machine, exported for tests. Feed one tiny frame at a time; returns 'capture' when it's time.
export function makeWatcher(o = {}) {
  const T_ITEM = o.itemThreshold ?? 0.035;   // differs from empty table / last item
  const T_STILL = o.stillThreshold ?? 0.012; // frame-to-frame movement allowed while "still"
  const HOLD = o.holdMs ?? 700;
  const T_SWAP = o.swapThreshold ?? 0.07;    // without clearing the table, the picture must change this much to count as a new item
                                            // (a nudge of the same item that gets past this is caught after identify: same item, no empty table between)
  const COOL = o.cooldownMs ?? 2500;       // no second capture this soon after one
  let lastAt = -1e9;
  let base = null, last = null, prev = null, stillSince = 0, armed = true;
  return {
    setBase(g) { base = g; last = null; armed = true; },
    mark(g, now) { last = g; armed = false; lastAt = now; },   // a capture made by hand counts too, so auto doesn't take it again
    hasBase: () => !!base,
    feed(g, now) {
      if (!base) { base = g; prev = g; return 'idle'; }
      const moving = diff(g, prev) > T_STILL; prev = g;
      if (moving) { stillSince = now; return 'moving'; }
      if (now - stillSince < HOLD) return 'settling';
      const fromBase = diff(g, base);
      if (fromBase < T_ITEM) { armed = true; last = null; return 'empty'; }   // table cleared: ready for next
      if (now - lastAt < COOL) return 'holding';
      if (armed && (!last || diff(g, last) > T_ITEM)) { last = g; armed = false; lastAt = now; return 'capture'; }
      if (last && diff(g, last) > T_SWAP) { last = g; lastAt = now; return 'capture'; }     // swapped straight to a new item
      if (last && diff(g, last) > T_ITEM) last = g;                                        // same item nudged: follow it, no new capture
      return 'holding';
    }
  };
}

/* ---------- UI ---------- */
// Slab cert numbers: one number = one slab. Read from the label's barcode when the browser can (Chrome on Mac can),
// else from the number the identify step read off the label.
export const normCert = s => { const t = String(s || '').toUpperCase().replace(/[^0-9A-Z-]/g, ''); return (t.match(/\d/g) || []).length >= 6 ? t : ''; };
export async function readBarcode(dataUrl) {
  try {
    if (!('BarcodeDetector' in window)) return '';
    const want = ['code_128', 'code_39', 'qr_code', 'data_matrix', 'pdf417', 'itf', 'ean_13', 'upc_a'];
    const have = await window.BarcodeDetector.getSupportedFormats();
    const det = new window.BarcodeDetector({ formats: want.filter(f => have.includes(f)) });
    const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
    const codes = await det.detect(bmp);
    for (const c of codes) {
      const raw = String(c.rawValue || '').trim();
      const m = raw.match(/\d{6,10}-\d{3}/) || raw.match(/\d{6,12}/);   // NGC style 1234567-001, else a run of digits
      if (m) return normCert(m[0]);
    }
  } catch { /* no barcode */ }
  return '';
}
// Every barcode in the photo, as raw text (a SetShark label and the slab's own barcode can both be in view).
export async function readCodes(dataUrl) {
  try {
    if (!('BarcodeDetector' in window)) return [];
    const want = ['code_128', 'code_39', 'qr_code', 'data_matrix', 'pdf417', 'itf', 'ean_13', 'upc_a'];
    const have = await window.BarcodeDetector.getSupportedFormats();
    const det = new window.BarcodeDetector({ formats: want.filter(f => have.includes(f)) });
    const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
    return (await det.detect(bmp)).map(c => String(c.rawValue || '').trim()).filter(Boolean);
  } catch { return []; }
}
// Slabs: grade in the title ("1921-D Morgan dollar MS65") and a description of just grader and grade ("PCGS MS65").
export function slabText(I) {
  const grader = String(I.grader || '').trim(), grade = String(I.grade || '').replace(/\s+/g, ' ').trim();
  if (!grader || !grade) return I;
  const key = t => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!key(I.name).includes(key(grade))) I.name = `${String(I.name || '').trim()} ${grade}`.trim();
  I.description = `${grader.toUpperCase() === grader ? grader : grader.toUpperCase()} ${grade}`;
  return I;
}
const stripCert = d => String(d || '').replace(/\s*[(,;]?\s*cert(ificate)?\s*(no\.?|#|number)?\s*[:#]?\s*[0-9A-Z-]{6,}\)?/i, '').trim();

const BC_ICON = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 84 63"><rect width="84" height="63" fill="#F1F5F9"/><g fill="#0F172A">' + [14,18,21,27,30,33,39,44,47,53,57,60,66,70].map((x, i) => `<rect x="${x}" y="16" width="${i % 3 ? 2 : 3}" height="26"/>`).join('') + '</g><text x="42" y="54" font-family="sans-serif" font-size="8" text-anchor="middle" fill="#475569">scanner</text></svg>');
// Does this item get a back photo? 'graded' = slabs and graded cards (detected from the scan), 'all' = every item, 'off' = never.
export function wantsBack(mode, info) {
  if (mode === 'all') return true;
  if (mode !== 'graded') return false;
  const t = [info.name, info.desc, info.grader].filter(Boolean).join(' ');
  return !!(info.cert || info.grader || /\b(slab|slabbed|graded|psa|bgs|beckett|cgc|sgc|ngc|pcgs|anacs|icg|tag)\b/i.test(t));
}
export function mountScan(host, { api, onAdd, onUndo, onRecomp, onBack, knownComp, toast, h, findCert, inv }) {
  const state = { stream: null, timer: null, watcher: makeWatcher(), items: [], auto: true, autoAdd: localStorage.getItem('ssStudio.autoAdd') !== '0', devices: [], deviceId: localStorage.getItem('ssStudio.cam') || '', compMode: localStorage.getItem('ssStudio.compMode') || 'auto', lastAdded: null, backMode: localStorage.getItem('ssStudio.backMode') || 'graded', awaitBack: null, pendingFront: null, held: null };
  // The whole camera picture is always shown at its own shape, never cropped to fill a box (that made it look ~2x zoomed).
  // The frame shape is a guide drawn on top; only what's inside the guide is sent, at the camera's full resolution.
  const video = h('video', { playsinline: true, muted: true, autoplay: true, style: 'width:100%;height:100%;display:block;object-fit:fill;transform-origin:50% 50%' });
  const FRAMES = { '4:5': 4 / 5, '9:16': 9 / 16, full: 0 };
  let frame = FRAMES[localStorage.getItem('ssStudio.frame')] !== undefined ? localStorage.getItem('ssStudio.frame') : '4:5';
  const guide = h('div', { style: 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);border:2px dashed rgba(255,255,255,.9);border-radius:8px;box-shadow:0 0 0 9999px rgba(15,27,51,.45);pointer-events:none' });
  const resEl = h('span', { class: 'note', style: 'margin-left:auto' });
  const vwrap = h('div', { style: 'position:relative;overflow:hidden;border-radius:10px;background:#0F1B33;margin:0 auto' }, video, guide);
  let flipBanner;
  let gfx = 1, gfy = 1;   // the guide's share of the visible picture, used to crop the capture to match
  const layout = () => {
    const vw = video.videoWidth || 16, vh = video.videoHeight || 9, ar = vw / vh;
    const avail = (vwrap.parentElement && vwrap.parentElement.clientWidth) || 640;
    let H = Math.min(window.innerHeight * 0.74, 720), W = H * ar;
    if (W > avail) { W = avail; H = W / ar; }
    vwrap.style.width = Math.round(W) + 'px'; vwrap.style.height = Math.round(H) + 'px';
    const a = FRAMES[frame];
    if (!a) { guide.style.display = 'none'; gfx = gfy = 1; return; }
    let gh = H * 0.94, gw = gh * a;
    if (gw > W * 0.94) { gw = W * 0.94; gh = gw / a; }
    guide.style.display = ''; guide.style.width = Math.round(gw) + 'px'; guide.style.height = Math.round(gh) + 'px';
    gfx = gw / W; gfy = gh / H;
  };
  const applyFrame = layout;
  window.addEventListener('resize', layout);
  // Re-fit the camera view whenever its column changes width (e.g. the Scanned panel is dragged wider).
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => layout()) : null;
  video.addEventListener('loadedmetadata', () => { layout(); resEl.textContent = `Camera ${video.videoWidth}×${video.videoHeight}`; });
  const frameSel = h('select', { class: 'txt', 'aria-label': 'Frame guide', onchange: e => { frame = e.target.value; localStorage.setItem('ssStudio.frame', frame); applyFrame(); state.watcher && state.watcher.reset && state.watcher.reset(); } },
    ...[['4:5', 'Guide 4:5 (slabs, cards)'], ['9:16', 'Guide 9:16 (tall)'], ['full', 'No guide, whole picture']].map(([v, l]) => h('option', { value: v, selected: v === frame ? true : null }, l)));
  // Zoom is digital (it enlarges camera pixels), so it starts at 1x; earlier saved zoom levels are not carried over.
  let zoom = Math.min(4, Math.max(1, parseFloat(localStorage.getItem('ssStudio.zoom2')) || 1));
  const zoomVal = h('b', {}, zoom.toFixed(1) + '×');
  const applyZoom = () => { video.style.transform = zoom > 1 ? `scale(${zoom})` : ''; zoomVal.textContent = zoom.toFixed(1) + '×'; };
  const zoomIn = h('label', { class: 'lab', style: 'flex:1;min-width:180px' }, 'Zoom',
    h('input', { type: 'range', min: 1, max: 4, step: 0.1, value: zoom, style: 'flex:1', 'aria-label': 'Zoom', oninput: e => { zoom = +e.target.value; localStorage.setItem('ssStudio.zoom2', String(zoom)); applyZoom(); state.watcher && state.watcher.reset && state.watcher.reset(); } }), zoomVal);
  // The part of the camera picture inside the guide: [sx, sy, sw, sh] in camera pixels.
  const cropOf = (w, hh) => {
    const sw = (w / zoom) * gfx, sh = (hh / zoom) * gfy;
    return [(w - sw) / 2, (hh - sh) / 2, sw, sh];
  };
  const small = document.createElement('canvas'); small.width = SMALL_W; small.height = SMALL_H;
  const sctx = small.getContext('2d', { willReadFrequently: true });
  const statusEl = h('div', { class: 'note', 'aria-live': 'polite' }, 'Camera off.');
  const meter = h('div', { style: 'height:6px;border-radius:3px;background:#EAF2FC;overflow:hidden' }, h('div', { 'data-m': true, style: 'height:100%;width:0;background:#14B8A6;transition:width .15s' }));
  const tray = h('div', { style: 'display:flex;flex-direction:column;gap:8px' });
  const camSel = h('select', { class: 'txt', 'aria-label': 'Camera', onchange: e => { state.deviceId = e.target.value; localStorage.setItem('ssStudio.cam', state.deviceId); startCam(); } });
  const startBtn = h('button', { class: 'btn primary', onclick: () => state.stream ? stopCam() : startCam() }, 'Start camera');
  const capBtn = h('button', { class: 'btn', onclick: () => capture('manual') }, 'Capture now (space)');
  const baseBtn = h('button', { class: 'btn', onclick: () => { const g = tiny(); if (g) { state.watcher.setBase(g); say('Empty table saved. Place an item.'); } } }, 'Table is empty');
  const autoChk = h('label', { class: 'lab' }, h('input', { type: 'checkbox', checked: true, onchange: e => { state.auto = e.target.checked; say(state.auto ? 'Auto-capture on.' : 'Auto-capture off. Use Capture now.'); } }), 'Auto-capture');
  const addChk = h('label', { class: 'lab', title: 'Add each identified item to the sheet without waiting for you' }, h('input', { type: 'checkbox', checked: state.autoAdd ? true : null, onchange: e => { state.autoAdd = e.target.checked; localStorage.setItem('ssStudio.autoAdd', e.target.checked ? '1' : '0'); } }), 'Add rows automatically');
  const compSel = h('select', { class: 'txt', 'aria-label': 'When to look up comps', onchange: e => { state.compMode = e.target.value; localStorage.setItem('ssStudio.compMode', state.compMode); } },
    [['auto', 'Comps: automatic for new items'], ['tap', 'Comps: only when I tap']].map(([v, l]) => h('option', { value: v, selected: state.compMode === v ? true : null, text: l })));
  const backSel = h('select', { class: 'txt', 'aria-label': 'Back side photo', title: 'After the front, flip the item over and it captures the back too. The live-show overlay uses both sides to keep recognizing an item when you turn it.', onchange: e => { state.backMode = e.target.value; localStorage.setItem('ssStudio.backMode', state.backMode); if (state.backMode === 'off') skipBack(true); } },
    [['graded', 'Back side: slabs & graded'], ['all', 'Back side: every item'], ['off', 'Back side: off']].map(([v, l]) => h('option', { value: v, selected: state.backMode === v ? true : null, text: l })));
  flipBanner = h('div', { class: 'flipban', style: 'display:none' }); vwrap.append(flipBanner);
  const sameBtn = h('button', { class: 'btn', title: 'Add one more of the last item without a photo or AI (free). Key: R', onclick: () => sameAsLast() }, 'Same as last +1 (R)');
  const upload = h('button', { class: 'btn small', onclick: () => {
    const inp = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
    inp.addEventListener('change', async () => { for (const f of inp.files) await fromFile(f); inp.remove(); });
    document.body.append(inp); inp.click();
  } }, 'Or upload photos');

  applyZoom();
  // The Scanned list. A page can dock it in its side column so it stays in view while scanning.
  const modeSeg = h('div', { class: 'seg' });
  const paintMode = () => { if (!inv) return; const on = inv.on(); modeSeg.replaceChildren(
    h('button', { class: on ? 'on' : '', title: 'Reads SetShark labels and slab certs first (instant, free); anything else is identified once and matched to your stock', onclick: () => { inv.set(true); paintMode(); } }, 'From my inventory'),
    h('button', { class: on ? '' : 'on', title: 'Identify and price new items', onclick: () => { inv.set(false); paintMode(); } }, 'New items')); };
  paintMode();
  const trayCol = h('div', { class: 'scantray', style: 'display:flex;flex-direction:column;gap:8px;min-width:0' },
    h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1' }, 'Scanned'), h('button', { class: 'btn small', onclick: () => { state.items = state.items.filter(i => !i.added && !i.gone); paint(); } }, 'Clear added')),
    tray);
  const scanCard = h('div', { class: 'card scangrid' },
    h('div', { style: 'display:flex;flex-direction:column;gap:8px' },
      h('h3', { style: 'margin:0' }, 'Scan items'),
      vwrap, h('div', { class: 'row' }, frameSel, zoomIn, resEl), meter, statusEl,
      h('div', { class: 'row' }, startBtn, camSel),
      h('div', { class: 'row' }, capBtn, sameBtn, baseBtn, upload),
      inv ? h('div', { class: 'row', style: 'gap:8px' }, h('span', { class: 'note' }, 'Scanning'), modeSeg) : null,
      h('div', { class: 'row' }, autoChk, addChk, compSel, backSel),
      h('div', { class: 'note' }, 'Place one item at a time on a plain background, label facing up. It captures once the item is still, then you swap in the next. With Back side on, flip a slab over after its front captures and hold it still. Slab labels read best filling a third of the frame.')),
    trayCol);
  host.replaceChildren(scanCard);
  if (ro) ro.observe(scanCard);
  requestAnimationFrame(layout);

  function say(m) { statusEl.textContent = m; }
  function tiny() {
    if (!video.videoWidth) return null;
    sctx.drawImage(video, ...cropOf(video.videoWidth, video.videoHeight), 0, 0, SMALL_W, SMALL_H);
    return grayFrom(sctx);
  }
  async function listCams() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      state.devices = all.filter(d => d.kind === 'videoinput');
      camSel.replaceChildren(...state.devices.map((d, i) => h('option', { value: d.deviceId, selected: d.deviceId === state.deviceId ? true : null, text: d.label || `Camera ${i + 1}` })));
    } catch { /* ignore */ }
  }
  async function startCam() {
    stopCam(true);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('This browser can\'t use a camera here. Use Upload photos.'); return; }
    try {
      const v = state.deviceId ? { deviceId: { exact: state.deviceId } } : { facingMode: { ideal: 'environment' } };
      state.stream = await navigator.mediaDevices.getUserMedia({ video: { ...v, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      video.srcObject = state.stream; await video.play().catch(() => {});
      startBtn.textContent = 'Stop camera';
      await listCams();
      state.watcher = makeWatcher();
      say('Point it at the empty table. It saves the empty view in a moment.');
      let firstAt = performance.now();
      state.timer = setInterval(() => {
        if (video.paused && state.stream) video.play().catch(() => {}); // re-rendering the page pauses it
        const g = tiny(); if (!g) return;
        const now = performance.now();
        if (!state.watcher.hasBase()) { if (now - firstAt > 1200) { state.watcher.setBase(g); say('Ready. Place an item.'); } return; }
        const r = state.watcher.feed(g, now);
        const m = host.querySelector('[data-m]');
        if (m) m.style.width = ({ moving: '35%', settling: '70%', holding: '100%', capture: '100%', empty: '0%' })[r] || '0%';
        if (r === 'empty') state.sawEmpty = true;
        if (r === 'empty' && statusEl.textContent !== 'Ready. Place an item.') say('Ready. Place an item.');
        if (r === 'moving') say('Hold still…');
        if (r === 'capture' && state.auto) capture('auto');
        if (r === 'holding') say('Got it. Swap in the next item.');
      }, 150);
    } catch (e) {
      say(e && e.name === 'NotAllowedError' ? 'Camera permission was refused. Allow it in the browser\'s address bar, then Start camera.' : 'Couldn\'t start the camera. Check it isn\'t in use by another app (OBS too).');
      stopCam(true);
    }
  }
  function stopCam(quiet) {
    clearInterval(state.timer); state.timer = null;
    if (state.stream) state.stream.getTracks().forEach(t => t.stop());
    state.stream = null; video.srcObject = null; startBtn.textContent = 'Start camera';
    if (!quiet) say('Camera off.');
  }

  function frameToJpeg(src, maxSide, q) {
    const W = src.videoWidth || src.naturalWidth || src.width, H = src.videoHeight || src.naturalHeight || src.height;
    const [sx, sy, w, hgt] = src === video ? cropOf(W, H) : [0, 0, W, H];
    const k = Math.min(1, maxSide / Math.max(w, hgt));
    const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(hgt * k);
    c.getContext('2d').drawImage(src, sx, sy, w, hgt, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  // One picture per item: a capture by hand right after an auto capture of the same view (or the other way round) is skipped.
  function capture(how) {
    if (!video.videoWidth) { if (how === 'manual') say('Start the camera first, or upload photos.'); return; }
    const g = tiny(), now = performance.now();
    if (state.lastCapG && now - state.lastCapAt < 4000 && diff(g, state.lastCapG) < 0.05) { if (how === 'manual') say('Already captured this one.'); return; }
    state.lastCapG = g; state.lastCapAt = now;
    if (how === 'manual' && state.watcher.mark) state.watcher.mark(g, now);
    const fresh = state.sawEmpty !== false; state.sawEmpty = false;
    const full = frameToJpeg(video, 2000, 0.9), thumb = frameToJpeg(video, 260, 0.7);
    if (state.awaitBack) { takeBack(state.awaitBack, full, thumb); return; }
    // The front is still being identified: hold this picture until we know whether that item wants its back.
    if (state.pendingFront) { state.held = { full, thumb, how, g, fresh }; say('Got it. Checking whether that was the back…'); return; }
    process(full, thumb, how, g, fresh);
  }
  function fromFile(f) {
    return new Promise(res => {
      const img = new Image(); const url = URL.createObjectURL(f);
      img.onload = () => { process(frameToJpeg(img, 1600, 0.88), frameToJpeg(img, 260, 0.7)); URL.revokeObjectURL(url); res(); };
      img.onerror = () => { URL.revokeObjectURL(url); toast('Couldn\'t read that image.'); res(); };
      img.src = url;
    });
  }

  async function process(full, thumb, how, seen, fresh = true) {
    const it = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), thumb, status: 'identifying', id_: null, comp: null, err: '', added: false, cost: '' };
    state.items.unshift(it); paint();
    savePhoto(it.id, thumb);
    if (state.backMode !== 'off' && how) state.pendingFront = it;   // camera captures only (not uploads)
    const invOn = !!(inv && inv.on());
    const codes = invOn ? readCodes(full) : null;
    const barcode = readBarcode(full);
    try {
      // From my inventory: barcodes first (SetShark label, slab cert, UPC). Found = no AI call, no price search.
      if (invOn) {
        const r = inv.fromCodes(await codes);
        if (r) { useInv(it, r); return; }
      }
      it.id_ = await api.identify(full);
      if (!it.id_ || it.id_.found === false) {
        frontKnown(it, false);
        // An auto-capture of an empty table: learn this view as the empty table so it isn't captured again.
        if (how === 'auto') { if (seen) state.watcher.setBase(seen); state.items = state.items.filter(o => o !== it); paint(); say('Saved this as the empty table. Place an item.'); return; }
        it.status = 'none'; it.err = (it.id_ && it.id_.notes) || 'No item found in that photo.'; paint(); return; }
      // Cert number: barcode first, then the printed number. Kept apart from the description so identical slabs share a row.
      const bc = await barcode;
      const bcCert = bc ? certFromBarcode(bc) : '', lc = normCert(it.id_.cert_number);
      it.cert = bcCert || lc; it.certSrc = bcCert ? 'barcode' : 'label';
      // Barcode and printed number disagree: show both; the printed one is used when the barcode one is already taken.
      if (bcCert && lc && certKey(bcCert) !== certKey(lc)) it.certOther = lc;
      if (it.id_.description) it.id_.description = stripCert(it.id_.description);
      slabText(it.id_);
      // Auto-capture, the table never cleared, and it's the same item as the last auto capture: the item was nudged, not swapped.
      if (how === 'auto' && !fresh && !it.cert && state.lastAuto && sameItem({ name: state.lastAuto.name, desc: state.lastAuto.description }, { name: it.id_.name, desc: it.id_.description })) {
        it.status = 'same'; paint(); return;
      }
      if (how === 'auto') state.lastAuto = { name: it.id_.name, description: it.id_.description };
      if (!invOn) frontKnown(it, wantsBack(state.backMode, { name: it.id_.name, desc: it.id_.description, grader: it.id_.grader, cert: it.cert }));
      if (invOn) {
        // Identified once; now find it in stock instead of pricing it.
        const byCert = it.cert ? inv.byCert(it.cert) : null;
        if (byCert) { useInv(it, { item: byCert, cert: it.cert, how: 'slab cert' }); return; }
        const m = inv.match({ name: it.id_.name, desc: it.id_.description });
        if (m.length === 1) { useInv(it, { item: m[0], cert: '', how: 'matched photo' }); return; }
        if (m.length > 1) { it.status = 'pick'; it.choices = m.slice(0, 4); paint(); return; }
        it.status = 'notinv'; paint(); return;
      }
      return await finishNew(it, how);
    } catch (e) {
      frontKnown(it, false);
      it.status = 'error'; it.err = (e && e.message) || 'Something went wrong.'; paint();
    }
  }
  // Inventory match: link the row to the stock item (its cost and value, takes it out of free stock).
  function useInv(it, r) {
    if (r.mismatch) { frontKnown(it, false); it.status = 'mismatch'; it.inv = r; paint(); return; }
    it.inv = r; it.status = 'inv';
    it.invRes = inv.add(r.item, r.cert || '', r.how);
    if (it.invRes) it.inv.left = it.invRes.left;
    it.added = !!it.invRes; it.addRes = it.invRes; paint();
    // From stock: only ask for the back when that stock item doesn't have one yet.
    const I = r.item;
    frontKnown(it, !I.photoBack && wantsBack(state.backMode, { name: I.name, desc: I.desc, cert: r.cert || (I.certs || [])[0] }));
  }
  /* ---- back side ---- */
  // The front's answer is in: either wait for the flip, or hand any held picture on as a new item.
  function frontKnown(it, want) {
    if (state.pendingFront === it) state.pendingFront = null;
    const held = state.held; state.held = null;
    if (want && !it.gone && state.backMode !== 'off') {
      state.awaitBack = it; state.awaitAt = Date.now(); showFlip(it);
      if (held) { takeBack(it, held.full, held.thumb); return; }
      // Not flipped within 15 s: stop waiting, so the next item isn't mistaken for this one's back.
      clearTimeout(state.backTimer);
      state.backTimer = setTimeout(() => { if (state.awaitBack === it) { skipBack(true); say('No back captured. Place the next item.'); paint(); } }, 15000);
      return;
    }
    if (held) process(held.full, held.thumb, held.how, held.g, held.fresh);
  }
  function showFlip(it) {
    const name = (it.inv && it.inv.item.name) || (it.id_ && it.id_.name) || 'it';
    flipBanner.replaceChildren(h('b', {}, '↻ Flip it over'), h('span', {}, ` Capturing the back of ${name} next.`),
      h('button', { class: 'btn small', onclick: () => skipBack() }, 'Skip back (S)'));
    flipBanner.style.display = '';
    say(`Flip ${name} over: the back is captured next. S to skip.`);
  }
  function skipBack(quiet) {
    clearTimeout(state.backTimer);
    state.awaitBack = null; flipBanner.style.display = 'none'; paint();
    if (!quiet) say('Back skipped. Place the next item.');
  }
  function takeBack(it, full, thumb) {
    clearTimeout(state.backTimer);
    state.awaitBack = null; flipBanner.style.display = 'none';
    const pid = it.id + 'b';
    it.back = thumb; it.backFull = full; it.backId = pid;
    savePhoto(pid, thumb);
    if (it.added && onBack) onBack(it.addRes, pid, it.inv ? it.inv.item : null);
    paint(); say('Back captured. Place the next item.');
  }
  // The "back" was really the next item: take it off this card and scan it as its own item.
  function notBack(it) {
    const full = it.backFull, thumb = it.back;
    if (it.added && onBack) onBack(it.addRes, null, it.inv ? it.inv.item : null);
    it.back = it.backFull = it.backId = null; paint();
    if (full) process(full, thumb, 'manual', null, true);
  }
  async function finishNew(it, how) {
    try {
      if (it.cert) {
        const twin = state.items.find(o => o !== it && o.cert && certKey(o.cert) === certKey(it.cert) && !o.gone && o.status !== 'dup');
        let where = twin ? (twin.added ? 'the sheet (scanned a moment ago)' : 'this scan list (scanned a moment ago)') : findCert && findCert(it.cert);
        if (where && it.certOther && !(findCert && findCert(it.certOther)) && !state.items.some(o => o !== it && o.cert && certKey(o.cert) === certKey(it.certOther))) {
          const was = it.cert; it.cert = it.certOther; it.certOther = was; it.certSrc = 'label (the barcode read a number already scanned)'; where = '';
        }
        if (where) { it.status = 'dup'; it.dup = where; paint(); return; }   // stop before paying for comps
      }
      const key = compKey(it.id_);
      // Same item already priced (this session, the cache, or a row that has comps): reuse that price so repeat scans agree.
      const twinComp = (state.items.find(o => o !== it && o.comp && o.id_ && sameItem({ name: o.id_.name, desc: o.id_.description }, { name: it.id_.name, desc: it.id_.description })) || {}).comp;
      it.comp = cacheGet(key) || twinComp || cacheFind(it.id_) || (knownComp ? knownComp({ name: it.id_.name, desc: it.id_.description }) : null);
      if (it.comp) it.compReused = true;
      if (!it.comp && state.compMode === 'auto') { it.status = 'comping'; paint(); it.comp = await api.comps(it.id_); if (it.comp) cachePut(key, it.comp, it.id_); }
      if (it.gone) return;
      it.status = 'ready'; paint();
      if (state.autoAdd && (it.id_.confidence ?? 0) >= 0.6) add(it);
    } catch (e) {
      it.status = 'error'; it.err = (e && e.message) || 'Something went wrong.'; paint();
    }
  }
  async function getComps(it) {
    const prev = it.comp && it.comp.estimate !== null && it.comp.estimate !== undefined ? `$${it.comp.estimate} (${it.comp.basis || 'comps'})` : '';
    const was = it.status;
    try { it.status = 'comping'; paint(); it.comp = await api.comps(prev ? { ...it.id_, recheck: prev } : it.id_); if (it.comp) { cachePut(compKey(it.id_), it.comp, it.id_); it.compReused = false; } }
    catch (e) { toast((e && e.message) || 'Couldn\'t get comps.'); }
    it.status = was === 'comping' ? 'ready' : was; paint();
    // Already added: put the new value on the row it went to.
    if (it.added && it.comp && it.comp.estimate !== null && it.comp.estimate !== undefined && onRecomp) onRecomp(it.addRes, it.comp);
  }
  function sameAsLast() {
    if (!state.lastAdded) { toast('Nothing added yet.'); return; }
    if (state.lastAdded.slab) toast('Added +1. Slabs each have their own cert: scan each one to record its number.');
    onAdd({ ...state.lastAdded });
  }
  function add(it) {
    if (it.added || it.gone || !it.id_) return;
    if (it.cert && !it.forceAdd) {
      const where = findCert && findCert(it.cert);
      if (where) { it.status = 'dup'; it.dup = where; paint(); return; }
    }
    const est = it.comp && Number.isFinite(+it.comp.estimate) ? +it.comp.estimate : '';
    const res = onAdd({
      name: it.id_.name || '', desc: it.id_.description || '', qty: 1, cost: it.cost === '' ? '' : +it.cost, val: est, cert: it.cert || '', grader: it.id_.grader || '',
      photo: it.id, photoBack: it.backId || null, comp: it.comp ? { estimate: it.comp.estimate, low: it.comp.low, high: it.comp.high, basis: it.comp.basis, confidence: it.comp.confidence, note: it.comp.note, link: it.comp.link || null, at: Date.now(), sources: (it.comp.sources || []).slice(0, 6) } : null
    });
    state.lastAdded = { name: it.id_.name || '', desc: it.id_.description || '', qty: 1, cost: it.cost === '' ? '' : +it.cost, val: est, photo: it.id, comp: null, slab: !!it.cert };
    it.added = true; it.merged = res && res.merged; it.addRes = res || null; paint();
  }

  const money = n => Number.isFinite(+n) && n !== '' && n !== null ? '$' + (+n).toLocaleString('en-US', { minimumFractionDigits: +n % 1 ? 2 : 0, maximumFractionDigits: 2 }) : '—';
  function card(it) {
    const I = it.id_ || {};
    const field = (key, label, w) => h('input', { class: 'txt', style: `width:${w};font-size:12.5px;padding:5px 7px`, value: I[key] || '', 'aria-label': label, placeholder: label, oninput: e => { I[key] = e.target.value; } });
    const invTxt = it.inv ? `From inventory · ${it.inv.how}${it.inv.check ? ' · ' + it.inv.check : ''}` : '';
    const statusTxt = { inv: invTxt, pick: 'In inventory more than once: pick one', notinv: 'Not in your inventory', mismatch: 'Label and slab don\'t match', identifying: 'Identifying…', comping: 'Finding sold comps…', ready: it.added ? (it.merged ? 'Added (qty +1 on the matching row)' : 'Added') : 'Ready', none: it.err, error: it.err, dup: `Already scanned: cert ${it.cert}`, same: 'Same item moved, not added again' }[it.status];
    const conf = I.confidence !== undefined ? Math.round(I.confidence * 100) + '% sure' : '';
    const comp = it.comp;
    return h('div', { style: `display:flex;gap:10px;border:1px solid ${it.status === 'error' || it.status === 'none' || it.status === 'mismatch' ? '#F5A3A3' : it.status === 'dup' || it.status === 'pick' ? '#FCD34D' : it.status === 'notinv' ? '#C7D2FE' : '#D6E3F3'};border-radius:10px;padding:8px;background:${it.added ? '#F6FBFA' : '#fff'}` },
      h('div', { style: 'display:flex;flex-direction:column;gap:4px;flex-shrink:0' },
        h('img', { src: it.thumb, alt: I.name || 'Scanned item', title: 'Front', style: 'width:84px;height:63px;object-fit:cover;border-radius:6px' }),
        it.back ? h('div', { style: 'position:relative' }, h('img', { src: it.back, alt: 'Back', title: 'Back', style: 'width:84px;height:63px;object-fit:cover;border-radius:6px' }),
          h('span', { class: 'backtag' }, 'Back'),
          h('button', { class: 'backx', title: 'That wasn\'t the back: scan it as its own item', onclick: () => notBack(it) }, '✕')) :
          state.awaitBack === it ? h('div', { class: 'backwait' }, '↻ Flip for back') : null),
      h('div', { style: 'flex:1;min-width:0;display:flex;flex-direction:column;gap:5px' },
        h('div', { class: 'row', style: 'gap:6px' }, h('button', { class: 'btn small rm', style: 'order:9;margin-left:auto', title: it.added ? 'Wrong item: take it back out' : 'Wrong scan: don\'t add it', onclick: () => removeCard(it) }, it.added ? '✕ Undo add' : '✕ Remove'),
          h('b', { style: 'font-size:12px;color:' + (it.status === 'error' || it.status === 'none' || it.status === 'mismatch' ? '#9B1C1C' : it.status === 'pick' ? '#B45309' : it.status === 'notinv' ? '#3730A3' : '#0E7C70') }, statusTxt), conf ? h('span', { class: 'note' }, conf) : null,
          (I.uncertain_fields && I.uncertain_fields.length) ? h('span', { class: 'note', style: 'color:#7C4A03' }, 'Check: ' + I.uncertain_fields.join(', ')) : null),
        it.id_ && it.id_.found !== false ? h('div', { class: 'row', style: 'gap:6px' }, field('name', 'Item', '46%'), field('description', 'Description / condition', '46%')) : null,
        it.cert ? h('div', { class: 'note', style: 'display:flex;align-items:center;gap:6px;flex-wrap:wrap' }, `${I.grader ? I.grader + ' ' : ''}cert`,
          it.added ? h('b', {}, it.cert) : h('input', { class: 'txt', value: it.cert, 'aria-label': 'Cert number', style: 'width:130px;padding:3px 6px;font-size:12.5px', onchange: e => { it.cert = normCert(e.target.value) || e.target.value.trim(); it.certSrc = 'typed'; if (it.status === 'dup' && !(findCert && findCert(it.cert))) { it.status = 'ready'; it.forceAdd = true; } paint(); } }),
          h('span', { style: 'color:#94A3B8' }, it.certSrc === 'barcode' ? 'from the barcode' : it.certSrc === 'typed' ? 'typed' : it.certSrc === 'label' ? 'read off the label, check it' : it.certSrc),
          it.certOther ? h('span', { style: 'color:#7C4A03' }, `other reading: ${it.certOther}`) : null) : null,
        it.status === 'inv' ? h('div', { class: 'note' }, h('b', { style: 'color:#0F172A' }, it.inv.item.name || 'Item'), ' · ', [it.inv.item.desc, it.inv.cert ? 'cert ' + it.inv.cert : '', it.inv.item.loc].filter(Boolean).join(' · '),
          it.inv.left !== undefined ? ` · ${it.inv.left} left` : '') : null,
        it.status === 'pick' ? h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, ...it.choices.map(c => h('button', { class: 'btn small', onclick: () => useInv(it, { item: c, cert: it.cert || '', how: 'picked' }) }, [c.name, c.desc, c.loc].filter(Boolean).join(' · '))),
          h('button', { class: 'btn small', onclick: () => { it.gone = true; state.items = state.items.filter(x => x !== it); paint(); } }, 'Skip')) : null,
        it.status === 'notinv' ? h('div', { class: 'row', style: 'gap:6px' },
          h('button', { class: 'btn small primary', onclick: () => { it.status = 'ready'; paint(); finishNew(it, 'manual'); } }, 'Add as new (look up price)'),
          h('button', { class: 'btn small', onclick: () => { it.gone = true; state.items = state.items.filter(x => x !== it); paint(); } }, 'Skip')) : null,
        it.status === 'mismatch' ? h('div', { class: 'chk warn', style: 'padding:5px 8px;background:#FEF2F2;border-color:#FCA5A5' },
          `The label is for ${it.inv.item.name}${it.inv.labelCert ? ' (cert ' + it.inv.labelCert + ')' : ''}, but the slab in the photo reads cert ${it.inv.slabCert}${it.inv.slabItem ? ' (' + it.inv.slabItem.name + ')' : ', which isn\'t in your inventory'}.`) : null,
        it.status === 'mismatch' ? h('div', { class: 'row', style: 'gap:6px' },
          it.inv.slabItem ? h('button', { class: 'btn small primary', onclick: () => useInv(it, { item: it.inv.slabItem, cert: it.inv.slabCert, how: 'slab cert' }) }, 'Use the slab') : null,
          h('button', { class: 'btn small', onclick: () => { it.gone = true; state.items = state.items.filter(x => x !== it); paint(); } }, 'Skip')) : null,
        it.status === 'dup' ? h('div', { class: 'chk warn', style: 'padding:5px 8px' }, `This cert is already in ${it.dup}. Not added again. If this is a different slab, fix the cert number above or press It's a different slab.`) : null,
        it.status === 'dup' ? h('div', { class: 'row', style: 'gap:6px' },
          h('button', { class: 'btn small', title: 'Use if the number was misread and this is a different slab', onclick: () => { it.status = 'ready'; it.forceAdd = true; paint(); } }, 'It\'s a different slab'),
          h('button', { class: 'btn small', onclick: () => { state.items = state.items.filter(x => x !== it); paint(); } }, 'Dismiss')) : null,
        comp ? h('div', { style: 'font-size:12.5px' },
          it.status !== 'comping' ? h('button', { class: 'btn small', style: 'float:right;margin-left:6px', title: 'Look up recent sold prices again', onclick: () => getComps(it) }, '↻ Re-check comps') : null,
          h('b', {}, money(comp.estimate)), comp.low || comp.high ? h('span', { class: 'note' }, ` range ${money(comp.low)}–${money(comp.high)}`) : null,
          h('span', { class: 'note' }, ` · ${({ ebay_sold: 'eBay sold', sold: 'sold', auction: 'auction', price_guide: 'price guide', retail_ask: 'asking prices', melt: 'melt' })[comp.basis] || comp.basis || 'comps'} · ${comp.confidence || ''} confidence${it.compReused ? ' · same as your earlier scan' : ''}`),
          comp.note ? h('div', { class: 'note' }, comp.note) : null,
          comp.link ? h('a', { href: comp.link, class: 'note', style: 'margin-right:8px', onclick: e => { e.preventDefault(); openEbay(comp.link); } }, 'See the sales on eBay ↗') : null,
          (comp.sources && comp.sources.length) ? h('div', { class: 'note', style: 'display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:2px' }, 'Sources:', comp.sources.slice(0, 5).map(s => h('a', { href: s.url, title: s.title || s.url, onclick: e => { if (/ebay\./.test(s.url)) { e.preventDefault(); openEbay(s.url); } }, target: '_blank', rel: 'noopener' }, (s.price ? money(s.price) + ' ' : '') + (s.venue || hostOf(s.url))))) : null) : null,
        it.status === 'ready' && !it.added ? h('div', { class: 'row', style: 'gap:6px' },
          h('label', { class: 'lab' }, 'Cost $', h('input', { class: 'txt', style: 'width:70px;padding:4px 6px', inputmode: 'decimal', value: it.cost, oninput: e => { it.cost = e.target.value; } })),
          h('button', { class: 'btn small primary', onclick: () => add(it) }, 'Add to set'),
          !it.comp ? h('button', { class: 'btn small', onclick: () => getComps(it) }, 'Get comps') : null,
          h('button', { class: 'btn small', onclick: () => { it.gone = true; state.items = state.items.filter(x => x !== it); paint(); } }, 'Skip')) : null,
        it.status === 'same' ? h('div', { class: 'row', style: 'gap:6px' },
          h('button', { class: 'btn small', title: 'It really is a second one', onclick: () => { it.status = 'ready'; paint(); getComps(it).then(() => add(it)); } }, 'It\'s another one, add it'),
          h('button', { class: 'btn small', onclick: () => { state.items = state.items.filter(x => x !== it); paint(); } }, 'Dismiss')) : null,
        (it.status === 'error' || it.status === 'none') ? h('div', { class: 'row', style: 'gap:6px' }, h('button', { class: 'btn small', onclick: () => { state.items = state.items.filter(x => x !== it); paint(); } }, 'Dismiss')) : null));
  }
  // Remove a wrong scan. Not added yet: it's dropped and never added. Already added: the add is undone
  // (one taken off the matching row, or the new row deleted), then the card goes.
  function removeCard(it) {
    if (it.added) {
      const ok = onUndo ? onUndo(it.addRes) : false;
      if (!ok) { toast('Couldn\'t undo that one here. Fix or delete it in the table.'); return; }
    }
    if (state.awaitBack === it) skipBack(true);
    it.gone = true; state.items = state.items.filter(x => x !== it);
    if (state.lastAdded && state.lastAdded.photo === it.id) state.lastAdded = null;
    paint();
  }
  const hostOf = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };
  function paint() {
    tray.replaceChildren(...(state.items.length ? state.items.slice(0, 40).map(card) : [h('div', { class: 'note' }, 'Nothing scanned yet.')]));
  }
  paint();

  const onKey = e => {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.tagName === 'BUTTON' || t.isContentEditable)) return;   // a focused button already acts on Space
    if (e.code === 'KeyR' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); sameAsLast(); return; }
    if (e.code === 'KeyS' && !e.metaKey && !e.ctrlKey && state.awaitBack) { e.preventDefault(); skipBack(); return; }
    if (e.code !== 'Space' || !state.stream) return;
    e.preventDefault(); capture('manual');
  };
  document.addEventListener('keydown', onKey);
  // A USB barcode scanner types the code fast and presses Enter. Caught anywhere on the page (not while typing in a box).
  let wedge = '', wedgeAt = 0;
  const onWedge = e => {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    const now = performance.now();
    if (now - wedgeAt > 80) wedge = '';
    wedgeAt = now;
    if (e.key === 'Enter') { const code = wedge; wedge = ''; if (code.length >= 6 && inv) { e.preventDefault(); typedCode(code); } return; }
    if (e.key.length === 1) wedge += e.key;
  };
  document.addEventListener('keydown', onWedge, true);
  function typedCode(code) {
    const r = inv.fromCodes([code]);
    const it = { id: 'k' + Date.now().toString(36), thumb: BC_ICON, status: 'notinv', id_: { found: false, name: code }, comp: null, err: '', added: false, cost: '', typed: true };
    state.items.unshift(it);
    if (r) useInv(it, r); else { it.status = 'none'; it.err = `No inventory item has code ${code}.`; paint(); }
  }
  // dock(el): move the Scanned list into el (or back into the scanner card with null).
  function dock(el) {
    const target = el || scanCard;
    scanCard.classList.toggle('docked', !!el);
    if (trayCol.parentNode !== target) target.append(trayCol);
    requestAnimationFrame(layout);
  }
  return { destroy() { stopCam(true); document.removeEventListener('keydown', onKey); document.removeEventListener('keydown', onWedge, true); window.removeEventListener('resize', layout); if (ro) ro.disconnect(); }, process, dock };
}
