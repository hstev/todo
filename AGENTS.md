# Hoy

Personal daily task list with time tracking. Vanilla JS + Vite. All state lives in `localStorage`. No backend, no framework, no TypeScript.

## Commands

```bash
npm install
npm run dev      # http://localhost:5173
npm run build
npm run preview
```

Node 18+ (`.nvmrc` pins 24, also used by CI). `vite.config.js` uses `base: './'` so the build can be served from a subdirectory.

## Deploy

`.github/workflows/pages.yml` builds on every push to `main` and deploys `dist/` to GitHub Pages. Repo setting required once: Settings → Pages → Source: **GitHub Actions**. Keep the `actions/*` majors current (old majors run on deprecated Node runtimes).

There is no test runner. Verify UI changes in the browser: create, rename, complete, delete/restore, timer/focus, comments, settings, midnight archive (or toggle visibility after changing the date), JSON/PDF export.

## Layout

| Path | Role |
|---|---|
| `src/main.js` | Entry: CSS + `mount()` |
| `src/app.js` | Hash routes, HTML templates, events |
| `src/store.js` | Domain logic and persistence |
| `src/format.js` | Dates, durations, `escapeHtml` |
| `src/i18n/` | `en.js` / `es.js` dictionaries |
| `src/pdf.js` | Hand-rolled PDF (no library) |
| `src/icons.js` | Inline SVGs |
| `src/style.css` | Tokens + light/dark |
| `public/og-image.png` | Social preview (1200×630), copied to the build root |
| `docs/` | `banner.svg` (README) and `og-image.svg` (source of the preview PNG) |

Keep domain logic in `store.js`. Keep rendering and DOM events in `app.js`. Do not introduce React, a component library, or a state library.

## State

Storage key: `hstev-todo:v1`. Do not rename it or change the persisted shape without a migration that still reads the current key.

```
settings: { name, dailyReset, carryOver, theme, locale }
lastResetDate: "YYYY-MM-DD"
tasks: Task[]          // today, including soft-deleted
archive: { date, archivedAt, tasks }[]
series: { id, title, every, start, until, lastSpawned }[]   // repeating tasks
```

`loadRaw` fills defaults for missing fields and drops `dayLog` and `settings.dailyGoalHours`, left over from the removed daily goal.

A task has `id`, `title`, `completed`, timestamps (`createdAt`, `updatedAt`, `completedAt`, `deletedAt`), `timeSpentMs`, `timerStartedAt`, `comments[]`, `day` (the day it belongs to; older tasks without it fall back to the day of `createdAt`, see `taskDay`), `carriedFrom` (original day once carried over), `pinned` and `seriesId`. `loadRaw` fills these with defaults. Comments are `{ id, text, createdAt, updatedAt }` (max 280 chars in the UI).

Invariants:

- Only one timer runs at a time; `startTimer` settles every other task.
- Delete is soft (`deletedAt`). No confirm dialog. Restore from `#/deleted`.
- `#/deleted` can also delete permanently (`purgeTask`, `purgeDeleted`: only soft-deleted tasks in `tasks`; archive stays). No dialog either: the button arms on the first click and acts on the second; it disarms after 4 s or on navigation.
- Empty titles are ignored. Trim before save.
- `resetTasks` clears today + deleted; archive stays.
- `purgeDay(date)` permanently removes one past day (archive entries for that date and live tasks whose `taskDay` is that date). Never today. Data offers it per day with the same two-click arming as `#/deleted`.
- The order of `tasks` is the display order. `moveTask` (drag & drop) reorders it; `togglePin` moves a newly pinned task to the top; `rollOver` puts pinned and just-carried tasks first when it carries something.
- `dailyReset` defaults to off for new installs (saved settings keep their value).
- If `dailyReset` is on and the calendar day changed, archive today (settle timers) and start empty. This runs on load and through `handleDayChange()` in `app.js`, which `tick()` polls every second (plus `visibilitychange` and a midnight timeout). Do not rely on the timeout alone: browsers fire it hours late after sleep or in background tabs. `handleDayChange()` also re-renders when the reset is off, so day groups update.
- Stopping a timer folds the running interval into `timeSpentMs` through `settleTimer` (pure; also used by export).
- If `dailyReset` is off, tasks stay in `tasks` across days. Home and Data group them by `taskDay(task)` (`activeTasksByDay`, `historyDays` in `store.js`); archived days keep their `date`.
- `maybeResetDay()` runs `rollOver()` on every load and day change (idempotent): it drops ended series, moves carried tasks to today (`day = today`, `carriedFrom` keeps the first day) and creates today's repeat occurrences. With `dailyReset` on, carried tasks are not archived.
- `shouldCarry`: never deleted or completed tasks; pinned tasks always; others only with `carryOver` (default on). Occurrences of a live series never carry (the next occurrence replaces them); once the series ends or is stopped, only its newest occurrence does.
- A series repeats every `every` days from `start` until `until` (inclusive, or forever). A count end is stored as an `until` date. Renaming an occurrence renames the series. `clearRepeat` removes the series but leaves `seriesId` on existing tasks. `resetTasks` also clears `series`.

## UI

Hash routes: `#/`, `#/focus/:id`, `#/deleted`, `#/data`, `#/settings`. The old Spanish paths (`#/foco/:id`, `#/eliminados`, `#/datos`, `#/ajustes`) are rewritten in place by `upgradeLegacyHash()`; keep that map so saved links keep working.

A running timer always redirects to focus. Escape on the focus screen pauses and returns home. The focus title must never push the timer or buttons off screen: it starts at a size picked by length (`focusTitleSize`), `fitFocusTitle()` shrinks it to the free room (after render, resize and comment updates), and below 14px it scrolls on its own.

Render by replacing `#app` innerHTML, except:

- Settings: applying theme/locale must not wipe the form.
- Focus: comment list updates in place so the composer and scroll position survive.
- Focus: the title is editable in place (click or Enter on the `h1` opens a textarea; Enter or blur saves through `renameTask(..., false)`, Escape cancels; line breaks become spaces), then `fitFocusTitle()` runs again. A short warning above the comment composer says not to store passwords or sensitive data.

The nav hides Deleted when it is empty and Data when there is no task at all (`hasHistory`), unless that page is the open one. `#/deleted` with an empty trash (after restoring or purging the last task, or opened directly) redirects to `#/`.

Home shows a day heading per group only when there is more than one day. Open tasks follow the stored order, done tasks go below; carried ones show "since {date}" instead of the relative time. Row options (drag handle, play, pin, repeat, delete) sit in the same cell as the date info (`.meta-swap`) and replace it on hover or focus, on touch screens too. Drag uses pointer events on the handle (mouse and touch) within one day's list; Alt + ArrowUp/ArrowDown on the handle moves one place. The repeat button opens an inline editor (`repeatEditor`, every N days; ends never / after N times / on a date). Tasks with comments get a toggle that expands them read-only in the row (no timer needed); editing comments stays in focus. An eye toggle shows the full title under the row; it only appears when the title input is cut off (`markTruncatedTitles()` after render and on resize) or is already open.

Event delegation via `data-action`. Always `escapeHtml` user text. Prefer CSS variables already in `style.css` (`--bg`, `--ink`, `--accent`, …) and `[data-theme]`.

## i18n

Never hardcode user-visible copy. Use `t('dot.path')` and `{n}` / `{date}` placeholders.

`en.js` and `es.js` must stay key-for-key in sync. To add a language: create `src/i18n/xx.js`, register it in `dictionaries`, and add a `localeChoices` entry.

`locale: 'system'` follows `navigator.languages` (first matching `en` or `es`, else `en`).

## SEO / link previews

`index.html` holds the static `<title>`, description, Open Graph and Twitter tags. They use absolute URLs on `https://hstev.github.io/todo/`; update them if the site moves. Social sites do not accept SVG, so after editing `docs/og-image.svg` re-export it to `public/og-image.png` at 1200×630.

## PDF

Exports and the copy button list newest first. Data's copy button puts the stand-up text on the clipboard (`dailyText` in `app.js`: today, then yesterday or the last day with tasks; one `- [x] title (1h 20m)` line per task, comments as sub-bullets). The PDF uses the same line format for every day once, newest first (today always on top), with no separate history section; deleted tasks stay out. It downloads as `todo-<name>-<YYYY-MM-DD>.pdf` (name slugged, left out when empty; `pdfFileName`). The JSON export sorts `tasks` by day and `archive` by date, both descending; tasks keep their creation order within a day.

`src/pdf.js` encodes WinAnsi itself. Items support `indent`, `hang` (continuation indent for wrapped lines) and `{ pageBreak: true }`. Do not add a PDF dependency for export. Keep ASCII-safe fallbacks for characters the encoder cannot represent.

## Style of change

Match the existing modules: ESM, small functions, no classes. Do not add dependencies, a bundler plugin, or a test stack unless the task needs them. Update this file when you change architecture, storage, routes, or i18n rules.
