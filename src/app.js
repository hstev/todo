import {
  addComment,
  addDays,
  addTask,
  activeTasksByDay,
  clearRepeat,
  completeFromFocus,
  dayKeyOf,
  deleteComment,
  deletedTasks,
  elapsedMs,
  exportPayload,
  getState,
  historyDays,
  hasHistory,
  maybeResetDay,
  moveTask,
  msUntilMidnight,
  pauseTimer,
  purgeDay,
  purgeDeleted,
  purgeTask,
  renameTask,
  restoreTask,
  runningTask,
  seriesOf,
  setRepeat,
  softDelete,
  startTimer,
  subscribe,
  taskDay,
  taskStatus,
  todayKey,
  togglePin,
  toggleTask,
  updateComment,
  updateSettings,
  resetTasks,
  yesterdayKey,
} from './store.js';
import {
  escapeHtml,
  formatArchiveDate,
  formatClock,
  formatDuration,
  formatLongDate,
  formatShortDate,
  formatSpent,
  greeting,
  relativeTime,
} from './format.js';
import { icons } from './icons.js';
import { applyLocale, localeChoices, t } from './i18n/index.js';
import { buildPdf } from './pdf.js';

const app = document.getElementById('app');

/** Old Spanish paths, kept so saved links and open tabs still land in the right place. */
const LEGACY_ROUTES = [
  [/^\/foco\//, '/focus/'],
  [/^\/eliminados$/, '/deleted'],
  [/^\/datos$/, '/data'],
  [/^\/ajustes$/, '/settings'],
];

function upgradeLegacyHash() {
  const hash = location.hash.replace(/^#/, '');
  for (const [pattern, replacement] of LEGACY_ROUTES) {
    if (pattern.test(hash)) {
      history.replaceState(null, '', `#${hash.replace(pattern, replacement)}`);
      return;
    }
  }
}

function parseRoute() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const focus = hash.match(/^\/focus\/(.+)$/);
  if (focus) return { name: 'focus', id: decodeURIComponent(focus[1]) };
  if (hash === '/deleted') return { name: 'deleted' };
  if (hash === '/data') return { name: 'data' };
  if (hash === '/settings') return { name: 'settings' };
  return { name: 'home' };
}

function go(path) {
  if (location.hash === `#${path}`) {
    render();
    return;
  }
  location.hash = path;
}

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);

  const dark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', dark ? 'dark' : 'light');
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#161310' : '#f3efe6');
}

function nav(active) {
  const deletedCount = deletedTasks().length;
  // Deleted and Data only show up when they have something (or are the open page).
  const items = [
    ['/', t('nav.today'), active === 'home'],
    (deletedCount || active === 'deleted') && ['/deleted', t('nav.deleted'), active === 'deleted', deletedCount],
    (hasHistory() || active === 'data') && ['/data', t('nav.data'), active === 'data'],
    ['/settings', t('nav.settings'), active === 'settings'],
  ].filter(Boolean);
  return `
    <nav class="nav" aria-label="${escapeHtml(t('nav.aria'))}">
      ${items
        .map(
          ([href, label, isActive, count]) => `
            <a href="#${href}" class="${isActive ? 'is-active' : ''}" ${
              isActive ? 'aria-current="page"' : ''
            }>
              ${escapeHtml(label)}${count ? `<span class="badge">${count}</span>` : ''}
            </a>`,
        )
        .join('')}
    </nav>
  `;
}

function pageTitle() {
  const name = getState().settings.name.trim();
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const date = `${y}/${m}/${d}`;
  document.title = name ? `TODO ${date} - ${name}` : `TODO ${date}`;
}

function header() {
  const { settings } = getState();
  const name = settings.name.trim();
  const title = name ? `${greeting()}, ${name}` : greeting();
  return `
    <header class="masthead">
      <p class="date">${escapeHtml(formatLongDate())}</p>
      <h1>${escapeHtml(title)}</h1>
    </header>
  `;
}

const openComments = new Set();
const openTitles = new Set();
/** Task id whose repeat editor is open on Home, if any. */
let openRepeat = null;

function dayLabel(date) {
  if (date === todayKey()) return t('day.today');
  if (date === yesterdayKey()) return t('day.yesterday');
  return formatArchiveDate(date);
}

function repeatLabel(series) {
  const every = series.every === 1 ? t('repeat.daily') : t('repeat.everyN', { n: series.every });
  return series.until ? `${every} · ${t('repeat.until', { date: formatShortDate(series.until) })}` : every;
}

function taskMeta(task, now) {
  const spent = elapsedMs(task, now);
  const bits = [];
  if (task.pinned) {
    bits.push(`<span class="tag pinned" role="img" aria-label="${escapeHtml(t('task.pinned'))}" title="${escapeHtml(t('task.pinned'))}">${icons.pin}</span>`);
  }
  if (task.carriedFrom && !task.completed) {
    const created = dayKeyOf(task.createdAt);
    bits.push(
      `<span class="tag carried" title="${escapeHtml(t('task.carriedTitle', { date: formatArchiveDate(created) }))}">${escapeHtml(
        t('task.carried', { date: formatShortDate(created) }),
      )}</span>`,
    );
  } else {
    bits.push(`<span data-relative="${task.createdAt}">${relativeTime(task.createdAt, now)}</span>`);
  }
  const series = seriesOf(task);
  if (series) {
    bits.push(`<span class="tag repeat" title="${escapeHtml(t('task.repeat'))}">${icons.repeat}${escapeHtml(repeatLabel(series))}</span>`);
  }
  if (spent >= 1000) {
    bits.push(`<span class="tracked" data-elapsed="${task.id}">${formatDuration(spent)}</span>`);
  }
  // Hidden by CSS unless the title is cut off (see markTruncatedTitles) or already open.
  const titleOpen = openTitles.has(task.id);
  const titleLabel = titleOpen ? t('task.hideTitle') : t('task.showTitle');
  const toggles = [
    `<button class="title-toggle ${titleOpen ? 'is-open' : ''}" type="button" data-action="toggle-title" aria-expanded="${titleOpen}" aria-label="${escapeHtml(titleLabel)}" title="${escapeHtml(titleLabel)}">
      ${titleOpen ? icons.eyeOff : icons.eye}
    </button>`,
  ];
  const count = task.comments?.length ?? 0;
  if (count) {
    const open = openComments.has(task.id);
    const label = open ? t('task.commentsHide') : t('task.comments', { n: count });
    toggles.push(`
      <button class="comment-toggle ${open ? 'is-open' : ''}" type="button" data-action="toggle-comments" aria-expanded="${open}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
        ${icons.comment}<span>${count}</span>
      </button>`);
  }
  return { info: bits.join('<span class="dot" aria-hidden="true">·</span>'), toggles: toggles.join('') };
}

function rowFullTitle(task) {
  if (!openTitles.has(task.id)) return '';
  return `<p class="row-fulltitle">${escapeHtml(task.title)}</p>`;
}

/** Flags rows whose title input cuts the text, so the eye toggle only shows when useful. */
function markTruncatedTitles() {
  document.querySelectorAll('.row[data-id] [data-role="title"]').forEach((input) => {
    const row = input.closest('.row');
    row.classList.toggle('is-truncated', input.scrollWidth > input.clientWidth + 1);
  });
}

function rowComments(task, now) {
  if (!openComments.has(task.id) || !task.comments?.length) return '';
  return `
    <ul class="row-comments" aria-label="${escapeHtml(t('focus.commentsAria'))}">
      ${task.comments
        .map(
          (comment) => `
            <li>
              <p>${escapeHtml(comment.text)}</p>
              <span class="comment-meta" data-relative="${comment.updatedAt}">${relativeTime(comment.updatedAt, now)}</span>
            </li>`,
        )
        .join('')}
    </ul>`;
}

function repeatEditor(task) {
  if (openRepeat !== task.id) return '';
  const series = seriesOf(task);
  const start = taskDay(task);
  const until = series?.until ?? addDays(start, 6);
  const end = series?.until ? 'date' : 'never';
  return `
    <form class="row-repeat" data-form="repeat">
      <label class="repeat-line">
        <span>${escapeHtml(t('repeat.every'))}</span>
        <input type="number" name="every" min="1" max="365" value="${series?.every ?? 1}" inputmode="numeric" />
        <span>${escapeHtml(t('repeat.days'))}</span>
      </label>
      <fieldset class="repeat-end">
        <legend>${escapeHtml(t('repeat.ends'))}</legend>
        <label class="repeat-line">
          <input type="radio" name="end" value="never" ${end === 'never' ? 'checked' : ''} />
          <span>${escapeHtml(t('repeat.never'))}</span>
        </label>
        <label class="repeat-line">
          <input type="radio" name="end" value="count" />
          <span>${escapeHtml(t('repeat.after'))}</span>
          <input type="number" name="count" min="1" max="999" value="5" inputmode="numeric" data-end="count" />
          <span>${escapeHtml(t('repeat.times'))}</span>
        </label>
        <label class="repeat-line">
          <input type="radio" name="end" value="date" ${end === 'date' ? 'checked' : ''} />
          <span>${escapeHtml(t('repeat.on'))}</span>
          <input type="date" name="until" min="${start}" value="${until}" data-end="date" />
        </label>
      </fieldset>
      <div class="repeat-buttons">
        <button class="btn small" type="submit">${escapeHtml(t('repeat.save'))}</button>
        ${
          series
            ? `<button class="btn ghost danger small" type="button" data-action="repeat-clear">${escapeHtml(t('repeat.remove'))}</button>`
            : ''
        }
        <button class="text-btn" type="button" data-action="toggle-repeat">${escapeHtml(t('repeat.cancel'))}</button>
      </div>
    </form>`;
}

function taskRow(task, now) {
  const pinLabel = task.pinned ? t('task.unpin') : t('task.pin');
  const repeating = Boolean(seriesOf(task));
  const meta = taskMeta(task, now);
  return `
    <li class="row ${task.completed ? 'is-done' : ''} ${task.pinned ? 'is-pinned' : ''} ${task.carriedFrom && !task.completed ? 'is-carried' : ''} ${openTitles.has(task.id) ? 'is-title-open' : ''}" data-id="${task.id}">
      <button class="check" type="button" data-action="toggle" aria-label="${
        task.completed ? escapeHtml(t('task.markOpen')) : escapeHtml(t('task.markDone'))
      }">
        ${task.completed ? icons.check : ''}
      </button>
      <input
        class="title"
        data-role="title"
        value="${escapeHtml(task.title)}"
        aria-label="${escapeHtml(t('task.titleAria'))}"
        autocomplete="off"
      />
      <div class="meta task-meta">
        <div class="meta-swap">
          <span class="meta-info">${meta.info}</span>
          <div class="actions">
        <button class="icon-btn drag-handle" type="button" data-drag aria-label="${escapeHtml(t('task.move'))}" title="${escapeHtml(t('task.moveHint'))}">
          ${icons.grip}
        </button>
        ${
          task.completed
            ? ''
            : `<button class="icon-btn" type="button" data-action="play" aria-label="${escapeHtml(t('task.play'))}">
                ${icons.play}
              </button>`
        }
        <button class="icon-btn ${task.pinned ? 'is-on' : ''}" type="button" data-action="pin" aria-pressed="${task.pinned}" aria-label="${escapeHtml(pinLabel)}" title="${escapeHtml(pinLabel)}">
          ${icons.pin}
        </button>
        <button class="icon-btn ${repeating || openRepeat === task.id ? 'is-on' : ''}" type="button" data-action="toggle-repeat" aria-expanded="${openRepeat === task.id}" aria-label="${escapeHtml(t('task.repeat'))}" title="${escapeHtml(t('task.repeat'))}">
          ${icons.repeat}
        </button>
        <button class="icon-btn danger" type="button" data-action="delete" aria-label="${escapeHtml(t('task.delete'))}">
          ${icons.trash}
        </button>
          </div>
        </div>
        ${meta.toggles}
      </div>
      ${repeatEditor(task)}
      ${rowFullTitle(task)}
      ${rowComments(task, now)}
    </li>
  `;
}

/** Two-click permanent delete of a past day in Data (same arming as #/deleted). */
function purgeDayButton(date) {
  const armed = armedPurge === `day:${date}`;
  const label = armed ? t('data.purgeDayConfirm') : t('data.purgeDay');
  return armed
    ? `<button class="btn ghost danger purge-confirm" type="button" data-action="purge-day" data-date="${date}">${escapeHtml(label)}</button>`
    : `<button class="icon-btn danger day-purge" type="button" data-action="purge-day" data-date="${date}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
        ${icons.trash}
      </button>`;
}

function dayHeading(day, { withCount = true, purge = false } = {}) {
  const label = dayLabel(day.date);
  const named = day.date === todayKey() || day.date === yesterdayKey();
  const done = day.tasks.filter((task) => task.completed && !task.deletedAt).length;
  const total = day.tasks.filter((task) => !task.deletedAt).length;
  return `
    <h2 class="day-head">
      <span class="day-name">${escapeHtml(label)}</span>
      ${named ? `<span class="day-date">${escapeHtml(formatArchiveDate(day.date))}</span>` : ''}
      <span class="day-end">
        ${withCount && total ? `<span class="day-count">${done}/${total}</span>` : ''}
        ${purge ? purgeDayButton(day.date) : ''}
      </span>
    </h2>`;
}

function renderHome() {
  const days = activeTasksByDay();
  const grouped = days.length > 1;
  const now = Date.now();
  const composer = `
    <li class="row composer">
      <span class="check ghost" aria-hidden="true"></span>
      <input
        id="composer"
        class="title"
        placeholder="${escapeHtml(t('home.newTask'))}"
        aria-label="${escapeHtml(t('home.newTask'))}"
        autocomplete="off"
        enterkeyhint="done"
      />
    </li>`;
  const sections = days.map((day) => {
    // List order is the stored order (drag & drop); done tasks go below.
    const open = day.tasks.filter((task) => !task.completed);
    const done = day.tasks.filter((task) => task.completed);
    return `
      <section class="day">
        ${grouped ? dayHeading(day) : ''}
        <ul class="list" aria-label="${escapeHtml(day.isToday ? t('home.listAria') : dayLabel(day.date))}">
          ${open.map((task) => taskRow(task, now)).join('')}
          ${done.map((task) => taskRow(task, now)).join('')}
          ${day.isToday ? composer : ''}
        </ul>
      </section>`;
  });
  return `
    <div class="shell">
      ${header()}
      ${nav('home')}
      <div class="days">${sections.join('')}</div>
    </div>
  `;
}

/** Permanent deletes need a second click: a task id or 'all' while armed. */
let armedPurge = null;
let armedPurgeTimer = 0;

function armPurge(target) {
  armedPurge = target;
  window.clearTimeout(armedPurgeTimer);
  armedPurgeTimer = window.setTimeout(() => {
    armedPurge = null;
    if (['deleted', 'data'].includes(parseRoute().name)) render();
  }, 4000);
  render();
}

function disarmPurge() {
  armedPurge = null;
  window.clearTimeout(armedPurgeTimer);
}

function purgeButton(task) {
  const armed = armedPurge === task.id;
  const label = armed ? t('deleted.purgeConfirm') : t('deleted.purge');
  return armed
    ? `<button class="btn ghost danger purge-confirm" type="button" data-action="purge">${escapeHtml(label)}</button>`
    : `<button class="icon-btn danger" type="button" data-action="purge" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
        ${icons.trash}
      </button>`;
}

function renderDeleted() {
  const tasks = deletedTasks();
  const now = Date.now();
  const allArmed = armedPurge === 'all';
  return `
    <div class="shell">
      <header class="masthead cluster">
        <div>
          <p class="date">${escapeHtml(t('deleted.kicker'))}</p>
          <h1>${escapeHtml(t('deleted.title'))}</h1>
        </div>
        ${
          tasks.length
            ? `<button class="btn ghost danger ${allArmed ? 'is-armed' : ''}" type="button" data-action="purge-all">
                ${escapeHtml(allArmed ? t('deleted.purgeAllConfirm', { n: tasks.length }) : t('deleted.purgeAll'))}
              </button>`
            : ''
        }
      </header>
      ${nav('deleted')}
      ${
        tasks.length === 0
          ? `<p class="empty">${escapeHtml(t('deleted.empty'))}</p>`
          : `<ul class="list">
              ${tasks
                .map(
                  (task) => `
                    <li class="row" data-id="${task.id}">
                      <span class="check ghost" aria-hidden="true"></span>
                      <p class="title static">${escapeHtml(task.title)}</p>
                      <div class="meta">
                        <span data-relative="${task.deletedAt}" data-relative-kind="deleted">${escapeHtml(t('deleted.prefix'))}${relativeTime(task.deletedAt, now)}</span>
                      </div>
                      <div class="actions always">
                        <button class="icon-btn" type="button" data-action="restore" aria-label="${escapeHtml(t('deleted.restore'))}" title="${escapeHtml(t('deleted.restore'))}">
                          ${icons.restore}
                        </button>
                        ${purgeButton(task)}
                      </div>
                    </li>`,
                )
                .join('')}
            </ul>`
      }
    </div>
  `;
}

function renderData() {
  const days = historyDays();
  const allTasks = days.flatMap((day) => day.tasks);
  const done = allTasks.filter((t) => t.completed && !t.deletedAt).length;
  const tracked = allTasks.reduce((sum, t) => sum + elapsedMs(t), 0);
  return `
    <div class="shell">
      <header class="masthead cluster">
        <div>
          <p class="date">${escapeHtml(t('data.kicker'))}</p>
          <h1>${escapeHtml(t('data.title'))}</h1>
        </div>
        <div class="export-actions">
          <button class="icon-btn" type="button" data-action="copy-daily" title="${escapeHtml(t('data.copyDaily'))}" aria-label="${escapeHtml(t('data.copyDaily'))}">
            ${icons.copy}
          </button>
          <button class="icon-btn" type="button" data-action="export" title="${escapeHtml(t('data.export'))}" aria-label="${escapeHtml(t('data.export'))}">
            ${icons.json}
          </button>
          <button class="icon-btn" type="button" data-action="export-pdf" title="${escapeHtml(t('data.exportPdf'))}" aria-label="${escapeHtml(t('data.exportPdf'))}">
            ${icons.pdf}
          </button>
        </div>
      </header>
      ${nav('data')}
      <dl class="stats">
        <div><dt>${escapeHtml(t('data.statTasks'))}</dt><dd>${allTasks.length}</dd></div>
        <div><dt>${escapeHtml(t('data.statDone'))}</dt><dd>${done}</dd></div>
        <div><dt>${escapeHtml(t('data.statTime'))}</dt><dd>${formatDuration(tracked)}</dd></div>
        <div><dt>${escapeHtml(t('data.statDays'))}</dt><dd>${days.filter((d) => d.tasks.length).length}</dd></div>
      </dl>
      <div class="journal">
        ${days
          .filter((day) => day.tasks.length)
          .map(
            (day) => `
              <section>
                ${dayHeading(day, { purge: !day.isToday })}
                <ul>
                  ${day.tasks
                    .map((task) => {
                      const status = taskStatus(task);
                      const comments = task.comments ?? [];
                      return `
                        <li>
                          <span class="pill ${status}">${escapeHtml(t(`status.${status}`))}</span>
                          <span class="journal-title">${escapeHtml(task.title)}</span>
                          <span class="journal-meta">
                            ${formatClock(task.createdAt)}
                            ${task.carriedFrom ? ` · ${escapeHtml(t('task.carried', { date: formatShortDate(dayKeyOf(task.createdAt)) }))}` : ''}
                            ${elapsedMs(task) >= 1000 ? ` · ${formatDuration(elapsedMs(task))}` : ''}
                          </span>
                          ${
                            comments.length
                              ? `<ul class="journal-comments">${comments
                                  .map((comment) => `<li>${escapeHtml(comment.text)}</li>`)
                                  .join('')}</ul>`
                              : ''
                          }
                        </li>`;
                    })
                    .join('')}
                </ul>
              </section>`,
          )
          .join('') || `<p class="empty">${escapeHtml(t('data.empty'))}</p>`}
      </div>
    </div>
  `;
}

function renderSettings() {
  const { settings } = getState();
  const name = escapeHtml(settings.name);
  const locale = settings.locale ?? 'system';
  return `
    <div class="shell">
      <header class="masthead">
        <p class="date">${escapeHtml(t('settings.kicker'))}</p>
        <h1>${escapeHtml(t('settings.title'))}</h1>
      </header>
      ${nav('settings')}
      <form class="settings" id="settings-form">
        <label class="field">
          <span>${escapeHtml(t('settings.name'))}</span>
          <input name="name" type="text" maxlength="40" value="${name}" placeholder="${escapeHtml(t('settings.namePlaceholder'))}" autocomplete="nickname" />
          <small>${escapeHtml(t('settings.nameHint'))}</small>
        </label>
        <fieldset class="field">
          <legend>${escapeHtml(t('settings.language'))}</legend>
          <div class="segmented compact" role="radiogroup" aria-label="${escapeHtml(t('settings.language'))}">
            ${localeChoices
              .map(
                (choice) => `
                  <label>
                    <input type="radio" name="locale" value="${choice.id}" ${
                      locale === choice.id ? 'checked' : ''
                    } />
                    <span>${choice.id === 'system' ? escapeHtml(t(choice.label)) : choice.label}</span>
                  </label>`,
              )
              .join('')}
          </div>
        </fieldset>
        <label class="switch">
          <input name="dailyReset" type="checkbox" ${settings.dailyReset ? 'checked' : ''} />
          <span>
            <strong>${escapeHtml(t('settings.dailyReset'))}</strong>
            <small>${escapeHtml(t('settings.dailyResetHint'))}</small>
          </span>
        </label>
        <label class="switch">
          <input name="carryOver" type="checkbox" ${settings.carryOver ? 'checked' : ''} />
          <span>
            <strong>${escapeHtml(t('settings.carryOver'))}</strong>
            <small>${escapeHtml(t('settings.carryOverHint'))}</small>
          </span>
        </label>
        <fieldset class="field">
          <legend>${escapeHtml(t('settings.theme'))}</legend>
          <div class="segmented" role="radiogroup" aria-label="${escapeHtml(t('settings.theme'))}">
            ${['system', 'light', 'dark']
              .map((value) => {
                const labels = {
                  system: t('settings.themeSystem'),
                  light: t('settings.themeLight'),
                  dark: t('settings.themeDark'),
                };
                return `
                  <label>
                    <input type="radio" name="theme" value="${value}" ${
                      settings.theme === value ? 'checked' : ''
                    } />
                    <span>${escapeHtml(labels[value])}</span>
                  </label>`;
              })
              .join('')}
          </div>
        </fieldset>
      </form>
      <div class="field reset-tasks">
        <span>${escapeHtml(t('settings.tasks'))}</span>
        <button class="btn ghost danger" type="button" data-action="reset-tasks">
          ${escapeHtml(t('settings.reset'))}
        </button>
        <small>${escapeHtml(t('settings.resetHint'))}</small>
      </div>
    </div>
  `;
}

function commentsHtml(task, now = Date.now()) {
  const comments = task.comments ?? [];
  if (!comments.length) {
    return `<li class="comment-empty">${escapeHtml(t('focus.commentsEmpty'))}</li>`;
  }
  return comments
    .map(
      (comment) => `
        <li class="comment" data-comment-id="${comment.id}" data-action="edit-comment">
          <p class="comment-text">${escapeHtml(comment.text)}</p>
          <div class="actions">
            <button class="icon-btn danger" type="button" data-action="delete-comment" aria-label="${escapeHtml(t('focus.commentDelete'))}">
              ${icons.trash}
            </button>
          </div>
          <span class="comment-meta" data-relative="${comment.updatedAt}">${relativeTime(comment.updatedAt, now)}</span>
        </li>`,
    )
    .join('');
}

/** Starting type size for the focus title; fitFocusTitle() shrinks it further if needed. */
function focusTitleSize(title) {
  const length = title.length;
  if (length <= 40) return 'm';
  if (length <= 90) return 'l';
  if (length <= 180) return 'xl';
  return 'xxl';
}

const FOCUS_TITLE_MIN_PX = 14;

/**
 * Shrinks the focus title until it fits the room the timer and buttons leave.
 * Past the minimum size the title scrolls on its own (see .focus h1).
 */
function fitFocusTitle() {
  const title = document.querySelector('.focus-stage h1');
  if (!title) return;
  title.style.fontSize = '';
  let size = parseFloat(getComputedStyle(title).fontSize);
  while (title.scrollHeight > title.clientHeight + 1 && size > FOCUS_TITLE_MIN_PX) {
    size = Math.max(FOCUS_TITLE_MIN_PX, size * 0.9);
    title.style.fontSize = `${size}px`;
  }
}

function renderFocus(id) {
  const task = getState().tasks.find((item) => item.id === id && !item.deletedAt);
  if (!task) {
    go('/');
    return '';
  }
  const now = Date.now();
  return `
    <div class="focus" data-id="${task.id}">
      <button class="text-btn back" type="button" data-action="pause" data-id="${task.id}">
        ${icons.back} ${escapeHtml(t('focus.pause'))}
      </button>
      <div class="focus-stage">
        <p class="focus-time" data-elapsed="${task.id}">${formatDuration(elapsedMs(task, now))}</p>
        <h1 data-size="${focusTitleSize(task.title)}" data-action="edit-focus-title" tabindex="0" title="${escapeHtml(t('focus.titleEdit'))}">${escapeHtml(task.title)}</h1>
        <div class="focus-actions">
          <button class="btn ghost" type="button" data-action="pause" data-id="${task.id}">${escapeHtml(t('focus.pause'))}</button>
          <button class="btn" type="button" data-action="complete-focus" data-id="${task.id}">${escapeHtml(t('focus.done'))}</button>
        </div>
      </div>
      <section class="focus-notes" aria-label="${escapeHtml(t('focus.commentsAria'))}">
        <ul id="comment-list" class="focus-notes-list">${commentsHtml(task, now)}</ul>
        <p class="comment-warning">${escapeHtml(t('focus.commentsWarning'))}</p>
        <form class="comment-composer" data-action="add-comment">
          <input
            id="comment-input"
            type="text"
            maxlength="280"
            placeholder="${escapeHtml(t('focus.commentPlaceholder'))}"
            aria-label="${escapeHtml(t('focus.commentAria'))}"
            autocomplete="off"
            enterkeyhint="send"
          />
        </form>
      </section>
    </div>
  `;
}

let pendingFocus = 'composer';
let pendingCommentScroll = null;
let skipCommentBlurSave = false;

function syncFocusComments(taskId) {
  const list = document.getElementById('comment-list');
  if (!list) {
    render();
    return;
  }
  const task = getState().tasks.find((item) => item.id === taskId && !item.deletedAt);
  if (!task) return;
  const keepBottom =
    pendingCommentScroll === 'end' ||
    list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  list.innerHTML = commentsHtml(task);
  if (keepBottom) list.scrollTop = list.scrollHeight;
  pendingCommentScroll = null;
  // The notes panel may have grown and taken room from the title.
  fitFocusTitle();
}

function beginCommentEdit(row) {
  const textEl = row.querySelector('.comment-text');
  if (!textEl || textEl.tagName === 'INPUT') return;
  const input = document.createElement('input');
  input.className = 'comment-text';
  input.dataset.role = 'comment-edit';
  input.value = textEl.textContent;
  input.maxLength = 280;
  input.setAttribute('aria-label', t('focus.commentEdit'));
  textEl.replaceWith(input);
  input.focus();
  input.select();
}

function saveCommentEdit(input) {
  const row = input.closest('[data-comment-id]');
  const taskId = document.querySelector('.focus')?.dataset.id;
  if (!row || !taskId) return;
  const changed = updateComment(taskId, row.dataset.commentId, input.value);
  if (!changed) syncFocusComments(taskId);
}

function restoreFocus() {
  if (pendingFocus === 'composer') {
    document.getElementById('composer')?.focus({ preventScroll: true });
    return;
  }
  if (pendingFocus?.task && pendingFocus.target === 'check') {
    document
      .querySelector(`[data-id="${pendingFocus.task}"] .check`)
      ?.focus({ preventScroll: true });
  }
  if (pendingFocus?.task && pendingFocus.target === 'comments') {
    document
      .querySelector(`[data-id="${pendingFocus.task}"] .comment-toggle`)
      ?.focus({ preventScroll: true });
  }
  if (pendingFocus?.task && pendingFocus.target === 'drag') {
    document
      .querySelector(`[data-id="${pendingFocus.task}"] [data-drag]`)
      ?.focus({ preventScroll: true });
  }
  if (pendingFocus?.task && pendingFocus.target === 'title') {
    document
      .querySelector(`[data-id="${pendingFocus.task}"] .title-toggle`)
      ?.focus({ preventScroll: true });
  }
}

function render() {
  upgradeLegacyHash();
  const route = parseRoute();
  const { settings } = getState();
  applyTheme(settings.theme);
  applyLocale(settings.locale);
  pageTitle();

  const running = runningTask();
  if (running && route.name !== 'focus') {
    go(`/focus/${running.id}`);
    return;
  }

  // An empty trash has no page of its own (its tab is hidden too): back to Today.
  if (route.name === 'deleted' && !deletedTasks().length) {
    disarmPurge();
    pendingFocus = 'composer';
    go('/');
    return;
  }

  renderedDay = todayKey();
  let html = '';
  if (route.name === 'home') html = renderHome();
  else if (route.name === 'deleted') html = renderDeleted();
  else if (route.name === 'data') html = renderData();
  else if (route.name === 'settings') html = renderSettings();
  else if (route.name === 'focus') html = renderFocus(route.id);

  app.innerHTML = html;

  if (route.name === 'home') {
    markTruncatedTitles();
    restoreFocus();
  }
  if (route.name === 'focus') fitFocusTitle();
}

function downloadExport() {
  const payload = exportPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${t('data.exportSlug')}-${stamp}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** Yesterday (or the last day with tasks) and today, ready for a stand-up chat. */
function dailyReport() {
  const days = historyDays().map((day) => ({
    ...day,
    tasks: day.tasks.filter((task) => !task.deletedAt),
  }));
  const today = days.find((day) => day.isToday) ?? { date: todayKey(), tasks: [] };
  const previous = days.find((day) => !day.isToday && day.tasks.length);
  const name = getState().settings.name.trim();
  // Newest first: today on top, the previous day below.
  const sections = [
    { title: `${t('daily.today')} (${formatArchiveDate(today.date)})`, tasks: today.tasks },
  ];
  if (previous) {
    const label = previous.date === yesterdayKey() ? t('daily.previous') : t('daily.lastDay');
    sections.push({ title: `${label} (${formatArchiveDate(previous.date)})`, tasks: previous.tasks });
  }
  return {
    title: [t('daily.title'), name].filter(Boolean).join(' · '),
    sections,
  };
}

function dailyTaskLine(task) {
  const mark = task.completed ? '[x]' : '[ ]';
  const spent = elapsedMs(task) >= 60000 ? ` (${formatSpent(elapsedMs(task))})` : '';
  return `- ${mark} ${task.title}${spent}`;
}

function dailyText() {
  const report = dailyReport();
  const lines = [report.title];
  for (const section of report.sections) {
    lines.push('', section.title);
    if (!section.tasks.length) lines.push(`- ${t('daily.none')}`);
    for (const task of section.tasks) {
      lines.push(dailyTaskLine(task));
      for (const comment of task.comments ?? []) lines.push(`    - ${comment.text}`);
    }
  }
  return lines.join('\n');
}

function copyDaily(button) {
  const done = () => {
    button.classList.add('is-copied');
    button.title = t('data.copied');
    button.setAttribute('aria-label', t('data.copied'));
    window.setTimeout(() => {
      button.classList.remove('is-copied');
      button.title = t('data.copyDaily');
      button.setAttribute('aria-label', t('data.copyDaily'));
    }, 1600);
  };
  navigator.clipboard?.writeText(dailyText()).then(done, () => {});
}

/** "todo-<name>-<date>" with the name made file-safe; just "todo-<date>" without a name. */
function pdfFileName() {
  const slug = getState()
    .settings.name.trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ['todo', slug, todayKey()].filter(Boolean).join('-') + '.pdf';
}

/**
 * Every day once, newest first (today on top, then down through the past), in the same
 * line format as the copy button. Deleted tasks stay out, as in the daily text.
 */
function downloadPdf() {
  const days = historyDays()
    .map((day) => ({ ...day, tasks: day.tasks.filter((task) => !task.deletedAt) }))
    .filter((day) => day.isToday || day.tasks.length);
  const allTasks = days.flatMap((day) => day.tasks);
  const doneCount = allTasks.filter((task) => task.completed).length;
  const tracked = allTasks.reduce((sum, task) => sum + elapsedMs(task), 0);
  const name = getState().settings.name.trim();

  const items = [
    { text: [t('daily.title'), name].filter(Boolean).join(' · '), style: 'h1' },
    { text: t('data.reportGenerated', { date: formatLongDate() }), style: 'meta' },
    {
      text: `${t('data.statTasks')}: ${allTasks.length} · ${t('data.statDone')}: ${doneCount} · ${t('data.statTime')}: ${formatSpent(tracked)} · ${t('data.statDays')}: ${days.filter((day) => day.tasks.length).length}`,
      style: 'meta',
      gap: 4,
    },
  ];
  for (const day of days) {
    const named = day.date === todayKey() || day.date === yesterdayKey();
    const title = named ? `${dayLabel(day.date)} (${formatArchiveDate(day.date)})` : formatArchiveDate(day.date);
    items.push({ text: title, style: 'h2', gap: 12 });
    if (!day.tasks.length) items.push({ text: `- ${t('daily.none')}`, style: 'body', gap: 2 });
    for (const task of day.tasks) {
      items.push({ text: dailyTaskLine(task), style: 'body', hang: 22, gap: 2 });
      for (const comment of task.comments ?? []) {
        items.push({ text: `- ${comment.text}`, style: 'meta', indent: 22, hang: 8 });
      }
    }
  }

  const blob = new Blob([buildPdf(items)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = pdfFileName();
  link.click();
  URL.revokeObjectURL(url);
}

function onClick(event) {
  const actionEl = event.target.closest('[data-action]');
  if (!actionEl) return;
  const action = actionEl.dataset.action;
  const row = actionEl.closest('[data-id]');
  const id = actionEl.dataset.id || row?.dataset.id;

  if (action === 'toggle') {
    pendingFocus = { task: id, target: 'check' };
    toggleTask(id);
  } else if (action === 'delete') {
    pendingFocus = 'composer';
    softDelete(id);
  } else if (action === 'restore') {
    disarmPurge();
    restoreTask(id);
  } else if (action === 'purge') {
    if (armedPurge === id) {
      disarmPurge();
      purgeTask(id);
    } else {
      armPurge(id);
    }
  } else if (action === 'purge-day') {
    const key = `day:${actionEl.dataset.date}`;
    if (armedPurge === key) {
      disarmPurge();
      purgeDay(actionEl.dataset.date);
    } else {
      armPurge(key);
    }
  } else if (action === 'purge-all') {
    if (armedPurge === 'all') {
      disarmPurge();
      purgeDeleted();
    } else {
      armPurge('all');
    }
  } else if (action === 'play') {
    startTimer(id);
    go(`/focus/${id}`);
  } else if (action === 'pause') {
    pauseTimer(id);
    pendingFocus = 'composer';
    go('/');
  } else if (action === 'complete-focus') {
    completeFromFocus(id);
    pendingFocus = 'composer';
    go('/');
  } else if (action === 'export') {
    downloadExport();
  } else if (action === 'export-pdf') {
    downloadPdf();
  } else if (action === 'copy-daily') {
    copyDaily(actionEl);
  } else if (action === 'toggle-title') {
    if (openTitles.has(id)) openTitles.delete(id);
    else openTitles.add(id);
    pendingFocus = { task: id, target: 'title' };
    render();
  } else if (action === 'pin') {
    pendingFocus = { task: id, target: 'check' };
    togglePin(id);
  } else if (action === 'toggle-repeat') {
    openRepeat = openRepeat === id ? null : id;
    pendingFocus = openRepeat ? null : { task: id, target: 'check' };
    render();
    if (openRepeat) document.querySelector(`[data-id="${id}"] .row-repeat input[name="every"]`)?.focus();
  } else if (action === 'repeat-clear') {
    openRepeat = null;
    pendingFocus = { task: id, target: 'check' };
    clearRepeat(id);
  } else if (action === 'toggle-comments') {
    if (openComments.has(id)) openComments.delete(id);
    else openComments.add(id);
    pendingFocus = { task: id, target: 'comments' };
    render();
  } else if (action === 'reset-tasks') {
    resetTasks();
    actionEl.textContent = t('settings.resetDone');
    actionEl.disabled = true;
  } else if (action === 'add-comment') {
    event.preventDefault();
  } else if (action === 'delete-comment') {
    const taskId = document.querySelector('.focus')?.dataset.id;
    const commentId = actionEl.closest('[data-comment-id]')?.dataset.commentId;
    if (taskId && commentId) deleteComment(taskId, commentId);
  } else if (action === 'edit-focus-title') {
    beginFocusTitleEdit(actionEl);
  } else if (action === 'edit-comment') {
    beginCommentEdit(actionEl.closest('[data-comment-id]'));
  }
}

/** Pointer drag state while a task row is being moved by its handle. */
let drag = null;

function clearDropMarks(list) {
  list.querySelectorAll('.drop-before, .drop-after').forEach((el) => {
    el.classList.remove('drop-before', 'drop-after');
  });
}

function onDragStart(event) {
  const handle = event.target.closest('[data-drag]');
  if (!handle || event.button > 0) return;
  const row = handle.closest('.row[data-id]');
  if (!row) return;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  drag = { id: row.dataset.id, row, list: row.parentElement, startY: event.clientY, target: null, after: false };
  row.classList.add('is-dragging');
}

function onDragMove(event) {
  if (!drag) return;
  drag.row.style.transform = `translateY(${event.clientY - drag.startY}px)`;
  const rows = [...drag.list.querySelectorAll('.row[data-id]')].filter((row) => row !== drag.row);
  clearDropMarks(drag.list);
  drag.target = null;
  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (event.clientY < rect.top + rect.height / 2) {
      drag.target = row;
      drag.after = false;
      break;
    }
  }
  if (!drag.target && rows.length) {
    drag.target = rows[rows.length - 1];
    drag.after = true;
  }
  drag.target?.classList.add(drag.after ? 'drop-after' : 'drop-before');
}

function onDragEnd(event) {
  if (!drag) return;
  const { id, row, list, target, after } = drag;
  drag = null;
  row.classList.remove('is-dragging');
  row.style.transform = '';
  clearDropMarks(list);
  if (event.type === 'pointercancel' || !target) return;
  pendingFocus = null;
  moveTask(id, target.dataset.id, after);
}

/** Alt + ArrowUp/ArrowDown on the drag handle moves the task one place. */
function onHandleKeydown(event) {
  const handle = event.target.closest?.('[data-drag]');
  if (!handle || !event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return false;
  event.preventDefault();
  const row = handle.closest('.row[data-id]');
  const sibling = event.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
  if (!sibling?.dataset.id) return true;
  pendingFocus = { task: row.dataset.id, target: 'drag' };
  moveTask(row.dataset.id, sibling.dataset.id, event.key === 'ArrowDown');
  return true;
}

/** Click (or Enter) on the focus title swaps it for a textarea; long titles wrap while editing. */
function beginFocusTitleEdit(heading) {
  if (!heading || heading.querySelector('textarea')) return;
  const editor = document.createElement('textarea');
  editor.className = 'focus-title-edit';
  editor.dataset.role = 'focus-title-edit';
  editor.rows = 1;
  editor.value = heading.textContent;
  editor.setAttribute('aria-label', t('task.titleAria'));
  heading.style.fontSize = '';
  heading.removeAttribute('tabindex');
  heading.textContent = '';
  heading.append(editor);
  growFocusTitleEdit(editor);
  editor.focus();
  editor.setSelectionRange(editor.value.length, editor.value.length);
}

function growFocusTitleEdit(editor) {
  editor.style.height = 'auto';
  editor.style.height = `${editor.scrollHeight}px`;
}

/** Saves (unless cancelled) and puts the plain title back, sized for its new length. */
function endFocusTitleEdit(editor, save) {
  const heading = editor.closest('h1');
  const id = document.querySelector('.focus')?.dataset.id;
  if (!heading || !id) return;
  if (save) renameTask(id, editor.value.replace(/\s*\n+\s*/g, ' '), false);
  const task = getState().tasks.find((item) => item.id === id);
  heading.textContent = task?.title ?? editor.value;
  heading.dataset.size = focusTitleSize(heading.textContent);
  heading.setAttribute('tabindex', '0');
  fitFocusTitle();
}

let skipTitleBlurSave = false;

function onKeydown(event) {
  if (onHandleKeydown(event)) return;
  const target = event.target;
  if (target instanceof HTMLTextAreaElement && target.dataset.role === 'focus-title-edit') {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      skipTitleBlurSave = true;
      endFocusTitleEdit(target, true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      skipTitleBlurSave = true;
      endFocusTitleEdit(target, false);
    }
    return;
  }
  if (target instanceof HTMLHeadingElement && target.dataset.action === 'edit-focus-title' && event.key === 'Enter') {
    event.preventDefault();
    beginFocusTitleEdit(target);
    return;
  }
  if (!(target instanceof HTMLInputElement)) return;

  if (target.id === 'comment-input') {
    if (event.key === 'Enter') {
      event.preventDefault();
      const taskId = document.querySelector('.focus')?.dataset.id;
      if (!taskId) return;
      const created = addComment(taskId, target.value);
      if (created) {
        target.value = '';
        pendingCommentScroll = 'end';
      }
    }
    return;
  }

  if (target.dataset.role === 'comment-edit') {
    if (event.key === 'Enter') {
      event.preventDefault();
      saveCommentEdit(target);
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      skipCommentBlurSave = true;
      const taskId = document.querySelector('.focus')?.dataset.id;
      if (taskId) syncFocusComments(taskId);
    }
    return;
  }

  if (target.id === 'composer') {
    if (event.key === 'Enter') {
      event.preventDefault();
      const created = addTask(target.value);
      if (created) {
        target.value = '';
        pendingFocus = 'composer';
      }
    }
    return;
  }

  if (target.dataset.role === 'title') {
    const id = target.closest('[data-id]')?.dataset.id;
    if (event.key === 'Enter') {
      event.preventDefault();
      renameTask(id, target.value);
      pendingFocus = 'composer';
      render();
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      pendingFocus = 'composer';
      render();
    }
  }
}

function saveRepeat(form) {
  const id = form.closest('[data-id]')?.dataset.id;
  if (!id) return;
  const data = new FormData(form);
  const end = data.get('end');
  openRepeat = null;
  pendingFocus = { task: id, target: 'check' };
  setRepeat(id, {
    every: data.get('every'),
    count: end === 'count' ? data.get('count') : null,
    until: end === 'date' ? String(data.get('until') || '') || null : null,
  });
}

function onFocusIn(event) {
  const target = event.target;
  // Typing a count or a date picks that way of ending the repetition.
  if (target instanceof HTMLInputElement && target.dataset.end) {
    const radio = target.form?.querySelector(`input[name="end"][value="${target.dataset.end}"]`);
    if (radio) radio.checked = true;
  }
  if (target instanceof HTMLInputElement && target.dataset.role === 'title') {
    pendingFocus = null;
  }
}

function onFocusOut(event) {
  const target = event.target;
  if (target instanceof HTMLTextAreaElement && target.dataset.role === 'focus-title-edit') {
    if (skipTitleBlurSave) skipTitleBlurSave = false;
    else endFocusTitleEdit(target, true);
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.role === 'title') {
    const id = target.closest('[data-id]')?.dataset.id;
    if (id) renameTask(id, target.value, false);
  }
  if (target instanceof HTMLInputElement && target.dataset.role === 'comment-edit') {
    if (skipCommentBlurSave) {
      skipCommentBlurSave = false;
      return;
    }
    saveCommentEdit(target);
  }
}

function onSettingsInput(event) {
  const form = event.target.closest('#settings-form');
  if (!form) return;
  const data = new FormData(form);
  const previousLocale = getState().settings.locale ?? 'system';
  const nextLocale = String(data.get('locale') ?? 'system');
  updateSettings({
    name: String(data.get('name') ?? ''),
    dailyReset: data.get('dailyReset') === 'on',
    carryOver: data.get('carryOver') === 'on',
    theme: String(data.get('theme') ?? 'system'),
    locale: nextLocale,
  });
  pageTitle();
  if (nextLocale !== previousLocale) {
    applyLocale(nextLocale);
    render();
  }
}

/** The calendar day the screen was last drawn for. */
let renderedDay = todayKey();

/**
 * Redraws when the calendar day changed since the last render. Polled from tick(),
 * because the midnight timeout can fire hours late after sleep or in a background tab.
 */
function handleDayChange() {
  const today = todayKey();
  if (today === renderedDay) return false;
  renderedDay = today;
  const archived = maybeResetDay();
  const route = parseRoute().name;
  pendingFocus = 'composer';
  if (archived) {
    const running = runningTask();
    if (running) go(`/focus/${running.id}`);
    else if (route === 'focus') go('/');
    else render();
  } else if (route !== 'focus' && route !== 'settings') {
    // Without the daily reset, day groups shift.
    render();
  }
  return true;
}

function tick() {
  handleDayChange();
  const now = Date.now();
  document.querySelectorAll('[data-relative]').forEach((el) => {
    const kind = el.dataset.relativeKind;
    const prefix = kind === 'deleted' ? t('deleted.prefix') : '';
    el.textContent = `${prefix}${relativeTime(Number(el.dataset.relative), now)}`;
  });
  document.querySelectorAll('[data-elapsed]').forEach((el) => {
    const task = getState().tasks.find((item) => item.id === el.dataset.elapsed);
    if (!task) return;
    el.textContent = formatDuration(elapsedMs(task, now));
  });
}

function scheduleMidnightReset() {
  window.setTimeout(() => {
    handleDayChange();
    scheduleMidnightReset();
  }, msUntilMidnight() + 50);
}

export function mount() {
  const { settings } = getState();
  applyTheme(settings.theme);
  applyLocale(settings.locale);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    applyTheme(getState().settings.theme);
  });
  subscribe(() => {
    const route = parseRoute();
    if (route.name === 'settings') {
      applyTheme(getState().settings.theme);
      applyLocale(getState().settings.locale);
      return;
    }
    if (route.name === 'focus') {
      syncFocusComments(route.id);
      return;
    }
    render();
  });
  window.addEventListener('hashchange', () => {
    disarmPurge();
    openRepeat = null;
    pendingFocus = parseRoute().name === 'home' ? 'composer' : null;
    render();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    handleDayChange();
  });
  app.addEventListener('submit', (event) => {
    event.preventDefault();
    if (event.target.dataset.form === 'repeat') {
      saveRepeat(event.target);
      return;
    }
    if (!event.target.classList.contains('comment-composer')) return;
    const input = document.getElementById('comment-input');
    const taskId = document.querySelector('.focus')?.dataset.id;
    if (!input || !taskId) return;
    const created = addComment(taskId, input.value);
    if (created) {
      input.value = '';
      pendingCommentScroll = 'end';
    }
  });
  app.addEventListener('click', onClick);
  app.addEventListener('pointerdown', onDragStart);
  app.addEventListener('pointermove', onDragMove);
  app.addEventListener('pointerup', onDragEnd);
  app.addEventListener('pointercancel', onDragEnd);
  app.addEventListener('keydown', onKeydown);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (parseRoute().name !== 'focus') return;
    const running = runningTask();
    if (!running) return;
    pauseTimer(running.id);
    pendingFocus = 'composer';
    go('/');
  });
  app.addEventListener('focusin', onFocusIn);
  app.addEventListener('focusout', onFocusOut);
  app.addEventListener('input', onSettingsInput);
  app.addEventListener('input', (event) => {
    if (event.target.dataset?.role === 'focus-title-edit') growFocusTitleEdit(event.target);
  });
  window.setInterval(tick, 1000);
  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      markTruncatedTitles();
      fitFocusTitle();
    });
  });
  scheduleMidnightReset();

  const running = runningTask();
  if (running) location.hash = `/focus/${running.id}`;
  pendingFocus = 'composer';
  render();
}
