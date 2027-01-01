// Overlay page: design how the show overlay looks on stream. A 9:16 preview of a stream with a held item, the outline
// effect for each tier (Chase / Hit / Floor), the name tag, and the on-screen info widgets (drag them into place), in one
// of four styles. Looks are saved as templates; each set can pick one. The extension's Overlay tab runs it during a show.
import { EFFECTS, TIERS, STYLES, WIDGETS, W0, ensureOverlay, addTemplate, templateFor, tierOf, setStats, oddsText, fiarShows } from './overlay.js?v=202612312136';

export function overlayPage(ctx) {
  const { db, h, persist, toast } = ctx;
  const U = ctx.ui;
  if (ensureOverlay(db)) persist(true);
  const O = db.overlay;
  const sets = db.order.map(id => db.sets[id]).filter(Boolean);
  const set = db.sets[U.setId] || db.sets[db.current] || sets[0] || null;
  U.tier = U.tier || 'Chase';
  if (U.dry === undefined) U.dry = 8;
  const tplId = O.templates[U.tpl] ? U.tpl : templateFor(db, set).id;
  const T = O.templates[tplId];
  const save = (re = true) => { T.updated = Date.now(); persist(); if (re) ctx.render(); };
  const st = setStats(set, +U.dry);
  const sel = (val, opts, on, attrs = {}) => h('select', { class: 'txt', ...attrs, onchange: e => on(e.target.value) }, ...opts.map(([v, l]) => h('option', { value: v, selected: v === val ? true : null }, l)));
  const chk = (val, on, label) => h('label', { class: 'ovchk' }, h('input', { type: 'checkbox', checked: val ? true : null, onchange: e => on(e.target.checked) }), label);
  const seg = (val, opts, on) => h('div', { class: 'seg' }, ...opts.map(([v, l]) => h('button', { class: val === v ? 'on' : '', onclick: () => on(v) }, l)));

  // ---------- the held item in the preview: a row of this tier from the set ----------
  const tierRows = ((set && set.rows) || []).filter(r => tierOf(r) === U.tier && (r.name || '').trim());
  const held = tierRows[0] || { name: U.tier === 'Chase' ? '1881-S Morgan Dollar' : U.tier === 'Hit' ? '2024 Silver Eagle' : 'Wheat cent roll', desc: U.tier === 'Chase' ? 'PCGS MS65' : U.tier === 'Hit' ? 'NGC MS70' : 'Circulated', type: U.tier };
  const fx = held.fx || T.effects[U.tier];

  // ---------- preview stage ----------
  const stage = h('div', { class: 'ovstage' + (U.safe ? ' safe' : '') + ' st-' + T.style, style: `--ac:${T.accent}` });
  stage.append(
    h('div', { class: 'ovhdr', 'aria-hidden': 'true' }, h('span', { class: 'av' }), h('span', { class: 'ln' }, h('i'), h('i')), h('span', { class: 'live' }, 'LIVE')),
    h('div', { class: 'ovchat', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    h('div', { class: 'ovbtns', 'aria-hidden': 'true' }),
    U.safe ? h('div', { class: 'ovsafe top' }, 'App header') : null,
    U.safe ? h('div', { class: 'ovsafe bot' }, 'Chat and buttons') : null);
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
    pace: () => { const d = st.chasesOut - st.expected; return { l: 'Chase pace', v: `${st.chasesOut} of ${st.expected}`, s: d === 0 ? 'on pace' : d > 0 ? `${d} ahead` : `${-d} behind` }; },
    last: () => ({ l: 'Last chase', v: `${st.dry} spots ago` }),
    gw: () => ({ l: 'Giveaway', v: '128 entered', s: 'preview' }),
  };
  const shown = WIDGETS.filter(([k]) => W[k].on && (k !== 'fiar' || fiarShows(W.fiar, st)));
  if (T.style === 'ticker') {
    // one strip of chips under the header; positions don't apply
    stage.append(h('div', { class: 'ovticker' }, ...shown.map(([k]) => { const c = info[k](); return h('span', { class: 'chip' + (c.hot ? ' hot' : '') }, c.l + ' · ', h('b', {}, c.v), c.s ? ' ' + c.s : ''); })));
  } else {
    for (const [k] of shown) {
      const c = info[k]();
      const el = h('div', { class: 'ovw w-' + k + (c.hot ? ' hot' : ''), style: `left:${W[k].x}%;top:${W[k].y}%`, title: 'Drag to move' },
        h('div', { class: 'l' }, c.l), h('div', { class: 'v' }, c.v, c.s ? h('span', { class: 's' }, ' ' + c.s) : null), c.extra || null);
      drag(el, stage, (x, y) => { W[k].x = x; W[k].y = y; save(false); });
      stage.append(el);
    }
  }

  const left = h('div', { class: 'card ovleft' },
    h('div', { class: 'row' }, h('b', { style: 'font-size:15px' }, 'Preview'), h('span', { class: 'note' }, '9:16 stream'), h('span', { style: 'flex:1' }),
      seg(U.tier, TIERS.map(t => [t, t]), v => { U.tier = v; ctx.render(); })),
    stage,
    h('div', { class: 'ovctl' },
      h('label', { class: 'lab' }, 'Numbers from', sel(set ? set.id : '', sets.map(s => [s.id, s.name || 'Untitled set']), v => { U.setId = v; ctx.render(); })),
      h('label', { class: 'lab ovdry' }, `Spots since the last chase: ${U.dry}`, h('input', { type: 'range', min: 0, max: Math.max(20, (st.fair || 10) * 2), value: U.dry, oninput: e => { U.dry = +e.target.value; ctx.render(); } })),
      chk(U.safe, v => { U.safe = v; ctx.render(); }, 'Show where Whatnot\'s header and chat sit'),
      h('div', { class: 'note' }, T.style === 'ticker' ? 'The ticker sits in one strip under the header.' : 'Drag the info boxes to place them. Keep them clear of the header and chat.')));

  // ---------- settings ----------
  const tplBar = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', {}, 'Template'), h('span', { style: 'flex:1' }),
      O.def === tplId ? h('span', { class: 'ovpill' }, 'Default') : h('button', { class: 'btn small', onclick: () => { O.def = tplId; save(); toast('Default overlay set'); } }, 'Make default')),
    h('div', { class: 'row', style: 'margin-top:6px' },
      sel(tplId, O.tOrder.map(id => [id, O.templates[id].name]), v => { U.tpl = v; ctx.render(); }, { style: 'flex:1;min-width:140px', 'aria-label': 'Template' }),
      h('button', { class: 'btn small', title: 'New template', onclick: () => { U.tpl = addTemplate(db); persist(); ctx.render(); } }, '+ New'),
      h('button', { class: 'btn small', onclick: () => { U.tpl = addTemplate(db, T); persist(); ctx.render(); } }, 'Duplicate'),
      h('button', { class: 'btn small', onclick: () => { const n = prompt('Template name', T.name); if (n && n.trim()) { T.name = n.trim().slice(0, 40); save(); } } }, 'Rename'),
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

  const wRows = WIDGETS.map(([k, label]) => {
    const w = W[k];
    const extra = [];
    if (k === 'odds' && w.on) extra.push(h('span', { class: 'note' }, 'Show as'), seg(w.fmt, [['odds', oddsText(st.p, 'odds') === '—' ? '1 in 9' : oddsText(st.p, 'odds')], ['pct', oddsText(st.p, 'pct') === '—' ? '11%' : oddsText(st.p, 'pct')]], v => { w.fmt = v; save(); }));
    if (k === 'fiar' && w.on) extra.push(h('span', { class: 'note' }, 'Show'), sel(w.when, [['near', 'When a chase is nearly due'], ['always', 'Always']], v => { w.when = v; save(); }),
      w.when === 'near' ? h('span', { class: 'note' }, 'within') : null,
      w.when === 'near' ? h('input', { class: 'txt', type: 'number', min: 0, max: 20, value: w.within, style: 'width:54px', 'aria-label': 'Spots from fair', onchange: e => { w.within = Math.max(0, Math.min(20, parseInt(e.target.value, 10) || 0)); save(); } }) : null,
      w.when === 'near' ? h('span', { class: 'note' }, `spot${+w.within === 1 ? '' : 's'} of fair`) : null);
    return h('div', { class: 'ovwrow' },
      chk(w.on, v => { w.on = v; save(); }, label),
      extra.length ? h('div', { class: 'row ovwsub' }, ...extra) : null);
  });
  const fiarNote = W.fiar.on && W.fiar.when === 'near' ? h('div', { class: 'note' }, fiarShows(W.fiar, st) ? `In the preview F.I.A.R. is showing: ${st.dry} spots dry, fair is ~${st.fair}.` : `In the preview F.I.A.R. is hidden until ${Math.max(0, (st.fair || 0) - (+W.fiar.within || 0))} spots dry. Move the slider to try it.`) : null;
  const infoCard = h('div', { class: 'card' },
    h('div', { class: 'row' }, h('b', {}, 'On-screen info'), h('span', { style: 'flex:1' }), h('button', { class: 'btn small', onclick: () => { for (const [k] of WIDGETS) { W[k].x = W0[k].x; W[k].y = W0[k].y; } save(); } }, 'Reset positions')),
    h('div', { class: 'note' }, 'Live from the set during the show, so the numbers are exact.'),
    ...wRows, fiarNote,
    h('div', { class: 'lab', style: 'margin-top:8px' }, 'Style'),
    h('div', { class: 'ovstyles' }, ...STYLES.map(([v, l]) => h('button', { class: 'ovsty s-' + v + (T.style === v ? ' on' : ''), onclick: () => { T.style = v; save(); } }, h('span', { class: 'sw', 'aria-hidden': 'true' }), l))));

  const runCard = h('div', { class: 'card' },
    h('b', {}, 'During the show'),
    h('div', { class: 'row', style: 'margin-top:6px' }, h('span', { class: 'note' }, 'Mode'), seg(T.mode, [['surprise', 'Surprise set'], ['auction', 'Auction']], v => { T.mode = v; save(); })),
    T.mode === 'auction' ? chk(T.pinOnHold, v => { T.pinOnHold = v; save(); }, 'Pin the item I hold up (never while an auction is running)') : null,
    h('label', { class: 'lab' }, `Outline turns on at ${T.tuning.onPct}% match`, h('input', { type: 'range', min: 50, max: 90, step: 5, value: T.tuning.onPct, onchange: e => { T.tuning.onPct = +e.target.value; save(); } })),
    h('div', { class: 'row' }, h('span', { class: 'note' }, 'Fall-off when you put it down'), seg(T.tuning.fall, [['fast', 'Fast'], ['normal', 'Normal'], ['slow', 'Slow']], v => { T.tuning.fall = v; save(); })),
    chk(T.tuning.hands, v => { T.tuning.hands = v; save(); }, 'Hands in front of the outline (only when it\'s sure)'),
    h('div', { class: 'note' }, 'Turn the overlay on, and copy the link for OBS, in the SetShark Studio extension\'s Overlay tab.'));

  return h('div', { class: 'ovpage' }, left, h('div', { class: 'ovright' }, tplBar, fxCard, infoCard, runCard));
}

// Drag an info box inside the stage; reports its new top-left corner as % of the stage.
function drag(el, stage, done) {
  let sx, sy, ox, oy, moved = false, down = false;
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); down = true; try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const r = el.getBoundingClientRect(), s = stage.getBoundingClientRect();
    sx = e.clientX; sy = e.clientY; ox = r.left - s.left; oy = r.top - s.top; moved = false; el.classList.add('dragging');
  });
  el.addEventListener('pointermove', e => {
    if (!down) return;
    const s = stage.getBoundingClientRect();
    const x = Math.max(0, Math.min(s.width - el.offsetWidth, ox + e.clientX - sx)), y = Math.max(0, Math.min(s.height - el.offsetHeight, oy + e.clientY - sy));
    el.style.left = (x / s.width * 100) + '%'; el.style.top = (y / s.height * 100) + '%'; moved = true;
  });
  const up = () => {
    if (!down) return; down = false;
    el.classList.remove('dragging');
    if (!moved) return;
    done(Math.round(parseFloat(el.style.left) * 10) / 10, Math.round(parseFloat(el.style.top) * 10) / 10);
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  // keyboard: arrow keys nudge the box
  el.tabIndex = 0;
  el.addEventListener('keydown', e => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return;
    e.preventDefault();
    const x = Math.max(0, Math.min(95, parseFloat(el.style.left) + d[0])), y = Math.max(0, Math.min(95, parseFloat(el.style.top) + d[1]));
    el.style.left = x + '%'; el.style.top = y + '%'; done(x, y);
  });
}
