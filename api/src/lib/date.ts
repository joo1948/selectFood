/**
 * 날짜·시각 규칙
 * - 날짜는 `YYYY-MM-DD` (KST 기준), 시각은 ISO-8601 UTC 문자열로 주고받는다.
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

/** 현재 시각을 ISO-8601 UTC 문자열로 */
export function toIso(date: Date = new Date()): string {
  return date.toISOString();
}

/** KST 기준 오늘 날짜 `YYYY-MM-DD` */
export function todayKst(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` 형식이면서 실제로 존재하는 날짜인지 확인 */
export function isValidDateString(value: string): boolean {
  if (!DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** 날짜 문자열에 일수를 더한다 */
export function addDays(dateString: string, days: number): string {
  const [year, month, day] = dateString.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/** `toDate - fromDate` 일수. D-day 표기와 같은 의미이며, 음수면 이미 지난 날짜다. */
export function diffDays(fromDate: string, toDate: string): number {
  const from = Date.parse(`${fromDate}T00:00:00Z`);
  const to = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((to - from) / MS_PER_DAY);
}
