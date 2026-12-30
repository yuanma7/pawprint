// Dates are kept as local "YYYY-MM-DD" strings, which also sort correctly.

export function toKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function fromKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function daysAgo(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return toKey(date);
}

/** The most recent Sunday, which is today on a Sunday. */
export function startOfWeek(): string {
  return daysAgo(new Date().getDay());
}

/** The time now, as "HH:MM" on a 24-hour clock. */
export function timeNow(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

/** "18:30" becomes "6:30 PM" */
export function timeLabel(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Dec 24" */
export function shortDate(key: string): string {
  return fromKey(key).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "Today", "Yesterday" or "Thu, Dec 24", with the year if it isn't this one. */
export function dateLabel(key: string): string {
  if (key === daysAgo(0)) return 'Today';
  if (key === daysAgo(1)) return 'Yesterday';
  const date = fromKey(key);
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}
