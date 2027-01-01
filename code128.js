// Code 128 barcodes (set B for text, set C for runs of digits), drawn as SVG. Read by phone cameras,
// USB scanners and Chrome's BarcodeDetector, and prints sharp on 203 DPI thermal labels.
const P = ['212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131','211412','211214','211232','2331112'];
const START_B = 104, START_C = 105, CODE_B = 100, CODE_C = 99, STOP = 106;

// Symbol values for a string: set C for even runs of 4+ digits (shorter barcode), set B otherwise.
export function code128Values(text) {
  const s = String(text);
  for (const ch of s) { const c = ch.charCodeAt(0); if (c < 32 || c > 126) throw new Error('Barcode text must be plain letters, digits and symbols.'); }
  const vals = [];
  const digitRun = i => { let j = i; while (j < s.length && s[j] >= '0' && s[j] <= '9') j++; return j - i; };
  let set = null, i = 0;
  while (i < s.length) {
    const run = digitRun(i);
    const useC = run >= 4 && (i === 0 || i + run === s.length ? run >= 4 : run >= 6);
    if (useC) {
      const n = run - (run % 2);
      if (set === null) vals.push(START_C); else if (set !== 'C') vals.push(CODE_C);
      set = 'C';
      for (let k = 0; k < n; k += 2) vals.push(+s.substr(i + k, 2));
      i += n;
    } else {
      if (set === null) vals.push(START_B); else if (set !== 'B') vals.push(CODE_B);
      set = 'B';
      vals.push(s.charCodeAt(i) - 32); i++;
    }
  }
  let sum = vals[0];
  for (let k = 1; k < vals.length; k++) sum += vals[k] * k;
  vals.push(sum % 103, STOP);
  return vals;
}
// Bar/space widths in modules, quiet zones not included.
export function code128Widths(text) { return code128Values(text).flatMap(v => [...P[v]].map(Number)); }
// SVG of the bars. height in user units; module = width of the thinnest bar (2 dots on a 203 DPI label is safe).
export function code128Svg(text, { module = 2, height = 60, quiet = 10 } = {}) {
  const w = code128Widths(text);
  const total = w.reduce((a, b) => a + b, 0) + quiet * 2;
  let x = quiet, rects = '';
  w.forEach((n, i) => { if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${n}" height="${height}"/>`; x += n; });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" width="${total * module}" height="${height}" preserveAspectRatio="none" shape-rendering="crispEdges">${rects}</svg>`;
}
export const code128Modules = text => code128Widths(text).reduce((a, b) => a + b, 0) + 20;
