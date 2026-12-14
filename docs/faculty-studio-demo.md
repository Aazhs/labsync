# Faculty Studio: demo checklist and audit

## Demo checklist (about 5 minutes)

Before the demo: `npm install`, then `npm run dev`. Sign in as a teacher (in demo mode, use the demo teacher account on `/login`). Use a 1280x720 or 1920x1080 window.

1. **Entry.** In the dashboard header, click **Faculty Studio** (next to **New lab**). The board list opens.
2. **Board.** Click **New board** and name it "Linked Lists - Week 3".
3. **Draw.** Pen (`P`): draw a node box and arrow. Highlighter (`H`): mark a word. Shapes (`R`): draw a rectangle. Text (`T`): type `Node* next;`.
4. **Settings.** Change the pen colour and size, switch to the highlighter and back, and show that each tool remembers its own settings. Switch the stroke preset between Precise, Balanced and Smooth.
5. **Undo.** Erase (`E`) a stroke, then press `Ctrl+Z` and `Ctrl+Shift+Z`.
6. **Equation.** Press `Q` and type `\sum_{i=1}^{n} i = \frac{n(n+1)}{2}`. Show the live preview, click **Insert**, then double-click the equation to edit it.
7. **Pages.** Add a page, set its background to **Dark**, and show the ink turns light. Drag the thumbnail to reorder, then rename and duplicate the page. Use `PageUp` / `PageDown` to switch pages.
8. **Saving.** Watch the status go Saving → Saved. Draw, then reload within a second. The recovery dialog offers the unsaved strokes back.
9. **Present.** Click **Present**. Use the arrow keys, the laser (`L`), the pen toggle, and `Esc`.
10. **Export.** Open **Export**: PNG at 2x, a PDF of the whole board, and a JSON backup. Import the backup on the board list.
11. **Help.** Press `?` to show every shortcut.

## Audit results (this branch)

| Check | Result |
|---|---|
| `npx tsc --noEmit` | Clean |
| `npm run lint` | Clean |
| `npm run test:studio` | 14 / 14 pass (data model, boards, persistence, recovery, conflicts, import validation) |
| `npm run test:visualiser` | 32 pass, 4 fail. The same 4 replay tests (Tower of Hanoi, Palindrome deque, Reverse an array, Search a rotated array) also fail on `main`, so they are not caused by this branch. |
| `npm run build` | Passes. `/studio` and `/studio/[boardId]` are built. |
| Teacher gate | Signed out → `/login?next=/studio`. After sign-in, the teacher returns to the studio. |
| Browser walkthrough at 1280x720 (demo mode) | Steps 1–11 above were all exercised. Notes: drawing, text, highlighter, eraser, undo/redo, equations (insert and re-edit), dark page with auto ink colour, PageUp/PageDown, recovery after reload, presentation, and PNG/PDF/JSON export all worked. |

## Known limitations

- **Drawing engine stand-ins.** The canvas, store, tool registry and `renderPage` are Person A's work. Until those land, `src/lib/studio/host.ts` points at working stand-ins in `src/lib/studio/mocks/`, and switching to the real engine only touches that file.
- **Not yet tested against live Supabase.** The SQL was not run against a live project from this branch, so the RLS policies still need checking with two real teacher accounts.
- **Projector.** Presentation mode has not been tested on a classroom projector.
- **Laser in presentation.** The laser is local to the presenter's screen and is not broadcast to students (see "Teacher Live Pointer" in `TASKS.md`).
