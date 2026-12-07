// Browser side of PDF import: pdf.js reads text + font info, convert.ts rebuilds Markdown.
// Loaded lazily so the reader never pays for pdf.js.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { pagesToMarkdown, type PdfPage } from './convert';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export class PdfImportError extends Error {}

export async function pdfToMarkdown(
  file: File,
  onProgress?: (page: number, total: number) => void,
): Promise<string> {
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, fontExtraProperties: true, verbosity: 0 });
  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'PasswordException') throw new PdfImportError('This PDF is password-protected. Remove the password and try again.');
    throw new PdfImportError("This file couldn't be opened as a PDF.");
  }

  const pages: PdfPage[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(p, doc.numPages);
      const page = await doc.getPage(p);
      await page.getOperatorList(); // loads fonts so we can tell bold from regular
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items: PdfPage['items'] = [];
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        let name = '';
        try {
          name = (page.commonObjs.get(it.fontName) as { name?: string } | undefined)?.name ?? '';
        } catch { /* font not available */ }
        const t = it.transform;
        items.push({
          str: it.str,
          x: t[4],
          y: t[5],
          w: it.width,
          size: Math.hypot(t[2], t[3]),
          bold: /bold|black|heavy|semibold|demi/i.test(name),
          eol: it.hasEOL,
        });
      }
      pages.push({ items, width: vp.width, height: vp.height });
      page.cleanup();
    }
  } finally {
    void task.destroy();
  }

  const fallback = file.name.replace(/\.pdf$/i, '');
  const md = pagesToMarkdown(pages, fallback);
  const words = md.replace(/^#.*$/m, '').trim().split(/\s+/).filter(Boolean).length;
  if (words < 5) {
    throw new PdfImportError(
      "This PDF has no selectable text, so it's probably a scan or photo. Zen Mode can only read PDFs with real text for now.",
    );
  }
  return md;
}
