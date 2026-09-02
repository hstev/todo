# Hoy

Personal daily task list with time tracking. Vanilla JS + Vite. All state lives in `localStorage`. No backend, no framework, no TypeScript.

## Commands

```bash
npm install
npm run dev      # http://localhost:5173
npm run build
npm run preview
```

Node 18+. `vite.config.js` uses `base: './'` so the build can be served from a subdirectory.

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

Keep domain logic in `store.js`. Keep rendering and DOM events in `app.js`. Do not introduce React, a component library, or a state library.

## State

Storage key: `hstev-todo:v1`. Do not rename it or change the persisted shape without a migration that still reads the current key.

```
settings: { name, dailyReset, theme, locale }
lastResetDate: "YYYY-MM-DD"
tasks: Task[]          // today, including soft-deleted
archive: { date, archivedAt, tasks }[]
```

A task has `id`, `title`, `completed`, timestamps (`createdAt`, `updatedAt`, `completedAt`, `deletedAt`), `timeSpentMs`, `timerStartedAt`, and `comments[]`. Comments are `{ id, text, createdAt, updatedAt }` (max 280 chars in the UI).

Invariants:

- Only one timer runs at a time; `startTimer` settles every other task.
- Delete is soft (`deletedAt`). No confirm dialog. Restore from `#/eliminados`.
- Empty titles are ignored. Trim before save.
- `resetTasks` clears today + deleted; archive stays.
- If `dailyReset` is on and the calendar day changed, archive today (settle timers) and start empty. This runs on load, `visibilitychange`, and a midnight timeout.

## UI

Hash routes (Spanish paths; keep them): `#/`, `#/foco/:id`, `#/eliminados`, `#/datos`, `#/ajustes`.

A running timer always redirects to focus. Escape on the focus screen pauses and returns home.

Render by replacing `#app` innerHTML, except:

- Settings: applying theme/locale must not wipe the form.
- Focus: comment list updates in place so the composer and scroll position survive.

Event delegation via `data-action`. Always `escapeHtml` user text. Prefer CSS variables already in `style.css` (`--bg`, `--ink`, `--accent`, …) and `[data-theme]`.

## i18n

Never hardcode user-visible copy. Use `t('dot.path')` and `{n}` / `{date}` placeholders.

`en.js` and `es.js` must stay key-for-key in sync. To add a language: create `src/i18n/xx.js`, register it in `dictionaries`, and add a `localeChoices` entry.

`locale: 'system'` follows `navigator.languages` (first matching `en` or `es`, else `en`).

## PDF

`src/pdf.js` encodes WinAnsi itself. Do not add a PDF dependency for export. Keep ASCII-safe fallbacks for characters the encoder cannot represent.

## Style of change

Match the existing modules: ESM, small functions, no classes. Do not add dependencies, a bundler plugin, or a test stack unless the task needs them. Update this file when you change architecture, storage, routes, or i18n rules.
