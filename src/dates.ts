// Dates are kept as local "YYYY-MM-DD" strings, which also sort correctly.

/** No language, so that dates and times look the way they do on the rest of the phone. */
export const PHONE = undefined;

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

/** The day that weeks start on where the phone is from: 0 for Sunday, 1 for Monday. */
export function firstWeekday(): number {
  const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
    getWeekInfo?: () => { firstDay: number };
    weekInfo?: { firstDay: number };
  };
  return ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 7) % 7;
}

/** "M" */
export function dayLetter(key: string): string {
  return fromKey(key).toLocaleDateString(PHONE, { weekday: 'narrow' });
}

/** The date and time some minutes ago, with the time rounded down to 5 minutes. */
export function minutesAgo(minutes: number): { date: string; time: string } {
  const then = new Date(Date.now() - minutes * 60_000);
  then.setMinutes(Math.floor(then.getMinutes() / 5) * 5);
  return { date: toKey(then), time: toTime(then) };
}

/** 75 becomes "1 h 15 min" */
export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** "HH:MM" on a 24-hour clock */
function toTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function timeNow(): string {
  return toTime(new Date());
}

/** "18:30" becomes "6:30 PM" */
export function timeLabel(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString(PHONE, {
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "April 12, 2022" */
export function longDate(key: string): string {
  return fromKey(key).toLocaleDateString(PHONE, { month: 'long', day: 'numeric', year: 'numeric' });
}

/** "4 years old", or in months before the first birthday. */
export function ageLabel(birthday: string): string {
  const born = fromKey(birthday);
  const now = new Date();
  let months = (now.getFullYear() - born.getFullYear()) * 12 + now.getMonth() - born.getMonth();
  if (now.getDate() < born.getDate()) months -= 1;
  const years = Math.floor(months / 12);
  if (years > 0) return years === 1 ? '1 year old' : `${years} years old`;
  if (months < 1) return 'Less than a month old';
  return months === 1 ? '1 month old' : `${months} months old`;
}

/** "Dec 24" */
export function shortDate(key: string): string {
  return fromKey(key).toLocaleDateString(PHONE, { month: 'short', day: 'numeric' });
}

/** "today", "3 days ago", "2 weeks ago" or "September 2026" */
export function agoLabel(key: string): string {
  const days = Math.round((fromKey(daysAgo(0)).getTime() - fromKey(key).getTime()) / 86_400_000);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return '1 week ago';
  if (days < 56) return `${Math.floor(days / 7)} weeks ago`;
  return fromKey(key).toLocaleDateString(PHONE, { month: 'long', year: 'numeric' });
}

/** "Today", "Yesterday" or "Thu, Dec 24", with the year if it isn't this one. */
export function dateLabel(key: string): string {
  if (key === daysAgo(0)) return 'Today';
  if (key === daysAgo(1)) return 'Yesterday';
  const date = fromKey(key);
  return date.toLocaleDateString(PHONE, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  });
}
