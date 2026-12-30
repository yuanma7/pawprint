import { dateLabel, timeLabel } from './dates';
import type { Walk } from './walks';

/** "Today, 6:30 PM", or just "Today" for a walk with no start time. */
export function whenLabel(walk: Walk): string {
  return walk.time ? `${dateLabel(walk.date)}, ${timeLabel(walk.time)}` : dateLabel(walk.date);
}
