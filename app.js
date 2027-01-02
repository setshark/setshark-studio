// SetShark Studio: set builder (local-first; everything saves in this browser).
// No network calls here. Exported start() is called by index.html once sign-in passes;
// the camera scanner (scan.js) gets its identify/comps functions from index.html too.
import { mountScan } from './scan.js?v=202701011913';
import { emptyInv, addToInv, bakeSold, stock, sameItem, perOf, pieceName, pieceCost, pieceVal, swapOptions, swapRow, swapMenu, certKey, hasCert, HIT_X, CHASE_X, autoBuild } from './inventory.js?v=202701011913';
import { ebayComp } from './ebay.js?v=202701011913';
import { setMetal, fmtOz } from './metal.js?v=202701011913';
import { resizableColumns } from './cols.js?v=202701011913';
import { showsPage, emptyShows, wnKit } from './showpage.js?v=202701011913';
import { makeSync } from './cloud.js?v=202701011913';
import { getPhoto as idbPhoto, savePhoto as idbSave } from './scan.js?v=202701011913';
import { invPage } from './invpage.js?v=202701011913';
import { ordPage, scanIntoOrders } from './ordpage.js?v=202701011913';
import { emptyBuys, importWins } from './purchases.js?v=202701011913';
import { insightsPage } from './insights.js?v=202701011913';
import { labelsPage } from './labelspage.js?v=202701011913';
import { overlayPage } from './overlaypage.js?v=202701011913';
import { helpPage } from './helppage.js?v=202701011913';
import { isCode, findByCode, ensureCodes } from './labels.js?v=202701011913';
import { certFromBarcode, keyOf } from './inventory.js?v=202701011913';

// Each signed-in account keeps its own browser copy. The first account to sign in on this browser takes over
// the copy from before accounts were kept apart (ssStudio.v1); any other account starts empty.
let STORE_KEY = 'ssStudio.v1';
function useAccount(uid) {
  if (!uid) return;
  const mine = 'ssStudio.v1.' + uid;
  try {
    if (!localStorage.getItem(mine)) {
      const owner = localStorage.getItem('ssStudio.owner');
      const old = localStorage.getItem('ssStudio.v1');
      if (old && (!owner || owner === uid)) { localStorage.setItem(mine, old); localStorage.setItem('ssStudio.owner', uid); }
    }
  } catch { /* storage full: carry on with what's there */ }
  STORE_KEY = mine;
}
const PREF_KEY = 'ssStudio.prefs';
const COLS = ['name', 'desc', 'qty', 'cost', 'val', 'type', 'sold'];
const TYPES = ['Chase', 'Hit', 'Floor'];
const NUM_FORMATS = {
  'name-hash': { label: 'Name #1', f: (n, i) => `${n} #${i}` },
  'hash-name': { label: '#1 Name', f: (n, i) => `#${i} ${n}` },
  'name-no': { label: 'Name No. 1', f: (n, i) => `${n} No. ${i}` },
  'name-hash2': { label: 'Name #01', f: (n, i) => `${n} #${String(i).padStart(2, '0')}` }
};
const PROC_PCT = 0.029, PROC_FIX = 0.30;
const FEES = { coin: 0.04, std: 0.08 };

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const num = v => {
  if (v === null || v === undefined) return 0;
  const n = parseFloat(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const int = v => Math.max(0, Math.round(num(v)));
const money = n => (n < 0 ? '−$' : '$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => (n < 0 ? '−$' : '$') + Math.round(Math.abs(n)).toLocaleString('en-US');
const today = () => new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function blankRow() {
  return { id: uid(), name: '', desc: '', qty: '', cost: '', val: '', type: 'Floor', sold: '', num: false, env: false };
}

function newSet(name = 'New set') {
  const t = Date.now();
  return {
    id: uid(), name, created: t, updated: t,
    envName: 'Mystery Envelope', envDesc: 'contains', numFmt: 'name-hash', numStart: 1,
    fee: 'coin', st: 82, margin: 15, spotPrice: '', coinRules: true,
    rows: [blankRow(), blankRow(), blankRow()], from: null
  };
}

export function exampleSet() {
  const s = newSet('Silver Stack (example)');
  const r = (name, desc, qty, cost, val, type, extra = {}) => ({ ...blankRow(), name, desc, qty, cost, val, type, ...extra });
  s.rows = [
    r('Morgan dollar', 'PCGS MS65', 10, 120, 140, 'Chase', { num: true }),
    r('1/4 oz Gold Eagle Proof', 'NGC PF70', 1, 1150, 1250, 'Chase', { env: true }),
    r('Silver Eagle Proof', 'PCGS PR69', 2, 80, 95, 'Chase', { env: true }),
    r('Peace dollar', 'Raw, Uncirculated–Mint', 5, 60, 68, 'Hit'),
    r('Walking Liberty half', 'Raw, Good–Extremely Fine', 50, 17, 19, 'Floor'),
    r('Barber dime', 'Raw, Good–Extremely Fine', 32, 7.5, 8.5, 'Floor'),
    r('Mercury dime', 'Raw, Good–Extremely Fine', 100, 3, 3.4, 'Floor'),
    blankRow()
  ];
  s.spotPrice = 25;
  return s;
}

/* ---------------- pure logic (exported for tests) ---------------- */

export const filled = r => (r.name || '').trim() !== '' || num(r.qty) > 0;

export function expand(set) {
  const fmt = (NUM_FORMATS[set.numFmt] || NUM_FORMATS['name-hash']).f;
  const start = Math.max(0, int(set.numStart === '' ? 1 : set.numStart));
  const out = [];
  let env = 0;
  // Numbers run through the whole set (row 1 → #1, row 2 → #2, a qty-2 row takes two numbers),
  // unless the set is set to restart numbering on each row.
  let seq = start;
  set.rows.forEach((r, i) => {
    if (!filled(r)) return;
    const name = (r.name || '').trim(), desc = (r.desc || '').trim(), q = int(r.qty);
    if (q < 1) return;
    if (r.env) {
      for (let k = 0; k < q; k++) {
        env += 1;
        let d = '';
        if (set.envDesc === 'contains') d = 'Contains: ' + name + (desc ? ', ' + desc : '');
        else if (set.envDesc === 'same') d = desc;
        out.push({ name: `${(set.envName || 'Envelope').trim()} #${env}`, desc: d, qty: 1, src: `row ${i + 1}: ${name || '(no name)'} (envelope)`, row: r.id });
      }
    } else if (r.num) {
      for (let k = 0; k < q; k++) out.push({ name: fmt(name, set.numRestart ? start + k : seq++), desc, qty: 1, src: `row ${i + 1} (numbered)`, row: r.id });
    } else {
      out.push({ name, desc, qty: q, src: `row ${i + 1}`, row: r.id });
    }
    // Optional "?" on hit names (export only; your rows keep their names).
    const mark = set.hitMark || '';
    if (mark && !r.env && (r.type === 'Hit' || (mark === 'hits+chases' && r.type === 'Chase'))) {
      for (let k = out.length - 1; k >= 0 && out[k].row === r.id; k--) if (!/\?$/.test(out[k].name)) out[k].name = out[k].name + ' ?';
    }
  });
  return out;
}

export function totals(set) {
  const t = { spots: 0, hits: 0, chases: 0, cost: 0, val: 0, hitCost: 0, floors: 0, floorCost: 0, sold: 0, soldCost: 0, soldVal: 0, left: 0, leftCost: 0, leftVal: 0, basis: 0 };
  // What the set is priced from: the items' Value (default) or what you paid. A row without a value uses its cost.
  const byValue = (set.basis || 'value') === 'value';
  set.rows.forEach(r => {
    if (!filled(r)) return;
    const q = int(r.qty), c = num(r.cost), v = num(r.val), s = Math.min(int(r.sold), q);
    const b = byValue ? (r.val !== '' && r.val !== null && r.val !== undefined && v > 0 ? v : c) : c;
    t.spots += q; t.cost += q * c; t.val += q * v; t.basis += q * b;
    if (r.type === 'Floor') { t.floors += q; t.floorCost += q * b; }
    else { t.hits += q; t.hitCost += q * b; if (r.type === 'Chase') t.chases += q; }
    t.sold += s; t.soldCost += s * c; t.soldVal += s * v;
  });
  t.left = t.spots - t.sold; t.leftCost = t.cost - t.soldCost; t.leftVal = t.val - t.soldVal;
  return t;
}

// Sell-through pricing: spots sold = spots × st. Cost to recover = all hits + the floors that sell
// (unsold floors go back to stock). Price = (cost/sold + 0.30) / (1 − commission − 2.9%).
export function pricing(set) {
  const t = totals(set);
  const keep = 1 - (FEES[set.fee] ?? 0.04) - PROC_PCT;
  const st = Math.min(100, Math.max(1, num(set.st) || 100)) / 100;
  const sold = Math.max(0, Math.round(t.spots * st));
  const floorsSold = Math.max(0, sold - t.hits);
  const avgFloor = t.floors ? t.floorCost / t.floors : 0;
  const recover = t.hitCost + Math.min(floorsSold, t.floors) * avgFloor;
  const m = num(set.margin) / 100;
  const ok = sold > 0 && t.spots > 0;
  const be = ok ? (recover / sold + PROC_FIX) / keep : 0;
  const target = ok ? (recover * (1 + m) / sold + PROC_FIX) / keep : 0;
  const p = num(set.spotPrice);
  let at = null;
  if (ok && p > 0) {
    const gross = sold * p;
    const fees = gross * (1 - keep) + sold * PROC_FIX;
    const net = gross - fees;
    at = { gross, fees, net, profit: net - recover, margin: recover ? (net - recover) / recover : 0, unsold: t.spots - sold, unsoldCost: t.basis - recover };
  }
  return { t, keep, sold, recover, be, target, at, ok };
}

// A slab: names a grading company, or carries a Sheldon grade like MS65 / PF70 / PR69DCAM / AU58 (and isn't marked raw).
export const isSlab = r => { const t = ' ' + (r.name || '') + ' ' + (r.desc || '') + ' ';
  return !/\braw\b|\bungraded\b/i.test(t) && (/\b(pcgs|ngc|anacs|icg|inb|cacg|cac|segs|pci|iccs|pmg|ccg|nnc|acg|accugrade|hallmark|ntc)\b|\bgenuine\b/i.test(t) || /\b(ms|pf|pr|sp|au)\s?-?\s?([1-6]\d|70)(\+|[a-z]*\b)/i.test(t)); };
const RX = {
  grader: /\b(pcgs|ngc|anacs|icg|cac|segs|pmg)\b/i,
  grade: /\b(ms|pf|pr|sp|au|xf|ef|vf|vg|f|g|ag|fr|po)\s?-?\s?\d{1,2}\b|\b\d{2}\s?(dcam|ucam|cam|rd|rb|bn|fs)?\b/i,
  proofish: /\bproof\b|\bpf\b|\bpr\s?\d|reverse proof|burnished|graded|\bslab/i,
  ase: /silver eagle|\base\b/i,
  bar: /\b(bar|round)s?\b/i,
  cond: /poor|fair|\bgood\b|fine|uncirculated|\bmint\b|\bau\b|\bunc\b|\bbu\b|\bvf\b|\bxf\b|\bef\b|\bvg\b|\bms\b|almost unc|about unc|g[-–]ef|p[-–]fr|au[-–]ms/i,
  // Graders' word grades: NGC/PCGS/ICG "Genuine", "Gem Uncirculated", "Brilliant Uncirculated", "Mint State", "... Details".
  genericGrade: /\bgenuine\b|\bgem\s+(bu|unc|uncirculated|brilliant uncirculated)\b|\bbrilliant\s+uncirculated\b|\bmint\s+state\b|\bdetails\b|\bbu\b|\bgem\b/i,
  paper: /banknote|bank note|\bnote\b|currency|silver certificate|federal reserve|\bbill\b|fractional currency/i
};

export function checks(set) {
  const out = [];
  const rowIssue = {};
  const add = (level, msg, rowId, fix) => {
    out.push({ level, msg, rowId, fix });
    if (rowId) rowIssue[rowId] = rowIssue[rowId] === 'err' ? 'err' : level;
  };
  const exp = expand(set);
  const t = totals(set);
  const rows = set.rows.filter(filled);
  if (!rows.length) return { list: out, rowIssue };
  if (exp.length > 500) add('err', `This exports ${exp.length} items. Whatnot allows up to 500 products in a surprise set.`);
  else if (t.spots > 500) add('warn', `${t.spots} spots in total. Whatnot allows up to 500 products in a surprise set; check how your quantities count.`);
  let paper = 0, coin = 0;
  set.rows.forEach((r, i) => {
    if (!filled(r)) return;
    const n = i + 1, name = (r.name || '').trim(), desc = (r.desc || '').trim(), text = name + ' ' + desc;
    if (!name) add('err', `Row ${n}: no item name.`, r.id);
    if (int(r.qty) < 1) add('err', `Row ${n}: quantity is 0.`, r.id);
    if (int(r.sold) > int(r.qty)) add('err', `Row ${n}: sold (${int(r.sold)}) is more than the quantity (${int(r.qty)}).`, r.id);
    if (!desc && !r.env) add('warn', `Row ${n}: no description. Whatnot's checklist needs each item's condition.`, r.id, 'cond');
    if (RX.paper.test(text)) paper++; else coin++;
    if (!set.coinRules) return;
    const graded = RX.grader.test(text);
    if (RX.ase.test(text) && !RX.proofish.test(text) && !graded)
      add('err', `Row ${n}: non-proof Silver Eagles aren't allowed in Coins & Money surprise sets (rule since Jan 13, 2026) unless graded.`, r.id, 'ase');
    else if (RX.bar.test(text) && !graded && !RX.proofish.test(text) && !/limited|mintage|numbered/i.test(text))
      add('warn', `Row ${n}: generic bars and rounds don't count as collectible bullion unless graded, proof or limited mintage.`, r.id, 'bar');
    if (graded && !RX.grade.test(text) && !RX.genericGrade.test(text)) add('warn', `Row ${n}: graded coins must show their grade (for example MS65).`, r.id, 'grade');
    if (!graded && desc && !RX.cond.test(desc) && !RX.proofish.test(desc))
      add('warn', `Row ${n}: raw coins need a condition group: Poor–Fair, Good–Extremely Fine, or Uncirculated–Mint.`, r.id, 'cond');
  });
  if (paper && coin) add('err', 'This set mixes coins and paper money. Whatnot doesn\'t allow that in one surprise set.');
  if (set.envDesc === 'blank' && rows.some(r => r.env))
    add('warn', 'Envelope rows export with an empty description. Whatnot\'s checklist asks for each item\'s name and condition.');
  if (!out.length) out.push({ level: 'ok', msg: 'No problems found. These checks are a helper; Whatnot\'s policy has the final say.' });
  return { list: out, rowIssue };
}

export function leftovers(set) {
  const s = JSON.parse(JSON.stringify(set));
  s.id = uid(); s.created = s.updated = Date.now(); s.from = set.id;
  s.name = set.name.replace(/\s*·\s*next.*$/i, '') + ' · next ' + today();
  s.rows = set.rows.filter(filled).map(r => ({ ...r, id: uid(), qty: Math.max(0, int(r.qty) - Math.min(int(r.sold), int(r.qty))), sold: '' }))
    .filter(r => r.qty > 0);
  s.rows.push(blankRow());
  return s;
}

// Tab-separated or comma-separated text -> array of string arrays (handles quotes).
export function parseTable(text, sep) {
  text = String(text).replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!sep) sep = text.includes('\t') ? '\t' : (text.split('\n')[0].includes(',') ? ',' : '\t');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  return rows;
}

const HEADER_MAP = { item: 'name', name: 'name', title: 'name', product: 'name', description: 'desc', desc: 'desc', condition: 'desc', 'description / condition': 'desc', qty: 'qty', quantity: 'qty', count: 'qty', cost: 'cost', 'cost ea': 'cost', 'cost each': 'cost', value: 'val', 'value ea': 'val', 'value each': 'val', type: 'type', sold: 'sold', number: 'num', numbered: 'num', envelope: 'env' };
export function headerKeys(cells) {
  const keys = cells.map(c => HEADER_MAP[String(c).trim().toLowerCase()] || null);
  return keys.filter(Boolean).length >= 2 ? keys : null;
}
export function normType(v) {
  const s = String(v || '').toLowerCase();
  if (/chase/.test(s)) return 'Chase';
  if (/hit/.test(s)) return 'Hit';
  return 'Floor';
}
const truthy = v => /^(y|yes|true|1|x|✓|on)$/i.test(String(v).trim());

export function rowsFromTable(table, startCol = 0) {
  let keys = null;
  if (table.length && headerKeys(table[0])) keys = headerKeys(table.shift());
  return table.filter(c => c.some(x => String(x).trim() !== '')).map(cells => {
    const r = blankRow();
    cells.forEach((v, j) => {
      const k = keys ? keys[j] : COLS[startCol + j];
      if (!k) return;
      if (k === 'type') r.type = normType(v);
      else if (k === 'num' || k === 'env') r[k] = truthy(v);
      else if (k === 'name' || k === 'desc') r[k] = String(v).trim();
      else r[k] = String(v).trim() === '' ? '' : num(v);
    });
    return r;
  });
}

export function toTSV(rows, header) {
  const clean = s => String(s ?? '').replace(/[\t\n\r]+/g, ' ').trim();
  const lines = rows.map(e => [clean(e.name), clean(e.desc), e.qty].join('\t'));
  if (header) lines.unshift(['Item', 'Description', 'Quantity'].join('\t'));
  return lines.join('\n');
}

export function toCSV(set) {
  const esc = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const head = ['Item', 'Description', 'Qty', 'Cost', 'Value', 'Type', 'Sold', 'Numbered', 'Envelope'];
  const lines = set.rows.filter(filled).map(r => [r.name, r.desc, int(r.qty), r.cost, r.val, r.type, r.sold, r.num ? 'yes' : '', r.env ? 'yes' : ''].map(esc).join(','));
  return [head.join(','), ...lines].join('\n');
}

/* ---------------- storage ---------------- */

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (d && d.sets && d.order) return d;
  } catch (e) { /* fall through */ }
  return null;
}
function prefs() { try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); } catch { return {}; } }
function savePrefs(p) { try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch { /* ignore */ } }

/* ---------------- UI ---------------- */

export function start(root, opts = {}) {
  useAccount(opts.cloud && opts.cloud.uid);
  let db = load();
  if (ensureCodes(db.inv)) { try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch { /* saved on the next change */ } }   // every item gets a SetShark code
  if (!db) {
    const s = newSet('My first set');
    db = { sets: { [s.id]: s }, order: [s.id], current: s.id };
  }
  let P = prefs();
  let view = 'compact';
  if (!db.inv) db.inv = emptyInv();
  if (!db.buys) db.buys = emptyBuys();
  if (!db.learn) db.learn = { sets: [], importedAt: null };
  if (!db.shows) db.shows = emptyShows();
  let page = ['inv', 'ord', 'ins', 'shows', 'lbl', 'ovl', 'help'].includes(P.page) ? P.page : 'sets';
  const invUI = {}, ordUI = {}, insUI = {}, showUI = {}, lblUI = {}, ovlUI = {};
  let invPick = false, invPickQ = '';
  let saveTimer = null, saveFailed = false;
  let sync = null;
  let scanOpen = false, scanUI = null;
  const live = { ext: false, results: [], wnLists: (() => { try { return JSON.parse(localStorage.getItem('ssStudio.wnLists') || 'null'); } catch { return null; } })() };
  // Comps: eBay sold listings first (read through the Studio extension in your own Chrome), else the server lookup.
  const compsApi = opts.api ? { ...opts.api, comps: async item => {
    if (live.ext) { try { const e = await ebayComp(item); if (e) return e; } catch { /* fall back */ } }
    return opts.api.comps(item);
  } } : null;
  const scanHost = document.createElement('div');

  const cur = () => db.sets[db.current] || db.sets[db.order[0]];
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    return el;
  };

  function persist(now) {
    clearTimeout(saveTimer);
    const go = () => {
      try {
        cur().updated = Date.now();
        localStorage.setItem(STORE_KEY, JSON.stringify(db));
        try { pushOverlay(); } catch { /* not ready yet */ }
        if (saveFailed) { saveFailed = false; status('Saved'); }
        else status(sync ? 'Saving to your account…' : 'Saved');
        if (sync) sync.queue();
      } catch (e) {
        saveFailed = true;
        status('Couldn\'t save. Download a backup now.', true);
      }
    };
    if (now) go(); else { status('Saving…'); saveTimer = setTimeout(go, 400); }
  }

  let toastT;
  function toast(msg, action) {
    let t = document.querySelector('.toast');
    if (!t) { t = h('div', { class: 'toast', role: 'status' }); document.body.append(t); }
    t.replaceChildren(msg);
    if (action) t.append(' ', h('button', { class: 'toastbtn', onclick: () => { t.classList.remove('show'); action.run(); } }, action.label));
    t.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), action ? 7000 : 2400);
  }
  let lastStatus = 'Saved';
  function status(msg, bad) {
    lastStatus = msg;
    const el = root.querySelector('[data-status]');
    if (el) { el.textContent = msg; el.style.color = bad ? '#FCA5A5' : ''; }
  }

  function download(name, text, type) {
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const ta = h('textarea', { style: 'position:fixed;left:-9999px' }); ta.value = text;
      document.body.append(ta); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove(); return ok;
    }
  }
  const safeName = s => (s || 'set').replace(/[^A-Za-z0-9 _.-]+/g, '').trim().replace(/\s+/g, ' ') || 'set';

  function pickFile(accept, cb) {
    const inp = h('input', { type: 'file', accept, style: 'display:none' });
    inp.addEventListener('change', () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      const rd = new FileReader(); rd.onload = () => cb(String(rd.result), f.name); rd.readAsText(f);
      inp.remove();
    });
    document.body.append(inp); inp.click();
  }

  // Scanner result -> sheet row. Same item and description already in the set: bump its quantity.
  function addScanned(d) {
    const s = cur();
    const key = r => ((r.name || '') + '|' + (r.desc || '')).toLowerCase().replace(/\s+/g, ' ').trim();
    const k = key(d);
    const hit = s.rows.find(r => filled(r) && key(r) === k) || s.rows.find(r => filled(r) && sameItem(r, d));
    if (hit) {
      hit.qty = int(hit.qty) + 1;
      if (d.cert) hit.certs = [...(hit.certs || []), d.cert];
      if ((hit.val === '' || hit.val === null) && d.val !== '') hit.val = d.val;
      persist(); render(); toast(`Another ${hit.name}: now ${hit.qty}.`);
      return { merged: true, kind: 'set', set: s.id, row: hit.id, cert: d.cert || '' };
    }
    const { cert, grader, ...rest } = d;
    const row = { ...blankRow(), ...rest, certs: cert ? [cert] : [] };
    let at = s.rows.length; while (at > 0 && !filled(s.rows[at - 1])) at--;
    s.rows.splice(at, 0, row);
    if (filled(s.rows[s.rows.length - 1])) s.rows.push(blankRow());
    persist(); render(); toast(`Added ${d.name || 'item'}${d.val !== '' ? ' at ' + money(+d.val) : ''}.`);
    return { merged: false, kind: 'set', set: s.id, row: row.id, cert: cert || '' };
  }

  /* ---- render ---- */
  function render() {
    const s = cur();
    if (page !== 'inv' && scanUI && scanUI.dock) scanUI.dock(null);   // the Scanned list only docks on Inventory
    if (page === 'inv') { root.replaceChildren(topBar(s), invPage(invCtx)); return; }
    if (page === 'ord') { root.replaceChildren(topBar(s), ordPage({ ...invCtx, ui: ordUI })); return; }
    if (page === 'ins') { root.replaceChildren(topBar(s), insightsPage({ ...invCtx, ui: insUI })); return; }
    if (page === 'lbl') { root.replaceChildren(topBar(s), labelsPage({ ...invCtx, ui: lblUI })); return; }
    if (page === 'ovl') { root.replaceChildren(topBar(s), overlayPage({ ...invCtx, ui: ovlUI, goPage: p => goPage(p) })); return; }
    if (page === 'help') { root.replaceChildren(topBar(s), helpPage({ ...invCtx })); return; }
    if (page === 'shows') {
      for (const id of db.shows.order) { const sh = db.shows.items[id]; sh.sets = sh.sets.filter(x => db.sets[x]); }   // drop deleted sets
      root.replaceChildren(topBar(s), showsPage({ db, h, toast, persist: now => persist(now), render: () => render(), U: showUI, stock, autoBuild, totals, pricing,
        makeSet, openSet: id => { db.current = id; view = 'compact'; persist(true); goPage('sets'); },
        liveExt: () => live.ext, wnLists: () => live.wnLists || null,
        sendShow: (sh, sets, wnPayload) => {
          const list = sets.map(st => ({ ...livePayload(st), wn: wnPayload(sh, st), show: { id: sh.id, name: sh.name, when: sh.when || null, order: sh.sets.indexOf(st.id) } })).filter(x => x.rows.length);
          if (!list.length) { toast('Add items to the sets first.'); return; }
          live.pendingSent = list.map(x => x.id);
          say({ type: 'queueSets', show: { id: sh.id, name: sh.name, when: sh.when || null }, sets: list });
        },
        blankSet: name => { const ns = newSet(name); db.sets[ns.id] = ns; db.order.unshift(ns.id); return ns; } }));
      return;
    }
    const wide = P.sbLayout === 'wide';
    root.replaceChildren(topBar(s), h('div', { class: 'wrap' + (wide ? ' sbwide' : ' sbside') }, mainCol(s, wide), wide ? null : sideCol(s)));
    recalc();
  }

  /* ---- inventory hookups ---- */
  function scanButton() {
    return opts.api ? h('button', { class: 'btn' + (scanOpen ? ' primary' : ''), onclick: () => {
      scanOpen = !scanOpen;
      if (scanOpen && !scanUI) scanUI = mountScan(scanHost, { api: compsApi, onAdd: d => page === 'inv' ? addScannedInv(d) : page === 'ord' ? addScannedOrd(d) : addScanned(d), onUndo: undoScanned, onRecomp: recompScanned, onBack: backScanned, knownComp, toast, h, findCert, inv: invScan });
      if (!scanOpen && scanUI) { scanUI.destroy(); scanUI = null; scanHost.replaceChildren(); }
      render();
    } }, scanOpen ? 'Close scanner' : (page === 'inv' ? 'Scan into inventory' : page === 'ord' ? 'Scan items received' : 'Scan items')) : null;
  }
  function addScannedOrd(d) {
    const r = scanIntoOrders(db, d);
    persist(); render();
    toast(r.matched ? `Checked in: ${r.item.title} (${r.order.show}).` : `${d.name || 'Item'} isn't in an open order: kept under "Received, not matched".`);
    return { merged: false };
  }
  // Where a slab's cert number already is (inventory, a set, or an order), or '' if nowhere.
  function findCert(cert) {
    const c = String(cert || '').toUpperCase();
    if (!c) return '';
    for (const id of db.inv.order) { const it = db.inv.items[id]; if (hasCert(it.certs, c)) return `inventory (${it.name || 'item'})`; }
    for (const id of db.order) { const st = db.sets[id]; if (!st) continue; for (const r of st.rows) if (hasCert(r.certs, c) && !r.invId) return `set "${st.name}" (${r.name || 'row'})`; }
    for (const id of db.buys.order) { const o = db.buys.orders[id]; for (const it of o.items) if (it.cert && certKey(it.cert) === certKey(c) && it.received && !it.invItemId) return `orders (${o.show || 'order'}: ${it.title})`; }
    return '';
  }
  function addScannedInv(d) {
    const r = addToInv(db.inv, d);
    persist(); render();
    toast(r.merged ? `Another ${r.item.name}: now ${r.item.qty} received.` : `Added ${r.item.name || 'item'} to inventory${d.val !== '' && d.val !== undefined ? ' at ' + money(+d.val) : ''}.`);
    return { merged: r.merged, repeat: r.repeat, kind: 'inv', id: r.item.id, cert: d.cert || '' };
  }
  // A comp already on a matching inventory row (checked in the last 7 days), so a repeat scan shows the same price.
  function knownComp(d) {
    for (const id of db.inv.order) { const it = db.inv.items[id]; if (it && it.comp && it.comp.estimate !== null && it.comp.estimate !== undefined && it.comp.at && Date.now() - it.comp.at < 7 * 864e5 && sameItem(it, d)) return it.comp; }
    return null;
  }
  // A back photo arrived after the item was added (or was taken back off): put it on what the scan added to.
  function backScanned(res, pid, invItem) {
    const put = o => { if (!o) return; if (pid) o.photoBack = o.photoBack || pid; else delete o.photoBack; };
    if (invItem) put(db.inv.items[invItem.id]);
    else if (res && res.kind === 'inv') put(db.inv.items[res.id]);
    else if (res && res.kind === 'set') { const st = db.sets[res.set]; put(st && st.rows.find(x => x.id === res.row)); }
    persist();
  }
  // A scanned card's comps were re-checked after it was added: update the row it went to.
  function recompScanned(res, c) {
    if (!res) return;
    const comp = { estimate: c.estimate, low: c.low, high: c.high, basis: c.basis, confidence: c.confidence, note: c.note, at: Date.now(), sources: (c.sources || []).slice(0, 6) };
    if (res.kind === 'inv') { const it = db.inv.items[res.id]; if (it) { it.val = c.estimate; it.comp = comp; } }
    if (res.kind === 'set') { const st = db.sets[res.set]; const r = st && st.rows.find(x => x.id === res.row); if (r) { r.val = c.estimate; r.comp = comp; } }
    persist(); render(); toast(`Value updated to ${money(c.estimate)}.`);
  }
  // Undo one scanned add (the Scanned list's "Undo add"). Returns true when done.
  // "From my inventory" scanning (Set builder): look items up in stock instead of identifying and pricing them.
  const invScan = {
    on: () => page === 'sets' && (P.scanInv !== undefined ? !!P.scanInv : db.inv.order.length > 0),
    set: v => { P.scanInv = v; savePrefs(P); },
    byCert: c => { for (const id of db.inv.order) { const it = db.inv.items[id]; if (it && hasCert(it.certs, c)) return it; } return null; },
    byUpc: u => db.inv.order.map(id => db.inv.items[id]).find(it => it && it.upc && String(it.upc).replace(/\D/g, '') === u) || null,
    match(d) {
      const S = stock(db.inv, db.sets);
      return db.inv.order.map(id => db.inv.items[id]).filter(it => it && !it.noSets && (keyOf(it.name, it.desc) === keyOf(d.name, d.desc) || sameItem(it, d)))
        .sort((a, b) => ((S[b.id] || {}).free || 0) - ((S[a.id] || {}).free || 0));
    },
    // Barcodes read in one photo: a SetShark label, the slab's own cert barcode, a product UPC.
    fromCodes(raws) {
      const R = (raws || []).map(x => String(x).trim()).filter(Boolean);
      const code = R.map(x => x.toUpperCase()).find(isCode);
      const certs = R.filter(x => !isCode(x.toUpperCase()) && (x.replace(/\D/g, '').length >= 6)).map(x => certFromBarcode(x));
      const upc = R.map(x => x.replace(/\D/g, '')).find(x => /^\d{12,13}$/.test(x)) || '';
      if (code) {
        const item = findByCode(db.inv, code);
        if (!item) return null;
        const own = item.certs || [];
        if (own.length) {
          const slab = certs.find(c => !(item.upc && String(item.upc).replace(/\D/g, '') === c.replace(/\D/g, '')));
          if (slab) {
            if (hasCert(own, slab)) return { item, cert: own.find(c => certKey(c) === certKey(slab)), how: 'label', check: '✓ cert matches' };
            return { mismatch: true, item, slabCert: slab, slabItem: invScan.byCert(slab), labelCert: own.length === 1 ? own[0] : '' };
          }
          // No slab barcode in view: take the first of this item's certs not already in the set.
          const usedC = new Set(cur().rows.flatMap(r => r.certs || []).map(certKey));
          return { item, cert: own.find(c => !usedC.has(certKey(c))) || '', how: 'label' };
        }
        if (item.upc && upc) return { item, cert: '', how: 'label', check: String(item.upc).replace(/\D/g, '') === upc ? '✓ UPC matches' : '⚠ box UPC differs from the label' };
        return { item, cert: '', how: 'label' };
      }
      for (const c of certs) { const item = invScan.byCert(c); if (item) return { item, cert: c, how: 'slab cert' }; }
      if (upc) { const item = invScan.byUpc(upc); if (item) return { item, cert: '', how: 'UPC' }; }
      return null;
    },
    add(item, cert, how) {
      const s = cur();
      let r = s.rows.find(x => x.invId === item.id), merged = !!r;
      if (r) { r.qty = int(r.qty) + 1; if (cert) r.certs = [...(r.certs || []), cert]; }
      else {
        r = { ...blankRow(), ...swapRow(blankRow(), item), qty: 1, certs: cert ? [cert] : [] };
        let at = s.rows.length; while (at > 0 && !filled(s.rows[at - 1])) at--;
        s.rows.splice(at, 0, r);
        if (filled(s.rows[s.rows.length - 1])) s.rows.push(blankRow());
      }
      persist(); render();
      const left = (stock(db.inv, db.sets)[item.id] || {}).free;
      toast(`${item.name || 'Item'} from inventory${merged ? `: now ${r.qty} in this set` : ''}.`);
      return { merged, kind: 'set', set: s.id, row: r.id, cert: cert || '', left };
    }
  };
  function undoScanned(res) {
    if (!res || res.repeat) return !!res;
    const dropCert = o => { if (res.cert && o.certs) o.certs = o.certs.filter(c => certKey(c) !== certKey(res.cert)); };
    if (res.kind === 'inv') {
      const it = db.inv.items[res.id]; if (!it) return true;
      if (res.merged) { it.qty = Math.max(0, (parseInt(it.qty, 10) || 0) - 1); dropCert(it); it.updated = Date.now(); toast(`Took one ${it.name} back out: now ${it.qty}.`); }
      else { delete db.inv.items[res.id]; db.inv.order = db.inv.order.filter(x => x !== res.id); toast(`Removed ${it.name || 'item'} from inventory.`); }
      persist(); render(); return true;
    }
    if (res.kind === 'set') {
      const st = db.sets[res.set]; const r = st && st.rows.find(x => x.id === res.row); if (!r) return true;
      if (res.merged) { r.qty = Math.max(0, int(r.qty) - 1); dropCert(r); toast(`Took one ${r.name} back out: now ${r.qty}.`); }
      else { st.rows = st.rows.filter(x => x !== r); if (!st.rows.length) st.rows.push(blankRow()); toast(`Removed ${r.name || 'row'} from the set.`); }
      persist(); render(); return true;
    }
    return false;   // Orders check-ins are undone on the Orders page
  }
  function goPage(p) { page = p; P.page = p; savePrefs(P); render(); window.scrollTo(0, 0); }
  // A set from an auto-build result, added to the set list (no page change). Returns its id.
  function makeSet(res, A, name) {
    const t = new Date();
    const s = newSet(name || `Auto-built $${A.price} · ${t.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`);
    s.rows = [...res.rows.map(r => ({ ...blankRow(), name: r.name, desc: r.desc, qty: r.qty, cost: r.cost, val: r.val, type: r.type, invId: r.invId })), blankRow()];
    s.coinRules = A.fee === 'coin'; s.basis = A.basis || 'value';
    s.fee = A.fee; s.st = num(A.st) || 85; s.margin = num(A.margin); s.spotPrice = num(A.price);
    db.sets[s.id] = s; db.order.unshift(s.id);
    return s.id;
  }
  function createSetFromBuild(res, A) {
    const id = makeSet(res, A);
    db.current = id; view = 'compact';
    persist(true); goPage('sets'); toast('Set made from inventory. Check it, then copy it for Whatnot.');
  }
  const invCtx = {
    db, h, toast, api: compsApi, ui: invUI, persist: now => persist(now), render: () => render(), pickFile: (a, cb) => pickFile(a, cb), download: (a, b, c) => download(a, b, c),
    parseTable, rowsFromTable, scanButton: () => scanButton(), scanArea: () => scanOpen ? scanHost : null, dockScan: el => { if (scanUI && scanUI.dock) scanUI.dock(el); }, scanning: () => !!(scanOpen && scanUI), createSet: createSetFromBuild
  };
  function invPicker(s) {
    const S = stock(db.inv, db.sets);
    const list = h('div', { class: 'picklist' });
    const paint = () => {
      const q = invPickQ.toLowerCase();
      const all = db.inv.order.map(id => db.inv.items[id]).filter(it => it.name && (!q || (it.name + ' ' + it.desc + ' ' + (it.tags || '') + ' ' + it.cat).toLowerCase().includes(q)));
      const items = all.filter(it => !it.noSets);   // items ticked off "Use in sets" stay out of the picker
      const hidden = all.length - items.length;
      list.replaceChildren(...(items.length ? items.slice(0, 60).map(it => {
        const qty = h('input', { class: 'txt', value: Math.max(1, Math.min(1, S[it.id].free)), inputmode: 'numeric', style: 'width:56px', 'aria-label': 'Quantity' });
        return h('div', { class: 'pickrow' },
          h('span', { style: 'flex:1;min-width:0' }, h('b', {}, it.name), it.desc ? h('span', { class: 'note' }, ' · ' + it.desc) : ''),
          h('span', { class: 'note ' + (S[it.id].free <= 0 ? 'neg' : '') }, perOf(it) > 1 ? `${S[it.id].free} pcs free (${perOf(it)} per ${it.unit || 'unit'})` : `${S[it.id].free} free`),
          h('span', { class: 'note' }, it.cost !== '' ? money(num(pieceCost(it))) + (perOf(it) > 1 ? ' each' : '') : ''),
          qty,
          h('button', { class: 'btn small', onclick: () => {
            const q2 = int(qty.value) || 1;
            const hit = s.rows.find(r => r.invId === it.id);
            if (hit) hit.qty = int(hit.qty) + q2;
            else {
              const pv = pieceVal(it);
              const row = { ...blankRow(), name: perOf(it) > 1 ? pieceName(it) : it.name, desc: it.desc, qty: q2, cost: pieceCost(it), val: pv, type: num(pv) >= (hitPrice(s) || 25) * HIT_X ? 'Hit' : 'Floor', invId: it.id };
              let at = s.rows.length; while (at > 0 && !filled(s.rows[at - 1])) at--;
              s.rows.splice(at, 0, row);
              if (filled(s.rows[s.rows.length - 1])) s.rows.push(blankRow());
            }
            persist(); render(); toast(`Added ${q2} × ${it.name}.`);
          } }, 'Add'));
      }) : [h('div', { class: 'note' }, db.inv.order.length ? 'No matching stock.' : 'No inventory yet. Add stock on the Inventory page.')]), ...(hidden ? [h('div', { class: 'note' }, `${hidden} item${hidden > 1 ? 's' : ''} kept out of sets not shown (tick "Sets" on the Inventory page to use them).`)] : []));
    };
    paint();
    return h('div', { class: 'card' },
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', { style: 'margin:0' }, 'Add from inventory'),
        h('input', { class: 'txt', placeholder: 'Search stock', value: invPickQ, style: 'width:220px', oninput: e => { invPickQ = e.target.value; paint(); } })),
      h('div', { class: 'note', style: 'margin:4px 0 6px' }, 'Rows added here stay linked to your stock: when they sell, on-hand goes down.'),
      list);
  }

  function topBar(s) {
    const sel = h('select', { 'aria-label': 'Your sets', onchange: e => { db.current = e.target.value; view = 'compact'; persist(true); render(); } },
      db.order.map(id => h('option', { value: id, selected: id === db.current ? true : null, text: (db.sets[id].name || 'Untitled') + (db.sets[id].done ? ' (done)' : '') })));
    return h('div', { class: 'bar' },
      h('div', { class: 'logo' }, h('i')),
      h('span', { class: 'brand' }, 'SetShark Studio'), h('span', { class: 'ver' }, 'beta'),
      h('div', { class: 'nav' }, h('button', { class: page === 'shows' ? 'on' : '', onclick: () => goPage('shows') }, 'Shows'), h('button', { class: page === 'sets' ? 'on' : '', onclick: () => goPage('sets') }, 'Set builder'), h('button', { class: page === 'inv' ? 'on' : '', onclick: () => goPage('inv') }, 'Inventory'), h('button', { class: page === 'ord' ? 'on' : '', onclick: () => goPage('ord') }, 'Orders'), h('button', { class: page === 'lbl' ? 'on' : '', onclick: () => goPage('lbl') }, 'Labels'), h('button', { class: page === 'ovl' ? 'on' : '', onclick: () => goPage('ovl') }, 'Overlay'), h('button', { class: page === 'ins' ? 'on' : '', onclick: () => goPage('ins') }, 'Insights'), h('button', { class: 'navhelp' + (page === 'help' ? ' on' : ''), title: 'Help: put the overlay on stream with OBS', 'aria-label': 'Help', onclick: () => goPage('help') }, '?')),
      page !== 'sets' ? null : h('div', { class: 'setpick' }, sel,
        h('button', { class: 'ghost', onclick: () => { const n = newSet('New set'); db.sets[n.id] = n; db.order.unshift(n.id); db.current = n.id; persist(true); render(); } }, 'New'),
        h('button', { class: 'ghost', onclick: () => { const c = JSON.parse(JSON.stringify(s)); c.id = uid(); c.name = s.name + ' (copy)'; c.created = c.updated = Date.now(); c.rows.forEach(r => { r.id = uid(); r.sold = ''; }); db.sets[c.id] = c; db.order.unshift(c.id); db.current = c.id; persist(true); render(); toast('Copied. Sold counts cleared.'); } }, 'Duplicate'),
        h('button', { class: 'ghost dangerg', title: 'Delete this set', onclick: () => deleteSets([s.id]) }, 'Delete'),
        h('button', { class: 'ghost', title: 'Delete old or test sets in one go', onclick: manageSets }, 'Manage sets…')),
      h('span', { class: 'spacer' }),
      h('span', { class: 'who', 'data-status': true, title: sync ? 'Your sets, shows and inventory save to your SetShark account and to this browser.' : 'Saved in this browser.' }, lastStatus),
      opts.user ? h('span', { class: 'who' }, opts.user) : null,
      opts.onSignOut ? h('button', { class: 'ghost', onclick: opts.onSignOut }, 'Sign out') : null);
  }

  // Delete sets (used by the top bar's Delete and Manage sets). Sold counts are kept in inventory first.
  function deleteSets(ids, skipConfirm) {
    ids = ids.filter(id => db.sets[id]);
    if (!ids.length) return false;
    if (!skipConfirm && !confirm(ids.length === 1 ? `Delete "${db.sets[ids[0]].name || 'Untitled'}"? This can't be undone unless you have a backup.` : `Delete ${ids.length} sets? This can't be undone unless you have a backup.`)) return false;
    for (const id of ids) { bakeSold(db.inv, db.sets[id]); delete db.sets[id]; }
    db.order = db.order.filter(id => db.sets[id]);
    for (const sid of db.shows.order) { const x = db.shows.items[sid]; x.sets = x.sets.filter(id => db.sets[id]); }
    if (!db.order.length) { const n = newSet('New set'); db.sets[n.id] = n; db.order = [n.id]; }
    if (!db.sets[db.current]) db.current = db.order[0];
    persist(true); render(); toast(ids.length === 1 ? 'Set deleted.' : `${ids.length} sets deleted.`);
    return true;
  }
  // Restore points (cloud): list, save one now, restore one (a copy of now is saved first, so it can be undone).
  async function restorePoints() {
    if (!sync) return;
    document.querySelectorAll('.ssmodal').forEach(m => m.remove());
    const list = h('div', { class: 'mslist' }, h('div', { class: 'note', style: 'padding:10px' }, 'Loading…'));
    const close = () => m.remove();
    const label = k => ({ daily: 'Daily', manual: 'Saved by you', 'before-restore': 'Before a restore' })[k] || k;
    const fill = async () => {
      try {
        const all = await sync.snapshots.list();
        list.replaceChildren(...(all.length ? all.map(x => h('div', { class: 'msrow', style: 'grid-template-columns:1fr 140px 90px;cursor:default' },
          h('span', { class: 'msname' }, new Date(x.at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })),
          h('span', { class: 'note' }, label(x.kind)),
          h('button', { class: 'btn small', onclick: async e => {
            if (!confirm(`Go back to how Studio was on ${new Date(x.at).toLocaleString()}? Everything changes back on all your devices. A copy of right now is saved first, so you can undo this.`)) return;
            e.target.disabled = true; e.target.textContent = 'Restoring…';
            try { await sync.snapshots.restore(x.name); close(); toast('Restored. A restore point of how it was just before is saved too.'); }
            catch (err) { e.target.disabled = false; e.target.textContent = 'Restore'; toast((err && err.message) || 'Couldn\'t restore. Try again.'); }
          } }, 'Restore'))) : [h('div', { class: 'note', style: 'padding:10px' }, 'No restore points yet. The first one is saved automatically today.')]));
      } catch { list.replaceChildren(h('div', { class: 'note', style: 'padding:10px' }, 'Couldn\'t reach your account. Try again in a moment.')); }
    };
    const m = h('div', { class: 'ssmodal', onclick: e => { if (e.target === m) close(); } },
      h('div', { class: 'ssmbox' },
        h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1' }, 'Restore points'), h('button', { class: 'x', onclick: close, 'aria-label': 'Close' }, '×')),
        h('div', { class: 'note', style: 'margin:4px 0 8px' }, 'A copy of all your sets, shows and inventory, saved to your account once a day and whenever you save one. The newest 30 are kept.'),
        list,
        h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { style: 'flex:1' }),
          h('button', { class: 'btn primary', onclick: async e => { e.target.disabled = true; try { await sync.snapshots.save(); toast('Restore point saved.'); await fill(); } catch { toast('Couldn\'t save. Try again.'); } e.target.disabled = false; } }, 'Save a restore point now'),
          h('button', { class: 'btn', onclick: close }, 'Close'))));
    document.body.append(m);
    fill();
  }
  function manageSets() {
    document.querySelectorAll('.ssmodal').forEach(m => m.remove());
    const showOf = id => db.shows.order.map(x => db.shows.items[x]).find(x => x.sets.includes(id));
    const when = t => t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
    const picked = new Set();
    const count = h('b', {}, '0 selected');
    const delBtn = h('button', { class: 'btn danger', disabled: true, onclick: () => { if (deleteSets([...picked])) close(); } }, 'Delete selected');
    const upd = () => { count.textContent = `${picked.size} selected`; delBtn.disabled = !picked.size; delBtn.textContent = picked.size ? `Delete ${picked.size} set${picked.size > 1 ? 's' : ''}` : 'Delete selected'; };
    const rows = db.order.map(id => {
      const st = db.sets[id], t = totals(st), sh = showOf(id);
      const cb = h('input', { type: 'checkbox', onchange: e => { e.target.checked ? picked.add(id) : picked.delete(id); upd(); } });
      return h('label', { class: 'msrow' }, cb,
        h('span', { class: 'msname' }, st.name || 'Untitled', id === db.current ? h('span', { class: 'note' }, ' (open)') : null),
        h('span', { class: 'note' }, `${t.spots} spots`),
        h('span', { class: 'note' }, sh ? 'in ' + (sh.name || 'a show') : st.done ? 'finished' : ''),
        h('span', { class: 'note' }, when(st.updated || st.created)));
    });
    const all = h('label', { class: 'lab' }, h('input', { type: 'checkbox', onchange: e => { rows.forEach(r => { const c = r.querySelector('input'); c.checked = e.target.checked; }); db.order.forEach(id => e.target.checked ? picked.add(id) : picked.delete(id)); upd(); } }), 'Select all');
    const close = () => m.remove();
    const m = h('div', { class: 'ssmodal', onclick: e => { if (e.target === m) close(); } },
      h('div', { class: 'ssmbox' },
        h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1' }, `Manage sets (${db.order.length})`), h('button', { class: 'x', onclick: close, 'aria-label': 'Close' }, '×')),
        h('div', { class: 'note', style: 'margin:4px 0 8px' }, 'Tick old or test sets and delete them together. Items they used go back to free stock. Sets in a show are taken out of it.'),
        h('div', { class: 'mslist' }, ...rows),
        h('div', { class: 'row', style: 'margin-top:10px' }, all, h('span', { style: 'flex:1' }), count, delBtn, h('button', { class: 'btn', onclick: close }, 'Cancel'))));
    document.body.append(m);
  }
  const setLayout = v => { P.sbLayout = v; savePrefs(P); render(); };
  const layoutSeg = () => h('div', { class: 'seg', title: 'Where the pricing and set numbers go' },
    h('button', { class: P.sbLayout !== 'wide' ? 'on' : '', onclick: () => setLayout('side') }, '▥ Column'),
    h('button', { class: P.sbLayout === 'wide' ? 'on' : '', onclick: () => setLayout('wide') }, '▭ Full width'));

  function mainCol(s, wide) {
    const nameIn = h('input', { class: 'txt setname', value: s.name, 'aria-label': 'Set name', oninput: e => { s.name = e.target.value; const o = root.querySelector(`.setpick option[value="${s.id}"]`); if (o) o.textContent = s.name || 'Untitled'; persist(); } });
    const copyBtn = h('button', { class: 'btn primary', 'data-copy': true, onclick: async () => {
      const rows = expand(s);
      if (!rows.length) { toast('Add some items first.'); return; }
      const ok = await copyText(toTSV(rows, P.header));
      toast(ok ? `Copied ${rows.length} rows. Paste them into Whatnot's surprise set.` : 'Couldn\'t copy. Try again.');
    } }, 'Copy set for Whatnot');
    // Copy item names for show notes: chases, hits + chases, or every row (row order, with numbers and qty).
    const copyNamesBtn = h('button', { class: 'btn', title: 'Copy item names to paste into your show notes', onclick: e => {
      document.querySelectorAll('.swapmenu').forEach(m => m.remove());
      const nums = {};
      for (const x of expand(s)) { const m = /#\s*0*(\d+)|No\. (\d+)/.exec(x.name); if (!m || !/numbered/.test(x.src)) continue; (nums[x.row] = nums[x.row] || []).push(+(m[1] || m[2])); }
      const line = r => { const a = nums[r.id]; const q = Math.max(1, Math.round(num(r.qty)) || 1);
        return (a ? '#' + (a.length > 1 ? `${Math.min(...a)}–${Math.max(...a)}` : a[0]) + ' ' : '') + String(r.name || '').trim() + (q > 1 && !(a && a.length > 1) ? ` ×${q}` : ''); };
      const rows = s.rows.filter(r => String(r.name || '').trim());
      const of = t => rows.filter(r => r.type === t).map(line);
      const pick = async which => {
        let text;
        if (which === 'all') text = rows.map(line).join('\n');
        else { const c = of('Chase'), hs = of('Hit'); text = which === 'chase' ? c.join('\n') : [c.length ? 'CHASES\n' + c.join('\n') : '', hs.length ? 'HITS\n' + hs.join('\n') : ''].filter(Boolean).join('\n\n'); }
        if (!text) { toast(which === 'chase' ? 'No rows are tagged Chase.' : which === 'all' ? 'Add some items first.' : 'No rows are tagged Hit or Chase.'); return; }
        const n = text.split('\n').filter(l => l && !/^(CHASES|HITS)$/.test(l)).length;
        toast(await copyText(text) ? `Copied ${n} name${n > 1 ? 's' : ''}. Paste them into your show notes.` : 'Couldn\'t copy. Try again.');
      };
      const m = h('div', { class: 'swapmenu', role: 'menu', style: 'width:240px' },
        h('div', { class: 'note', style: 'padding:4px 8px' }, 'Copy names for show notes:'),
        ...[['chase', `Chases (${of('Chase').length})`], ['hitschases', `Hits and chases (${of('Hit').length + of('Chase').length})`], ['all', `Every item (${rows.length})`]]
          .map(([k, l]) => h('button', { class: 'swapopt', role: 'menuitem', onclick: () => { m.remove(); pick(k); } }, l)));
      const b = e.currentTarget.getBoundingClientRect();
      m.style.top = (window.scrollY + b.bottom + 4) + 'px';
      m.style.left = Math.max(8, Math.min(window.scrollX + b.left, window.innerWidth - 250)) + 'px';
      document.body.append(m);
      setTimeout(() => document.addEventListener('click', function off(ev) { if (!m.contains(ev.target)) { m.remove(); document.removeEventListener('click', off); } }), 0);
    } }, 'Copy names ▾');
    const inShow = db.shows.order.map(id => db.shows.items[id]).find(x => x.sets.includes(s.id));
    const showChip = inShow ? h('button', { class: 'btn small showchip', title: 'Go to this set\'s show', onclick: () => { showUI.sel = inShow.id; showUI.setSel = s.id; showUI.pane = 'set'; goPage('shows'); } }, '◂ Back to ' + (inShow.name || 'show')) : null;
    const tools = h('div', { class: 'row' }, showChip, nameIn,
      scanButton(),
      h('button', { class: 'btn' + (invPick ? ' primary' : ''), onclick: () => { invPick = !invPick; render(); } }, invPick ? 'Close inventory' : 'Add from inventory'),
      h('button', { class: 'btn', onclick: () => pickFile('.csv,.tsv,.txt', text => {
        const rows = rowsFromTable(parseTable(text));
        if (!rows.length) { toast('Nothing to import in that file.'); return; }
        if (s.rows.some(filled) && !confirm(`Replace the ${s.rows.filter(filled).length} rows in this set with ${rows.length} rows from the file?`)) return;
        s.rows = [...rows, blankRow()]; persist(); render(); toast(`Imported ${rows.length} rows.`);
      }) }, 'Import CSV'),
      h('button', { class: 'btn', onclick: () => download(safeName(s.name) + '.csv', toCSV(s), 'text/csv') }, 'Download CSV'),
      h('span', { style: 'flex:1' }),
      h('label', { class: 'lab', title: 'Add an Item / Description / Quantity header line to the copy' },
        h('input', { type: 'checkbox', checked: P.header ? true : null, onchange: e => { P.header = e.target.checked; savePrefs(P); } }), 'Header row'),
      copyNamesBtn, copyBtn);

    const fmtSel = h('select', { class: 'txt', 'aria-label': 'Numbering format', onchange: e => { s.numFmt = e.target.value; persist(); recalc(); } },
      Object.entries(NUM_FORMATS).map(([k, v]) => h('option', { value: k, selected: s.numFmt === k ? true : null, text: v.label })));
    const envDescSel = h('select', { class: 'txt', 'aria-label': 'Envelope description', onchange: e => { s.envDesc = e.target.value; persist(); recalc(); } },
      [['contains', 'Contains: real item'], ['same', 'Row description only'], ['blank', 'Leave blank']].map(([k, l]) => h('option', { value: k, selected: s.envDesc === k ? true : null, text: l })));
    const expSum = `${s.envName ? `Envelope "${s.envName}"` : 'No envelope'} · ${(NUM_FORMATS[s.numFmt] || {}).label || 'Numbering'} · ${s.hitMark ? 'Add ? to ' + s.hitMark.replace('+', ' and ') : 'No ? marks'} · ${s.numRestart ? 'restart each row' : 'count through the set'} from ${s.numStart || 1}`;
    const opts2 = h('div', { class: 'opts' },
      h('div', { class: 'seg' },
        h('button', { class: view === 'compact' ? 'on' : '', onclick: () => { view = 'compact'; render(); } }, 'Compact'),
        h('button', { class: view === 'export' ? 'on' : '', onclick: () => { view = 'export'; render(); } }, 'As Whatnot sees it')),
      h('details', { class: 'expdet', open: P.expOpen ? true : null, ontoggle: e => { P.expOpen = e.target.open; savePrefs(P); } },
        h('summary', {}, h('b', {}, 'Export settings'), h('span', { class: 'note' }, ' ' + expSum)),
        h('div', { class: 'opts2in' },
      h('label', { class: 'lab' }, 'Envelope name', h('input', { class: 'txt', style: 'width:150px', value: s.envName, oninput: e => { s.envName = e.target.value; persist(); recalc(); } })),
      h('label', { class: 'lab' }, 'Envelope description', envDescSel),
      h('label', { class: 'lab' }, 'Numbering', fmtSel),
      h('label', { class: 'lab', title: 'Adds " ?" to the end of these names in the copy for Whatnot. Your rows keep their names.' }, 'Add ? to',
        h('select', { class: 'txt', 'aria-label': 'Add a question mark to hit names', onchange: e => { s.hitMark = e.target.value; persist(); recalc(); render(); } },
          ...[['', 'No names'], ['hits', 'Hits'], ['hits+chases', 'Hits and chases']].map(([v, l]) => h('option', { value: v, selected: (s.hitMark || '') === v ? true : null }, l)))),
      h('label', { class: 'lab', title: 'Count through the whole set (1, 2, 3…), or start again at each numbered row' }, 'Count',
        h('select', { class: 'txt', 'aria-label': 'How numbers count', onchange: e => { s.numRestart = e.target.value === 'row'; persist(); recalc(); render(); } },
          h('option', { value: 'set', selected: s.numRestart ? null : true }, 'Through the set'), h('option', { value: 'row', selected: s.numRestart ? true : null }, 'Restart each row'))),
      h('label', { class: 'lab' }, 'Start at', h('input', { class: 'txt', style: 'width:56px', type: 'number', min: 0, value: s.numStart, oninput: e => { s.numStart = e.target.value; persist(); recalc(); } })))));

    opts2.append(layoutSeg());
    const body = view === 'compact' ? compactSheet(s) : exportSheet(s);
    return h('div', { class: 'main' }, tools, scanOpen ? scanHost : null, invPick ? invPicker(s) : null, opts2,
      wide ? h('div', { class: 'sbstrip' }, ...infoCards(s, true)) : null, body,
      h('details', { class: 'card rulesdet', open: P.rulesOpen ? true : null, ontoggle: e => { P.rulesOpen = e.target.open; savePrefs(P); } },
        h('summary', {}, h('b', {}, 'Rules check'), h('span', { 'data-chksum': true })),
        h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:4px' }, h('button', { class: 'btn small', title: 'Checks run as you type; this runs them again now', onclick: () => { recalc(); const n = root.querySelectorAll('[data-checks] .chk.warn, [data-checks] .chk.err').length; toast(n ? `${n} thing${n > 1 ? 's' : ''} still to look at.` : 'All clear.'); } }, '↻ Re-check')), h('div', { class: 'checks', 'data-checks': true }),
        h('label', { class: 'lab', style: 'margin-top:8px' }, h('input', { type: 'checkbox', checked: s.coinRules ? true : null, onchange: e => { s.coinRules = e.target.checked; persist(); recalc(); } }), 'Check against Whatnot\'s Coins & Money surprise-set rules')));
  }

  // Sorting reorders the set's rows for real (row order is the order on Whatnot). Click a heading again to reverse.
  // Empty rows stay at the bottom; Type sorts Chase, Hit, Floor.
  function sortRows(s, key) {
    const dir = s.sortBy === key && s.sortDir === 1 ? -1 : 1;
    s.sortBy = key; s.sortDir = dir;
    const full = s.rows.filter(filled), empty = s.rows.filter(r => !filled(r));
    const v = r => key === 'exp' ? (r.env ? 2 : r.num ? 1 : 0) : key === 'type' ? TYPES.indexOf(r.type) : (key === 'name' || key === 'desc') ? String(r[key] || '').toLowerCase() : num(r[key]);
    const tie = r => String(r.name || '').toLowerCase();
    full.sort((a, b) => { const x = v(a), y = v(b); return (x > y ? 1 : x < y ? -1 : (tie(a) > tie(b) ? 1 : tie(a) < tie(b) ? -1 : 0)) * dir; });
    s.rows = [...full, ...(empty.length ? empty : [blankRow()])];
    persist(); render(); toast(`Sorted by ${({ name: 'item', desc: 'description', qty: 'qty', cost: 'cost', val: 'value', type: 'type', sold: 'sold', exp: 'export' })[key]}${dir < 0 ? ' (reversed)' : ''}. This is the order on Whatnot.`);
  }
  const sortTh = (s, label, key, cls) => h('th', { class: [cls || '', 'sortable', s.sortBy === key ? 'on' : ''].join(' ').trim(), title: 'Sort the set by ' + label.toLowerCase(), onclick: () => sortRows(s, key) },
    label, s.sortBy === key ? (s.sortDir < 0 ? ' ▼' : ' ▲') : '');

  // Re-tag every row from its value (Value each, or Cost each when there's no value) against the spot price.
  // The spot price hits are measured against: yours if you typed one, else the price Studio suggests for your
  // profit target, rounded down to the dollar ($12.80 → $12), so a $12 item still counts as a hit.
  function hitPrice(s) {
    const own = num(s.spotPrice);
    const p = own || (pricing(s).ok ? pricing(s).target : 0);
    return p ? Math.max(1, Math.floor(p)) : 0;
  }
  // Re-tag every row from its value (Value each, or Cost each when there's no value).
  function retag(s) {
    const p = hitPrice(s);
    if (!p) { toast('Add values and quantities (or type your spot price), then re-tag.'); return; }
    const before = s.rows.map(r => r.type);
    const n = { Chase: 0, Hit: 0, Floor: 0 }; let changed = 0;
    s.rows.forEach(r => {
      if (!filled(r)) return;
      const v = num(r.val) || num(r.cost);
      const t = v >= p * CHASE_X ? 'Chase' : v >= p * HIT_X ? 'Hit' : 'Floor';
      if (r.type !== t) changed++;
      r.type = t; n[t]++;
    });
    persist(); render();
    toast(`Re-tagged: hits from $${p}, chases from $${p * CHASE_X}${num(s.spotPrice) ? '' : ' (your target price, rounded down)'}. ${n.Chase} chase${n.Chase === 1 ? '' : 's'}, ${n.Hit} hit${n.Hit === 1 ? '' : 's'}, ${n.Floor} floor${n.Floor === 1 ? '' : 's'} (${changed} changed).`, changed ? { label: 'Undo', run: () => { s.rows.forEach((r, i) => { r.type = before[i]; }); persist(); render(); } } : null);
  }

  /* ---- Rules check: click a row's warning to jump to it; quick fixes add the missing words to its description ---- */
  function goRow(s, rowId, col = 1) {
    const i = s.rows.findIndex(r => r.id === rowId); if (i < 0) return;
    const tr = root.querySelector(`tr[data-row="${rowId}"]`);
    if (tr) { tr.scrollIntoView({ block: 'center', behavior: 'smooth' }); tr.classList.remove('flash'); void tr.offsetWidth; tr.classList.add('flash'); }
    setTimeout(() => focusCell(i, col), 250);
  }
  function addToDesc(s, rowId, words) {
    const r = s.rows.find(x => x.id === rowId); if (!r) return;
    const d = (r.desc || '').trim();
    r.desc = d ? (d.endsWith(',') ? d + ' ' : d + ', ') + words : words;
    persist(); render(); toast(`Row updated: ${r.desc}`);
    setTimeout(() => goRow(s, rowId), 50);
  }
  function checkItem(s, x) {
    const fixes = [];
    const b = (label, fn, title) => h('button', { class: 'btn small', title: title || null, onclick: e => { e.stopPropagation(); fn(); } }, label);
    if (x.rowId) {
      if (x.fix === 'cond') fixes.push(...['Poor–Fair', 'Good–Extremely Fine', 'Uncirculated–Mint'].map(g => b('+ ' + g, () => addToDesc(s, x.rowId, g), 'Add this condition group to the description')));
      if (x.fix === 'bar') fixes.push(b('+ Limited mintage', () => addToDesc(s, x.rowId, 'Limited mintage')), b('+ Proof', () => addToDesc(s, x.rowId, 'Proof')));
      if (x.fix === 'grade') fixes.push(...['Genuine', 'Gem Uncirculated', 'Details'].map(g => b('+ ' + g, () => addToDesc(s, x.rowId, g))), h('span', { class: 'note' }, 'or type the number grade, e.g. MS65'));
      if (x.fix === 'ase') fixes.push(b('Delete this row', () => { s.rows = s.rows.filter(r => r.id !== x.rowId); if (!s.rows.length) s.rows.push(blankRow()); persist(); render(); }));
      fixes.push(b('Edit row', () => goRow(s, x.rowId)));
    }
    return h('div', { class: 'chk ' + x.level + (x.rowId ? ' clickable' : ''), title: x.rowId ? 'Click to go to this row' : null, onclick: x.rowId ? () => goRow(s, x.rowId) : null },
      h('div', {}, x.msg), fixes.length ? h('div', { class: 'row chkfix' }, ...fixes) : null);
  }

  function compactSheet(s) {
    const tbody = h('tbody');
    s.rows.forEach((r, i) => tbody.append(sheetRow(s, r, i)));
    const head = h('thead', {},
      h('tr', { class: 'letters' }, h('th', { style: 'width:34px' }), h('th', { class: 'wn' }, 'A'), h('th', { class: 'wn' }, 'B'), h('th', { class: 'wn', style: 'width:62px' }, 'C'),
        h('th', { class: 'div', style: 'width:78px' }, 'D'), h('th', { style: 'width:78px' }, 'E'), h('th', { style: 'width:88px' }, 'F'), h('th', { style: 'width:62px' }, 'G'), h('th', { style: 'width:92px' }, (() => {
          // Number every row at once (turns envelopes off on those rows, same as the per-row # button).
          const full = s.rows.filter(filled), all = full.length > 0 && full.every(r => r.num);
          return h('label', { class: 'numall', title: 'Number every row on export' }, h('input', { type: 'checkbox', checked: all ? true : null, 'aria-label': 'Number all rows', onchange: e => { full.forEach(r => { r.num = e.target.checked; if (r.num) r.env = false; }); persist(); render(); } }), '# all');
        })()), h('th', { style: 'width:34px' })),
      h('tr', { class: 'names' }, h('th'), sortTh(s, 'Item', 'name', 'wn'), sortTh(s, 'Description / condition', 'desc', 'wn'), sortTh(s, 'Qty', 'qty', 'wn'),
        sortTh(s, 'Cost each', 'cost', 'div'), sortTh(s, 'Value each', 'val'), sortTh(s, 'Type', 'type'), sortTh(s, 'Sold', 'sold'), sortTh(s, 'Export as', 'exp'), h('th')));
    const foot = h('tfoot', {}, h('tr', {},
      h('td'), h('td', {}, 'Totals'), h('td', { 'data-hitline': true, style: 'font-weight:400;color:#475569' }), h('td', { class: 'r', 'data-spots': true }),
      h('td', { class: 'r div', 'data-cost': true }), h('td', { class: 'r', 'data-val': true }), h('td'), h('td', { class: 'r', 'data-sold': true }), h('td'), h('td')));
    const table = h('table', { class: 'grid' }, head, tbody, foot);
    resizableColumns(table, 'sets');
    table.addEventListener('paste', e => onPaste(e, s));
    table.addEventListener('keydown', e => onKey(e, s));
    return h('div', {},
      h('div', { class: 'sheet' }, table),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => { s.rows.push(blankRow()); persist(); render(); focusCell(s.rows.length - 1, 0); } }, '+ Add row'),
        h('button', { class: 'btn small', title: `Sets each row's Type from its value: Hit at the spot price (rounded down to the dollar) or more, Chase at ${CHASE_X}× that, Floor below`, onclick: () => retag(s) }, '↻ Re-tag hits & chases'),
        h('span', { class: 'legend' },
          h('span', {}, h('span', { class: 'sw' }), 'A–C go to Whatnot'),
          h('span', {}, h('b', {}, '#'), ' numbers the row on export (one row of 10 → #1–#10)'),
          h('span', {}, h('b', {}, 'Env'), ' exports under your envelope name; the real item stays here'))));
  }

  function sheetRow(s, r, i) {
    const cell = (key, extra = {}) => h('input', {
      value: r[key], 'data-r': i, 'data-c': COLS.indexOf(key), 'aria-label': `Row ${i + 1} ${key}`,
      inputmode: ['qty', 'cost', 'val', 'sold'].includes(key) ? 'decimal' : null,
      class: ['qty', 'cost', 'val', 'sold'].includes(key) ? 'r' : null,
      oninput: e => { r[key] = e.target.value; if (i === s.rows.length - 1 && filled(r)) { s.rows.push(blankRow()); tbodyAppend(s); } persist(); recalc(); }, ...extra });
    const typeSel = h('select', { 'data-r': i, 'data-c': 5, 'aria-label': `Row ${i + 1} type`, class: 'type-' + r.type, onchange: e => { r.type = e.target.value; e.target.className = 'type-' + r.type; persist(); recalc(); } },
      TYPES.map(t => h('option', { value: t, selected: r.type === t ? true : null, text: t })));
    const tog = (key, label, title) => h('button', { class: r[key] ? 'on' : '', title, 'aria-pressed': r[key] ? 'true' : 'false', onclick: e => { r[key] = !r[key]; if (key === 'env' && r.env) r.num = false; if (key === 'num' && r.num) r.env = false; persist(); render(); } }, label);
    return h('tr', { 'data-row': r.id },
      h('td', { class: 'num' + (r.invId ? ' linked' : ''), title: r.invId ? 'Linked to inventory' : r.photo ? 'Scanned with the camera' : null }, r.photo || r.invId ? h('span', { style: 'color:#0E7C70;font-weight:700' }, String(i + 1)) : String(i + 1)),
      h('td', {}, cell('name', { placeholder: i === 0 && !filled(r) ? 'Type or paste rows from a sheet' : null })),
      h('td', {}, cell('desc')),
      h('td', {}, cell('qty')),
      h('td', { class: 'div' }, cell('cost')),
      h('td', { title: r.comp && r.comp.estimate !== undefined ? `Comp ${money(+r.comp.estimate || 0)} (${r.comp.basis || 'comps'}, ${r.comp.confidence || '?'} confidence)` : null }, cell('val')),
      h('td', {}, typeSel),
      h('td', {}, cell('sold')),
      h('td', {}, h('div', { class: 'tog' }, tog('num', '#', 'Number these on export'), tog('env', 'Env', 'Export under your envelope name'), h('span', { class: 'numlbl', 'data-numlbl': r.id }))),
      h('td', { style: 'white-space:nowrap' },
        r.invId && db.inv.items[r.invId] ? h('button', { class: 'del', title: 'Swap for another item from inventory', 'aria-label': `Swap row ${i + 1}`, onclick: e => {
          const others = { ...db.sets }; const used = new Set(s.rows.map(x => x.invId).filter(Boolean));
          swapMenu(h, e.currentTarget, swapOptions(db.inv, others, r, { price: num(s.spotPrice), exclude: used }), it => { const nr = swapRow(r, it); Object.assign(r, nr); persist(); render(); toast(`Swapped in ${nr.name}.`); },
            [{ label: `Keep ${r.name} out of sets`, run: () => { const it0 = db.inv.items[r.invId]; if (it0) { it0.noSets = true; persist(); toast(`${it0.name} won't be used in sets. Swap or delete this row.`); } } }]);
        } }, '⇄') : null,
        h('button', { class: 'del', title: 'Delete row', 'aria-label': `Delete row ${i + 1}`, onclick: () => { s.rows.splice(i, 1); if (!s.rows.length) s.rows.push(blankRow()); persist(); render(); } }, '×')));
  }
  function tbodyAppend(s) {
    const tb = root.querySelector('table.grid tbody');
    if (tb) tb.append(sheetRow(s, s.rows[s.rows.length - 1], s.rows.length - 1));
  }
  function focusCell(r, c) {
    const el = root.querySelector(`[data-r="${r}"][data-c="${c}"]`);
    if (el) { el.focus(); if (el.select && el.tagName === 'INPUT') el.select(); }   // highlighted, so typing replaces it
  }

  function onKey(e, s) {
    const t = e.target; if (!t.dataset || t.dataset.r === undefined) return;
    const r = +t.dataset.r, c = +t.dataset.c;
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && t.tagName === 'INPUT')) {
      e.preventDefault();
      if (r + 1 >= s.rows.length) { s.rows.push(blankRow()); tbodyAppend(s); }
      focusCell(r + 1, c);
    } else if (e.key === 'ArrowUp' && t.tagName === 'INPUT' && r > 0) { e.preventDefault(); focusCell(r - 1, c); }
  }

  function onPaste(e, s) {
    const t = e.target; if (!t.dataset || t.dataset.r === undefined) return;
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (!text || (!text.includes('\t') && !text.includes('\n'))) return;
    e.preventDefault();
    const table = parseTable(text, text.includes('\t') ? '\t' : ',');
    const startRow = +t.dataset.r, startCol = +t.dataset.c;
    let keys = null;
    if (table.length && headerKeys(table[0])) keys = headerKeys(table.shift());
    const data = table.filter(c => c.some(x => String(x).trim() !== ''));
    data.forEach((cells, k) => {
      const ri = startRow + k;
      while (s.rows.length <= ri) s.rows.push(blankRow());
      const r = s.rows[ri];
      cells.forEach((v, j) => {
        const key = keys ? keys[j] : COLS[startCol + j];
        if (!key) return;
        if (key === 'type') r.type = normType(v);
        else if (key === 'num' || key === 'env') r[key] = truthy(v);
        else if (key === 'name' || key === 'desc') r[key] = String(v).trim();
        else r[key] = String(v).trim() === '' ? '' : num(v);
      });
    });
    if (filled(s.rows[s.rows.length - 1])) s.rows.push(blankRow());
    persist(); render(); toast(`Pasted ${data.length} row${data.length === 1 ? '' : 's'}.`);
  }

  function exportSheet(s) {
    const rows = expand(s);
    const tbody = h('tbody', {}, rows.map((e, i) => h('tr', {},
      h('td', { class: 'num' }, String(i + 1)), h('td', { style: 'font-weight:600' }, e.name), h('td', {}, e.desc), h('td', { style: 'text-align:right' }, String(e.qty)), h('td', { class: 'src' }, e.src))));
    return h('div', { class: 'exp' },
      h('div', { class: 'sheet' }, h('table', { class: 'grid' },
        h('thead', {}, h('tr', { class: 'names' }, h('th', { style: 'width:34px' }), h('th', { class: 'wn' }, 'A · Item'), h('th', { class: 'wn' }, 'B · Description / condition'), h('th', { class: 'wn', style: 'width:70px' }, 'C · Qty'), h('th', { style: 'width:200px' }, 'From your row'))),
        tbody)),
      h('div', { class: 'note', style: 'margin-top:6px' }, rows.length
        ? `${s.rows.filter(filled).length} rows here become ${rows.length} rows in Whatnot (${rows.filter(r => /envelope/.test(r.src)).length} envelopes, ${rows.reduce((a, r) => a + r.qty, 0)} spots).`
        : 'Nothing to export yet.'));
  }

  // The pricing and set numbers: a column beside the table, or a strip of cards above it (Full width).
  function sideCol(s) { return h('div', { class: 'side' }, ...infoCards(s, false), backupLine()); }
  function backupLine() {
    return h('div', { class: 'note bkline' }, 'Backup: ',
      h('button', { class: 'lk', onclick: () => download('SetShark-Studio-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ app: 'SetShark Studio', v: 1, ...db }, null, 1), 'application/json') }, 'Download'), ' · ',
      h('button', { class: 'lk', onclick: () => pickFile('.json', text => {
        try {
          const d = JSON.parse(text);
          if (!d.sets || !d.order) throw new Error('bad');
          const n = d.order.filter(id => d.sets[id] && !db.sets[id]);
          n.forEach(id => { db.sets[id] = d.sets[id]; db.order.push(id); });
          persist(true); render(); toast(n.length ? `Restored ${n.length} sets.` : 'Those sets are already here.');
        } catch { toast('That isn\'t a SetShark Studio backup.'); }
      }) }, 'Restore'), ' · ',
      h('button', { class: 'lk', onclick: () => { const e = exampleSet(); db.sets[e.id] = e; db.order.unshift(e.id); db.current = e.id; persist(true); render(); } }, 'Example set'),
      sync ? [' · ', h('button', { class: 'lk', onclick: () => restorePoints() }, 'Restore points')] : null,
      h('span', {}, sync ? ' · saved to your account and this browser' : ' · saved in this browser only'));
  }
  function infoCards(s, wide) {
    const seg = (cur, opts, on) => h('div', { class: 'seg seg-sm' }, ...opts.map(([k, l, t]) => h('button', { class: cur === k ? 'on' : '', title: t || null, onclick: () => on(k) }, l)));
    const numIn = (key, attrs = {}) => h('input', { class: 'txt', value: s[key], inputmode: 'decimal', oninput: e => { s[key] = e.target.value; persist(); recalc(); }, ...attrs });
    const inShow = db.shows.order.map(id => db.shows.items[id]).find(x => x.sets.includes(s.id));
    const K = wnKit(h, live.wnLists);
    const W = K.wnOf(inShow, s);
    const pricingCard = h('div', { class: 'card ic pcard' },
      h('h3', {}, 'Pricing'), h('div', { class: 'pgrid' }, h('div', {},
      seg(s.fee, [['coin', 'Coins & Money 4%'], ['std', 'Standard 8%']], k => { s.fee = k; persist(); render(); }),
      seg(s.basis || 'value', [['value', 'Price from item value', 'What the items are worth (Value). Rows without a value use their cost.'], ['cost', 'What I paid']], k => { s.basis = k; persist(); render(); }),
      h('label', { class: 'stl', title: 'If hits are usually gone by this point and the rest doesn\'t sell, unsold floors go back to stock.' },
        h('div', { class: 'kv' }, h('span', {}, 'Sells through to'), h('b', { 'data-stv': true }, s.st + '%')),
        h('input', { type: 'range', min: 50, max: 100, step: 1, value: s.st, 'aria-label': 'Sell-through', oninput: e => { s.st = +e.target.value; root.querySelector('[data-stv]').textContent = s.st + '%'; persist(); recalc(); } })),
      h('div', { class: 'row', style: 'gap:8px;flex-wrap:nowrap' },
        h('label', { class: 'lab' }, 'Profit %', numIn('margin', { style: 'width:52px' })),
        h('label', { class: 'lab' }, 'Spot price $', numIn('spotPrice', { style: 'width:62px', placeholder: '25' })))),
      h('div', { class: 'big2' },
        h('div', {}, h('div', { class: 'l' }, 'Break-even'), h('div', { class: 'v', 'data-be': true }), h('div', { class: 'l', 'data-soldn': true })),
        h('div', { class: 'hl' }, h('div', { class: 'l', 'data-tlab': true }), h('div', { class: 'v', 'data-tp': true }), h('div', { class: 'l' }, 'after Whatnot fees')))),
      wide ? null : h('div', { 'data-at': true, style: 'margin-top:6px' }));
    const atCard = wide ? h('div', { class: 'card ic' }, h('div', { 'data-at': true })) : null;
    const glance = h('div', { class: 'card ic' },
      h('h3', {}, 'Set at a glance'),
      h('div', { 'data-glance': true, class: 'kvgrid' }),
      h('details', { class: 'metdet' },
        h('summary', {}, 'Metal on the board'),
        h('div', { 'data-metal': true, style: 'margin-top:4px' }),
        h('div', { class: 'row', style: 'margin-top:4px;gap:6px' },
          h('label', { class: 'lab' }, 'Silver $', h('input', { class: 'txt', style: 'width:60px', inputmode: 'decimal', value: P.spotAg || '', onchange: e => { P.spotAg = e.target.value.trim(); savePrefs(P); recalc(); } })),
          h('label', { class: 'lab' }, 'Gold $', h('input', { class: 'txt', style: 'width:68px', inputmode: 'decimal', value: P.spotAu || '', onchange: e => { P.spotAu = e.target.value.trim(); savePrefs(P); recalc(); } })),
          h('button', { class: 'btn small', title: 'Copy a line for your show notes or title', onclick: async () => {
            const M = setMetal(s.rows, r => r.invId ? db.inv.items[r.invId] : null);
            const parts = ['gold', 'silver', 'platinum', 'palladium'].filter(k => M.tot[k]).map(k => `${fmtOz(M.tot[k])} of ${k}`);
            if (!parts.length) { toast('No silver or gold found in this set\'s names.'); return; }
            toast(await copyText(parts.join(' + ') + ' on the board') ? 'Copied.' : 'Couldn\'t copy. Try again.');
          } }, 'Copy'))));
    const custom = !!s.wn && inShow;
    const wnCard = h('div', { class: 'card ic' },
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', { style: 'margin:0' }, 'On Whatnot'),
        custom ? h('button', { class: 'lk', title: 'Use the show\'s defaults again', onclick: () => { delete s.wn; persist(); render(); } }, 'Use show defaults') : h('span', { class: 'note' }, inShow ? 'show defaults' : '')),
      h('div', { class: 'wngrid wngrid-sb', title: 'Goes to the extension with the set. Start price is your spot price.' }, ...(([ty, rn, ca, sp, of]) => [ty, rn, of, ca, sp])(K.wnFields(W, patch => { s.wn = { ...(s.wn || {}), ...patch }; persist(); render(); }))));
    const showCard = h('div', { class: 'card ic', 'data-leftcard': true },
      h('h3', {}, 'Show'),
      liveBlock(s),
      h('div', { 'data-left': true, style: 'margin-top:4px' }),
      h('label', { class: 'lab', style: 'margin-top:4px', title: 'A finished set no longer holds its unsold items; they count as free stock again.' },
        h('input', { type: 'checkbox', checked: s.done ? true : null, onchange: e => { s.done = e.target.checked; persist(true); render(); } }), 'Set finished'),
      h('button', { class: 'btn primary small', style: 'width:100%;margin-top:6px', onclick: () => {
        const t = totals(s);
        if (!t.sold) { toast('Nothing marked sold yet.'); return; }
        if (!t.left) { toast('Everything sold. Nothing left to carry over.'); return; }
        s.done = true;
        const n = leftovers(s); n.done = false; db.sets[n.id] = n; db.order.unshift(n.id); db.current = n.id; view = 'compact'; persist(true); render();
        toast(`New set made from what's left: ${t.left} items.`);
      } }, 'Next show from what\'s left'));
    return [pricingCard, atCard, glance, wnCard, showCard].filter(Boolean);
  }

  /* ---- live numbers (no re-render, keeps focus) ---- */
  function recalc() {
    const s = cur();
    const q = sel => root.querySelector(sel);
    const set = (sel, txt) => { const el = q(sel); if (el) el.textContent = txt; };
    const pr = pricing(s), t = pr.t;
    set('[data-spots]', t.spots || '');
    set('[data-cost]', t.cost ? money0(t.cost) : '');
    set('[data-val]', t.val ? money0(t.val) : '');
    set('[data-sold]', t.sold || '');
    set('[data-hitline]', t.spots ? `${t.hits} hits${t.chases ? ` (${t.chases} chases)` : ''}${t.hits ? ' · 1 in ' + (t.spots / t.hits).toFixed(1).replace(/\.0$/, '') : ''}` : '');
    set('[data-be]', pr.ok ? money(pr.be) : '—');
    set('[data-tp]', pr.ok ? money(pr.target) : '—');
    set('[data-tlab]', `For ${num(s.margin) || 0}% profit`);
    set('[data-soldn]', pr.ok ? `${pr.sold} of ${t.spots} spots sell` : 'Add quantities and costs');
    const at = q('[data-at]');
    if (at) {
      at.replaceChildren();
      if (pr.at) {
        const a = pr.at;
        const kv = (k, v, cls) => h('div', { class: 'kv' }, h('span', {}, k), h('b', { class: cls || null }, v));
        at.append(h('div', { class: 'note', style: 'font-weight:600;color:#0F1B33;margin-bottom:2px' }, `At ${money(num(s.spotPrice))} a spot`),
          h('div', { class: 'kvgrid' },
            kv('Gross', money0(a.gross)), kv('Fees', money0(a.fees)), kv('Net', money0(a.net)),
            kv((s.basis || 'value') === 'value' ? 'Value out' : 'Cost out', money0(pr.recover)), kv('Profit', money0(a.profit) + (pr.recover ? ` (${Math.round(a.margin * 100)}%)` : ''), a.profit >= 0 ? 'pos' : 'neg'),
            a.unsold ? h('div', { class: 'kv', title: `${a.unsold} unsold floors go back to stock` }, h('span', {}, 'To stock'), h('b', {}, `${a.unsold} · ${money0(a.unsoldCost)}`)) : null));
      }
    }
    const g = q('[data-glance]');
    if (g) {
      const kv = (k, v) => h('div', { class: 'kv' }, h('span', {}, k), h('b', {}, v));
      const exp = expand(s);
      g.replaceChildren(...[
        kv('Spots', String(t.spots)), kv('Hits/chases', `${t.hits}/${t.chases}`), kv('Hit odds', t.hits ? '1 in ' + (t.spots / t.hits).toFixed(1).replace(/\.0$/, '') : '—'),
        kv('Rows', String(exp.length)),
        kv('Cost/spot', t.spots ? money(t.cost / t.spots) : '—'), kv('Value/spot', t.spots ? money(t.val / t.spots) : '—'),
        (() => { const M = setMetal(s.rows, r => r.invId ? db.inv.items[r.invId] : null); return M.tot.silver ? kv('Silver', fmtOz(M.tot.silver)) : M.tot.gold ? kv('Gold', fmtOz(M.tot.gold)) : null; })(),
        (() => { const sl = s.rows.filter(r => filled(r) && isSlab(r)); const n = sl.reduce((a, r) => a + int(r.qty), 0), left = sl.reduce((a, r) => a + Math.max(0, int(r.qty) - int(r.sold)), 0);
          return h('div', { class: 'kv', title: n ? 'Rows with a grader (PCGS, NGC, ICG, INB…), "Genuine", or a grade like MS65:\n' + sl.map(r => `${int(r.qty)} × ${r.name}`).join('\n') : 'Counts rows that name a grader (PCGS, NGC, ICG, INB…), say "Genuine", or have a grade like MS65.' },
            h('span', {}, 'Slabs'), h('b', {}, n ? `${n}${left !== n ? ` (${left} left)` : ''} · ${t.spots ? Math.round(n / t.spots * 100) : 0}%` : '0')); })()].filter(Boolean));
    }
    const mt = q('[data-metal]');
    if (mt) {
      const M = setMetal(s.rows, r => r.invId ? db.inv.items[r.invId] : null);
      const kv = (k, v) => h('div', { class: 'kv' }, h('span', {}, k), h('b', {}, v));
      const keys = ['gold', 'silver', 'platinum', 'palladium'].filter(k => M.tot[k]);
      const spot = { silver: num(P.spotAg), gold: num(P.spotAu) };
      const melt = keys.reduce((a, k) => a + (spot[k] || 0) * (M.left[k] || 0), 0);
      const anySold = keys.some(k => Math.abs((M.left[k] || 0) - M.tot[k]) > 1e-9);
      mt.replaceChildren(...[...(keys.length ? keys.map(k => kv(k[0].toUpperCase() + k.slice(1), fmtOz(M.tot[k]) + (anySold ? ` (${fmtOz(M.left[k] || 0)} left)` : ''))) : [h('div', { class: 'note' }, 'No silver or gold found in the item names yet.')]),
        melt ? kv('Melt' + (anySold ? ' left' : ''), money0(melt)) : null,
        M.missing.length ? h('div', { class: 'note', title: M.missing.join('\n') }, `${M.missing.length} row${M.missing.length > 1 ? 's' : ''} name a metal but no weight: ${M.missing.slice(0, 3).join(', ')}${M.missing.length > 3 ? '…' : ''}. Add the weight to the name (e.g. "1 oz") or set it in the inventory item.`) : null,
        h('div', { class: 'note' }, 'Troy oz of pure metal, read from item names (weights like "1 oz", "1/10 oz", "5 g", plus Morgans, Walkers, dimes and other 90% coins).')].filter(Boolean));
    }
    const l = q('[data-left]');
    if (l) {
      const kv = (k, v) => h('div', { class: 'kv' }, h('span', {}, k), h('b', {}, v));
      l.replaceChildren(t.sold
        ? h('div', { class: 'kvgrid' }, kv('Sold', `${t.sold}/${t.spots}`), kv('Left', `${t.left}`), kv('Cost left', money0(t.leftCost)), kv('Value left', money0(t.leftVal)))
        : '');
    }
    const c = q('[data-checks]');
    const ch = checks(s);
    if (!s.done && s.rows.some(r => r.invId)) {
      const S = stock(db.inv, db.sets);
      const shortRows = s.rows.filter(r => r.invId && S[r.invId] && S[r.invId].free < 0);
      if (shortRows.length) {
        ch.list = ch.list.filter(x => x.level !== 'ok');
        for (const r of shortRows) ch.list.push({ level: 'warn', msg: `Not enough ${r.name} in inventory: ${-S[r.invId].free} more promised to sets than you have on hand.` });
      }
    }
    if (c) c.replaceChildren(...ch.list.map(x => checkItem(s, x)));
    const cs = q('[data-chksum]');
    if (cs) {
      const ne = ch.list.filter(x => x.level === 'err').length, nw = ch.list.filter(x => x.level === 'warn').length;
      cs.className = 'chksum ' + (ne ? 'err' : nw ? 'warn' : 'ok');
      cs.textContent = ne || nw ? ` · ${ne ? `${ne} error${ne > 1 ? 's' : ''}` : ''}${ne && nw ? ', ' : ''}${nw ? `${nw} warning${nw > 1 ? 's' : ''}` : ''}` : ' · all clear';
    }
    // Show which numbers each numbered row gets (#4, or #5–6 for qty 2), to match labels on the items.
    const nums = {};
    for (const e of expand(s)) { const m = /#\s*0*(\d+)|No\. (\d+)/.exec(e.name); if (!m || !/numbered/.test(e.src)) continue; const k = +(m[1] || m[2]); (nums[e.row] = nums[e.row] || []).push(k); }
    root.querySelectorAll('[data-numlbl]').forEach(el => { const a = nums[el.dataset.numlbl]; el.textContent = a ? '#' + (a.length > 1 ? `${Math.min(...a)}–${Math.max(...a)}` : a[0]) : ''; });
    root.querySelectorAll('tr[data-row]').forEach(tr => {
      tr.classList.toggle('warnrow', ch.rowIssue[tr.dataset.row] === 'warn');
      tr.classList.toggle('errrow', ch.rowIssue[tr.dataset.row] === 'err');
    });
  }

  /* ---- live tool link (SetShark Studio extension) ---- */
  function liveBlock(s) {
    const res = live.results.find(r => r.setId === s.id);
    const out = [];
    if (s.live && s.live.at) {
      const n = Object.values(s.live.last || {}).reduce((a, b) => a + int(b), 0);
      out.push(h('div', { class: 'livebox' },
        h('b', {}, s.live.finished ? `Updated from your show: ${n} pulled` : `● Updating live from your show: ${n} pulled so far`),
        h('div', { class: 'note', title: 'Sold counts come straight from the extension. Undo a pull there and it comes off here too.' }, `Sold updates live · last ${new Date(s.live.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`)));
    }
    if (res) {
      const names = Object.entries(res.sold).map(([id, n]) => { const r = s.rows.find(x => x.id === id); return r ? `${r.name} ${n}` : null; }).filter(Boolean);
      out.push(h('div', { class: 'livebox' },
        h('b', {}, `Live results: ${res.pulls} spots sold`),
        h('div', { class: 'note' }, names.slice(0, 6).join(' · ') + (names.length > 6 ? ' …' : '') + (res.unmatched ? ` · ${res.unmatched} not matched to a row (fix in the live tool, then finish again)` : '')),
        h('div', { class: 'row', style: 'margin-top:6px' },
          h('button', { class: 'btn primary small', onclick: () => applyLive(s, res) }, 'Apply to Sold column'),
          h('button', { class: 'btn small', onclick: () => { live.results = live.results.filter(r => r !== res); say({ type: 'resultsApplied', setId: s.id }); render(); } }, 'Dismiss'))));
    }
    if (live.ext) {
      out.push(h('button', { class: 'btn small', style: 'width:100%', title: 'Sends this set to the SetShark Studio extension. It logs every sale and reveal from your show\'s own data, tracks profit, and updates Sold here live.', onclick: () => {
        const rows = expand(s);
        if (!rows.length) { toast('Add some items first.'); return; }
        const t = totals(s);
        say({ type: 'sendShow', set: livePayload(s) });
        if (t.sold) toast('Rows already marked sold were left out.');
      } }, 'Send to live tool'));
    } else {
      out.push(h('div', { class: 'note' }, 'Install the SetShark Studio extension and Sold fills in live during the show.'));
    }
    return h('div', { 'data-live': true }, ...out);
  }
  function applyLive(s, res) {
    const ids = Object.keys(res.sold);
    const hasTyped = s.rows.some(r => int(r.sold) > 0);
    if (hasTyped && !confirm('Add the live results to the Sold counts already in this set?')) return;
    let n = 0;
    s.rows.forEach(r => { const add = res.sold[r.id] || 0; if (add) { r.sold = Math.min(int(r.qty), int(r.sold) + add); n += add; } });
    live.results = live.results.filter(r => r !== res);
    say({ type: 'resultsApplied', setId: s.id });
    persist(true); render();
    toast(`Marked ${n} sold from the live tool${ids.length ? '' : ''}. "Next show from what's left" is ready.`);
  }
  // One set as the extension expects it (rows already sold are left out).
  function livePayload(s) {
    return {
      id: s.id, name: s.name || 'Untitled', fee: s.fee, spotPrice: num(s.spotPrice),
      rows: s.rows.filter(filled).map(r => ({ id: r.id, name: (r.name || '').trim(), desc: (r.desc || '').trim(), qty: Math.max(0, int(r.qty) - Math.min(int(r.sold), int(r.qty))), cost: num(r.cost), val: num(r.val), type: r.type })).filter(r => r.qty > 0),
      exportMap: expand(s).map(e => ({ name: e.name, rowId: e.row }))
    };
  }
  const say = m => window.postMessage({ __ssStudioApp: 1, ...m }, location.origin);
  // The overlay's look goes to the extension's Overlay tab whenever it changes (and when the extension says hello).
  function pushOverlay() {
    if (!live.ext || !db.overlay) return;
    const setTpl = Object.fromEntries(Object.values(db.sets).filter(s => s.overlayTpl).map(s => [s.id, s.overlayTpl]));
    const sig = JSON.stringify([db.overlay, setTpl]);
    if (sig === live.ovSent) return;
    live.ovSent = sig;
    say({ type: 'overlaySettings', overlay: db.overlay, setTpl });
  }
  window.addEventListener('message', ev => {
    if (ev.source !== window || !ev.data || ev.data.__ssLive !== 1) return;
    const m = ev.data;
    if (m.type === 'here') { if (!live.ext) { live.ext = true; render(); } live.ovSent = ''; pushOverlay(); }
    if (m.type === 'overlayEdits' && m.templates && db.overlay) {
      // Overlay templates edited in the extension's Overlay tab: the newer copy of each wins.
      const ids = [];
      for (const [id, t] of Object.entries(m.templates)) {
        if (!t || typeof t !== 'object') continue;
        const mine = db.overlay.templates[id];
        if (!mine || (t.updated || 0) >= (mine.updated || 0)) { db.overlay.templates[id] = t; if (!db.overlay.tOrder.includes(id)) db.overlay.tOrder.push(id); }
        ids.push(id);
      }
      if (ids.length) { persist(true); say({ type: 'overlayApplied', ids }); if (page === 'ovl') render(); }
    }
    if (m.type === 'setsQueued') {
      if (m.ok) { const t = Date.now(); for (const id of live.pendingSent || []) if (db.sets[id]) db.sets[id].sentAt = t + 1500; persist(true); render(); }
      toast(m.ok ? `Sent ${m.count} set${m.count === 1 ? '' : 's'} to the extension. Open its Controls tab on your Whatnot show to load them.` : 'The extension didn\'t answer. Reload it and try again.');
    }
    if (m.type === 'whatnotLists' && m.lists) { live.wnLists = m.lists; try { localStorage.setItem('ssStudio.wnLists', JSON.stringify(m.lists)); } catch { /* ignore */ } if (page === 'shows') render(); }
    if (m.type === 'showReceived') toast(m.ok ? 'Sent. Open the SetShark Studio side panel on your Whatnot show.' : 'The live tool didn\'t answer. Reload the extension and try again.');
    if (m.type === 'wins' && Array.isArray(m.wins)) {
      const added = importWins(db.buys, m.wins);
      say({ type: 'winsImported', ids: m.wins.map(w => w.id) });
      if (added) { persist(true); render(); toast(`${added} new purchase${added > 1 ? 's' : ''} from your shows added to Orders.`); }
    }
    if (m.type === 'liveCounts' && Array.isArray(m.counts)) {
      // Pulls from the show, as they happen: each set's Sold column follows the extension's running count.
      // Absolute counts, so undos and re-matches come through too, and a count seen twice changes nothing.
      // A Sold number you typed during the show is kept: only the change since the last count is applied.
      let changed = 0, firstName = null;
      for (const c of m.counts) {
        const s = db.sets[c.setId];
        if (!s || !c.sold || !c.run) continue;
        const lv = s.live && s.live.run === c.run ? s.live : { run: c.run, last: {} };
        if (lv.at && c.at <= lv.at) continue;
        let d = 0;
        const added = { ...(lv.added || {}) };
        for (const r of s.rows) {
          const was = int(lv.last[r.id] || 0), now = int(c.sold[r.id] || 0);
          if (was === now) continue;
          const base = int(r.sold) - int(added[r.id] || 0);      // what the row had without tonight's pulls
          r.sold = Math.max(0, Math.min(int(r.qty), base + now));
          added[r.id] = int(r.sold) - base;
          d += Math.abs(now - was);
        }
        if (!s.live || s.live.run !== c.run) firstName = firstName || s.name;
        s.live = { run: c.run, last: { ...c.sold }, added, at: c.at, finished: c.finished || null };
        changed += d || 1;
      }
      if (changed) {
        // Results from Finish for a set that already synced live are already in the Sold column.
        const before = live.results.length;
        live.results = live.results.filter(r => { const s = db.sets[r.setId]; const done = s && s.live && r.run && s.live.run === r.run; if (done) say({ type: 'resultsApplied', setId: r.setId }); return !done; });
        persist(true); render();
        if (firstName) toast(`"${firstName}" is updating live from your show.`);
        else if (before !== live.results.length) render();
      }
    }
    if (m.type === 'results') {
      const fresh = (m.results || []).filter(r => db.sets[r.setId] && !live.results.some(x => x.setId === r.setId && x.finishedAt === r.finishedAt));
      for (const r of fresh) { const s = db.sets[r.setId]; if (s && s.live && r.run && s.live.run === r.run) say({ type: 'resultsApplied', setId: r.setId }); }
      const fresh2 = fresh.filter(r => { const s = db.sets[r.setId]; return !(s && s.live && r.run && s.live.run === r.run); });
      fresh.length = 0; fresh.push(...fresh2);
      if (!fresh.length) return;
      live.results = [...live.results.filter(x => !fresh.some(f => f.setId === x.setId)), ...fresh];
      const other = fresh.find(r => r.setId !== db.current);
      if (other) toast(`Live results ready for "${db.sets[other.setId].name}". Open that set to apply them.`);
      render();
    }
  });
  say({ type: 'hello' });

  window.addEventListener('beforeunload', () => { if (saveTimer) { clearTimeout(saveTimer); try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch { /* ignore */ } } });
  // Cloud sync (signed-in accounts with Studio cloud): the browser copy stays the working copy.
  if (opts.cloud) {
    sync = makeSync(opts.cloud, {
      getDb: () => db,
      setDb: d => {
        const keep = db.current;
        for (const k of Object.keys(db)) delete db[k];
        Object.assign(db, d);
        if (db.sets[keep]) db.current = keep;
        if (!db.inv) db.inv = emptyInv(); if (!db.buys) db.buys = emptyBuys(); if (!db.shows) db.shows = emptyShows();
        if (!db.order.length) { const n = newSet('New set'); db.sets[n.id] = n; db.order = [n.id]; db.current = n.id; }
        try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch { /* ignore */ }
        render();
      },
      localPhoto: id => idbPhoto(id),
      savePhoto: (id, url) => idbSave(id, url),
      status: (m, bad) => status(m, bad),
      busy: () => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) || !!document.querySelector('.ssmodal'); }
    });
    status('Connecting to your account…');
    sync.start();
  }
  render();
  return { db: () => db, render, sync: () => sync };
}
