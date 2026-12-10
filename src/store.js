const STORAGE_KEY = 'hstev-todo:v1';

function todayKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Shifts a "YYYY-MM-DD" key by whole days (local calendar). */
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  return todayKey(new Date(y, m - 1, d + n));
}

function daysBetween(from, to) {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function createTask(title, extra = {}) {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    title: title.trim(),
    completed: false,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    deletedAt: null,
    timeSpentMs: 0,
    timerStartedAt: null,
    comments: [],
    day: todayKey(),
    carriedFrom: null,
    pinned: false,
    seriesId: null,
    ...extra,
  };
}

function normalizeTask(task) {
  return {
    ...task,
    comments: Array.isArray(task?.comments) ? task.comments : [],
    carriedFrom: task?.carriedFrom ?? null,
    pinned: Boolean(task?.pinned),
    seriesId: task?.seriesId ?? null,
  };
}

/** The day a task belongs to: `day` once set (carry-over moves it), else its creation day. */
export function taskDay(task) {
  return task.day ?? dayKeyOf(task.createdAt);
}

function normalizeSeries(series) {
  if (!series?.id || !series.start) return null;
  return {
    id: series.id,
    title: String(series.title ?? ''),
    every: Math.max(1, Math.floor(Number(series.every)) || 1),
    start: series.start,
    until: series.until ?? null,
    lastSpawned: series.lastSpawned ?? series.start,
  };
}

function defaultState() {
  return {
    settings: {
      name: '',
      dailyReset: false,
      theme: 'system',
      locale: 'system',
      carryOver: true,
    },
    lastResetDate: todayKey(),
    tasks: [],
    archive: [],
    series: [],
  };
}

function loadRaw() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    // dayLog and settings.dailyGoalHours belonged to the removed daily goal; drop them.
    const { dayLog: _dayLog, ...parsed } = JSON.parse(raw);
    const { dailyGoalHours: _goal, ...settings } = parsed.settings ?? {};
    return {
      ...defaultState(),
      ...parsed,
      settings: { ...defaultState().settings, ...settings },
      tasks: (Array.isArray(parsed.tasks) ? parsed.tasks : []).map(normalizeTask),
      archive: (Array.isArray(parsed.archive) ? parsed.archive : []).map((day) => ({
        ...day,
        tasks: (day.tasks ?? []).map(normalizeTask),
      })),
      series: (Array.isArray(parsed.series) ? parsed.series : []).map(normalizeSeries).filter(Boolean),
    };
  } catch {
    return defaultState();
  }
}

/** Pure: folds the running interval into timeSpentMs. */
function settleTimer(task, now = Date.now()) {
  if (!task.timerStartedAt) return task;
  return {
    ...task,
    timeSpentMs: task.timeSpentMs + (now - task.timerStartedAt),
    timerStartedAt: null,
    updatedAt: now,
  };
}

let state = loadRaw();
const listeners = new Set();

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function emit() {
  persist();
  for (const listener of listeners) listener(state);
}

function seriesById(id) {
  return id ? state.series.find((series) => series.id === id) ?? null : null;
}

function occursOn(series, day) {
  if (day < series.start) return false;
  if (series.until && day > series.until) return false;
  return daysBetween(series.start, day) % series.every === 0;
}

function isNewestOfSeries(task) {
  return !state.tasks.some(
    (other) => other.seriesId === task.seriesId && other.id !== task.id && other.createdAt > task.createdAt,
  );
}

/**
 * Whether an unfinished task moves on to the next day. Pinned tasks always do;
 * the rest only with carry-over on. Repeat occurrences never carry while their
 * series is alive (the next occurrence takes their place); once it ends or is
 * stopped, only the newest one does, so the list gets no duplicates.
 */
function shouldCarry(task) {
  if (task.deletedAt || task.completed) return false;
  if (task.pinned) return true;
  if (!state.settings.carryOver) return false;
  if (!task.seriesId) return true;
  return !seriesById(task.seriesId) && isNewestOfSeries(task);
}

/** Drops repeat series whose last date is behind us. */
function pruneSeries(today) {
  const alive = state.series.filter((series) => !series.until || series.until >= today);
  if (alive.length === state.series.length) return false;
  state.series = alive;
  return true;
}

/** Moves carried tasks to today and creates today's repeat occurrences. Idempotent. */
function rollOver(today) {
  let changed = false;
  const carried = new Set();
  state.tasks = state.tasks.map((task) => {
    const day = taskDay(task);
    if (day >= today || !shouldCarry(task)) return task;
    changed = true;
    carried.add(task.id);
    return { ...task, day: today, carriedFrom: task.carriedFrom ?? day };
  });
  if (carried.size) {
    // The list order is the display order: pinned first, then what was carried over.
    const rank = (task) => (task.pinned && !task.completed ? 0 : carried.has(task.id) ? 1 : 2);
    state.tasks = state.tasks.slice().sort((a, b) => rank(a) - rank(b));
  }
  const spawned = [];
  state.series = state.series.map((series) => {
    if (series.lastSpawned >= today || !occursOn(series, today)) return series;
    spawned.push(createTask(series.title, { seriesId: series.id }));
    return { ...series, lastSpawned: today };
  });
  if (spawned.length) {
    state.tasks = [...state.tasks, ...spawned];
    changed = true;
  }
  return changed;
}

function archiveCurrentDay(fromDate) {
  const leaving = state.tasks.filter((task) => !shouldCarry(task));
  if (!leaving.length) return;
  state.archive = [
    ...state.archive,
    {
      date: fromDate,
      archivedAt: Date.now(),
      tasks: leaving.map((task) => settleTimer({ ...task })),
    },
  ];
  state.tasks = state.tasks.filter(shouldCarry);
}

/**
 * Brings the state up to today: archives the previous day when the daily reset is on,
 * carries unfinished tasks over and creates repeat occurrences. Returns true when the
 * previous day was archived.
 */
export function maybeResetDay() {
  const today = todayKey();
  const previous = state.lastResetDate;
  let changed = pruneSeries(today);
  let archived = false;
  if (state.settings.dailyReset && previous && previous !== today) {
    archiveCurrentDay(previous);
    archived = true;
  }
  if (previous !== today) {
    state.lastResetDate = today;
    changed = true;
  }
  if (rollOver(today)) changed = true;
  if (changed || archived) persist();
  return archived;
}

maybeResetDay();

export function getState() {
  return state;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function addTask(title) {
  const trimmed = title.trim();
  if (!trimmed) return null;
  const task = createTask(trimmed);
  state = { ...state, tasks: [...state.tasks, task] };
  emit();
  return task;
}

export function updateTask(id, patch, notify = true) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) =>
      task.id === id ? { ...task, ...patch, updatedAt: now } : task,
    ),
  };
  if (notify) emit();
  else persist();
}

export function renameTask(id, title, notify = true) {
  const trimmed = title.trim();
  if (!trimmed) return;
  const current = state.tasks.find((task) => task.id === id);
  if (!current || current.title === trimmed) return;
  // Future occurrences of a repeating task take the new title too.
  if (seriesById(current.seriesId)) {
    state = {
      ...state,
      series: state.series.map((series) =>
        series.id === current.seriesId ? { ...series, title: trimmed } : series,
      ),
    };
  }
  updateTask(id, { title: trimmed }, notify);
}

/** Pinned tasks stay on top of today and carry over until they are done. */
export function togglePin(id) {
  const current = state.tasks.find((task) => task.id === id);
  if (!current) return;
  const pinned = !current.pinned;
  const updated = { ...current, pinned, updatedAt: Date.now() };
  const rest = state.tasks.filter((task) => task.id !== id);
  // Pinning moves the task to the top; unpinning leaves it where it is.
  state = {
    ...state,
    tasks: pinned ? [updated, ...rest] : state.tasks.map((task) => (task.id === id ? updated : task)),
  };
  emit();
}

/** Manual reorder: puts task `id` right before (or after) task `targetId`. */
export function moveTask(id, targetId, after = false) {
  if (id === targetId) return;
  const moving = state.tasks.find((task) => task.id === id);
  if (!moving) return;
  const rest = state.tasks.filter((task) => task.id !== id);
  const index = rest.findIndex((task) => task.id === targetId);
  if (index < 0) return;
  const at = after ? index + 1 : index;
  const tasks = [...rest.slice(0, at), moving, ...rest.slice(at)];
  if (tasks.every((task, i) => task === state.tasks[i])) return;
  state = { ...state, tasks };
  emit();
}

/**
 * Permanently removes one day: its archived entries and the live tasks that belong
 * to it (deleted ones included). Today is never removed this way.
 */
export function purgeDay(date) {
  if (date === todayKey()) return;
  state = {
    ...state,
    archive: state.archive.filter((day) => day.date !== date),
    tasks: state.tasks.filter((task) => taskDay(task) !== date),
  };
  emit();
}

/** Whether there is anything to show in Data: live, deleted or archived tasks. */
export function hasHistory() {
  return state.tasks.length > 0 || state.archive.some((day) => day.tasks?.length);
}

export function seriesOf(task) {
  return seriesById(task?.seriesId);
}

/**
 * Makes a task repeat every `every` days from its day. The end is either `until`
 * ("YYYY-MM-DD"), `count` occurrences (this one included) or neither (forever).
 */
export function setRepeat(id, { every, until = null, count = null }) {
  const task = state.tasks.find((item) => item.id === id);
  if (!task) return;
  const step = Math.min(365, Math.max(1, Math.floor(Number(every)) || 1));
  const start = taskDay(task);
  let end = null;
  const times = Math.floor(Number(count));
  if (times >= 1) end = addDays(start, (times - 1) * step);
  else if (until) end = until < start ? start : until;
  const existing = seriesById(task.seriesId);
  const series = {
    id: existing?.id ?? crypto.randomUUID(),
    title: task.title,
    every: step,
    start,
    until: end,
    lastSpawned: existing && existing.lastSpawned > start ? existing.lastSpawned : start,
  };
  state = {
    ...state,
    series: existing
      ? state.series.map((item) => (item.id === series.id ? series : item))
      : [...state.series, series],
    tasks: state.tasks.map((item) =>
      item.id === id ? { ...item, seriesId: series.id, updatedAt: Date.now() } : item,
    ),
  };
  pruneSeries(todayKey());
  rollOver(todayKey());
  emit();
}

/**
 * Stops a task's repetition. Occurrences already created stay; they keep their
 * `seriesId` so only the newest of them carries over.
 */
export function clearRepeat(id) {
  const task = state.tasks.find((item) => item.id === id);
  if (!seriesById(task?.seriesId)) return;
  state = {
    ...state,
    series: state.series.filter((series) => series.id !== task.seriesId),
  };
  emit();
}

export function toggleTask(id) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== id) return task;
      const settled = settleTimer(task, now);
      const completed = !settled.completed;
      return {
        ...settled,
        completed,
        completedAt: completed ? now : null,
        updatedAt: now,
      };
    }),
  };
  emit();
}

export function softDelete(id) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== id) return task;
      return {
        ...settleTimer(task, now),
        deletedAt: now,
        updatedAt: now,
      };
    }),
  };
  emit();
}

export function restoreTask(id) {
  updateTask(id, { deletedAt: null });
}

/** Permanently removes a soft-deleted task. Active tasks are never touched. */
export function purgeTask(id) {
  state = {
    ...state,
    tasks: state.tasks.filter((task) => !(task.id === id && task.deletedAt)),
  };
  emit();
}

/** Permanently removes every soft-deleted task of today's list. Archive stays. */
export function purgeDeleted() {
  state = { ...state, tasks: state.tasks.filter((task) => !task.deletedAt) };
  emit();
}

export function startTimer(id) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.deletedAt) return task;
      if (task.id === id) {
        if (task.timerStartedAt) return task;
        return { ...task, timerStartedAt: now, updatedAt: now };
      }
      return settleTimer(task, now);
    }),
  };
  emit();
}

export function pauseTimer(id) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) =>
      task.id === id ? settleTimer(task, now) : task,
    ),
  };
  emit();
}

export function completeFromFocus(id) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== id) return task;
      const settled = settleTimer(task, now);
      return {
        ...settled,
        completed: true,
        completedAt: now,
        updatedAt: now,
      };
    }),
  };
  emit();
}

function patchTaskComments(taskId, mutate) {
  const now = Date.now();
  state = {
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== taskId) return task;
      return {
        ...task,
        comments: mutate([...(task.comments ?? [])]),
        updatedAt: now,
      };
    }),
  };
  emit();
}

export function addComment(taskId, text) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const now = Date.now();
  const comment = {
    id: crypto.randomUUID(),
    text: trimmed,
    createdAt: now,
    updatedAt: now,
  };
  patchTaskComments(taskId, (comments) => [...comments, comment]);
  return comment;
}

export function updateComment(taskId, commentId, text) {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const current = state.tasks
    .find((task) => task.id === taskId)
    ?.comments?.find((comment) => comment.id === commentId);
  if (!current || current.text === trimmed) return false;
  const now = Date.now();
  patchTaskComments(taskId, (comments) =>
    comments.map((comment) =>
      comment.id === commentId ? { ...comment, text: trimmed, updatedAt: now } : comment,
    ),
  );
  return true;
}

export function deleteComment(taskId, commentId) {
  patchTaskComments(taskId, (comments) => comments.filter((comment) => comment.id !== commentId));
}

export function resetTasks() {
  state = {
    ...state,
    tasks: [],
    series: [],
    lastResetDate: todayKey(),
  };
  emit();
}

export function updateSettings(patch) {
  state = {
    ...state,
    settings: { ...state.settings, ...patch },
  };
  // Turning carry-over on moves pending tasks of past days right away.
  rollOver(todayKey());
  emit();
}

export function activeTasks() {
  return state.tasks.filter((task) => !task.deletedAt);
}

/** Active tasks grouped by creation day, newest day first. Today is always present. */
export function activeTasksByDay() {
  const today = todayKey();
  const byDate = new Map([[today, []]]);
  for (const task of activeTasks()) {
    const date = taskDay(task);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(task);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, tasks]) => ({ date, isToday: date === today, tasks }));
}

export function deletedTasks() {
  return state.tasks
    .filter((task) => task.deletedAt)
    .slice()
    .sort((a, b) => b.deletedAt - a.deletedAt);
}

export function runningTask() {
  return state.tasks.find((task) => task.timerStartedAt && !task.deletedAt) ?? null;
}

export function elapsedMs(task, now = Date.now()) {
  if (!task) return 0;
  return task.timeSpentMs + (task.timerStartedAt ? now - task.timerStartedAt : 0);
}

export function msUntilMidnight() {
  const now = new Date();
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return next.getTime() - now.getTime();
}

export function exportPayload() {
  const snapshot = JSON.parse(JSON.stringify(state));
  // Newest first, like Data and the PDF: today's tasks, then archived days from the latest.
  snapshot.tasks = snapshot.tasks
    .map((task) => settleTimer(task))
    .sort((a, b) => (taskDay(a) < taskDay(b) ? 1 : taskDay(a) > taskDay(b) ? -1 : 0));
  snapshot.archive = snapshot.archive
    .slice()
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.archivedAt - a.archivedAt));
  snapshot.exportedAt = new Date().toISOString();
  return snapshot;
}

export function dayKeyOf(timestamp) {
  return todayKey(new Date(timestamp));
}

export function yesterdayKey(now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() - 1);
  return todayKey(date);
}

/**
 * Every day with tasks, newest first. Archived days keep their archive date;
 * live tasks are grouped by the day they were created. Today is always present.
 */
export function historyDays() {
  const today = todayKey();
  const byDate = new Map([[today, []]]);
  const push = (date, tasks) => {
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(...tasks);
  };
  for (const day of state.archive) push(day.date, day.tasks);
  for (const task of state.tasks) push(taskDay(task), [task]);
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, tasks]) => ({
      date,
      isToday: date === today,
      tasks: tasks.slice().sort((a, b) => a.createdAt - b.createdAt),
    }));
}

export function taskStatus(task) {
  if (task.deletedAt) return 'deleted';
  if (task.timerStartedAt) return 'running';
  if (task.completed) return 'done';
  return 'pending';
}

export { todayKey };
