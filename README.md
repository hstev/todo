<p align="center">
  <img src="docs/banner.svg" alt="Hoy — a calm daily task list with time tracking" width="100%">
</p>

# Hoy

**Hoy** ("today" in Spanish) is a small, calm daily task list with built-in time tracking. Plan your day, time the work that matters, set a daily hours goal, and export a ready-to-paste stand-up summary.

**Try it:** [hstev.github.io/todo](https://hstev.github.io/todo/)

It's vanilla JavaScript on top of Vite: no framework, no backend, no account. Everything is stored in your browser's `localStorage`.

## Features

### Tasks
- **Quick capture**: type in the last row and press **Enter** to add a task.
- **Inline editing**: click a title to rename it. **Enter** saves and **Escape** cancels.
- **Soft delete**: deleting never asks for confirmation. Deleted tasks go to **Deleted**, where you can restore them, delete them forever one by one, or empty the trash. Permanent deletes need a second tap to confirm.
- **Full titles on small screens**: when a title is cut off, an eye icon expands it under the row.

### Time tracking & focus
- **Play** opens a full-screen **focus view** with a live timer. Only one timer runs at a time.
- **Escape** pauses the timer and takes you back to your list.
- Add, edit and delete **comments** (up to 280 characters) from the focus view.
- **Read comments without starting the timer**: tap the comment icon on any task, including finished ones.

### Daily goal
- Set a target number of hours for the day in **Settings**.
- A progress bar on the home and focus screens shows how much you've tracked today.
- When you reach the goal, a short chime plays and a dialog asks whether to **keep going** or **wrap up for today**.
- If you keep going, a success banner stays on the home screen until the day ends.

### Days & history
- **Optional midnight reset** (off by default): when it's on, today's list is archived at 00:00 and you start fresh.
- When it's off, tasks carry over and the home screen **groups them by the day they were created** (Today, Yesterday, then by date).
- **Data** shows your full history by day, with status, timestamps, tracked time and comments.

### Export & stand-up
- **Copy daily**: one click copies a plain-text summary of yesterday and today, ready to paste into your team's stand-up chat:
  ```text
  Daily · Alex

  Yesterday (Tuesday, December 1, 2026)
  - [x] Deploy to staging (25m)
      - Shipped without errors

  Today (Wednesday, December 2, 2026)
  - [ ] Review payments PR (1h 20m)
  ```
- **PDF export**: the first page is the same stand-up summary, and the following pages hold your full history. The PDF is generated in the browser, without any library.
- **JSON export**: a full backup of your data.

### Look & feel
- Mobile-first layout that widens comfortably on tablets and desktops.
- Light, dark or system theme.
- English and Spanish, or automatic based on your browser language.

## Run it locally

**Requirements:** Node.js 18 or newer. The repo pins Node 24 in `.nvmrc`.

```bash
git clone https://github.com/hstev/todo.git
cd todo

nvm use          # optional: switches to the Node version in .nvmrc
npm install
npm run dev
```

Then open [http://localhost:5173](http://localhost:5173).

| Command | What it does |
|---|---|
| `npm run dev` | Starts the Vite dev server with hot reload |
| `npm run build` | Builds the static site into `dist/` |
| `npm run preview` | Serves the production build locally |

The build uses relative asset paths (`base: './'`), so `dist/` works from any subdirectory or static host.

## Deployment

Every push to `main` builds the site and deploys it to **GitHub Pages** via [`.github/workflows/pages.yml`](.github/workflows/pages.yml).

One-time setup in the GitHub repository:
1. **Settings → Pages → Source:** select **GitHub Actions**.
2. If Pages was previously published from a branch, go to **Settings → Environments → `github-pages`** and allow deployments from `main`.

## Project structure

```text
src/
├── main.js      # Entry point
├── app.js       # Routes, HTML templates and events
├── store.js     # Domain logic and localStorage persistence
├── format.js    # Dates, durations and HTML escaping
├── pdf.js       # Minimal hand-written PDF generator
├── icons.js     # Inline SVG icons
├── style.css    # Design tokens, light/dark themes
└── i18n/        # en / es dictionaries
```

Contributor and agent conventions are in [`AGENTS.md`](AGENTS.md).

## Privacy

Your tasks never leave your device. There is no server, analytics or tracking. Clearing your browser's site data erases everything, so use **Data → Export JSON** if you want a backup.
