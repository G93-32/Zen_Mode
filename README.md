# Zen Mode

A calm, single-column reader for revision notes. Drop in a PDF or Markdown file and the paragraph in the middle of the screen stays lit while everything else fades.

**Live:** https://g93-32.github.io/Zen_Mode/

- **No accounts.** Sheets are stored in the browser (IndexedDB); settings and reading position in localStorage. Nothing is uploaded anywhere.
- **PDF import** runs entirely in the browser with pdf.js. Font sizes and bold weights are turned back into `#` / `##` headings and `**Term** - definition` lines, and wide gaps become tables. Scanned PDFs (images, no text) are rejected with a message. Any conversion slips can be fixed with **Edit text** in the library.
- Built to [ZEN_MODE_SPEC.md](ZEN_MODE_SPEC.md).

## Run

```powershell
npm install
npm run dev
```

Build a static site into `dist/` (works from any folder or GitHub Pages; a small service worker makes it work offline after the first visit):

```powershell
npm run build
```

Check how a PDF converts without the browser:

```powershell
npx tsx scripts/pdf2md.ts "path\to\notes.pdf"
```

## Reader keys

| Key | Action |
|---|---|
| F | Full screen |
| D | Focus dimming on/off |
| + / − | Text size (15–26 px) |
| Space / arrows | Scroll |

## Code map

| File | What it does |
|---|---|
| `src/reader.ts` | Reading lamp, top bar, idle fade, jump menu, text size, timer, full screen, saved position |
| `src/library.ts` | Upload/paste, saved sheets, rename, edit, export, delete |
| `src/markdown.ts` | marked + DOMPurify, section titles with marks, tip boxes, readable blocks |
| `src/pdf/convert.ts` | PDF text positions → Markdown (pure, testable in Node) |
| `src/pdf/extract.ts` | pdf.js in the browser (lazy-loaded) |
| `src/store.ts` | IndexedDB + localStorage, both failing soft |
| `src/timer.ts` | 25/5 focus timer |
