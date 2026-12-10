import { getLocale, t } from './i18n/index.js';

export function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function relativeTime(timestamp, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 60) return t('relative.now');
  const minutes = Math.floor(seconds / 60);
  if (minutes === 1) return t('relative.minute');
  if (minutes < 60) return t('relative.minutes', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return t('relative.hour');
  if (hours < 24) return t('relative.hours', { n: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return t('relative.day');
  if (days < 30) return t('relative.days', { n: days });
  const months = Math.floor(days / 30);
  if (months === 1) return t('relative.month');
  if (months < 12) return t('relative.months', { n: months });
  const years = Math.floor(days / 365);
  return years === 1 ? t('relative.year') : t('relative.years', { n: years });
}

export function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function localeTag() {
  return getLocale() === 'es' ? 'es' : 'en';
}

export function formatClock(timestamp) {
  return new Intl.DateTimeFormat(localeTag(), {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

export function formatLongDate(date = new Date()) {
  return new Intl.DateTimeFormat(localeTag(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function formatArchiveDate(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(localeTag(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

/** "Mon, Dec 8" style label for a "YYYY-MM-DD" key. */
export function formatShortDate(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Intl.DateTimeFormat(localeTag(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(year, month - 1, day));
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 6 || hour >= 20) return t('home.greetingEvening');
  if (hour < 12) return t('home.greetingMorning');
  return t('home.greetingAfternoon');
}

/** Compact duration for reports and chat: "1h 20m", "25m", "<1m". */
export function formatSpent(ms) {
  // Floor, not round: "59m" until a full hour is really tracked.
  const minutes = Math.floor(Math.max(0, ms) / 60000);
  if (minutes < 1) return '<1m';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}
