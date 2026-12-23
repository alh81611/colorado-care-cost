// Positioned text and horizontal ruling lines from a PDF, using pdf.js. The caller passes in the pdf.js module, so
// the same code runs in a browser and in Node.

const THIN = 2.5; // a drawn box at most this tall is a line. Taller boxes are not used: some PDFs shade each text line
const MIN_RULE = 20; // shorter horizontal strokes are underlines or bullets, not table borders
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** Horizontal lines drawn on a page (table borders), as {rule: true, x, y, w} in the same space as the text. */
function rules(OPS, { fnArray, argsArray }) {
  const painted = new Set([OPS.stroke, OPS.closeStroke, OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke,
    OPS.closeFillStroke, OPS.closeEOFillStroke]);
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const out = [];
  const add = (x0, x1, y) => { if (x1 - x0 >= MIN_RULE) out.push({ rule: true, x: x0, y, w: x1 - x0 }); };
  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) { if (stack.length) ctm = stack.pop(); } // pdf.js also ignores an unmatched restore
    else if (fn === OPS.transform) ctm = mul(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (args[0]) ctm = mul(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) { if (stack.length) ctm = stack.pop(); }
    else if (fn === OPS.constructPath && painted.has(args[0]) && args[2]) {
      const [a, b, c, d] = args[2];
      const pts = [[a, b], [c, d], [a, d], [c, b]].map(([x, y]) => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]]);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (y1 - y0 <= THIN) add(x0, x1, (y0 + y1) / 2);
    }
  });
  return out;
}

/**
 * pages: one array per page of text pieces {str, x, y, w, h} followed by ruling lines {rule: true, x, y, w}.
 * A page whose content cannot be parsed for lines raises; it is not silently returned without them.
 */
export async function pdfPages(pdfjs, bytes) {
  const task = pdfjs.getDocument({ data: bytes, useSystemFonts: true });
  try {
    const doc = await task.promise;
    const pages = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      pages.push([
        ...items.filter((i) => i.str).map((i) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height })),
        ...rules(pdfjs.OPS, await page.getOperatorList()),
      ]);
    }
    if (!pages.some((p) => p.some((i) => i.str))) throw new Error('This PDF has no text in it. It may be a scan.');
    return pages;
  } finally {
    await task.destroy();
  }
}
