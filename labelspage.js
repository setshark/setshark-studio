// Labels page: inventory barcode labels (style E, layout Y). Preview, what to print, and a small Label settings
// window (price code word, what shows, the box per item type, and the seller's own branding).
import { stock } from './inventory.js?v=202612312202';
import { ensureCodes, labelHtml, labelJobs, printDoc, designOf, DEFAULT_DESIGN, BOX_KINDS, FONTS, wordOk, priceCode, logoToMono } from './labels.js?v=202612312202';

export function labelsPage(ctx) {
  const { db, h, persist, toast } = ctx;
  const U = ctx.ui;
  U.which = U.which || 'new';               // new | sel | all
  U.sel = U.sel || {};
  U.counts = U.counts || {};
  if (!db.labels) db.labels = { design: { ...DEFAULT_DESIGN }, printed: {} };
  if (!db.labels.printed) db.labels.printed = {};
  if (ensureCodes(db.inv)) persist(true);
  const D = designOf(db);
  const inv = db.inv, S = stock(inv, db.sets);
  const items = inv.order.map(id => inv.items[id]).filter(Boolean);
  const html = (el, s) => { el.innerHTML = s; return el; };
  const bw = el => { el.style.filter = 'contrast(10) grayscale(1)'; return el; };

  // ---------- preview ----------
  const pick = items.find(i => i.id === U.preview) || items.find(i => (i.certs || []).length) || items[0];
  const pv = h('div', { class: 'lblpv' });
  if (pick) {
    const card = html(h('div', { class: 'lblcard' }), labelHtml({ it: pick, cert: (pick.certs || [])[0] || '' }, D));
    pv.append(U.colour ? card : bw(card));
  } else pv.append(h('div', { class: 'note' }, 'Add items to your inventory to see a label.'));
  const warn = [];
  if (!wordOk(D.word) && D.show.price) warn.push(h('div', { class: 'lblwarn' }, 'No price code word yet, so no price code prints. ', h('button', { class: 'lk', onclick: () => settings() }, 'Set one')));

  // ---------- what to print ----------
  const jobsFor = it => { const n = U.counts[it.id]; const base = labelJobs(it, Math.max(0, S[it.id] ? S[it.id].onHandU : it.qty)); return n === undefined ? base : (base.length ? Array.from({ length: n }, (_, k) => base[k % base.length]) : Array.from({ length: n }, () => ({ it, cert: '' }))); };
  const unlabeled = it => !db.labels.printed[it.id];
  const listed = items.filter(it => U.which === 'all' ? true : U.which === 'sel' ? U.sel[it.id] : unlabeled(it));
  const jobs = listed.flatMap(jobsFor);
  const noValue = listed.filter(it => D.show.price && wordOk(D.word) && !(+it.val > 0)).length;
  const seg = (k, t) => h('button', { class: U.which === k ? 'on' : '', onclick: () => { U.which = k; ctx.render(); } }, t);
  const nSel = items.filter(i => U.sel[i.id]).length;
  const rows = listed.slice(0, 300).map(it => {
    const n = jobsFor(it).length;
    return h('div', { class: 'lblrow' },
      h('input', { type: 'checkbox', checked: U.sel[it.id] ? true : null, title: 'Select', onchange: e => { U.sel[it.id] = e.target.checked; if (U.which === 'sel') ctx.render(); } }),
      h('button', { class: 'lk lblname', title: 'Preview this label', onclick: () => { U.preview = it.id; ctx.render(); } }, it.name || 'Untitled item'),
      h('span', { class: 'note' }, [it.desc, it.loc].filter(Boolean).join(' · ')),
      h('span', { class: 'note code' }, it.code || ''),
      h('span', { class: 'note' }, db.labels.printed[it.id] ? 'printed ' + new Date(db.labels.printed[it.id]).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''),
      h('label', { class: 'note', title: (it.certs || []).length ? 'One per slab cert' : 'One per piece on hand' }, h('input', { type: 'number', min: 0, class: 'txt', style: 'width:52px', value: n, onchange: e => { U.counts[it.id] = Math.max(0, +e.target.value || 0); ctx.render(); } }), ' labels'));
  });
  const doPrint = () => {
    if (!jobs.length) { toast('Nothing to print.'); return; }
    const w = window.open('', '_blank');
    if (!w) { toast('Your browser blocked the print window. Allow pop-ups for this site and try again.'); return; }
    w.document.open(); w.document.write(printDoc(jobs, D, { wordmark: new URL('label-wordmark.png', location.href).href })); w.document.close();
    const t = Date.now(); for (const it of listed) if (jobsFor(it).length) db.labels.printed[it.id] = t;
    persist(true); setTimeout(() => ctx.render(), 500);
  };

  const left = h('div', { class: 'card lblside' },
    h('div', { class: 'lab', style: 'margin-top:0' }, 'Label'),
    h('div', { class: 'lbldes on' }, h('b', {}, 'Inventory tag'), h('div', { class: 'note' }, '2 × 1 in · barcode')),
    h('div', { class: 'lbldes', style: 'opacity:.55' }, h('b', {}, 'Show label'), h('div', { class: 'note' }, 'Printed when it sells · in SetShark Print')),
    h('button', { class: 'btn', style: 'width:100%;margin-top:8px', onclick: () => settings() }, '⚙ Label settings'),
    h('div', { class: 'lab' }, 'Printing'),
    h('div', { class: 'note' }, 'Print opens your browser\'s print dialog. Pick your label printer (RP425) and paper 2 × 1 in. Labels go straight through SetShark Print in a later update.'));

  const mid = h('div', { class: 'card lblmid' },
    h('div', { class: 'row' }, h('b', { style: 'font-size:15px' }, 'Inventory tag'), h('span', { class: 'note' }, ' 2 × 1 in'), h('span', { style: 'flex:1' }),
      h('div', { class: 'seg' }, h('button', { class: U.colour ? '' : 'on', onclick: () => { U.colour = false; ctx.render(); } }, 'How it prints'), h('button', { class: U.colour ? 'on' : '', onclick: () => { U.colour = true; ctx.render(); } }, 'Colour'))),
    ...warn, pv,
    pick ? h('div', { class: 'note', style: 'text-align:center' }, 'Preview: ', h('b', {}, pick.name || 'Untitled'), ' · click an item below to preview it') : null,
    h('div', { class: 'lblbar' }, h('b', {}, 'Print'),
      h('div', { class: 'seg' }, seg('new', `Not printed yet (${items.filter(unlabeled).length})`), seg('sel', `Selected (${nSel})`), seg('all', `All (${items.length})`)),
      h('span', { style: 'flex:1' }),
      noValue ? h('span', { class: 'note', style: 'color:#B45309' }, `${noValue} item${noValue > 1 ? 's have' : ' has'} no value, so no price code`) : null,
      h('button', { class: 'btn primary', disabled: jobs.length ? null : true, onclick: doPrint }, `Print ${jobs.length} label${jobs.length === 1 ? '' : 's'}`)),
    h('div', { class: 'lbllist' }, ...(rows.length ? rows : [h('div', { class: 'note', style: 'padding:10px' }, U.which === 'new' ? 'Every item has a printed label.' : 'Nothing here.')])),
    listed.length > 300 ? h('div', { class: 'note' }, `Showing 300 of ${listed.length}. All ${listed.length} print.`) : null);

  return h('div', { class: 'lblpage' }, left, mid);

  // ---------- Label settings window ----------
  function settings() {
    document.querySelectorAll('.ssmodal').forEach(m => m.remove());
    const d = JSON.parse(JSON.stringify(designOf(db)));
    const box = h('div', { class: 'lblcard sm' });
    const draw = () => { if (pick) { box.innerHTML = labelHtml({ it: pick, cert: (pick.certs || [])[0] || '' }, d); bw(box); } };
    const set = patch => { Object.assign(d, patch); draw(); paintBrand(); };
    const chk = (k, t) => h('label', { class: 'lab' }, h('input', { type: 'checkbox', checked: d.show[k] ? true : null, onchange: e => { d.show[k] = e.target.checked; draw(); } }), t);
    const word = h('input', { class: 'txt code', style: 'width:150px;text-transform:uppercase', maxlength: 10, value: d.word, placeholder: 'BLACKHORSE', oninput: e => { d.word = e.target.value.toUpperCase(); wmsg(); draw(); } });
    const wnote = h('span', { class: 'note' });
    const wmsg = () => { const ok = wordOk(d.word); wnote.textContent = ok ? `$240 → ${priceCode(240, d.word)} · $55 → ${priceCode(55, d.word)}` : d.word ? '10 letters, none repeated' : 'Pick any 10-letter word with no repeated letters'; wnote.style.color = ok || !d.word ? '' : '#B91C1C'; };
    wmsg();
    const cats = [...new Set(['Coins', 'Bullion', 'Currency', 'Cards', 'Collectibles', 'Other', ...items.map(i => i.cat).filter(Boolean)])];
    const boxRows = cats.map(c => h('label', { class: 'wnf' }, h('span', {}, c), h('select', { class: 'txt', onchange: e => { d.boxBy[c] = e.target.value; draw(); } }, ...Object.entries(BOX_KINDS).map(([k, t]) => h('option', { value: k, selected: (d.boxBy[c] || 'auto') === k ? true : null }, t)))));
    // branding
    const brandHost = h('div', {});
    let thr = 140, inv = false, rawLogo = null;
    async function remake() { if (!rawLogo) return; d.logo = await logoToMono(rawLogo, { threshold: thr, invert: inv }); if (!d.logo) toast('Nothing left to print at that darkness. Move the slider.'); draw(); }
    function paintBrand() {
      const s = (k, t) => h('button', { class: d.brand === k ? 'on' : '', onclick: () => set({ brand: k }) }, t);
      brandHost.replaceChildren(...[
        h('div', { class: 'seg' }, s('setshark', 'SetShark'), s('logo', 'Your logo'), s('name', 'Your shop name')),
        d.brand === 'logo' ? h('div', { style: 'margin-top:8px' },
          h('div', { class: 'row', style: 'gap:8px' },
            h('button', { class: 'btn small', onclick: () => { const f = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/svg+xml', onchange: async () => { const file = f.files[0]; if (!file) return; rawLogo = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); }); remake(); } }); f.click(); } }, d.logo ? 'Change logo' : 'Upload logo'),
            d.logo ? h('img', { src: d.logo, style: 'height:28px;border:1px solid #E2E8F0;padding:2px;background:#fff' }) : null),
          rawLogo ? h('div', { class: 'row', style: 'gap:8px;margin-top:6px' },
            h('label', { class: 'lab' }, 'Darkness', h('input', { type: 'range', min: 40, max: 240, value: thr, onchange: e => { thr = +e.target.value; remake(); } })),
            h('label', { class: 'lab' }, h('input', { type: 'checkbox', checked: inv ? true : null, onchange: e => { inv = e.target.checked; remake(); } }), 'Swap black and white')) : null,
          h('div', { class: 'note', style: 'margin-top:4px' }, 'PNG, JPG or SVG. It prints in pure black and white: thin lines and light colours can drop out, so check the preview.')) : null,
        d.brand === 'name' ? h('input', { class: 'txt', style: 'margin-top:8px;width:100%', maxlength: 28, value: d.brandName, placeholder: 'Copper Canyon Coins', oninput: e => { d.brandName = e.target.value; draw(); } }) : null].filter(Boolean));
    }
    paintBrand(); draw();
    const close = () => m.remove();
    const m = h('div', { class: 'ssmodal', onclick: e => { if (e.target === m) close(); } },
      h('div', { class: 'ssmbox', style: 'width:min(760px,95vw)' },
        h('div', { class: 'row' }, h('h3', { style: 'margin:0;flex:1' }, 'Label settings'), h('button', { class: 'x', onclick: close, 'aria-label': 'Close' }, '×')),
        h('div', { class: 'lblset' },
          h('div', {},
            h('div', { class: 'lab' }, 'Price code word'), h('div', { class: 'row', style: 'gap:8px' }, word, wnote),
            h('div', { class: 'note' }, 'Prices never print. Your value prints as letters: letter 1 = 1 … letter 10 = 0.'),
            h('label', { class: 'lab', style: 'margin-top:6px' }, h('input', { type: 'checkbox', checked: d.showCost ? true : null, onchange: e => { d.showCost = e.target.checked; draw(); } }), 'Also print your cost code (smaller, under it)'),
            h('div', { class: 'lab' }, 'On the label'),
            h('div', { class: 'row', style: 'gap:12px;flex-wrap:wrap' }, chk('price', 'Price code'), chk('cond', 'Grade / condition'), chk('loc', 'Location'), chk('date', 'Date added')),
            h('div', { class: 'lab' }, 'Boxed line, by item type'),
            h('div', { class: 'note', style: 'margin-bottom:4px' }, 'The number that proves it\'s the right item. When there\'s nothing to show, it uses the item\'s SetShark code.'),
            h('div', { class: 'lblboxgrid' }, ...boxRows),
            h('div', { class: 'lab' }, 'Branding (bottom right)'), brandHost,
            h('div', { class: 'lab' }, 'Font'),
            h('select', { class: 'txt', onchange: e => { d.font = e.target.value; draw(); } }, ...FONTS.map(f => h('option', { value: f, selected: d.font === f ? true : null }, f + (f === 'Inter' ? ' (default)' : ''))))),
          h('div', {}, h('div', { class: 'lab' }, 'Preview'), box, h('div', { class: 'note', style: 'margin-top:4px' }, 'Shown in black and white, as it prints.'))),
        h('div', { class: 'row', style: 'margin-top:12px' }, h('span', { style: 'flex:1' }),
          h('button', { class: 'btn', onclick: close }, 'Cancel'),
          h('button', { class: 'btn primary', onclick: () => { db.labels.design = d; persist(true); close(); ctx.render(); toast('Label settings saved.'); } }, 'Save'))));
    document.body.append(m);
  }
}
