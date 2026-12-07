// Turns positioned PDF text into Markdown that the reader understands.
// Pure functions only, so it can be tested in Node without a browser.

export interface PdfItem {
  str: string;
  x: number;
  y: number; // baseline, PDF units (grows upward)
  w: number;
  size: number;
  bold: boolean;
  eol: boolean;
}

export interface PdfPage {
  items: PdfItem[];
  width: number;
  height: number;
}

interface Seg { text: string; bold: boolean; x: number; xe: number }
interface Line {
  page: number;
  y: number;
  x: number;
  xe: number;
  size: number;
  segs: Seg[];
}

type Block =
  | { kind: 'h'; level: number; segs: Seg[] }
  | { kind: 'p'; segs: Seg[]; bullet?: string }
  | { kind: 'table'; rows: string[][] };

const BULLET = /^\s*([•●▪◦‣∙○■□➢➤►✓✔–—*-])\s+/;
const ORDERED = /^\s*(\d{1,2}[.)]|\(?[a-h]\)|\(?[ivx]{1,4}\))\s+/;
const round = (n: number, step = 0.5) => Math.round(n / step) * step;

function textOf(segs: Seg[]): string {
  return segs.map((s) => s.text).join('');
}

function mode(values: Map<number, number>): number {
  let best = 0, bestN = -1;
  for (const [v, n] of values) if (n > bestN) { best = v; bestN = n; }
  return best;
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Group items into visual lines, keeping the PDF's own stream order (which is column order for most exports). */
function buildLines(pages: PdfPage[]): Line[] {
  const lines: Line[] = [];
  pages.forEach((page, pi) => {
    let cur: Line | null = null;
    for (const it of page.items) {
      if (!it.str) continue;
      const tol = Math.max(2, it.size * 0.35);
      const sameRow = cur && Math.abs(cur.y - it.y) <= tol;
      const jumpedBack = cur && it.x < cur.xe - it.size * 1.5;
      if (!cur || !sameRow || jumpedBack) {
        if (!it.str.trim()) continue; // never start a line with whitespace
        cur = { page: pi, y: it.y, x: it.x, xe: it.x + it.w, size: it.size, segs: [] };
        lines.push(cur);
      } else {
        const gap = it.x - cur.xe;
        const last = cur.segs[cur.segs.length - 1];
        if (gap > it.size * 0.15 && last && !/\s$/.test(last.text) && !/^\s/.test(it.str)) {
          cur.segs.push({ text: ' ', bold: last.bold && it.bold, x: cur.xe, xe: it.x });
        }
      }
      cur.segs.push({ text: it.str, bold: it.bold, x: it.x, xe: it.x + it.w });
      cur.xe = Math.max(cur.xe, it.x + it.w);
      if (it.str.trim()) cur.size = Math.max(cur.size, it.size);
    }
  });
  for (const l of lines) {
    // Trim trailing whitespace segments.
    while (l.segs.length && !l.segs[l.segs.length - 1].text.trim()) l.segs.pop();
  }
  return lines.filter((l) => textOf(l.segs).trim());
}

/** Drop page numbers and running headers/footers that repeat on most pages. */
function dropFurniture(lines: Line[], pages: PdfPage[]): Line[] {
  const n = pages.length;
  const key = (l: Line) => textOf(l.segs).trim().toLowerCase().replace(/\d+/g, '#');
  const counts = new Map<string, Set<number>>();
  for (const l of lines) {
    const k = key(l);
    if (!counts.has(k)) counts.set(k, new Set());
    counts.get(k)!.add(l.page);
  }
  return lines.filter((l) => {
    const t = textOf(l.segs).trim();
    const h = pages[l.page].height;
    const nearEdge = l.y < h * 0.08 || l.y > h * 0.94;
    if (nearEdge && /^(page\s*)?\d+(\s*(of|\/)\s*\d+)?$/i.test(t)) return false;
    if (n >= 3 && nearEdge && counts.get(key(l))!.size >= Math.ceil(n * 0.6)) return false;
    return true;
  });
}

/** Split a line into table cells where there are wide horizontal gaps. */
function cells(l: Line): string[] {
  const out: string[] = [];
  let cur = '';
  let prevEnd = -Infinity;
  for (const s of l.segs) {
    if (!s.text.trim()) continue;
    if (cur && s.x - prevEnd > l.size * 1.8) { out.push(cur.trim()); cur = ''; }
    cur += (cur && !/\s$/.test(cur) && s.x - prevEnd > l.size * 0.15 ? ' ' : '') + s.text;
    prevEnd = s.xe;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function escapeMd(t: string): string {
  return t
    .replace(/\\/g, '\\\\')
    .replace(/([*_`[\]<>|])/g, '\\$1');
}

function renderSegs(segs: Seg[]): string {
  // Merge neighbouring runs with the same weight (whitespace joins either side).
  const runs: { text: string; bold: boolean }[] = [];
  for (const s of segs) {
    const isSpace = !s.text.trim();
    const last = runs[runs.length - 1];
    if (last && (last.bold === s.bold || isSpace)) last.text += s.text;
    else runs.push({ text: s.text, bold: s.bold && !isSpace });
  }
  return runs
    .map((r) => {
      const t = escapeMd(r.text);
      if (!r.bold || !/[\p{L}\p{N}]/u.test(r.text)) return t;
      const m = t.match(/^(\s*)(.*?)(\s*)$/s)!;
      return `${m[1]}**${m[2]}**${m[3]}`;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function joinSegs(a: Seg[], b: Seg[]): Seg[] {
  const at = textOf(a);
  const bt = textOf(b);
  if (/[A-Za-z]-$/.test(at) && /^[a-z]/.test(bt)) {
    // Undo end-of-line hyphenation ("know-\nledge").
    const last = a[a.length - 1];
    return [...a.slice(0, -1), { ...last, text: last.text.replace(/-$/, '') }, ...b];
  }
  const last = a[a.length - 1];
  return [...a, { text: ' ', bold: last.bold && b[0].bold, x: 0, xe: 0 }, ...b];
}

export function pagesToMarkdown(pages: PdfPage[], fallbackTitle: string): string {
  let lines = dropFurniture(buildLines(pages), pages);
  if (!lines.length) return '';

  // Body size = the size most characters are set in.
  const sizeChars = new Map<number, number>();
  for (const l of lines) {
    const k = round(l.size);
    sizeChars.set(k, (sizeChars.get(k) ?? 0) + textOf(l.segs).length);
  }
  const body = mode(sizeChars);

  // Normal gap between lines inside a paragraph.
  const gaps: number[] = [];
  const widths: number[] = [];
  for (let i = 1; i < lines.length; i++) {
    const a = lines[i - 1], b = lines[i];
    if (a.page === b.page && Math.abs(a.x - b.x) < body && round(a.size) === body && round(b.size) === body) {
      const g = a.y - b.y;
      if (g > 0 && g < body * 3) gaps.push(g);
    }
  }
  for (const l of lines) if (round(l.size) === body) widths.push(l.xe - l.x);
  const lineGap = median(gaps) || body * 1.25;
  const sortedGaps = [...gaps].sort((a, b) => a - b);
  const p75 = sortedGaps[Math.floor(sortedGaps.length * 0.75)] ?? lineGap;
  const breakGap = Math.max(p75 * 1.08, lineGap + 1);
  const fullWidth = (() => {
    const s = [...widths].sort((a, b) => a - b);
    return s[Math.floor(s.length * 0.8)] || 300;
  })();

  // Heading sizes, biggest first.
  const headingSizes = [...sizeChars.keys()].filter((s) => s >= body * 1.15).sort((a, b) => b - a);
  const biggest = headingSizes[0];
  const biggestLines = lines.filter((l) => round(l.size) === biggest);
  const first = biggestLines[0];
  const hasTitle =
    !!first && first.page === 0 && first.y > pages[0].height * 0.75 &&
    (biggestLines.length <= 3 || biggestLines.every((l) => l === first || l.page !== 0));
  if (hasTitle && biggestLines.length > 1) {
    // Running headers that repeat the title on later pages are noise.
    const stem = textOf(first.segs).trim().slice(0, 24).toLowerCase();
    lines = lines.filter((l) => l === first || round(l.size) !== biggest || l.page === 0 ||
      !textOf(l.segs).trim().toLowerCase().startsWith(stem));
  }
  const sizeLevel = (s: number): number => {
    const i = headingSizes.indexOf(round(s));
    if (i < 0) return 0;
    const lvl = hasTitle ? i + 1 : i + 2;
    return Math.min(lvl, 3);
  };
  const boldHeadingLevel = Math.min(3, Math.max(2, (hasTitle ? headingSizes.length : headingSizes.length + 1) + 1));

  const isAllBold = (l: Line) => l.segs.every((s) => s.bold || !s.text.trim());

  const blocks: Block[] = [];
  let title: Seg[] | null = null;
  let prev: Line | null = null;

  const lastBlock = () => blocks[blocks.length - 1];

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const t = textOf(l.segs).trim();
    const lvl = sizeLevel(l.size);
    const gapAbove = prev && prev.page === l.page ? prev.y - l.y : Infinity;
    const brokeAbove = !prev || gapAbove > breakGap || gapAbove < 0 || prev.page !== l.page;
    const next = lines[i + 1];
    const gapBelow = next && next.page === l.page ? l.y - next.y : Infinity;
    const brokeBelow = !next || gapBelow > breakGap || gapBelow < 0 || next.page !== l.page;

    // Size-based headings (merge a heading that wraps onto two lines).
    if (lvl > 0) {
      const lb = lastBlock();
      if (lvl === 1 && !title) {
        title = l.segs;
      } else if (lvl === 1 && title && prev && sizeLevel(prev.size) === 1 && gapAbove < body * 3) {
        title = joinSegs(title, l.segs);
      } else if (lb && lb.kind === 'h' && lb.level === lvl && prev && sizeLevel(prev.size) === lvl && gapAbove > 0 && gapAbove < l.size * 1.6) {
        lb.segs = joinSegs(lb.segs, l.segs);
      } else {
        blocks.push({ kind: 'h', level: Math.max(2, lvl), segs: l.segs });
      }
      prev = l;
      continue;
    }

    // Bold standalone short lines are subheadings.
    if (isAllBold(l) && t.length <= 90 && !/[.,;]$/.test(t) && brokeAbove && (brokeBelow || (next && !isAllBold(next)))) {
      const nextIsBoldCont = next && isAllBold(next) && !brokeBelow;
      if (!nextIsBoldCont) {
        blocks.push({ kind: 'h', level: boldHeadingLevel, segs: l.segs });
        prev = l;
        continue;
      }
    }

    // Table rows: several cells separated by wide gaps, on consecutive lines.
    const c = cells(l);
    if (c.length >= 2) {
      const lb = lastBlock();
      if (lb && lb.kind === 'table' && !brokeAbove) {
        lb.rows.push(c);
        prev = l;
        continue;
      }
      const nc = next ? cells(next) : [];
      if (nc.length >= 2 && !brokeBelow) {
        blocks.push({ kind: 'table', rows: [c] });
        prev = l;
        continue;
      }
    } else {
      // A wrapped table cell: glue onto the matching column of the last row.
      const lb = lastBlock();
      if (lb && lb.kind === 'table' && prev && !brokeAbove && l.x > prev.x + body) {
        const row = lb.rows[lb.rows.length - 1];
        row[row.length - 1] += ' ' + t;
        prev = l;
        continue;
      }
    }

    const bm = t.match(BULLET);
    const om = t.match(ORDERED);
    const lb = lastBlock();
    const prevText = prev ? textOf(prev.segs).trim() : '';
    const prevShort = prev ? prev.xe - prev.x < fullWidth * 0.7 : true;
    const prevEnds = /[.!?:)"”]$/.test(prevText);
    // A "Term" line wrapping onto "- definition" looks like a dash bullet; only trust a dash after a real break.
    const dashCont = bm && /[-–—]/.test(bm[1]) && !brokeAbove && !prevEnds && !(lb && lb.kind === 'p' && lb.bullet);
    const startsItem = !!(bm || om) && !dashCont;
    const columnJump = prev && (prev.page !== l.page || gapAbove < 0);

    let newPara = !lb || lb.kind !== 'p' || startsItem;
    if (!newPara && prev) {
      if (columnJump) newPara = prevEnds || prevShort;
      else if (gapAbove > breakGap) newPara = true;
      else if (prevShort && prevEnds) newPara = true;
    }

    if (newPara) {
      let segs = l.segs;
      let bullet: string | undefined;
      if (startsItem) {
        const m = (bm ?? om)!;
        bullet = bm ? '-' : `${/\d/.test(m[1]) ? m[1].replace(/\D/g, '') : '1'}.`;
        segs = stripPrefix(segs, m[0].length);
      }
      blocks.push({ kind: 'p', segs, bullet });
    } else if (lb && lb.kind === 'p') {
      lb.segs = joinSegs(lb.segs, l.segs);
    }
    prev = l;
  }

  // A single level-2 line above many level-3 headings is a subtitle, not a section: lift the sections up.
  const count = (lvl: number) => blocks.filter((b) => b.kind === 'h' && b.level === lvl).length;
  if (count(2) <= 1 && count(3) >= 2) {
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.kind !== 'h') continue;
      if (b.level === 2) blocks[i] = { kind: 'p', segs: b.segs };
      else b.level = 2;
    }
  }

  const out: string[] = [];
  out.push(`# ${title ? renderSegs(title).replace(/\*\*/g, '') : escapeMd(fallbackTitle)}`);
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind === 'h') {
      out.push(`${'#'.repeat(b.level)} ${renderSegs(b.segs).replace(/\*\*/g, '')}`);
    } else if (b.kind === 'table') {
      if (b.rows.length < 2) {
        out.push(b.rows[0].map(escapeMd).join(' · '));
        continue;
      }
      const w = Math.max(...b.rows.map((r) => r.length));
      const row = (r: string[]) => '| ' + Array.from({ length: w }, (_, k) => escapeMd(r[k] ?? '')).join(' | ') + ' |';
      out.push([row(b.rows[0]), '|' + ' --- |'.repeat(w), ...b.rows.slice(1).map(row)].join('\n'));
    } else {
      let text = renderSegs(b.segs);
      if (!b.bullet) text = text.replace(/^(#{1,6}\s|>\s?|[-+*]\s|\d+[.)]\s)/, '\\$1');
      if (b.bullet) {
        // Keep list items of one list together (no blank line between them).
        const prevB = blocks[i - 1];
        const line = `${b.bullet} ${text}`;
        if (prevB && prevB.kind === 'p' && prevB.bullet) out[out.length - 1] += '\n' + line;
        else out.push(line);
      } else {
        out.push(text);
      }
    }
  }
  return out.join('\n\n') + '\n';
}

function stripPrefix(segs: Seg[], n: number): Seg[] {
  const out: Seg[] = [];
  let left = n;
  for (const s of segs) {
    if (left <= 0) { out.push(s); continue; }
    if (s.text.length <= left) { left -= s.text.length; continue; }
    out.push({ ...s, text: s.text.slice(left) });
    left = 0;
  }
  return out.length ? out : [{ text: '', bold: false, x: 0, xe: 0 }];
}
