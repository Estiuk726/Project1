/**
 * Time zone helpers for PRD 12.3. Flight dates are local dates at the origin airport; times are
 * stored in UTC. Uses the platform's IANA database through Intl, no dependencies.
 */

function partsIn(tz: string, instant: Date): Record<string, number> {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts: Record<string, number> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return parts;
}

/** Offset of `tz` from UTC at `instant`, in minutes (e.g. +360 for Asia/Dhaka). */
export function offsetMinutes(tz: string, instant: Date): number {
  const p = partsIn(tz, instant);
  const asUtc = Date.UTC(
    p.year ?? 0,
    (p.month ?? 1) - 1,
    p.day ?? 1,
    p.hour ?? 0,
    p.minute ?? 0,
    p.second ?? 0,
  );
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60000);
}

/** The calendar date at `instant` in `tz`, YYYY-MM-DD. */
export function localDateIn(tz: string, instant: Date): string {
  const p = partsIn(tz, instant);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** The local wall-clock time at `instant` in `tz`, HH:MM. */
export function localTimeIn(tz: string, instant: Date): string {
  const p = partsIn(tz, instant);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/**
 * Converts a wall-clock date and time in `tz` to a UTC instant. In a DST gap the time is moved
 * forward by the gap; in an overlap the earlier instant is used.
 */
export function zonedTimeToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const naive = Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1, hh ?? 0, mm ?? 0);
  // Two passes settle the offset around DST changes.
  let guess = naive - offsetMinutes(tz, new Date(naive)) * 60000;
  guess = naive - offsetMinutes(tz, new Date(guess)) * 60000;
  return new Date(guess);
}

/** True when `tz` is a time zone the platform knows. */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y ?? 0, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}
