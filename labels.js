// Inventory labels: 2 × 1 in, style E, layout Y (approved Dec 16, 2026). Pure logic + label HTML; no page UI here.
//
// Every inventory item gets a short SetShark code (SS-K7Q2P9). Its barcode (Code 128) finds the item when scanned.
// No dollar amounts ever print (surprise-set prices can't be public): value prints as a price code, letters from the
// seller's secret word (BLACKHORSE: B=1 … E=0, so $240 → LCE). Missing information never prints as a blank.
import { code128Svg, code128Widths } from './code128.js?v=202701011853';
import { qrSvg } from './qr.js?v=202701011853';

const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';              // no 0/O or 1/I, so codes read and type cleanly
export const newCode = () => 'SS-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => ALPHA[b % 32]).join('');
export const isCode = t => /^SS-[2-9A-HJ-NP-Z]{6}$/.test(String(t || '').trim().toUpperCase());
// Give every item a code (existing items too). Returns how many were added.
export function ensureCodes(inv) {
  const used = new Set(Object.values(inv.items).map(i => i.code).filter(Boolean));
  let n = 0;
  for (const it of Object.values(inv.items)) {
    if (it.code) continue;
    let c; do c = newCode(); while (used.has(c));
    used.add(c); it.code = c; n++;
  }
  return n;
}
export const findByCode = (inv, t) => { const c = String(t || '').trim().toUpperCase(); return Object.values(inv.items).find(i => i.code === c) || null; };

// ---------- price code ----------
export function wordOk(w) { const t = String(w || '').toUpperCase().replace(/[^A-Z]/g, ''); return t.length === 10 && new Set(t).size === 10 ? t : ''; }
// Whole dollars, digit by digit: 1 → letter 1 … 9 → letter 9, 0 → letter 10.
export function priceCode(value, word) {
  const W = wordOk(word); const v = Math.round(Number(value) || 0);
  if (!W || !(v > 0)) return '';
  return String(v).split('').map(d => W[(+d + 9) % 10]).join('');
}
export function readCode(code, word) {
  const W = wordOk(word); if (!W) return null;
  let out = '';
  for (const ch of String(code || '').toUpperCase()) { const i = W.indexOf(ch); if (i < 0) return null; out += String((i + 1) % 10); }
  return out ? +out : null;
}

// ---------- the boxed "check" line ----------
// What proves it's the right item. Per item type the seller can pick one; 'auto' takes the first that exists.
export const BOX_KINDS = { auto: 'Best available', cert: 'Cert', upc: 'UPC', serial: 'Serial', size: 'Size', year: 'Year', set: 'Set / number', code: 'SetShark code', added: 'Date added' };
const yearOf = it => { const m = String(it.name || '').match(/\b(1[6-9]\d\d|20\d\d)(?:\s*-\s*|\s+)?(CC|[DSPWO])?\b/i); return m ? (m[1] + (m[2] ? '-' + m[2].toUpperCase() : '')) : ''; };
const fmtDate = t => { const d = new Date(t || Date.now()); return `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`; };
const graderOf = it => { const m = String((it.desc || '') + ' ' + (it.name || '')).match(/\b(PCGS|NGC|ANACS|ICG|CACG|PSA|BGS|CGC|SGC)\b/i); return m ? m[1].toUpperCase() : ''; };
function boxValue(it, kind, cert) {
  switch (kind) {
    case 'cert': return cert ? { l: 'CERT', v: cert, mono: true, extra: graderOf(it) } : null;
    case 'upc': return it.upc ? { l: 'UPC', v: String(it.upc), mono: true } : null;
    case 'serial': return it.serial ? { l: 'SERIAL', v: String(it.serial), mono: true } : null;
    case 'size': return it.size ? { l: 'SIZE', v: String(it.size) } : null;
    case 'year': { const y = yearOf(it); return y ? { l: 'YEAR', v: y, mono: true } : null; }
    case 'set': return it.setNo ? { l: 'SET', v: String(it.setNo) } : null;
    case 'added': return { l: 'ADDED', v: new Date(it.added || Date.now()).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) };
    case 'code': return it.code ? { l: 'CODE', v: it.code, mono: true, isCode: true } : null;
    default: return null;
  }
}
const AUTO_ORDER = { Coins: ['cert', 'year'], Bullion: ['cert', 'year'], Currency: ['cert', 'serial', 'year'], Cards: ['cert', 'set'], Collectibles: ['upc', 'serial', 'size'], Other: ['cert', 'upc', 'serial', 'size'] };
export function boxFor(it, design, cert) {
  const pick = (design.boxBy || {})[it.cat] || 'auto';
  const order = pick === 'auto' ? [...(AUTO_ORDER[it.cat] || AUTO_ORDER.Other), 'cert', 'upc', 'serial', 'size'] : [pick];
  for (const k of order) { const b = boxValue(it, k, cert); if (b) return b; }
  return boxValue(it, 'code', cert);                                    // fallback 2 (approved): the item's own code
}

// ---------- labels to print ----------
// One label per piece: a slab item prints one per cert; others one per unit on hand (the seller can change the count).
export function labelJobs(it, onHandUnits) {
  const certs = (it.certs || []).filter(Boolean);
  if (certs.length) return certs.map(c => ({ it, cert: c }));
  return Array.from({ length: Math.max(0, Math.round(onHandUnits || 0)) }, () => ({ it, cert: '' }));
}

export const DEFAULT_DESIGN = {
  word: '', showCost: false,
  show: { cond: true, price: true, loc: true, date: true },
  boxBy: {},
  brand: 'setshark',          // setshark | logo | name
  brandName: '', logo: null, // logo: 1-bit PNG data URL made in the settings window
  font: 'Inter'
};
export const FONTS = ['Inter', 'Roboto Condensed', 'DM Sans', 'Source Sans 3'];
export const designOf = db => ({ ...DEFAULT_DESIGN, ...(db.labels && db.labels.design || {}), show: { ...DEFAULT_DESIGN.show, ...(db.labels && db.labels.design && db.labels.design.show || {}) } });

// Text width in px, measured with the real font when running in a browser (estimated elsewhere).
let _cv;
function textW(t, fs, family, weight = 800) {
  if (typeof document === 'undefined') return 0.56 * fs * String(t).length;
  _cv = _cv || document.createElement('canvas').getContext('2d');
  _cv.font = `${weight} ${fs}px ${family}`; return _cv.measureText(String(t)).width;
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// One label as HTML on the 420 × 210 design canvas (2 × 1 in). `assets.wordmark` = URL of the SetShark wordmark.
export function labelHtml(job, design, assets = {}) {
  const { it, cert } = job;
  const D = { ...DEFAULT_DESIGN, ...design, show: { ...DEFAULT_DESIGN.show, ...(design.show || {}) } };
  const mono = '"JetBrains Mono",ui-monospace,Menlo,monospace';
  const pc = D.show.price ? priceCode(it.val, D.word) : '';
  const cc = D.showCost ? priceCode(it.cost, D.word) : '';
  const bx = boxFor(it, D, cert);
  const right = [bx && bx.extra, D.show.loc && it.loc].filter(Boolean).join(' · ');
  const code = it.code || '';
  // Layout B1 (Jan 1, 2027): barcode at its true size (2 dots a bar, scans most reliably) from the left text edge; the cert box
  // and logo end on the same line (COL). A QR code of the same code fills the bottom-right for the stream camera.
  const barW = code ? code128Widths(code).reduce((a, b) => a + b, 0) * 2 : 0;
  const COL = code ? 14 + barW : 406, R = 420 - COL;
  const bars = code ? code128Svg(code, { module: 2, height: 38, quiet: 0 }).replace('<svg ', '<svg style="display:block" ') : '';
  const qr = code ? `<div style="position:absolute;right:12px;bottom:10px">${qrSvg(code, { module: 5, quiet: 0 }).replace('<svg ', '<svg style="display:block" ')}</div>` : '';
  // The box's number is never cut off: it shrinks to fit first (21 px down to 15 px), the grader/location text shrinks
  // (14 → 11 px) and, only if it still doesn't fit, that side text ends in "…". Widths estimated at ~0.62 em a character.
  const fitBox = () => {
    if (!bx) return {};
    const inner = COL - 14 - 21 - 16, lw = 14 * 0.66 * String(bx.l).length + 8, n = Math.max(1, String(bx.v).length);
    const sideAt = fs => right ? fs * 0.6 * right.length + 8 : 0;
    for (const rs of [14, 13, 12, 11]) { const vs = (inner - lw - sideAt(rs)) / (0.64 * n); if (vs >= 17 || rs === 11) return { vs: Math.max(15, Math.min(21, Math.floor(vs))), rs }; }
  };
  const fb = fitBox();
  // The whole title always prints, never "…". 'wrap' (default): one line at 20 px if it fits, else two lines, shrinking
  // to fit (then three lines at 10–11 px for extreme titles). 'fit': always one line, shrinking as far as needed.
  const title = String(it.name || 'Untitled item'), tAvail = 392 - (pc || cc ? 20 + textW(pc || cc, 28, mono, 800) : 0);
  const tw = fs => textW(title, fs, `'${D.font}',Inter,sans-serif`, 800);
  const linesAt = fs => { let n = 1, cur = ''; for (const w of title.split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (tw(fs) && textW(t, fs, `'${D.font}',Inter,sans-serif`, 800) > tAvail && cur) { n++; cur = w; } else cur = t; } return n; };
  const tf = (() => {
    if (D.titleFit === 'fit') { for (let fs = 20; fs > 7; fs -= 0.5) if (tw(fs) <= tAvail) return { fs, lines: 1 }; return { fs: 7, lines: 1 }; }
    if (tw(20) <= tAvail) return { fs: 20, lines: 1 };
    for (let fs = 20; fs >= 12; fs--) if (linesAt(fs) <= 2) return { fs, lines: 2 };
    for (let fs = 11.5; fs >= 9; fs -= 0.5) if (linesAt(fs) <= 3) return { fs, lines: 3 };
    return { fs: 9, lines: 4 };
  })();
  const showCodeUnder = code && !(bx && bx.isCode);
  // Brand sits in the band from the top of the SS code to the bottom of the "Added" date (ink 169.5–197.5 px), centered,
  // its right edge on COL. The SetShark wordmark keeps its 22 px size.
  const BAND = `position:absolute;right:${R}px;top:169.5px;height:28px;display:flex;align-items:center;justify-content:flex-end`;
  const bh = 22;                                        // option 1 (Jan 1, 2027): current size, centered in the band
  const brand = D.brand === 'logo' && D.logo ? `<div style="${BAND}"><img src="${D.logo}" style="display:block;max-height:28px;max-width:${COL - 150}px"></div>`
    : D.brand === 'name' && D.brandName ? (() => {
      // Shop name: as big as fits beside the code and date, on one or two lines within the band, never cut off.
      const t = String(D.brandName), two = t.includes(' ') && textW(t, 15, `'${D.font}',Inter,sans-serif`, 900) > COL - 14 - 130;
      const lines = two ? (() => { const w = t.split(' '); let a = '', b = ''; for (const x of w) { if ((a + ' ' + x).trim().length <= t.length / 2 + 2 || !a) a = (a + ' ' + x).trim(); else b = (b + ' ' + x).trim(); } return [a, b]; })() : [t];
      // room: from just right of the "Added" date to COL
      const room = COL - 14 - textW(D.show.date ? 'Added ' + fmtDate(it.added) : (showCodeUnder ? code : ''), 13, `'${D.font}',Inter,sans-serif`, 700) - 12;
      const wAt = fs => Math.max(...lines.map(l => textW(l, fs, `'${D.font}',Inter,sans-serif`, 900)));
      let fs = two ? 13 : 22; while (fs > 9 && wAt(fs) > room) fs -= 0.5;
      return `<div style="${BAND}"><div style="font-weight:900;font-size:${fs}px;letter-spacing:-.2px;text-align:right;line-height:1.02;white-space:nowrap">${lines.map(esc).join('<br>')}</div></div>`;
    })()
    : `<div style="${BAND}"><img src="${assets.wordmark || 'label-wordmark.png'}" style="display:block;height:${bh}px"></div>`;
  return `<div class="sslbl" style="width:420px;height:210px;position:relative;overflow:hidden;background:#fff;color:#000;font-family:'${D.font}',Inter,sans-serif">
 <div style="position:absolute;left:14px;top:12px;right:14px;display:flex;align-items:flex-start;gap:8px">
  <div style="flex:1;min-width:0"><div style="font-weight:800;font-size:${tf.fs}px;line-height:1.1;${tf.lines === 1 ? 'white-space:nowrap' : 'overflow-wrap:anywhere'}">${esc(title)}</div>${D.show.cond && it.desc ? `<div style="font-weight:700;font-size:${tf.lines > 1 ? 15 : 17}px;margin-top:${tf.lines > 1 ? 2 : 3}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it.desc)}</div>` : ''}</div>
  ${pc || cc ? `<div style="text-align:right;font-family:${mono};font-weight:900;line-height:1">${pc ? `<div style="font-size:28px;letter-spacing:2px;font-weight:800">${pc}</div>` : ''}${cc ? `<div style="font-size:14px;letter-spacing:1px;margin-top:3px">${cc}</div>` : ''}</div>` : ''}
 </div>
 <div style="position:absolute;left:14px;right:${R}px;top:${code ? 95 : 78}px;bottom:48px;display:flex;flex-direction:column;gap:5px">
 ${bx ? `<div style="flex:none;border:2.5px solid #000;border-radius:6px;padding:2px 8px;display:flex;align-items:center;gap:8px;white-space:nowrap;overflow:hidden"><span style="font-weight:900;font-size:14px;letter-spacing:.5px">${bx.l}</span><span style="font-size:${fb.vs}px;font-weight:800;flex-shrink:0;${bx.mono ? `font-family:${mono}` : ''}">${esc(bx.v)}</span><div style="flex:1"></div>${right ? `<span style="font-weight:800;font-size:${fb.rs}px;min-width:0;overflow:hidden;text-overflow:ellipsis">${esc(right)}</span>` : ''}</div>` : ''}
 ${bars ? `<div style="flex:1;min-height:0">${bars.replace('height="38"', 'height="100%"').replace('style="display:block"', 'style="display:block;height:100%"')}</div>` : ''}
 </div>${qr}
 <div style="position:absolute;left:14px;bottom:9px;font-weight:700;font-size:13px;line-height:1.3">${showCodeUnder ? `<span style="font-family:${mono}">${esc(code)}</span><br>` : ''}${D.show.date ? `Added ${fmtDate(it.added)}` : ''}</div>
 ${brand}
</div>`;
}

// A printable page: one label per 2 × 1 in page. Chrome's print dialog sends it to the label printer.
export function printDoc(jobs, design, assets = {}) {
  const fontLink = 'https://fonts.googleapis.com/css2?family=Inter:wght@600;700;800;900&family=Roboto+Condensed:wght@600;700;800;900&family=DM+Sans:wght@600;700;800;900&family=Source+Sans+3:wght@600;700;800;900&family=JetBrains+Mono:wght@700;800&display=block';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>SetShark labels</title><link rel="stylesheet" href="${fontLink}">
<style>@page{size:2in 1in;margin:0}html,body{margin:0;padding:0;background:#fff}
.pg{width:2in;height:1in;overflow:hidden;page-break-after:always;break-after:page}.pg:last-child{page-break-after:auto;break-after:auto}
.pg .sslbl{zoom:${(192 / 420).toFixed(4)}}
@media screen{body{background:#E2E8F0;padding:16px}.pg{background:#fff;margin:0 auto 10px;box-shadow:0 1px 3px rgba(0,0,0,.3)}}
img{image-rendering:pixelated}</style></head><body>
${jobs.map(j => `<div class="pg">${labelHtml(j, design, assets)}</div>`).join('\n')}
<script>document.fonts.ready.then(()=>setTimeout(()=>{window.focus();window.print();},300));<\/script></body></html>`;
}

// A seller logo turned into pure black and white for a thermal printer (no grey, which dithers into mush).
export async function logoToMono(file, { threshold = 140, invert = false, maxW = 600 } = {}) {
  const url = typeof file === 'string' ? file : await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const s = Math.min(1, maxW / img.width), w = Math.max(1, Math.round(img.width * s)), hh = Math.max(1, Math.round(img.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = hh;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, hh); x.drawImage(img, 0, 0, w, hh);
  const d = x.getImageData(0, 0, w, hh), p = d.data;
  let minX = w, minY = hh, maxX = -1, maxY = -1;
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3] / 255, lum = (0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]) * a + 255 * (1 - a);
    let black = lum < threshold; if (invert) black = !black;
    const v = black ? 0 : 255; p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
    if (black) { const k = i / 4, px = k % w, py = (k / w) | 0; if (px < minX) minX = px; if (px > maxX) maxX = px; if (py < minY) minY = py; if (py > maxY) maxY = py; }
  }
  x.putImageData(d, 0, 0);
  if (maxX < 0) return null;                                            // nothing printable left
  const o = document.createElement('canvas'); o.width = maxX - minX + 1; o.height = maxY - minY + 1;
  o.getContext('2d').drawImage(c, minX, minY, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL('image/png');
}
