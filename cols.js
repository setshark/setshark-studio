// SetShark Studio: resizable table columns. Drag a heading's right edge to change a column's width;
// double-click the edge to fit the column to its contents. Widths are remembered per table.
const KEY = k => 'ssStudio.colw.' + k;

export function resizableColumns(table, key) {
  const heads = table.tHead ? table.tHead.rows : [];
  const row = heads[heads.length - 1];
  if (!row) return;
  const ths = [...row.cells];
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY(key)) || 'null'); } catch { saved = null; }
  // A <colgroup> sets the widths (the table uses fixed layout, which reads widths from it).
  const cg = document.createElement('colgroup');
  const cols = ths.map(() => cg.appendChild(document.createElement('col')));
  table.insertBefore(cg, table.firstChild);
  const apply = ws => {
    ws.forEach((w, i) => { if (cols[i] && w) cols[i].style.width = w + 'px'; });
    const total = ws.reduce((a, b) => a + (b || 0), 0);
    if (total) { table.style.width = total + 'px'; table.style.minWidth = '0'; }
  };
  if (Array.isArray(saved) && saved.length === ths.length) apply(saved);
  const current = () => ths.map(th => Math.round(th.getBoundingClientRect().width));
  const save = ws => { try { localStorage.setItem(KEY(key), JSON.stringify(ws)); } catch { /* ignore */ } };

  // The widest content in column i: text in inputs/selects is measured with the cell's own font.
  const ctx = document.createElement('canvas').getContext('2d');
  const measure = (el, text) => { const cs = getComputedStyle(el); ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return ctx.measureText(text).width; };
  function fit(i) {
    let w = measure(ths[i], ths[i].textContent.trim()) + 28;
    for (const tr of table.tBodies[0] ? table.tBodies[0].rows : []) {
      const td = tr.cells[i]; if (!td) continue;
      const field = td.querySelector('input:not([type=checkbox]), select, textarea');
      let cw;
      if (field) cw = measure(field, field.tagName === 'SELECT' ? (field.selectedOptions[0] || {}).text || '' : field.value || field.placeholder || '') + (field.tagName === 'SELECT' ? 40 : 26);
      else cw = Math.max(td.scrollWidth, [...td.children].reduce((a, c) => a + c.getBoundingClientRect().width + 4, 0)) + 4;
      w = Math.max(w, cw);
    }
    return Math.max(40, Math.min(700, Math.ceil(w)));
  }

  ths.forEach((th, i) => {
    if (i === ths.length - 1 && !th.textContent.trim()) return;   // the delete-button column
    th.style.position = 'relative';
    const grip = document.createElement('span');
    grip.className = 'colgrip';
    grip.title = 'Drag to resize · double-click to fit';
    grip.addEventListener('click', e => e.stopPropagation());       // don't sort when grabbing the edge
    grip.addEventListener('dblclick', e => {
      e.stopPropagation(); e.preventDefault();
      const ws = current(); ws[i] = fit(i); apply(ws); save(ws);
    });
    grip.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const ws = current(); apply(ws);
      const x0 = e.clientX, w0 = ws[i];
      document.body.classList.add('colresizing');
      const move = ev => { ws[i] = Math.max(36, Math.round(w0 + ev.clientX - x0)); apply(ws); };
      const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); document.body.classList.remove('colresizing'); save(ws); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    });
    th.append(grip);
  });
}

// Forget saved widths for a table (back to the default layout).
export function resetColumns(key) { try { localStorage.removeItem(KEY(key)); } catch { /* ignore */ } }
