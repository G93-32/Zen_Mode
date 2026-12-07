# Zen Mode: distraction-free reader for revision notes

## What it is

Zen Mode turns any cheat sheet or set of revision notes into a calm, single-column reading page. The paragraph in the middle of the screen stays lit and everything else fades, so the reader focuses on one idea at a time while scrolling. It was first built for a HED 1202 Communication Skills II cheat sheet at Strathmore University; this version should work for any student's notes.

## Who it is for

University students revising the night before an exam who want to read their notes slowly without other things on screen. Most will use a laptop, many will use a phone.

## Core idea

- One long scrollable page, not flashcards.
- One centred text column, large readable type.
- A "reading lamp" effect: the block nearest the middle of the screen is fully visible, every other block is dimmed.
- Controls sit in a thin top bar that fades away when the user stops moving the mouse or touching the screen.

## User flow

1. The user opens the app and adds their notes (paste Markdown, upload a `.md` file, or pick a saved sheet).
2. The app renders the notes as the zen reading page.
3. The user scrolls; the lit block follows the middle of the screen.
4. They can jump to a section, change text size, start a focus timer or go full screen.
5. When they come back later, the page reopens at the same scroll position with the same settings.

## Input format

Markdown is the main format:

- `#` is the sheet title.
- `##` headings are sections (shown in the "Jump to" menu). Section titles can carry a rank or mark count, e.g. `## 1 · Cultures, Hofstede, ICC barriers · 61.5 marks`.
- `###` headings are subsections.
- Paragraphs, lists, tables and blockquotes are the readable blocks.
- `**Term** - definition` is the standard line shape; bold terms should stand out.
- A blockquote or a `> **Tip**` style line becomes a highlighted box.

Stretch: accept HTML and plain text; convert PDF to text later.

## Features (must have)

| Feature | Behaviour |
|---|---|
| Focus dimming | Every block (paragraph, list item, table row, tip box) not nearest the reading line drops to about 28% opacity. The reading line sits at 42% of the viewport height. Opacity changes fade over about 350 ms. Toggle on/off. |
| Tap to focus | Clicking or tapping a block scrolls it to the reading line. |
| Jump to topic | A dropdown listing every `##` section; picking one scrolls there. |
| Text size | A− / A+ buttons, range 15 to 26 px, default 19 px. |
| Focus timer | 25-minute focus, then a 5-minute break, shown in the bar. A small message appears when each period ends. Start/pause by clicking. |
| Full screen | Button and keyboard shortcut. Catch and show a short message if the browser refuses. |
| Idle fade | The top bar fades out after 2.5 s without mouse, touch or key input and comes back on any input. Never hide it while the dropdown is open. |
| Progress line | A 3 px line along the very top showing how far through the page the user is. |
| Memory | Save text size, focus on/off and scroll position per sheet in local storage, wrapped in try/catch; the app must still work if storage is unavailable. |
| Light and dark | Follows the system theme. |

## Keyboard shortcuts

| Key | Action |
|---|---|
| F | Full screen on/off |
| D | Focus dimming on/off |
| + / − | Text size up/down |
| Space / arrows | Normal browser scrolling |

## Design

- Mood: quiet and unhurried, like a single page under a reading lamp.
- Colours: paper white `#f7f7f5` and ink `#16181d` in light mode; `#0f1114` and `#e6e7ea` in dark mode; one indigo accent (`#3442b5` light, `#8f9bff` dark) for section headings, the progress line and active buttons; tip boxes on a pale accent tint.
- Type: Newsreader (serif) for the title and section headings, Public Sans for body text. Body line height 1.7.
- Layout: column max width 720 px, generous bottom padding (about 45% of the viewport) so the last paragraph can reach the reading line.
- Section headings have a thin rule above them and extra space.
- Buttons are pill-shaped, at least 40 px tall (44 px touch targets on phones), with a visible focus outline.
- Respect `prefers-reduced-motion`: no smooth scrolling or fades.

## Technical notes

- A static front-end app is enough: no server needed for the reading page. Vite + vanilla TypeScript or React are both fine.
- Parse Markdown with a well-known library (e.g. `marked` or `markdown-it`) and sanitise the output (e.g. DOMPurify) because users paste their own content.
- Find the lit block with a `requestAnimationFrame`-throttled scroll handler: pick the visible block whose box contains the reading line, or the closest one.
- Store each sheet in IndexedDB or local storage with an id, title, Markdown source and settings.
- Works offline once loaded (optional service worker).

## Library screen (for multiple users and sheets)

- A simple list of saved sheets with title and last-opened date.
- New sheet: paste Markdown or upload a `.md` file.
- Rename, delete (with confirmation), and export back to `.md`.
- Stretch: share a sheet by link (needs a small backend or a share-by-file option).

## Acceptance checks

- A 3-page cheat sheet (about 60 paragraphs, 9 sections, one table) renders with no layout breaks at 360 px and 1440 px wide.
- Exactly one block is lit at any time while focus is on.
- Jumping to a section lands its heading below the top bar, not under it.
- Reloading the page restores text size, focus setting and scroll position.
- The top bar fades after 2.5 s idle and returns on input.
- Timer counts 25:00 down, switches to a 5:00 break, and shows a message at each switch.
- No console errors; keyboard-only use works.

## Stretch ideas

- Flashcard mode built from the same notes: `**Term** - definition` lines become cards (term on the front, definition revealed on tap), with "Got it" / "Again" and a "not known yet" filter.
- Read-aloud using the browser's speech synthesis.
- Print view that fits the sheet onto a set number of A4 pages.

## Prompt to start in Claude Code

> Build the app described in ZEN_MODE_SPEC.md. Start with the reading page and the Markdown parser, using the sample sheet in `samples/hed1202.md` to test. Then add the library screen. Keep it a static Vite app with no backend, and check every item in "Acceptance checks" before finishing.
