// Dev helper: npx tsx scripts/pdf2md.ts "notes.pdf" > notes.md
// Uses the same converter as the app so PDF import can be checked from the terminal.
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pagesToMarkdown, type PdfPage } from '../src/pdf/convert';

const file = process.argv[2];
const doc = await pdfjs.getDocument({
  data: new Uint8Array(fs.readFileSync(file)),
  fontExtraProperties: true,
  verbosity: 0,
}).promise;

const pages: PdfPage[] = [];
for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  await page.getOperatorList();
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const items: PdfPage['items'] = [];
  for (const it of tc.items) {
    if (!('str' in it)) continue;
    let name = '';
    try { name = (page.commonObjs.get(it.fontName) as { name?: string }).name ?? ''; } catch { /* font not loaded */ }
    const t = it.transform;
    items.push({
      str: it.str, x: t[4], y: t[5], w: it.width,
      size: Math.hypot(t[2], t[3]),
      bold: /bold|black|heavy|semibold|demi/i.test(name),
      eol: it.hasEOL,
    });
  }
  pages.push({ items, width: vp.width, height: vp.height });
}
process.stdout.write(pagesToMarkdown(pages, path.basename(file, '.pdf')));
