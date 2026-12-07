import { listSheets, saveSheet, deleteSheet, newId, storageAvailable, type Sheet, type SheetOrigin } from './store';
import { titleFromMarkdown } from './markdown';
import { h, icons, toast, openDialog, relativeDate } from './ui';
import sampleSource from '../samples/hed1202.md?raw';

const ORIGIN_LABEL: Record<SheetOrigin, string> = { pdf: 'PDF', md: 'Markdown', paste: 'Pasted', sample: 'Sample' };
const ACCEPT = '.pdf,.md,.markdown,.txt,application/pdf,text/markdown,text/plain';

export async function createSheet(source: string, origin: SheetOrigin, fileName?: string): Promise<Sheet> {
  const now = Date.now();
  let title = titleFromMarkdown(source, fileName);
  // Two files with the same heading (e.g. versions of one cheat sheet) are told apart by file name.
  if (fileName && fileName !== title && (await listSheets()).some((s) => s.title === title)) title = `${title} (${fileName})`;
  const sheet: Sheet = { id: newId(), title, source, origin, created: now, opened: now };
  await saveSheet(sheet);
  return sheet;
}

async function importFile(file: File, status: (msg: string) => void): Promise<Sheet> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const base = file.name.replace(/\.[^.]+$/, '');
  if (isPdf) {
    status('Opening PDF…');
    const { pdfToMarkdown } = await import('./pdf/extract');
    const md = await pdfToMarkdown(file, (p, n) => status(`Reading page ${p} of ${n}…`));
    return createSheet(md, 'pdf', base);
  }
  if (!/\.(md|markdown|txt)$/i.test(file.name) && !file.type.startsWith('text/')) {
    throw new Error('Zen Mode reads PDF, Markdown (.md) and plain text (.txt) files.');
  }
  const text = await file.text();
  if (!text.trim()) throw new Error('That file is empty.');
  return createSheet(text, 'md', base);
}

function download(sheet: Sheet) {
  const name = (sheet.title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'notes').slice(0, 80) + '.md';
  const url = URL.createObjectURL(new Blob([sheet.source], { type: 'text/markdown;charset=utf-8' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function mountLibrary(app: HTMLElement, go: (hash: string) => void): Promise<() => void> {
  document.title = 'Zen Mode · calm reading for revision notes';
  window.scrollTo(0, 0);

  const persistent = await storageAvailable();
  const open = (s: Sheet) => go(`#/read/${s.id}`);

  // ---------- Add notes ----------
  const fileInput = h('input', { type: 'file', accept: ACCEPT, class: 'visually-hidden', id: 'file-input', tabindex: '-1' });
  const status = h('p', { class: 'drop-status', role: 'status', 'aria-live': 'polite' });
  const chooseBtn = h('button', { class: 'btn primary', type: 'button' }, 'Choose a file');
  const drop = h('div', { class: 'drop' },
    h('div', { class: 'drop-icon', html: icons.upload }),
    h('p', { class: 'drop-title' }, 'Drop your notes here'),
    h('p', { class: 'drop-sub' }, 'PDF, Markdown (.md) or plain text'),
    chooseBtn,
    status,
    fileInput,
  );

  let busy = false;
  async function handleFile(file: File | undefined) {
    if (!file || busy) return;
    busy = true;
    drop.classList.add('busy');
    status.classList.remove('error');
    try {
      const sheet = await importFile(file, (m) => (status.textContent = m));
      status.textContent = '';
      open(sheet);
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'Something went wrong reading that file.';
      status.classList.add('error');
    } finally {
      busy = false;
      drop.classList.remove('busy');
      fileInput.value = '';
    }
  }

  chooseBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => handleFile(fileInput.files?.[0]));
  drop.addEventListener('dragover', (e) => {
    e.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', (e) => {
    if (!drop.contains(e.relatedTarget as Node)) drop.classList.remove('over');
  });
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    void handleFile(e.dataTransfer?.files?.[0]);
  });

  const pasteArea = h('textarea', {
    class: 'paste',
    rows: 7,
    placeholder: '# My notes\n\n## Topic one\n\n**Term** - definition…',
    'aria-label': 'Paste your notes',
  });
  const pasteBtn = h('button', { class: 'btn primary', type: 'button' }, 'Open in Zen Mode');
  pasteBtn.addEventListener('click', async () => {
    const text = pasteArea.value;
    if (!text.trim()) {
      pasteArea.focus();
      toast('Paste some notes first.');
      return;
    }
    open(await createSheet(text, 'paste'));
  });
  const paste = h('details', { class: 'paste-box' },
    h('summary', {}, 'Or paste your notes as text'),
    pasteArea,
    h('div', { class: 'row end' }, pasteBtn),
  );

  const sampleBtn = h('button', { class: 'linkish', type: 'button' }, 'Try a sample sheet');
  sampleBtn.addEventListener('click', async () => open(await createSheet(sampleSource, 'sample')));

  // ---------- Saved sheets ----------
  const list = h('ul', { class: 'sheets' });
  const listSection = h('section', { class: 'lib-section', 'aria-labelledby': 'saved-h' },
    h('h2', { id: 'saved-h', class: 'lib-h' }, 'Your sheets'),
    list,
  );

  async function renderList() {
    const sheets = await listSheets();
    listSection.hidden = sheets.length === 0;
    list.replaceChildren(
      ...sheets.map((s) => {
        const words = s.source.split(/\s+/).filter(Boolean).length;
        const mins = Math.max(1, Math.round(words / 200));
        const menuBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': `Options for ${s.title}`, 'aria-haspopup': 'true', 'aria-expanded': 'false', html: icons.more });
        const menu = h('div', { class: 'menu', role: 'menu', hidden: true },
          h('button', { type: 'button', role: 'menuitem', onclick: () => rename(s) }, 'Rename'),
          h('button', { type: 'button', role: 'menuitem', onclick: () => edit(s) }, 'Edit text'),
          h('button', { type: 'button', role: 'menuitem', onclick: () => download(s) }, 'Export .md'),
          h('button', { type: 'button', role: 'menuitem', class: 'danger', onclick: () => remove(s) }, 'Delete'),
        );
        const closeMenu = () => {
          menu.hidden = true;
          menuBtn.setAttribute('aria-expanded', 'false');
        };
        menuBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const willOpen = menu.hidden;
          document.querySelectorAll<HTMLElement>('.menu').forEach((m) => (m.hidden = true));
          document.querySelectorAll('[aria-haspopup]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
          menu.hidden = !willOpen;
          menuBtn.setAttribute('aria-expanded', String(willOpen));
          if (willOpen) (menu.firstElementChild as HTMLElement).focus();
        });
        menu.addEventListener('click', closeMenu);
        menu.addEventListener('keydown', (e) => {
          const items = [...menu.querySelectorAll<HTMLElement>('button')];
          const i = items.indexOf(document.activeElement as HTMLElement);
          if (e.key === 'Escape') { closeMenu(); menuBtn.focus(); }
          else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
        });
        return h('li', { class: 'sheet-row' },
          h('a', { class: 'sheet-link', href: `#/read/${s.id}` },
            h('span', { class: 'sheet-icon', html: icons.file }),
            h('span', { class: 'sheet-text' },
              h('span', { class: 'sheet-title' }, s.title),
              h('span', { class: 'sheet-meta' }, `${ORIGIN_LABEL[s.origin]} · ${mins} min read · opened ${relativeDate(s.opened)}`),
            ),
          ),
          h('div', { class: 'sheet-actions' }, menuBtn, menu),
        );
      }),
    );
  }

  async function rename(s: Sheet) {
    const input = h('input', { class: 'field', type: 'text', value: s.title, 'aria-label': 'Sheet name', maxlength: 120 });
    const name = await openDialog<string>((close) => {
      const save = () => close(input.value.trim());
      input.addEventListener('keydown', (e) => e.key === 'Enter' && save());
      setTimeout(() => input.select());
      return {
        title: 'Rename sheet',
        body: input,
        actions: [
          h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Cancel'),
          h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save'),
        ],
      };
    });
    if (name) {
      await saveSheet({ ...s, title: name });
      await renderList();
    }
  }

  async function edit(s: Sheet) {
    const area = h('textarea', { class: 'field editor', rows: 18, 'aria-label': 'Notes in Markdown', spellcheck: 'false' });
    area.value = s.source;
    const text = await openDialog<string>((close) => ({
      title: `Edit "${s.title}"`,
      body: h('div', {},
        h('p', { class: 'hint' }, '# title · ## section · ### subsection · **Term** - definition · > tip box'),
        area,
      ),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Cancel'),
        h('button', { class: 'btn primary', type: 'button', onclick: () => close(area.value) }, 'Save'),
      ],
    }));
    if (text !== null && text.trim()) {
      await saveSheet({ ...s, source: text });
      await renderList();
      toast('Saved.');
    }
  }

  async function remove(s: Sheet) {
    const yes = await openDialog<boolean>((close) => ({
      title: 'Delete this sheet?',
      body: h('p', {}, `"${s.title}" will be removed from this browser. This can't be undone. Export it first if you might want it again.`),
      actions: [
        h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Keep it'),
        h('button', { class: 'btn danger-fill', type: 'button', onclick: () => close(true) }, 'Delete'),
      ],
    }));
    if (yes) {
      await deleteSheet(s.id);
      await renderList();
      toast('Sheet deleted.');
    }
  }

  const closeMenus = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest('.sheet-actions')) {
      document.querySelectorAll<HTMLElement>('.menu').forEach((m) => (m.hidden = true));
      document.querySelectorAll('[aria-haspopup]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    }
  };
  document.addEventListener('click', closeMenus);

  // ---------- Page ----------
  const page = h('main', { class: 'library', id: 'main' },
    h('header', { class: 'lib-head' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark', html: icons.lamp }), 'Zen Mode'),
      h('h1', { class: 'lib-title' }, 'Read your notes one idea at a time.'),
      h('p', { class: 'lib-lede' },
        'Add a cheat sheet or revision notes and Zen Mode turns them into one calm page. The paragraph in the middle of the screen stays lit; everything else fades.',
      ),
    ),
    h('section', { class: 'lib-section', 'aria-label': 'Add notes' }, drop, paste, h('p', { class: 'sample-line' }, 'No notes to hand? ', sampleBtn)),
    listSection,
    h('footer', { class: 'lib-foot' },
      h('p', {},
        persistent
          ? 'No account, no sign-up. Your notes are saved only in this browser on this device, and nothing is uploaded.'
          : "No account, no sign-up. This browser is blocking storage (private mode?), so sheets will be forgotten when you close the tab.",
      ),
      h('p', { class: 'keys' }, 'In the reader: ', h('kbd', {}, 'F'), ' full screen · ', h('kbd', {}, 'D'), ' focus dimming · ', h('kbd', {}, '+'), ' ', h('kbd', {}, '−'), ' text size'),
    ),
  );
  app.replaceChildren(page);
  await renderList();

  return () => document.removeEventListener('click', closeMenus);
}
