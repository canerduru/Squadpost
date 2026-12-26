export interface HourRange {
  start: string;
  end: string;
}

export type ActiveHoursResult = { ranges: HourRange[] } | { error: 'invalid_format' | 'invalid_range' | 'too_many' };

export const MAX_ACTIVE_RANGES = 3;

const RANGE = /^(\d{1,2}):([0-5]\d)\s*[-–—]\s*(\d{1,2}):([0-5]\d)$/;
const hhmm = (h: string, m: string) => `${h.padStart(2, '0')}:${m}`;

// "18:00-21:00, 12:00-13:00": the founder's own reading of when followers are online, in the brand's time zone.
export function parseActiveHours(text: string): ActiveHoursResult {
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length > MAX_ACTIVE_RANGES) return { error: 'too_many' };
  const ranges: HourRange[] = [];
  for (const part of parts) {
    const m = RANGE.exec(part);
    if (!m || Number(m[1]) > 23 || Number(m[3]) > 23) return { error: 'invalid_format' };
    const range = { start: hhmm(m[1], m[2]), end: hhmm(m[3], m[4]) };
    if (range.end <= range.start) return { error: 'invalid_range' };
    ranges.push(range);
  }
  return { ranges };
}
