import { marked } from 'marked';
import DOMPurify from 'dompurify';

marked.setOptions({ gfm: true, breaks: false });

export interface Section {
  id: string;
  label: string;
  el: HTMLElement;
}

export function titleFromMarkdown(src: string, fallback = 'Untitled notes'): string {
  const m = src.match(/^\s*#\s+(.+?)\s*#*\s*$/m);
  const raw = m ? m[1] : src.split('\n').find((l) => l.trim())?.trim() ?? '';
  const clean = raw.replace(/[*_`]/g, '').replace(/\\(.)/g, '$1').trim().slice(0, 120);
  return clean || fallback;
}

function slug(text: string, used: Set<string>): string {
  const base =
    text
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || 'section';
  let id = base;
  let n = 2;
  while (used.has(id)) id = `${base}-${n++}`;
  used.add(id);
  return id;
}

const MARKS = /^(\d+(?:\.\d+)?)\s*marks?$/i;

/** "1 · Cultures, Hofstede · 61.5 marks" → number, title and marks pill. */
function decorateSectionTitle(h: HTMLElement): string {
  const text = h.textContent ?? '';
  const parts = text.split(/\s+·\s+/);
  if (parts.length < 2) return text.trim();
  let num = '';
  let marks = '';
  if (/^\d{1,3}$/.test(parts[0].trim())) num = parts.shift()!.trim();
  if (parts.length > 1 && MARKS.test(parts[parts.length - 1].trim())) marks = parts.pop()!.trim();
  if (!num && !marks) return text.trim();
  const title = parts.join(' · ');
  h.textContent = '';
  if (num) {
    const n = document.createElement('span');
    n.className = 'sec-num';
    n.textContent = num;
    h.append(n);
  }
  const t = document.createElement('span');
  t.className = 'sec-title';
  t.textContent = title;
  h.append(t);
  if (marks) {
    const m = document.createElement('span');
    m.className = 'sec-marks';
    m.textContent = marks;
    h.append(' ', m);
  }
  return `${num ? num + ' · ' : ''}${title}${marks ? ` (${marks})` : ''}`;
}

const BLOCK_SELECTOR = 'h1, h2, h3, h4, h5, h6, p, li, tr, blockquote, pre, aside.tip';

export interface Rendered {
  root: HTMLElement;
  sections: Section[];
  blocks: HTMLElement[];
}

export function renderSheet(src: string): Rendered {
  const html = marked.parse(src, { async: false }) as string;
  const root = document.createElement('div');
  root.innerHTML = DOMPurify.sanitize(html, { USE_PROFILES: { html: true } });

  // Links open outside the reader.
  root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
  });

  // "Term - definition": show the spaced hyphen as an en dash.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest('code, pre')) continue;
    if (n.nodeValue?.includes(' - ')) n.nodeValue = n.nodeValue.replace(/ - /g, ' – ');
  }

  // Wide tables scroll inside their own box instead of the page.
  root.querySelectorAll('table').forEach((t) => {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    t.replaceWith(wrap);
    wrap.append(t);
  });

  // Blockquotes are tip boxes; so are plain paragraphs that open with "Tip", "Note", "Remember"...
  root.querySelectorAll('blockquote').forEach((b) => b.classList.add('tip'));
  root.querySelectorAll<HTMLParagraphElement>(':scope > p').forEach((p) => {
    const first = p.firstElementChild;
    if (first?.tagName === 'STRONG' && p.firstChild === first && /^(exam\s+)?(tip|note|remember|warning|key point)s?\b/i.test(first.textContent ?? '')) {
      const aside = document.createElement('aside');
      aside.className = 'tip';
      p.replaceWith(aside);
      aside.append(p);
    }
  });

  // Headings get ids; the shallowest level used at least twice becomes the "Jump to" list.
  const used = new Set<string>();
  const headings = [...root.querySelectorAll<HTMLElement>('h2, h3')];
  const level = headings.filter((h) => h.tagName === 'H2').length >= 2 ? 'H2' : 'H3';
  const sections: Section[] = [];
  for (const h of headings) {
    const label = decorateSectionTitle(h);
    h.id = slug(label, used);
    if (h.tagName === level) sections.push({ id: h.id, label, el: h });
  }
  root.querySelectorAll<HTMLElement>('h1').forEach((h) => (h.id = slug(h.textContent ?? 'title', used)));

  // Readable blocks: the outermost matching element (a <p> inside a <li> belongs to the <li>).
  const blocks: HTMLElement[] = [];
  root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR).forEach((el) => {
    const parent = el.parentElement?.closest(BLOCK_SELECTOR);
    if (parent && root.contains(parent)) return;
    if (!el.textContent?.trim()) return;
    el.classList.add('blk');
    blocks.push(el);
  });

  return { root, sections, blocks };
}
