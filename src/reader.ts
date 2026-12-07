import { renderSheet } from './markdown';
import { loadSettings, storeSettings, MIN_SIZE, MAX_SIZE, type Sheet, type ReaderSettings } from './store';
import { timer, type FocusTimer } from './timer';
import { h, icons, toast, prefersReducedMotion } from './ui';

const READING_LINE = 0.42; // fraction of viewport height
const IDLE_MS = 2500;
const SCROLL_KEYS = new Set([' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);

/** Mounts the zen reading page for one sheet. Returns a cleanup function. */
export function mountReader(app: HTMLElement, sheet: Sheet): () => void {
  const settings: ReaderSettings = loadSettings(sheet.id);
  const { root, sections, blocks } = renderSheet(sheet.source);
  const cleanups: (() => void)[] = [];
  const on = <K extends keyof WindowEventMap>(t: EventTarget, type: K | string, fn: (e: any) => void, opts?: AddEventListenerOptions) => {
    t.addEventListener(type, fn, opts);
    cleanups.push(() => t.removeEventListener(type, fn, opts));
  };

  document.title = `${sheet.title} · Zen Mode`;

  // ---------- Top bar ----------
  const progress = h('div', { class: 'progress', 'aria-hidden': 'true' }, h('div', { class: 'progress-fill' }));
  const progressFill = progress.firstElementChild as HTMLElement;

  const backBtn = h('a', { class: 'btn icon', href: '#/', 'aria-label': 'Back to your sheets', title: 'Your sheets', html: icons.back });

  const jump = h('select', { class: 'jump', 'aria-label': 'Jump to section' },
    h('option', { value: '' }, sections.length ? 'Jump to…' : 'No sections'),
    ...sections.map((s) => h('option', { value: s.id }, s.label)),
  );
  if (!sections.length) jump.disabled = true;

  const smaller = h('button', { class: 'btn', type: 'button', 'aria-label': 'Smaller text', title: 'Smaller text (−)' }, 'A−');
  const bigger = h('button', { class: 'btn', type: 'button', 'aria-label': 'Larger text', title: 'Larger text (+)' }, 'A+');
  const focusBtn = h('button', { class: 'btn icon-text', type: 'button', title: 'Focus dimming (D)', html: `${icons.lamp}<span>Focus</span>` });
  const timerBtn = h('button', { class: 'btn timer', type: 'button', title: 'Start or pause the 25/5 focus timer' });
  const timerReset = h('button', { class: 'btn icon small', type: 'button', 'aria-label': 'Reset timer', title: 'Reset timer', html: icons.reset });
  const fsBtn = h('button', { class: 'btn icon', type: 'button', 'aria-label': 'Full screen', title: 'Full screen (F)', html: icons.expand });

  const bar = h('header', { class: 'bar' },
    h('div', { class: 'bar-inner' },
      h('div', { class: 'bar-group grow' }, backBtn, jump),
      h('div', { class: 'bar-group' },
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Text size' }, smaller, bigger),
        focusBtn,
        h('div', { class: 'timer-wrap' }, timerBtn, timerReset),
        fsBtn,
      ),
    ),
  );

  const article = h('article', { class: 'sheet', lang: document.documentElement.lang || 'en' });
  article.append(...root.childNodes);
  const main = h('main', { class: 'page', id: 'main' }, article);

  app.replaceChildren(progress, bar, main);
  document.body.classList.add('reading');
  cleanups.push(() => document.body.classList.remove('reading', 'bar-idle'));

  // Bar height drives top padding and the heading scroll margin.
  const ro = new ResizeObserver(() => {
    document.documentElement.style.setProperty('--bar-h', `${bar.offsetHeight}px`);
  });
  ro.observe(bar);
  cleanups.push(() => ro.disconnect());

  // ---------- Settings ----------
  const applySize = () => {
    article.style.setProperty('--fs', `${settings.size}px`);
    smaller.disabled = settings.size <= MIN_SIZE;
    bigger.disabled = settings.size >= MAX_SIZE;
  };
  const applyFocus = () => {
    article.classList.toggle('zen-on', settings.focus);
    focusBtn.setAttribute('aria-pressed', String(settings.focus));
  };
  applySize();
  applyFocus();

  // ---------- Reading lamp ----------
  let lit: HTMLElement | null = null;
  let litIndex = -1;
  let currentSection = '';
  let frame = 0;

  const lineY = () => window.innerHeight * READING_LINE;

  function findLit(): number {
    const line = lineY();
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < blocks.length; i++) {
      const r = blocks[i].getBoundingClientRect();
      if (r.height === 0) continue;
      if (r.top <= line && r.bottom >= line) return i;
      const d = r.top > line ? r.top - line : line - r.bottom;
      if (d < bestDist) {
        bestDist = d;
        best = i;
      } else if (r.top > line) {
        break; // blocks run top to bottom, so it only gets further from here
      }
    }
    return best;
  }

  function update() {
    frame = 0;
    const i = findLit();
    if (i !== litIndex) {
      lit?.classList.remove('lit');
      litIndex = i;
      lit = blocks[i] ?? null;
      lit?.classList.add('lit');
    }
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
    progressFill.style.transform = `scaleX(${ratio})`;

    // Keep the Jump menu showing the section being read.
    let sec = '';
    const line = lineY();
    for (const s of sections) {
      if (s.el.getBoundingClientRect().top <= line) sec = s.id;
      else break;
    }
    if (sec !== currentSection) {
      currentSection = sec;
      if (document.activeElement !== jump) jump.value = sec;
    }
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  on(window, 'scroll', schedule, { passive: true });
  on(window, 'resize', schedule);
  cleanups.push(() => cancelAnimationFrame(frame));

  /** Scrolls so `el` sits on the reading line (its top a little above the line). */
  function bringToLine(el: HTMLElement, offset = 14, smooth = true) {
    const r = el.getBoundingClientRect();
    const target = window.scrollY + r.top - lineY() + Math.min(offset, r.height / 2);
    window.scrollTo({ top: Math.max(0, target), behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
  }

  // Tap/click a block to bring it under the lamp.
  let downAt: { x: number; y: number } | null = null;
  on(article, 'pointerdown', (e: PointerEvent) => (downAt = { x: e.clientX, y: e.clientY }));
  on(article, 'click', (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('a, button, input, select, textarea, summary')) return;
    if (downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) return; // a drag, not a tap
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) return; // selecting text
    const blk = target.closest<HTMLElement>('.blk');
    if (blk && article.contains(blk)) bringToLine(blk);
  });

  // ---------- Saving position ----------
  let saveTimer = 0;
  let restored = false; // never overwrite the saved spot before we've scrolled back to it
  const save = () => {
    clearTimeout(saveTimer);
    if (!restored) return;
    const i = litIndex >= 0 ? litIndex : findLit();
    if (i >= 0) {
      const r = blocks[i].getBoundingClientRect();
      settings.anchor = { index: i, offset: r.top - lineY() };
    }
    settings.scrollY = window.scrollY;
    storeSettings(sheet.id, settings);
  };
  const saveSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 300);
  };
  on(window, 'scroll', saveSoon, { passive: true });
  on(window, 'pagehide', save);
  on(document, 'visibilitychange', () => document.visibilityState === 'hidden' && save());
  cleanups.push(save);

  function restore() {
    const a = settings.anchor;
    if (a && blocks[a.index]) {
      const r = blocks[a.index].getBoundingClientRect();
      window.scrollTo({ top: Math.max(0, window.scrollY + r.top - lineY() - a.offset), behavior: 'auto' });
    } else if (settings.scrollY) {
      window.scrollTo({ top: settings.scrollY, behavior: 'auto' });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    restored = true;
    update();
  }

  // ---------- Controls ----------
  function setSize(next: number) {
    next = Math.min(MAX_SIZE, Math.max(MIN_SIZE, next));
    if (next === settings.size) return;
    const anchor = lit;
    const before = anchor ? anchor.getBoundingClientRect().top : 0;
    settings.size = next;
    applySize();
    // Keep the paragraph being read where it was.
    if (anchor) window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'auto' });
    schedule();
    save();
  }
  function toggleFocus() {
    settings.focus = !settings.focus;
    applyFocus();
    save();
    toast(settings.focus ? 'Focus dimming on' : 'Focus dimming off', 1600);
  }

  on(smaller, 'click', () => setSize(settings.size - 1));
  on(bigger, 'click', () => setSize(settings.size + 1));
  on(focusBtn, 'click', toggleFocus);

  let pickedWithPointer = false;
  on(jump, 'pointerdown', () => (pickedWithPointer = true));
  on(jump, 'keydown', () => (pickedWithPointer = false));
  on(jump, 'change', () => {
    const s = sections.find((x) => x.id === jump.value);
    if (!s) return;
    s.el.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    currentSection = s.id;
    if (pickedWithPointer) jump.blur(); // let the bar fade again; keyboard users keep their place
  });

  // Full screen
  const fsEnabled = !!document.documentElement.requestFullscreen;
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (fsEnabled) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      else throw new Error('unsupported');
    } catch {
      toast("This browser won't go full screen here. Try your browser's own full-screen option.");
    }
  }
  const syncFs = () => {
    const isFs = !!document.fullscreenElement;
    fsBtn.innerHTML = isFs ? icons.shrink : icons.expand;
    fsBtn.setAttribute('aria-label', isFs ? 'Exit full screen' : 'Full screen');
    fsBtn.setAttribute('aria-pressed', String(isFs));
  };
  syncFs();
  on(fsBtn, 'click', toggleFullscreen);
  on(document, 'fullscreenchange', syncFs);

  // Timer
  const renderTimer = (t: FocusTimer) => {
    const phase = t.phase === 'focus' ? 'Focus' : 'Break';
    timerBtn.innerHTML = `${icons.timer}<span class="t-time">${t.label()}</span><span class="t-phase">${phase}</span>`;
    timerBtn.setAttribute('aria-pressed', String(t.running));
    timerBtn.setAttribute('aria-label', `${phase} timer ${t.label()}, ${t.running ? 'running. Press to pause' : 'paused. Press to start'}`);
    timerBtn.classList.toggle('is-break', t.phase === 'break');
    timerReset.hidden = t.pristine;
  };
  renderTimer(timer);
  cleanups.push(
    timer.subscribe((t, switched) => {
      renderTimer(t);
      if (switched?.to === 'break') toast('Focus time is up. Take a 5-minute break.', 7000);
      else if (switched && switched.to === null) toast('Break over. Press the timer when you are ready for the next 25 minutes.', 7000);
    }),
  );
  on(timerBtn, 'click', () => timer.toggle());
  on(timerReset, 'click', () => {
    timer.reset();
    timerBtn.focus();
  });

  // ---------- Idle fade ----------
  let idleTimer = 0;
  // Stay visible while hovered, while the Jump menu is open/focused, or while a keyboard user is in the bar.
  const barBusy = () => bar.matches(':hover') || document.activeElement === jump || !!bar.querySelector(':focus-visible');
  const goIdle = () => {
    if (window.scrollY < 8 || barBusy()) return wake();
    document.body.classList.add('bar-idle');
  };
  function wake() {
    document.body.classList.remove('bar-idle');
    clearTimeout(idleTimer);
    idleTimer = window.setTimeout(goIdle, IDLE_MS);
  }
  let tapStart: { x: number; y: number } | null = null;
  on(window, 'pointermove', (e: PointerEvent) => e.pointerType === 'mouse' && wake(), { passive: true });
  on(window, 'pointerdown', (e: PointerEvent) => {
    if (e.pointerType === 'mouse') wake();
    else tapStart = { x: e.clientX, y: e.clientY };
  }, { passive: true });
  on(window, 'pointerup', (e: PointerEvent) => {
    // A touch tap (not a scroll swipe) brings the bar back.
    if (e.pointerType !== 'mouse' && tapStart && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 10) wake();
    tapStart = null;
  }, { passive: true });
  on(window, 'keydown', (e: KeyboardEvent) => {
    if (!SCROLL_KEYS.has(e.key)) wake();
  });
  on(bar, 'focusin', wake);
  on(bar, 'focusout', wake);
  cleanups.push(() => clearTimeout(idleTimer));
  wake();

  // ---------- Keyboard shortcuts ----------
  on(window, 'keydown', (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    switch (e.key) {
      case 'f':
      case 'F':
        e.preventDefault();
        void toggleFullscreen();
        break;
      case 'd':
      case 'D':
        e.preventDefault();
        toggleFocus();
        break;
      case '+':
      case '=':
        e.preventDefault();
        setSize(settings.size + 1);
        break;
      case '-':
      case '_':
      case '−':
        e.preventDefault();
        setSize(settings.size - 1);
        break;
    }
  });

  // ---------- First paint ----------
  const ready = (document as Document & { fonts?: FontFaceSet }).fonts?.ready ?? Promise.resolve();
  let alive = true;
  cleanups.push(() => (alive = false));
  // Lay out once with the real fonts before restoring the saved position.
  void Promise.race([ready, new Promise((r) => setTimeout(r, 1200))]).then(() =>
    requestAnimationFrame(() => alive && restore()),
  );
  update();

  return () => {
    for (const fn of cleanups.reverse()) fn();
  };
}
