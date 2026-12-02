import {
  addComment,
  addTask,
  activeTasksByDay,
  completeFromFocus,
  deleteComment,
  deletedTasks,
  elapsedMs,
  exportPayload,
  getState,
  historyDays,
  maybeResetDay,
  msUntilMidnight,
  pauseTimer,
  renameTask,
  restoreTask,
  runningTask,
  softDelete,
  startTimer,
  subscribe,
  taskStatus,
  todayKey,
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
  formatSpent,
  greeting,
  relativeTime,
} from './format.js';
import { icons } from './icons.js';
import { applyLocale, localeChoices, t } from './i18n/index.js';
import { buildPdf } from './pdf.js';

const app = document.getElementById('app');

function parseRoute() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const focus = hash.match(/^\/foco\/(.+)$/);
  if (focus) return { name: 'focus', id: decodeURIComponent(focus[1]) };
  if (hash === '/eliminados') return { name: 'deleted' };
  if (hash === '/datos') return { name: 'data' };
  if (hash === '/ajustes') return { name: 'settings' };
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
  const items = [
    ['/', t('nav.today'), active === 'home'],
    ['/eliminados', t('nav.deleted'), active === 'deleted', deletedCount],
    ['/datos', t('nav.data'), active === 'data'],
    ['/ajustes', t('nav.settings'), active === 'settings'],
  ];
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

function dayLabel(date) {
  if (date === todayKey()) return t('day.today');
  if (date === yesterdayKey()) return t('day.yesterday');
  return formatArchiveDate(date);
}

function taskMeta(task, now) {
  const spent = elapsedMs(task, now);
  const bits = [
    `<span data-relative="${task.createdAt}">${relativeTime(task.createdAt, now)}</span>`,
  ];
  if (spent >= 1000) {
    bits.push(`<span class="tracked" data-elapsed="${task.id}">${formatDuration(spent)}</span>`);
  }
  const count = task.comments?.length ?? 0;
  if (count) {
    const open = openComments.has(task.id);
    const label = open ? t('task.commentsHide') : t('task.comments', { n: count });
    bits.push(`
      <button class="comment-toggle ${open ? 'is-open' : ''}" type="button" data-action="toggle-comments" aria-expanded="${open}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
        ${icons.comment}<span>${count}</span>
      </button>`);
  }
  return bits.join('<span class="dot" aria-hidden="true">·</span>');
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

function taskRow(task, now) {
  return `
    <li class="row ${task.completed ? 'is-done' : ''}" data-id="${task.id}">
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
      <div class="meta">${taskMeta(task, now)}</div>
      <div class="actions">
        ${
          task.completed
            ? ''
            : `<button class="icon-btn" type="button" data-action="play" aria-label="${escapeHtml(t('task.play'))}">
                ${icons.play}
              </button>`
        }
        <button class="icon-btn danger" type="button" data-action="delete" aria-label="${escapeHtml(t('task.delete'))}">
          ${icons.trash}
        </button>
      </div>
      ${rowComments(task, now)}
    </li>
  `;
}

function dayHeading(day, { withCount = true } = {}) {
  const label = dayLabel(day.date);
  const named = day.date === todayKey() || day.date === yesterdayKey();
  const done = day.tasks.filter((task) => task.completed && !task.deletedAt).length;
  const total = day.tasks.filter((task) => !task.deletedAt).length;
  return `
    <h2 class="day-head">
      <span class="day-name">${escapeHtml(label)}</span>
      ${named ? `<span class="day-date">${escapeHtml(formatArchiveDate(day.date))}</span>` : ''}
      ${withCount && total ? `<span class="day-count">${done}/${total}</span>` : ''}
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

function renderDeleted() {
  const tasks = deletedTasks();
  const now = Date.now();
  return `
    <div class="shell">
      <header class="masthead">
        <p class="date">${escapeHtml(t('deleted.kicker'))}</p>
        <h1>${escapeHtml(t('deleted.title'))}</h1>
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
                        <button class="icon-btn" type="button" data-action="restore" aria-label="${escapeHtml(t('deleted.restore'))}">
                          ${icons.restore}
                        </button>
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
                ${dayHeading(day)}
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
        <h1>${escapeHtml(task.title)}</h1>
        <div class="focus-actions">
          <button class="btn ghost" type="button" data-action="pause" data-id="${task.id}">${escapeHtml(t('focus.pause'))}</button>
          <button class="btn" type="button" data-action="complete-focus" data-id="${task.id}">${escapeHtml(t('focus.done'))}</button>
        </div>
      </div>
      <section class="focus-notes" aria-label="${escapeHtml(t('focus.commentsAria'))}">
        <ul id="comment-list" class="focus-notes-list">${commentsHtml(task, now)}</ul>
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
}

function render() {
  const route = parseRoute();
  const { settings } = getState();
  applyTheme(settings.theme);
  applyLocale(settings.locale);
  pageTitle();

  const running = runningTask();
  if (running && route.name !== 'focus') {
    go(`/foco/${running.id}`);
    return;
  }

  let html = '';
  if (route.name === 'home') html = renderHome();
  else if (route.name === 'deleted') html = renderDeleted();
  else if (route.name === 'data') html = renderData();
  else if (route.name === 'settings') html = renderSettings();
  else if (route.name === 'focus') html = renderFocus(route.id);

  app.innerHTML = html;

  if (route.name === 'home') restoreFocus();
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
  const sections = [];
  if (previous) {
    const label = previous.date === yesterdayKey() ? t('daily.previous') : t('daily.lastDay');
    sections.push({ title: `${label} (${formatArchiveDate(previous.date)})`, tasks: previous.tasks });
  }
  sections.push({ title: `${t('daily.today')} (${formatArchiveDate(today.date)})`, tasks: today.tasks });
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

function downloadPdf() {
  const days = historyDays();
  const allTasks = days.flatMap((day) => day.tasks);
  const doneCount = allTasks.filter((task) => task.completed && !task.deletedAt).length;
  const tracked = allTasks.reduce((sum, task) => sum + elapsedMs(task), 0);
  const report = dailyReport();

  // Page 1: the stand-up summary, one line per task so it pastes cleanly into a chat.
  const items = [
    { text: report.title, style: 'h1' },
    { text: formatLongDate(), style: 'meta' },
  ];
  for (const section of report.sections) {
    items.push({ text: section.title, style: 'h2', gap: 12 });
    if (!section.tasks.length) items.push({ text: `- ${t('daily.none')}`, style: 'body', gap: 2 });
    for (const task of section.tasks) {
      items.push({ text: dailyTaskLine(task), style: 'body', hang: 22, gap: 2 });
      for (const comment of task.comments ?? []) {
        items.push({ text: `- ${comment.text}`, style: 'meta', indent: 22, hang: 8 });
      }
    }
  }

  // Following pages: the full history.
  const populated = days.filter((day) => day.tasks.length);
  items.push(
    { pageBreak: true },
    { text: t('data.reportHistory'), style: 'h1' },
    { text: t('data.reportGenerated', { date: formatLongDate() }), style: 'meta' },
    {
      text: `${t('data.statTasks')}: ${allTasks.length} · ${t('data.statDone')}: ${doneCount} · ${t('data.statTime')}: ${formatSpent(tracked)} · ${t('data.statDays')}: ${populated.length}`,
      style: 'meta',
      gap: 4,
    },
  );
  if (!populated.length) items.push({ text: t('data.empty'), style: 'body', gap: 12 });
  for (const day of populated) {
    items.push({ text: formatArchiveDate(day.date), style: 'h2', gap: 12 });
    for (const task of day.tasks) {
      const spent = elapsedMs(task) >= 60000 ? ` · ${formatSpent(elapsedMs(task))}` : '';
      items.push({
        text: `- ${task.title} [${t(`status.${taskStatus(task)}`)}] · ${formatClock(task.createdAt)}${spent}`,
        style: 'body',
        hang: 8,
        gap: 2,
      });
      for (const comment of task.comments ?? []) {
        items.push({ text: `- ${comment.text}`, style: 'meta', indent: 14, hang: 8 });
      }
    }
  }

  const blob = new Blob([buildPdf(items)], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = todayKey();
  link.href = url;
  link.download = `${t('data.exportSlug')}-${stamp}.pdf`;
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
    restoreTask(id);
  } else if (action === 'play') {
    startTimer(id);
    go(`/foco/${id}`);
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
  } else if (action === 'edit-comment') {
    beginCommentEdit(actionEl.closest('[data-comment-id]'));
  }
}

function onKeydown(event) {
  const target = event.target;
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

function onFocusIn(event) {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.dataset.role === 'title') {
    pendingFocus = null;
  }
}

function onFocusOut(event) {
  const target = event.target;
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
    theme: String(data.get('theme') ?? 'system'),
    locale: nextLocale,
  });
  pageTitle();
  if (nextLocale !== previousLocale) {
    applyLocale(nextLocale);
    render();
  }
}

function tick() {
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
    if (maybeResetDay()) {
      pendingFocus = 'composer';
      const running = runningTask();
      if (running) go(`/foco/${running.id}`);
      else if (parseRoute().name === 'focus') go('/');
      else render();
    } else if (!['focus', 'settings'].includes(parseRoute().name)) {
      // Without the daily reset, day groups still shift (today becomes yesterday).
      render();
    }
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
    pendingFocus = parseRoute().name === 'home' ? 'composer' : null;
    render();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (maybeResetDay()) {
      pendingFocus = 'composer';
      render();
    }
  });
  app.addEventListener('submit', (event) => {
    event.preventDefault();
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
  window.setInterval(tick, 1000);
  scheduleMidnightReset();

  const running = runningTask();
  if (running) location.hash = `/foco/${running.id}`;
  pendingFocus = 'composer';
  render();
}
