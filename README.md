<div align="center">

<img src="./public/images/labsync-brand.png" alt="LabSync" width="140" style="border-radius: 20px;" />

# LabSync

**Real-time code diagnostics for college programming labs.**

Diagnose every student’s code. Before they even raise a hand.

[Live Demo](https://labsyncc.vercel.app) · [Task Board](TASKS.md) · [Report Bug](https://github.com/Aazhs/labsync/issues) · [Request Feature](https://github.com/Aazhs/labsync/issues)

</div>

---

## What is LabSync?

LabSync combines a zero-setup browser IDE with **real-time diagnostic intelligence** — automatically classifying student code errors (Syntax → Logic → Conceptual) so professors can help every student in the room immediately.

In a typical 60-student programming lab, the professor has no idea who's stuck, who's idle, and who's copying. LabSync changes that with:

- **Real-time error classification** — every student error is categorized (Syntax → Logic → Conceptual) before it reaches the professor
- **AI-guided hints** — asks *"what happens when i reaches 5?"* instead of giving the answer
- **Live instructor dashboard** — a prioritized help queue with diagnosis already attached

> **Philosophy:** Remove guesswork, not the teacher.

---

## Features

| Feature | Description |
|---|---|
| **Zero-Setup Cloud IDE** | Students open a link and start coding. No compilers, no config. |
| **Live Code Sync** | Follow Mode mirrors the professor's editor to every student. |
| **AI Lab Assistant** | Guided Socratic hints — never spoon-feeds answers. |
| **Instructor Dashboard** | Real-time queue of stuck students with classified error diagnosis. |
| **Error Classification Engine** | Three-tier diagnosis: Syntax → Logic → Conceptual. |
| **Class Insights** | Live completion totals, help requests, and groups of students with the same latest-run error. |
| **Academic Integrity** | Parser-based similarity checks against current lab snapshots, with matched source excerpts for instructor review. |
| **Faculty Studio** | Teacher-only digital whiteboard at `/studio`: boards and pages, pen/highlighter/shapes/text, LaTeX equations, paper backgrounds, autosave with offline recovery, presentation mode, PNG/PDF/JSON export. |

---

## Screenshots

### Landing Page
![Landing page with feature grid and stats](public/images/ide-preview.jpg)

### Instructor Dashboard
![Dashboard with student monitoring and error heatmap](public/images/dashboard-preview.jpg)

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | [Next.js 16](https://nextjs.org) (App Router) |
| **Language** | TypeScript |
| **Editor** | [Monaco Editor](https://microsoft.github.io/monaco-editor/) |
| **State** | [Zustand](https://zustand-demo.pmnd.rs/) |
| **Styling** | CSS Custom Properties + Tailwind v4 |
| **Code Execution** | [Judge0 CE API](https://judge0.com/) |
| **Auth & Realtime** | [Supabase](https://supabase.com/) (Auth, Postgres, Realtime) |
| **AI Hints** | Gemini API / OpenAI API / rule-based fallback |
| **Deployment** | [Vercel](https://vercel.com) (free tier) |

---

## Getting Started

### Prerequisites

- Node.js 18+
- npm or pnpm

### Installation

```bash
# Clone the repo
git clone https://github.com/aarshpatel1/labsync.git
cd labsync

# Install dependencies
npm install

# Start dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables (Optional)

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

| Variable | Purpose | Required |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | **Yes, for real labs** — without it LabSync runs in single-browser demo mode |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key | **Yes, for real labs** |
| `JUDGE0_API_URL` | Code execution engine | No — defaults to `https://ce.judge0.com` (free, no key needed) |
| `JUDGE0_API_KEY` | Private Judge0 key | No — only for a private/paid Judge0 instance |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Gemini hints and on-demand visualiser drawings | No |
| `GEMINI_DRAWING_MODEL` | Optional model override for drawings | No |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | Alternative AI provider | No |
| `LABSYNC_LOCAL_EXEC` | `true` runs code with your local compilers instead of Judge0 | No — **development only**, ignored in production builds |

> **Zero-Config Execution:** Out of the box, LabSync executes code (Python, C, C++, Java, JS) on Judge0's public cloud. Student code is never executed on the LabSync server itself.

### Running real labs (Supabase)

Without Supabase, LabSync runs in **demo mode**: labs, teacher accounts and students live in one browser's localStorage, so it's only useful for trying the product. To run a real class:

1. Create a project at [supabase.com](https://supabase.com) and copy the URL and anon key into `.env.local`.
2. Open the SQL editor and run [`supabase/schema.sql`](supabase/schema.sql). It is safe to re-run and upgrades older LabSync schemas.
3. Under **Authentication → URL Configuration**, add your site URL (e.g. `http://localhost:3000`) so email confirmation links work.
4. For a quick demo, turn off **Authentication → Sign In / Providers → Email → Confirm email**, so teacher accounts work immediately without a confirmation email.
5. Add the same two variables in **Vercel → Project Settings → Environment Variables** and redeploy. `NEXT_PUBLIC_` values are baked in at build time, so a redeploy is required.

Updates are pushed over Supabase Realtime. If a network blocks websockets (common on college Wi-Fi), each screen falls back to checking every 2 seconds, so nothing waits for a refresh.

How access works:

- **Teachers** sign up with an `@mitaoe.ac.in` email and a password (Supabase Auth). Only they can create labs, and only the creator can pause, stop, broadcast or see a lab's students.
- **Students** have no accounts. They join with the 6-digit code, their name and PRN, and receive a private per-seat token. Re-joining with the same PRN reuses their seat, e.g. after switching computers.
- Students' code, run results, raised hands and "done" status stream to the instructor dashboard in real time.

---

## Faculty Studio

Faculty Studio is a whiteboard for teaching, built into LabSync. Teachers open it with the **Faculty Studio** button in the dashboard header (or `/studio`); students and signed-out visitors are sent to `/login`.

| Area | What it does |
|---|---|
| **Boards** | Board list with create, rename, duplicate and delete (with confirmation). Each board has pages you can add, rename, duplicate, delete, drag to reorder and preview as thumbnails. |
| **Tools** | Select, pan, pen, pencil, highlighter, eraser, shapes, text, laser pointer and equation, each with its own remembered colour, size, opacity, fill, outline and stroke preset (Precise / Balanced / Smooth). |
| **Equations** | LaTeX editor with a live MathJax 4 SVG preview, loaded only when opened. Equations are stored as images that keep their LaTeX, so they can be edited again. |
| **Backgrounds** | Plain, dots, grid, ruled and dark (chalkboard) per page. Patterns stay aligned when zooming and panning and are included in exports. |
| **Shortcuts** | V, P, B, H, E, R, T, L, Q for tools, hold Space to pan, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z redo, Delete, PageUp/PageDown for pages and `?` for the full list. Shortcuts never fire while typing. |
| **Saving** | Every change goes to an IndexedDB journal first, and the stroke being drawn is saved every 500 ms. Pages sync about 2 s after editing stops (never while the pointer moves), with retry and backoff. The status shows Saved, Saving, Offline or Conflict. If a page was changed elsewhere, you choose which version to keep, and unsaved work is offered back after a crash or reload. |
| **Presenting** | Full-screen, read-only presentation with page indicator, arrow keys / PageUp / PageDown, Esc to exit, laser pointer and an optional pen. |
| **Export** | PNG of the current page (1x, 2x, 3x), a PDF with one page per board page, and a JSON backup that can be imported back (validated before import). |

**Storage.** With Supabase configured, boards are saved in the `studio_boards` and `studio_pages` tables from [`supabase/schema.sql`](supabase/schema.sql). Only the owning teacher can read or change them (RLS plus `is_institution_teacher()`), and nothing is public. Pages are saved only through `save_studio_page(page_id, expected_revision, content)`, which checks ownership, shape, a ~2 MB size limit and the revision, and can safely be retried. In demo mode, boards are kept in this browser's IndexedDB.

**Code layout.** The data model and shared contracts are in `src/lib/studio/model.ts`. Storage, autosave, pages, boards and export are in `src/lib/studio/*Manager.ts`, `backends.ts` and `studioDb.ts`. The workspace UI is in `src/components/studio/`. The drawing engine (Konva canvas, store, tools, renderer) is in `src/components/studio/canvas/` and `src/lib/studio/`, and the workspace reaches it through `src/lib/studio/host.ts`.

Run the studio tests with `npm run test:studio`. MathJax is copied to `public/mathjax/` automatically by `predev` / `prebuild`.

---

## Project Structure

```
src/
├── app/
│   ├── page.tsx              # Landing page
│   ├── layout.tsx            # Root layout + metadata
│   ├── globals.css           # Design system (dark + light mode)
│   ├── ide/page.tsx          # Student IDE page
│   ├── dashboard/page.tsx    # Instructor dashboard
│   ├── studio/               # Faculty Studio: board list + /studio/[boardId] workspace
│   └── api/
│       ├── execute/route.ts  # Code execution API
│       └── hint/route.ts     # AI hint generation API
├── components/
│   ├── CodeEditor.tsx        # Monaco editor wrapper
│   ├── IDEHeader.tsx         # Header with run, settings, theme toggle
│   ├── IDESidebar.tsx        # Activity bar
│   ├── OutputPanel.tsx       # Terminal output + problems
│   ├── AIHintPanel.tsx       # AI assistant chat
│   └── StatusBar.tsx         # Bottom status bar
├── lib/
│   ├── store.ts              # Zustand state management
│   ├── classifier.ts         # Error classification engine
│   ├── studio/               # Faculty Studio data model, storage, autosave, export
│   └── theme.ts              # Dark/light theme hook
└── public/
    ├── favicon.svg
    ├── logo.png
    └── images/
```

---

## How a Lab Session Works

1. Student opens the zero-setup cloud IDE — no local installation required
2. Professor begins in **Follow Mode** — code mirrors into every student's reference pane
3. Lab shifts to **Practice Mode** — students code independently
4. When a student hits an error, the classification engine tags it — Syntax, Logic, or Conceptual
5. The AI assistant offers a guided hint — prompting reasoning, not spoon-feeding
6. If unresolved, the issue escalates to the professor's dashboard with the diagnosis attached

### Teacher demo class

**Try the live demo** signs in as the shared demo teacher and opens a ready-made C++ lab, *Arrays and searching*, with eight sample students. They're in different states: asked for help, stuck on a syntax or logic error, coding, and done. Select a student and choose **Open student view**, or use the name buttons along the top. That opens the student's editor in a new tab, with their code and help status, and edits there show up on the dashboard live. Any teacher can open the same class with **C++ demo class**. A student's view opens only in the browser that created the class. Demo labs older than two hours are ended when a new one is created.

### Class insights and academic integrity

Open **Class insights** on the instructor dashboard to see how many students marked themselves done, who needs help, and which errors are recurring in students’ latest runs. Select a student to inspect their current editor snapshot.

Open **Academic integrity** to compare code from students in the selected lab. The scan discounts built-in templates and the lab’s starter and latest shared instructor code. It shows candidate matches with side-by-side excerpts. **Live monitoring** refreshes the scan when code changes while this view is open. Similarity can come from common approaches to the same assignment, so review the code and context before drawing conclusions. Review status is saved in the current browser.

---

## Deployment

### Vercel (Recommended)

1. Push to GitHub
2. Import project at [vercel.com/new](https://vercel.com/new)
3. Vercel auto-detects Next.js — no config needed
4. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (and optionally `GEMINI_API_KEY`) in Settings → Environment Variables
5. Deploy

> **Free tier is sufficient.** API routes run as serverless functions — no separate backend needed.

---

## Design System

LabSync uses CSS custom properties for theming with **dark** and **light** modes:

- **Dark mode:** True black `#080808` backgrounds, warm amber `#d4943a` accents
- **Light mode:** Warm ivory `#faf8f5` backgrounds, deeper amber `#b87d2f` accents
- **Typography:** Inter (UI) + JetBrains Mono (code)
- **Motion:** Expo easing curves, scroll-triggered reveal animations

Toggle between modes using the ☀️/🌙 button in the nav bar.

---

## Contributing

Contributions are welcome! Please check out [TASKS.md](TASKS.md) for open bugs, requested features, and priorities. To propose a change, open an issue or submit a pull request.

---

## License

Distributed under the MIT License. See `LICENSE` for more information.

---

<div align="center">

**LabSync** · Diagnostic intelligence for college programming labs

</div>


### Animated examples in the IDE

Set `GEMINI_API_KEY` on the server, then open **Visualise → Animate with Gemini**. The selected file supplies the source for a worked example. Gemini chooses a layout and describes source-linked operations. LabSync animates those operations locally, so students can pause, step backward, and replay without another model request. The default animation model is `gemini-3.1-flash-lite` (fast enough for class); set `GEMINI_DRAWING_MODEL` to override it.

**Play run** records the program with the current standard input in C, C++, Java, JavaScript, or Python. This view shows captured values and program output. The recorder captures up to 120 steps and displays a bounded selection of variables and collection elements.
