import { Pipe } from '@angular/core';
import type { PipeTransform } from '@angular/core';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Arabic count phrase: 1 → singular, 2 → dual, 3–10 → plural, 11+ → singular accusative. */
function arabicCount(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n} ${n <= 10 ? few : many}`;
}

/** "منذ 10 دقائق", "منذ ساعة", "منذ يومين"... */
export function timeAgo(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  if (diff < MINUTE) return 'الآن';
  if (diff < HOUR) return `منذ ${arabicCount(Math.floor(diff / MINUTE), 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة')}`;
  if (diff < DAY) return `منذ ${arabicCount(Math.floor(diff / HOUR), 'ساعة', 'ساعتين', 'ساعات', 'ساعة')}`;
  return `منذ ${arabicCount(Math.floor(diff / DAY), 'يوم', 'يومين', 'أيام', 'يومًا')}`;
}

@Pipe({ name: 'timeAgo' })
export class TimeAgoPipe implements PipeTransform {
  transform(iso: string): string {
    return timeAgo(iso);
  }
}
