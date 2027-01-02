// Overlay page: design how the show overlay looks on stream. A 9:16 preview of a stream with a held item, the outline
// effect for each tier (Chase / Hit / Floor), the name tag, and the on-screen info widgets (drag them into place), in one
// of four styles. Looks are saved as templates; each set can pick one. The extension's Overlay tab runs it during a show.
import { EFFECTS, TIERS, STYLES, WIDGETS, W0, SAFE, ensureOverlay, addTemplate, templateFor, tierOf, setStats, oddsText, fiarShows } from './overlay.js?v=202701011913';

export function overlayPage(ctx) {
  const { db, h, persist, toast } = ctx;
  const U = ctx.ui;
  if (ensureOverlay(db)) persist(true);
  const O = db.overlay;
  const sets = db.order.map(id => db.sets[id]).filter(Boolean);
  const realSet = db.sets[U.setId] || db.sets[db.current] || sets[0] || null;
  const set = realSet;   // the set whose template this page edits
  // Preview numbers: believable sample numbers by default (↻ makes a new set of them), or a real set's.
  if (U.numbers === undefined) U.numbers = 'sample';
  if (U.seed === undefined) U.seed = 7;
  const sampleSet = seed => {
    let a = seed * 2654435761 >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const ri = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
    const spots = ri(8, 25) * 10, chases = Math.max(4, Math.round(spots / ri(8, 16))), hits = Math.round(spots * (0.12 + rnd() * 0.1)), floor = spots - chases - hits;
    const soldPart = 0.35 + rnd() * 0.45;
    const cs = Math.min(chases - 1, Math.max(0, Math.round(chases * soldPart) + ri(-2, 1))), hs = Math.round(hits * soldPart) + ri(-3, 3), fs = Math.round(floor * soldPart);
    return { rows: [{ type: 'Chase', qty: chases, sold: cs }, { type: 'Hit', qty: hits, sold: Math.max(0, Math.min(hits, hs)) }, { type: 'Floor', qty: floor, sold: fs }] };
  };
  U.tier = U.tier || 'Chase';
  const tplId = O.templates[U.tpl] ? U.tpl : templateFor(db, set).id;
  const T = O.templates[tplId];
  const save = (re = true) => { T.updated = Date.now(); persist(); if (re) ctx.render(); };
  const numSet = U.numbers === 'sample' ? sampleSet(U.seed) : realSet;
  if (U.dry === undefined || U.dry === null) { const f0 = setStats(numSet, 0).fair; U.dry = f0 ? Math.max(0, f0 - 1) : 5; }
  const st = setStats(numSet, +U.dry);
  const sel = (val, opts, on, attrs = {}) => h('select', { class: 'txt', ...attrs, onchange: e => on(e.target.value) }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === val ? true : null }, l)));
  const chk = (val, on, label) => h('label', { class: 'ovchk' }, h('input', { type: 'checkbox', checked: val ? true : null, onchange: e => on(e.target.checked) }), label);
  const seg = (val, opts, on) => h('div', { class: 'seg' }, ...opts.map(([v, l]) => h('button', { class: val === v ? 'on' : '', onclick: () => on(v) }, l)));

  // ---------- the held item in the preview: a row of this tier from the set ----------
  const tierRows = ((set && set.rows) || []).filter(r => tierOf(r) === U.tier && (r.name || '').trim());
  const held = tierRows[0] || { name: U.tier === 'Chase' ? '1881-S Morgan Dollar' : U.tier === 'Hit' ? '2024 Silver Eagle' : 'Wheat cent roll', desc: U.tier === 'Chase' ? 'PCGS MS65' : U.tier === 'Hit' ? 'NGC MS70' : 'Circulated', type: U.tier };
  const fx = held.fx || T.effects[U.tier];

  // ---------- preview stage ----------
  const stage = h('div', { class: 'ovstage' + (U.safe !== false ? ' safe' : '') + ' st-' + T.style, style: `--ac:${T.accent}` });
  stage.append(
    h('div', { class: 'ovhdr', 'aria-hidden': 'true' }, h('span', { class: 'av' }), h('span', { class: 'ln' }, h('i'), h('i')), h('span', { class: 'live' }, 'LIVE')),
    h('div', { class: 'ovchat', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    h('div', { class: 'ovbtns', 'aria-hidden': 'true' }),
    U.safe !== false ? h('div', { class: 'ovsafe top', style: `height:${SAFE.top}%` }, 'App header') : null,
    U.safe !== false ? h('div', { class: 'ovsafe bot', style: `height:${SAFE.bottom}%` }, 'Chat and buttons') : null,
    U.safe !== false ? h('div', { class: 'ovsafe side l', style: `width:${SAFE.side}%;top:${SAFE.top}%;bottom:${SAFE.bottom}%` }, h('span', {}, 'Cut off on phones')) : null,
    U.safe !== false ? h('div', { class: 'ovsafe side r', style: `width:${SAFE.side}%;top:${SAFE.top}%;bottom:${SAFE.bottom}%` }, h('span', {}, 'Cut off on phones')) : null);
  const item = h('div', { class: 'ovitem' },
    h('div', { class: 'ovslab', 'aria-hidden': 'true' }, h('div', { class: 'lab' }, h('b', {}, held.name.slice(0, 26)), h('span', {}, held.desc || '')), h('div', { class: 'coin' })),
    fx !== 'none' && fx !== 'tag' ? h('div', { class: 'ovfx fx-' + fx, 'aria-hidden': 'true' },
      ...(fx === 'brackets' ? ['tl', 'tr', 'bl', 'br'].map(c => h('span', { class: 'c ' + c })) : []),
      ...(fx === 'fire' ? Array.from({ length: 7 }, (_, i) => h('span', { class: 'fl', style: `left:${i * 15 - 4}%;animation-delay:-${(i * 0.17).toFixed(2)}s;height:${[34, 46, 30, 52, 36, 48, 32][i]}px` })) : []),
      ...(fx === 'burst' ? Array.from({ length: 14 }, (_, i) => h('span', { class: 'cf', style: `--a:${i * 26}deg;--d:${60 + (i % 3) * 18}px;background:${['#F59E0B', '#EC4899', '#14B8A6', '#6366F1'][i % 4]};animation-delay:-${(i * 0.1).toFixed(1)}s` })) : []),
      fx === 'scan' ? h('span', { class: 'sl' }) : null) : null,
    fx !== 'none' && T.nameTag ? h('div', { class: 'ovtag' },
      T.tierTag && U.tier !== 'Floor' ? h('div', { class: 'tt tt-' + U.tier.toLowerCase() }, U.tier === 'Chase' ? 'CHASE HIT' : 'HIT') : null,
      h('div', { class: 'tn' }, h('b', {}, held.name), held.desc ? h('span', {}, held.desc) : null),
      T.brand === 'shop' && T.shopName ? h('div', { class: 'tb' }, T.shopName) : T.brand === 'setshark' ? h('div', { class: 'tb' }, 'SetShark') : null) : null);
  stage.append(item);

  // widgets
  const W = T.widgets;
  const meter = () => {
    const fair = st.fair || 1, pos = Math.min(1, st.dry / (fair * 2));
    return h('div', { class: 'fm' }, h('i', { class: 'fair', style: 'left:50%' }), h('i', { class: 'now', style: `left:${(pos * 100).toFixed(1)}%` }));
  };
  const info = {
    odds: () => ({ l: 'Chase next spot', v: oddsText(st.p, W.odds.fmt) }),
    fiar: () => ({ l: 'F.I.A.R.', v: `${st.dry} dry`, s: st.fair ? `fair ~${st.fair}` : 'no chases left', extra: meter(), hot: st.fair != null && st.dry >= st.fair }),
    hits: () => ({ l: 'Hits left', v: String(st.hitsLeft), s: `of ${st.hits}` }),
    chases: () => ({ l: 'Chases left', v: String(st.chasesLeft), s: `of ${st.chases}` }),
    spots: () => ({ l: 'Spots left', v: String(st.left), s: `of ${st.spots}` }),
    pace: () => { const d = st.chasesOut - st.expected; return { l: 'Chase pace', v: d === 0 ? 'On pace' : d > 0 ? `+${d}` : `−${-d}`, s: d === 0 ? '' : d > 0 ? 'ahead' : 'behind' }; },
    last: () => ({ l: 'Last chase', v: String(st.dry), s: 'ago' }),
    gw: () => ({ l: 'Giveaway', v: '128', s: 'in' }),
  };
  const shown = WIDGETS.filter(([k]) => W[k].on && (k !== 'fiar' || fiarShows(W.fiar, st)));
  if (T.style === 'ticker') {
    // one strip of chips under the header; positions don't apply
    const SHORT = { odds: 'Chase next', fiar: 'F.I.A.R.', hits: 'Hits', chases: 'Chases', spots: 'Spots', pace: 'Pace', last: 'Last chase', gw: 'Giveaway' };
    stage.append(h('div', { class: 'ovticker' }, ...shown.map(([k]) => { const c = info[k](); return h('span', { class: 'chip' + (c.hot ? ' hot' : '') }, SHORT[k] + ' ', h('b', {}, c.v), c.s && k !== 'gw' ? ' ' + c.s : ''); })));
  } else {
    for (const [k] of shown) {
      const c = info[k]();
      const el = h('div', { class: 'ovw w-' + k + (c.hot ? ' hot' : '') + (W[k].fit ? ' fit' : ''), 'data-k': k, style: `left:${W[k].x}%;top:${W[k].y}%;transform:scale(${W[k].s || 1})`, title: 'Drag to move · corner to resize · + / − keys to size' },
        h('div', { class: 'l' }, c.l), h('div', { class: 'v' }, c.v, c.s ? h('span', { class: 's' }, ' ' + c.s) : null), c.extra || null);
      el.append(h('span', { class: 'ovgrip', 'aria-hidden': 'true' }));
      stage.append(el);
    }
  }

  // The preview column can be resized by dragging the bar between it and the settings; the stream scales to fit.
  const LW_KEY = 'ssStudio.ovLeftW';
  const lw = () => { const v = +localStorage.getItem(LW_KEY); return v >= 320 && v <= 1400 ? v : 420; };
  const kOf = w => Math.max(0.8, Math.min(2.2, (w - 26) / 360));
  const wrap = h('div', { class: 'ovstagewrap' }, stage);
  const fit = w => { const k = kOf(w); wrap.style.width = Math.round(360 * k) + 'px'; wrap.style.height = Math.round(640 * k) + 'px'; stage.style.transform = `scale(${k})`; };
  fit(lw());
  const layout = T.style !== 'ticker' ? boxLayout(stage, W, () => save(false)) : null;
  const left = h('div', { class: 'card ovleft' },
    h('div', { class: 'row' }, h('b', { style: 'font-size:15px' }, 'Preview'), h('span', { class: 'note' }, '9:16 stream'), h('span', { style: 'flex:1' }),
      seg(U.tier, TIERS.map(t => [t, t]), v => { U.tier = v; ctx.render(); })),
    wrap,
    h('div', { class: 'ovctl' },
      h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'note' }, 'Numbers from'),
        sel(U.numbers === 'sample' ? 'sample' : (realSet ? realSet.id : ''), [['sample', 'Sample numbers'], ...sets.map(s => [s.id, s.name || 'Untitled set'])], v => { if (v === 'sample') U.numbers = 'sample'; else { U.numbers = 'set'; U.setId = v; } U.dry = null; ctx.render(); }, { style: 'flex:1;min-width:0', 'aria-label': 'Numbers for the preview' }),
        U.numbers === 'sample' ? h('button', { class: 'btn small', title: 'New sample numbers', 'aria-label': 'New sample numbers', onclick: () => { U.seed = (U.seed * 31 + 17) % 100000; U.dry = null; ctx.render(); } }, '↻') : null),
      h('label', { class: 'row ovdry', style: 'gap:6px' }, h('span', { class: 'note', style: 'white-space:nowrap' }, `Since last chase: ${U.dry}`), h('input', { type: 'range', min: 0, max: Math.max(20, (st.fair || 10) * 2), value: U.dry, style: 'flex:1', 'aria-label': 'Spots since the last chase', oninput: e => { U.dry = +e.target.value; ctx.render(); } })),
      chk(U.safe !== false, v => { U.safe = v; ctx.render(); }, 'Safe zones (header, chat, phone edges)')));

  // ---------- settings ----------
  const tplBar = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', {}, 'Template'), h('span', { style: 'flex:1' }),
      O.def === tplId ? h('span', { class: 'ovpill' }, 'Default') : h('button', { class: 'btn small', onclick: () => { O.def = tplId; save(); toast('Default overlay set'); } }, 'Make default')),
    h('div', { class: 'row', style: 'margin-top:6px' },
      U.renaming === tplId ? (() => {
        // Rename in place: type the new name, ✓ or Enter saves, ✕ or Esc cancels.
        const done = ok => { if (ok) { const n = inp.value.trim().slice(0, 40); if (n) { T.name = n; U.renaming = null; save(); return; } } U.renaming = null; ctx.render(); };
        const inp = h('input', { class: 'txt', value: T.name, maxlength: 40, 'aria-label': 'Template name', style: 'flex:1;min-width:140px', onkeydown: e => { if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); } });
        requestAnimationFrame(() => { inp.focus(); inp.select(); });
        return h('span', { class: 'row ovrename', style: 'flex:1;gap:4px;flex-wrap:nowrap' }, inp,
          h('button', { class: 'btn small primary', title: 'Save the name', 'aria-label': 'Save the name', onclick: () => done(true) }, '✓'),
          h('button', { class: 'btn small', title: 'Cancel', 'aria-label': 'Cancel renaming', onclick: () => done(false) }, '✕'));
      })() : sel(tplId, O.tOrder.map(id => [id, O.templates[id].name]), v => { U.tpl = v; ctx.render(); }, { style: 'flex:1;min-width:140px', 'aria-label': 'Template' }),
      h('button', { class: 'btn small', title: 'New template', onclick: () => { U.tpl = addTemplate(db); U.renaming = U.tpl; persist(); ctx.render(); } }, '+ New'),
      h('button', { class: 'btn small', onclick: () => { U.tpl = addTemplate(db, T); persist(); ctx.render(); } }, 'Duplicate'),
      U.renaming === tplId ? null : h('button', { class: 'btn small', onclick: () => { U.renaming = tplId; ctx.render(); } }, 'Rename'),
      O.tOrder.length > 1 ? h('button', { class: 'btn small danger', onclick: () => {
        if (!confirm(`Delete the template "${T.name}"? Sets using it go back to the default.`)) return;
        delete O.templates[tplId]; O.tOrder = O.tOrder.filter(x => x !== tplId); if (O.def === tplId) O.def = O.tOrder[0];
        for (const s of Object.values(db.sets)) if (s.overlayTpl === tplId) delete s.overlayTpl;
        U.tpl = null; persist(); ctx.render();
      } }, 'Delete') : null),
    set ? h('div', { class: 'row', style: 'margin-top:8px' }, h('span', { class: 'note' }, `${set.name || 'This set'} uses`),
      sel(set.overlayTpl && O.templates[set.overlayTpl] ? set.overlayTpl : '', [['', `Default (${O.templates[O.def].name})`], ...O.tOrder.map(id => [id, O.templates[id].name])],
        v => { if (v) set.overlayTpl = v; else delete set.overlayTpl; set.updated = Date.now(); U.tpl = v || O.def; persist(); ctx.render(); }, { 'aria-label': 'Template for this set' })) : null);

  const fxCard = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', {}, 'Outline effects'), h('span', { class: 'note' }, 'by tier · change one item in the set builder')),
    h('div', { class: 'ovfxline' }, ...TIERS.map(t => h('label', { class: 'ovfxcell' }, h('span', { class: 'ovtier t-' + t.toLowerCase() }, t),
      sel(T.effects[t], EFFECTS, v => { T.effects[t] = v; U.tier = t; save(); }, { 'aria-label': t + ' effect' })))),
    h('div', { class: 'row ovtagline' },
      chk(T.nameTag, v => { T.nameTag = v; save(); }, 'Name tag'),
      T.nameTag ? chk(T.tierTag, v => { T.tierTag = v; save(); }, '"CHASE HIT" label') : null,
      T.nameTag ? seg(T.brand, [['setshark', 'SetShark'], ['shop', 'Shop name'], ['none', 'No brand']], v => { T.brand = v; save(); }) : null,
      T.nameTag && T.brand === 'shop' ? h('input', { class: 'txt', style: 'width:150px', placeholder: 'Your shop name', maxlength: 40, value: T.shopName, 'aria-label': 'Shop name', onchange: e => { T.shopName = e.target.value.trim(); save(); } }) : null,
      h('label', { class: 'ovchk' }, 'Accent', h('input', { type: 'color', value: T.accent, 'aria-label': 'Accent colour', onchange: e => { T.accent = e.target.value; save(); } }))));

  // All the boxes as a grid of switches, then the two boxes' options on one line.
  const wGrid = h('div', { class: 'ovwgrid' }, ...WIDGETS.map(([k, label]) => chk(W[k].on, v => { W[k].on = v; save(); }, label)));
  const wOpts = h('div', { class: 'row ovwopts' },
    W.odds.on ? h('span', { class: 'note' }, 'Odds as') : null,
    W.odds.on ? seg(W.odds.fmt, [['odds', oddsText(st.p, 'odds') === '—' ? '1 in 9' : oddsText(st.p, 'odds')], ['pct', oddsText(st.p, 'pct') === '—' ? '11%' : oddsText(st.p, 'pct')]], v => { W.odds.fmt = v; save(); }) : null,
    W.fiar.on ? h('span', { class: 'note' }, 'F.I.A.R. shows') : null,
    W.fiar.on ? sel(W.fiar.when, [['near', 'when a chase is nearly due'], ['always', 'always']], v => { W.fiar.when = v; save(); }, { 'aria-label': 'When F.I.A.R. shows' }) : null,
    W.fiar.on && W.fiar.when === 'near' ? h('span', { class: 'note' }, 'within') : null,
    W.fiar.on && W.fiar.when === 'near' ? h('input', { class: 'txt', type: 'number', min: 0, max: 20, value: W.fiar.within, style: 'width:52px', 'aria-label': 'Spots from fair', onchange: e => { W.fiar.within = Math.max(0, Math.min(20, parseInt(e.target.value, 10) || 0)); save(); } }) : null,
    W.fiar.on && W.fiar.when === 'near' ? h('span', { class: 'note' }, `spot${+W.fiar.within === 1 ? '' : 's'} of fair`) : null);
  const fiarNote = W.fiar.on && W.fiar.when === 'near' ? h('div', { class: 'note' }, fiarShows(W.fiar, st) ? `In the preview F.I.A.R. is showing: ${st.dry} spots dry, fair is ~${st.fair}.` : `In the preview F.I.A.R. is hidden until ${Math.max(0, (st.fair || 0) - (+W.fiar.within || 0))} spots dry. Move the slider to try it.`) : null;
  const infoCard = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', {}, 'On-screen info'), h('span', { style: 'flex:1' }),
      layout ? h('span', { class: 'note' }, 'Layout') : null,
      layout ? h('div', { class: 'seg ovlay' }, ...[['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right'], ['sides', 'Both sides']].map(([v, l]) => h('button', { title: `Put the boxes ${v === 'sides' ? 'down both sides' : v === 'top' ? 'along the top' : v === 'bottom' ? 'along the bottom, above the chat' : 'down the ' + v}`, onclick: () => { layout.preset(v); ctx.render(); } }, l))) : null,
      layout ? h('div', { class: 'seg ovalign' },
        h('button', { title: 'Center the picked boxes as a group, or each row if none are picked', 'aria-label': 'Center rows', onclick: () => { layout.align('center'); ctx.render(); } }, '⇹ Center'),
        h('button', { title: 'Equal gaps between the picked boxes, or within each row if none are picked', 'aria-label': 'Even gaps', onclick: () => { layout.align('even'); ctx.render(); } }, '⇔ Even')) : null,
      h('button', { class: 'btn small', title: 'Default spots and sizes', onclick: () => { for (const [k] of WIDGETS) { W[k].x = W0[k].x; W[k].y = W0[k].y; W[k].s = 1; W[k].fit = false; } save(); } }, 'Reset')),
    h('div', { class: 'note' }, 'Live from the set, so the numbers are exact. Drag to move (boxes snap beside each other and to the center), drag a corner to resize; boxes in a row size together. Shift- or ⌘-click to pick several, then drag them together or Center / Even them as a group.'),
    wGrid, wOpts, fiarNote,
    h('div', { class: 'row ovstyline' }, h('span', { class: 'note' }, 'Style'),
      h('div', { class: 'ovstyles' }, ...STYLES.map(([v, l]) => h('button', { class: 'ovsty s-' + v + (T.style === v ? ' on' : ''), onclick: () => { T.style = v; save(); } }, h('span', { class: 'sw', 'aria-hidden': 'true' }), l)))));

  const runCard = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', {}, 'During the show'), h('span', { class: 'note' }, 'turn it on and copy the OBS link in the extension\'s Overlay tab'), h('span', { style: 'flex:1' }), ctx.goPage ? h('button', { class: 'btn small', onclick: () => ctx.goPage('help') }, 'How to add it to OBS') : null),
    h('div', { class: 'row ovrunline' },
      seg(T.mode, [['surprise', 'Surprise set'], ['auction', 'Auction']], v => { T.mode = v; save(); }),
      T.mode === 'auction' ? chk(T.pinOnHold, v => { T.pinOnHold = v; save(); }, 'Pin what I hold up') : null,
      h('label', { class: 'ovchk' }, `On at ${T.tuning.onPct}%`, h('input', { type: 'range', min: 50, max: 90, step: 5, value: T.tuning.onPct, style: 'width:110px', 'aria-label': 'Outline turns on at this match', onchange: e => { T.tuning.onPct = +e.target.value; save(); } })),
      h('span', { class: 'note' }, 'Fall-off'), seg(T.tuning.fall, [['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']], v => { T.tuning.fall = v; save(); }),
      chk(T.tuning.hands, v => { T.tuning.hands = v; save(); }, 'Hands in front (only when sure)')));

  const page = h('div', { class: 'ovpage', style: `grid-template-columns:${lw()}px 12px minmax(0,1fr)` });
  const bar = h('div', { class: 'ovsplit', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Resize the preview', tabindex: '0', title: 'Drag to resize · double-click to reset' }, h('span'));
  let startX = 0, startW = 0, dragging = false;
  const setW = w => { const max = Math.max(360, page.getBoundingClientRect().width - 380); w = Math.round(Math.max(320, Math.min(max, w))); page.style.gridTemplateColumns = `${w}px 12px minmax(0,1fr)`; fit(w); return w; };
  bar.addEventListener('pointerdown', e => { e.preventDefault(); dragging = true; startX = e.clientX; startW = left.getBoundingClientRect().width; try { bar.setPointerCapture(e.pointerId); } catch { /* ignore */ } bar.classList.add('on'); });
  bar.addEventListener('pointermove', e => { if (dragging) setW(startW + e.clientX - startX); });
  const end = () => { if (!dragging) return; dragging = false; bar.classList.remove('on'); try { localStorage.setItem(LW_KEY, String(Math.round(left.getBoundingClientRect().width))); } catch { /* ignore */ } };
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  bar.addEventListener('dblclick', () => { localStorage.removeItem(LW_KEY); setW(420); });
  bar.addEventListener('keydown', e => { const d = e.key === 'ArrowLeft' ? -20 : e.key === 'ArrowRight' ? 20 : 0; if (!d) return; e.preventDefault(); const w = setW(left.getBoundingClientRect().width + d); localStorage.setItem(LW_KEY, String(w)); });
  page.append(left, bar, h('div', { class: 'ovright' }, tplBar, fxCard, infoCard, runCard));
  return page;
}

// Info boxes on the preview: drag to move (snaps flush beside other boxes, lines up tops and middles, and snaps to the
// phone-safe edges, with guide lines), drag the corner to resize (60–180%), + / − keys to size, arrow keys to nudge.
// Boxes that share a top line are a row: a box dropped into a row takes the row's size, and resizing one resizes the
// row and keeps its boxes flush. Positions and sizes are % of the stream, so they hold at any preview size.
// Boxes picked with Shift / ⌘ / Ctrl-click (by widget key). Kept outside boxLayout so a pick survives the page redrawing.
const PICK = new Set();
function boxLayout(stage, W, saveAll) {
  const SIDE = SAFE.side, G = 1.5, T = 2.5, MINS = 0.4, MAXS = 1.8;
  const els = () => [...stage.querySelectorAll('.ovw')];
  const rel = el => { const s = stage.getBoundingClientRect(), r = el.getBoundingClientRect(); const l = (r.left - s.left) / s.width * 100, t = (r.top - s.top) / s.height * 100, w = r.width / s.width * 100, hh = r.height / s.height * 100; return { l, t, w, h: hh, r: l + w, b: t + hh }; };
  const sOf = el => +((el.style.transform.match(/scale\(([\d.]+)\)/) || [])[1] || 1);
  const place = (el, l, t) => { el.style.left = l + '%'; el.style.top = t + '%'; };
  const setS = (el, v) => { el.style.transform = `scale(${v})`; };
  const gv = h => { const g = document.createElement('div'); g.className = 'ovguide ' + h; g.style.display = 'none'; stage.append(g); return g; };
  const guideV = gv('v'), guideH = gv('h');
  const hideGuides = () => { guideV.style.display = guideH.style.display = 'none'; };
  const rowOf = (el, all) => { const me = rel(el); return all.filter(o => o !== el && Math.abs(rel(o).t - me.t) < 0.8); };
  // A row changes size as one: every box keeps its place relative to the row's left edge, so gaps stay even, and
  // the row is held inside the phone-safe area (shifted left first, then made smaller if it still doesn't fit).
  const snap = list => list.map(e => ({ e, q: rel(e), s: sOf(e) }));
  const scaleRow = (start, v) => {
    const L0 = Math.min(...start.map(x => x.q.l));
    const lay = f => start.map(x => ({ e: x.e, l: L0 + (x.q.l - L0) * f, w: x.q.w * f, t: x.q.t, s: x.s * f }));
    let f = v / start[0].s, L = lay(f);
    let over = Math.max(...L.map(x => x.l + x.w)) - (100 - SIDE);
    if (over > 0) { const room = Math.max(0, Math.min(...L.map(x => x.l)) - SIDE); const sh = Math.min(over, room); L.forEach(x => { x.l -= sh; }); over -= sh; }
    if (over > 0) { const span = Math.max(...L.map(x => x.l + x.w)) - SIDE; const k = (100 - 2 * SIDE) / span; f *= k; L = lay(f).map(x => ({ ...x, l: SIDE + (x.l - L0) })); }
    for (const x of L) { const sv = Math.max(MINS, Math.min(MAXS, x.s)); setS(x.e, +sv.toFixed(2)); place(x.e, +x.l.toFixed(2), x.t); }
  };
  // A box dropped into a row: takes the row's size, then any box it now touches is pushed along so they sit flush.
  const joinRow = (el, mates) => {
    setS(el, sOf(mates[0]));
    const row = [el, ...mates].sort((a, b) => rel(a).l - rel(b).l);
    for (let i = 1; i < row.length; i++) { const p = rel(row[i - 1]), c = rel(row[i]); if (c.l < p.r + G) place(row[i], +(p.r + G).toFixed(2), c.t); }
    const last = rel(row[row.length - 1]);
    if (last.r > 100 - SIDE) scaleRow(snap(row), sOf(row[0]));
  };
  // Boxes that share a row get the same height (the tallest one's). Derived, not saved: the live overlay does the same.
  function equalize() {
    const list = els(); for (const e of list) e.style.minHeight = '';
    const groups = [];
    for (const e of list) { const t = rel(e).t; const g = groups.find(x => Math.abs(x.t - t) < 0.8); if (g) g.list.push(e); else groups.push({ t, list: [e] }); }
    // match the height as seen (boxes in a row can be scaled differently): tallest on screen, divided back by each box's size
    for (const g of groups) if (g.list.length > 1) { const hmax = Math.max(...g.list.map(e => e.offsetHeight * sOf(e))); for (const e of g.list) e.style.minHeight = (hmax / sOf(e)).toFixed(1) + 'px'; }
  }
  // Layout presets: arrange the boxes that are switched on.
  const TOP = SAFE.top + 1, BOT = 100 - SAFE.bottom - 1, COLW = 23;
  const preset = name => {
    const list = els(); if (!list.length) return;
    const line = name === 'top' || name === 'bottom';
    for (const e of list) { setS(e, 1); e.style.minHeight = ''; e.classList.toggle('fit', line); }     // one line: each box as wide as its content
    const sizes = list.map(e => ({ e, q: rel(e) }));
    if (name === 'top' || name === 'bottom') {
      // One line across the safe width: the boxes shrink together until they fit. Only if that would make them
      // smaller than 45% (e.g. all eight on) does it wrap into two lines.
      const SW = 100 - 2 * SIDE, MINLINE = 0.45;
      const sumW = sizes.reduce((a, x) => a + x.q.w, 0);
      let f = Math.min(1, (SW - G * (sizes.length - 1)) / sumW), rows = [sizes];
      if (f < MINLINE) {
        const half = Math.ceil(sizes.length / 2); rows = [sizes.slice(0, half), sizes.slice(half)];
        f = Math.min(1, ...rows.map(r => (SW - G * (r.length - 1)) / r.reduce((a, x) => a + x.q.w, 0)));
      }
      f = +Math.max(MINS, f).toFixed(3);
      const heightAt = (rs, k) => rs.reduce((a, r) => a + Math.max(...r.map(x => x.q.h * k)), 0) + G * (rs.length - 1);
      const rh = rows.map(r => Math.max(...r.map(x => x.q.h * f)));
      let y = name === 'top' ? TOP : BOT - heightAt(rows, f);
      rows.forEach((r, i) => {
        const span = r.reduce((a, x) => a + x.q.w * f, 0);
        const gap = r.length > 1 ? (SW - span) / (r.length - 1) : 0;       // spread to fill the safe width
        let x = r.length > 1 ? SIDE : SIDE + (SW - r[0].q.w * f) / 2;
        for (const bx of r) { setS(bx.e, f); place(bx.e, +x.toFixed(2), +y.toFixed(2)); x += bx.q.w * f + gap; }
        y += rh[i] + G;
      });
    } else {
      // columns beside the held item: each box made narrow enough to fit a column
      const cols = name === 'left' ? ['L'] : name === 'right' ? ['R'] : ['L', 'R'];
      let y = TOP;
      for (let i = 0; i < sizes.length; i += cols.length) {
        const pair = sizes.slice(i, i + cols.length);
        let rowH = 0;
        pair.forEach((x, j) => {
          const sv = Math.max(MINS, Math.min(1, COLW / x.q.w)); setS(x.e, +sv.toFixed(2));
          const w = x.q.w * sv; rowH = Math.max(rowH, x.q.h * sv);
          place(x.e, +(cols[j] === 'L' ? SIDE : 100 - SIDE - w).toFixed(2), +y.toFixed(2));
        });
        y += rowH + G;
      }
    }
    commit(list);
  };
  const commit = list => { equalize(); for (const el of list) { const k = el.dataset.k, q = rel(el); W[k].x = Math.round(q.l * 10) / 10; W[k].y = Math.round(q.t * 10) / 10; W[k].s = Math.round(sOf(el) * 100) / 100; W[k].fit = el.classList.contains('fit'); } saveAll(); };

  for (const k of [...PICK]) if (!stage.querySelector(`.ovw[data-k="${k}"]`)) PICK.delete(k);
  const showPicks = () => { for (const e of els()) e.classList.toggle('picked', PICK.has(e.dataset.k)); };
  showPicks();
  stage.addEventListener('pointerdown', e => { if (!e.target.closest('.ovw') && PICK.size) { PICK.clear(); showPicks(); } });
  for (const el of els()) {
    el.tabIndex = 0;
    const grip = el.querySelector('.ovgrip');
    let mode = null, sx = 0, sy = 0, o0 = null, s0 = 1, w0 = 0, row = [], start = null, grp = [];
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const k = el.dataset.k;
      if (e.shiftKey || e.metaKey || e.ctrlKey) {              // add to / take out of the pick
        if (PICK.has(k)) { PICK.delete(k); showPicks(); return; }
        PICK.add(k); showPicks();
      } else if (!PICK.has(k) && PICK.size) { PICK.clear(); showPicks(); }
      mode = e.target === grip ? 'size' : 'move';
      // moving a picked box moves every picked box; the group is snapped by its outer edges
      grp = mode === 'move' && PICK.has(k) && PICK.size > 1 ? els().filter(o => PICK.has(o.dataset.k)).map(o => ({ e: o, q: rel(o) })) : [];
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      sx = e.clientX; sy = e.clientY; o0 = rel(el); s0 = sOf(el); w0 = el.getBoundingClientRect().width;
      row = mode === 'size' ? rowOf(el, els()) : [];
      start = mode === 'size' ? snap([el, ...row]) : null;
      el.classList.add(mode === 'size' ? 'sizing' : 'dragging');
    });
    el.addEventListener('pointermove', e => {
      if (!mode) return;
      const S = stage.getBoundingClientRect();
      if (mode === 'size') {
        const v = Math.max(MINS, Math.min(MAXS, s0 * (w0 + e.clientX - sx) / w0));
        scaleRow(start, v);
        return;
      }
      const B0 = grp.length ? { l: Math.min(...grp.map(x => x.q.l)), t: Math.min(...grp.map(x => x.q.t)), r: Math.max(...grp.map(x => x.q.r)), b: Math.max(...grp.map(x => x.q.b)) } : o0;
      let l = B0.l + (e.clientX - sx) / S.width * 100, t = B0.t + (e.clientY - sy) / S.height * 100;
      const w = grp.length ? B0.r - B0.l : o0.w, hh = grp.length ? B0.b - B0.t : o0.h;
      // candidates: safe edges, then every other box's edges (flush beside, aligned, stacked)
      let bx = null, by = null, gxv = null, gyv = null;
      // centre lines win a tie with an edge, so a centred box stays centred as it's nudged
      const tryX = (cand, line, mid) => { const d = Math.abs(l - cand) - (mid ? 0.3 : 0); if (d < T && (!bx || d < bx.d)) bx = { d, v: cand, line, mid }; };
      const tryY = (cand, line) => { const d = Math.abs(t - cand); if (d < T && (!by || d < by.d)) by = { d, v: cand, line }; };
      tryX(SIDE, SIDE); tryX(100 - SIDE - w, 100 - SIDE);
      tryX(50 - w / 2, 50, true);                                   // centred on the stream
      for (const o of els()) {
        if (o === el || grp.some(x => x.e === o)) continue; const q = rel(o);
        tryX(q.r + G, q.r + G / 2); tryX(q.l - G - w, q.l - G / 2); tryX(q.l, q.l); tryX(q.r - w, q.r);
        tryX(q.l + q.w / 2 - w / 2, q.l + q.w / 2, true);            // centred under / over another box
        tryY(q.t, q.t); tryY(q.t + q.h / 2 - hh / 2, q.t + q.h / 2); tryY(q.b + G, q.b + G / 2); tryY(q.t - G - hh, q.t - G / 2);
      }
      if (bx) { l = bx.v; gxv = bx.line; }
      guideV.classList.toggle('mid', !!(bx && bx.mid));
      if (by) { t = by.v; gyv = by.line; }
      l = Math.max(SIDE, Math.min(100 - SIDE - w, l)); t = Math.max(0, Math.min(100 - hh, t));
      if (grp.length) for (const x of grp) place(x.e, +(x.q.l + l - B0.l).toFixed(2), +(x.q.t + t - B0.t).toFixed(2));
      else place(el, +l.toFixed(2), +t.toFixed(2));
      guideV.style.display = gxv != null ? '' : 'none'; if (gxv != null) guideV.style.left = gxv + '%';
      guideH.style.display = gyv != null ? '' : 'none'; if (gyv != null) guideH.style.top = gyv + '%';
    });
    const up = () => {
      if (!mode) return;
      const was = mode; mode = null; hideGuides();
      el.classList.remove('dragging', 'sizing');
      if (was === 'move' && grp.length) { commit(grp.map(x => x.e)); grp = []; }
      else if (was === 'move') {
        const mates = rowOf(el, els());
        if (mates.length) { joinRow(el, mates); commit([el, ...mates]); }
        else commit([el]);
      } else commit([el, ...row]);
    };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('keydown', e => {
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (d) {
        e.preventDefault();
        const mv = PICK.has(el.dataset.k) && PICK.size > 1 ? els().filter(o => PICK.has(o.dataset.k)) : [el];   // nudge the whole pick
        const qs = mv.map(o => ({ o, q: rel(o) }));
        const dx = Math.max(SIDE - Math.min(...qs.map(x => x.q.l)), Math.min(100 - SIDE - Math.max(...qs.map(x => x.q.r)), d[0]));
        const dy = Math.max(-Math.min(...qs.map(x => x.q.t)), Math.min(100 - Math.max(...qs.map(x => x.q.b)), d[1]));
        for (const x of qs) place(x.o, +(x.q.l + dx).toFixed(2), +(x.q.t + dy).toFixed(2)); commit(mv); return;
      }
      if (e.key === 'Escape' && PICK.size) { PICK.clear(); showPicks(); return; }
      if (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') {
        e.preventDefault(); const mates = rowOf(el, els());
        const v = Math.max(MINS, Math.min(MAXS, sOf(el) + (e.key === '+' || e.key === '=' ? 0.1 : -0.1)));
        scaleRow(snap([el, ...mates]), v); commit([el, ...mates]);
      }
    });
  }
  requestAnimationFrame(equalize);   // once the preview is on the page and boxes have sizes
  // Align tools. Rows = boxes whose tops are within 2.5% (close enough that they were meant to line up); each row's
  // tops are set level first. 'center': each row moved so it sits in the middle of the stream, gaps kept.
  // 'even': each row's boxes spread so every gap is the same, first and last box staying put.
  const align = how => {
    const list = els(); if (!list.length) return;
    const picked = list.filter(e => PICK.has(e.dataset.k));
    if (picked.length > 1) {
      // the picked boxes as one group: centred together, or spread with equal gaps (left to right)
      const g = picked.map(e => ({ e, q: rel(e) })).sort((a, b) => a.q.l - b.q.l);
      const L = g[0].q.l, R = Math.max(...g.map(x => x.q.r));
      if (how === 'center') { const sh = 50 - (L + R) / 2; for (const x of g) place(x.e, +(x.q.l + sh).toFixed(2), x.q.t); }
      else { const span = g.reduce((a, x) => a + x.q.w, 0), gap = (g[g.length - 1].q.r - L - span) / (g.length - 1); let x0 = L; for (const x of g) { place(x.e, +x0.toFixed(2), x.q.t); x0 += x.q.w + gap; } }
      commit(picked); return;
    }
    const rows = [];
    for (const e of list.map(e => ({ e, q: rel(e) })).sort((a, b) => a.q.t - b.q.t)) {
      const r = rows.find(x => Math.abs(x.t - e.q.t) < 2.5); if (r) r.list.push(e); else rows.push({ t: e.q.t, list: [e] });
    }
    for (const r of rows) {
      r.list.sort((a, b) => a.q.l - b.q.l);
      const top = +Math.min(...r.list.map(x => x.q.t)).toFixed(2);
      if (how === 'center') {
        const L = r.list[0].q.l, R = Math.max(...r.list.map(x => x.q.r)), sh = 50 - (L + R) / 2;
        for (const x of r.list) place(x.e, +(x.q.l + sh).toFixed(2), top);
      } else {
        const L = r.list[0].q.l, R = r.list[r.list.length - 1].q.r, span = r.list.reduce((a, x) => a + x.q.w, 0);
        const gap = r.list.length > 1 ? (R - L - span) / (r.list.length - 1) : 0; let x0 = L;
        for (const x of r.list) { place(x.e, +x0.toFixed(2), top); x0 += x.q.w + gap; }
      }
    }
    commit(list);
  };
  return { preset, align };
}
