export const KARACHI_TZ = 'Asia/Karachi';

export interface ClassDefinition {
  id: string;
  name: string;
  sortOrder: number;
  defaultMonthlyFee: number;
}

export const ACADEMY_CLASSES: ClassDefinition[] = [
  { id: 'pg', name: 'PG', sortOrder: 1, defaultMonthlyFee: 2500 },
  { id: 'prep', name: 'Prep', sortOrder: 2, defaultMonthlyFee: 2500 },
  { id: 'nursery', name: 'Nursery', sortOrder: 3, defaultMonthlyFee: 2500 },
  { id: 'class-1', name: 'Class 1', sortOrder: 4, defaultMonthlyFee: 3000 },
  { id: 'class-2', name: 'Class 2', sortOrder: 5, defaultMonthlyFee: 3000 },
  { id: 'class-3', name: 'Class 3', sortOrder: 6, defaultMonthlyFee: 3000 },
  { id: 'class-4', name: 'Class 4', sortOrder: 7, defaultMonthlyFee: 3500 },
  { id: 'class-5', name: 'Class 5', sortOrder: 8, defaultMonthlyFee: 3500 },
  { id: 'class-6', name: 'Class 6', sortOrder: 9, defaultMonthlyFee: 4000 },
  { id: 'class-7', name: 'Class 7', sortOrder: 10, defaultMonthlyFee: 4000 },
  { id: 'class-8', name: 'Class 8', sortOrder: 11, defaultMonthlyFee: 4500 },
  { id: 'class-9', name: 'Class 9', sortOrder: 12, defaultMonthlyFee: 5000 },
  { id: 'class-10', name: 'Class 10', sortOrder: 13, defaultMonthlyFee: 5000 },
  { id: 'pre-9', name: 'Pre 9', sortOrder: 14, defaultMonthlyFee: 4500 },
  { id: 'first-year', name: 'First Year', sortOrder: 15, defaultMonthlyFee: 6000 },
  { id: 'second-year', name: 'Second Year', sortOrder: 16, defaultMonthlyFee: 6000 },
];

export function getKarachiDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: KARACHI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getKarachiMonthString(date: Date = new Date()): string {
  return getKarachiDateString(date).slice(0, 7);
}

export function getKarachiISOString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: KARACHI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}+05:00`;
}

export function getKarachiISOWeek(dateStr?: string): string {
  const target = dateStr || getKarachiDateString();
  const [y, m, d] = target.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidMonthString(monthStr: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return false;
  const [, m] = monthStr.split('-').map(Number);
  return m >= 1 && m <= 12;
}

export function getMonthDueDate(monthStr: string, dueDay: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const clampedDay = Math.max(1, Math.min(dueDay || 30, daysInMonth));
  return `${monthStr}-${String(clampedDay).padStart(2, '0')}`;
}

export function enumerateMonths(startMonth: string, endMonth: string): string[] {
  if (!isValidMonthString(startMonth) || !isValidMonthString(endMonth)) return [];
  if (startMonth > endMonth) return [];
  const months: string[] = [];
  let [y, m] = startMonth.split('-').map(Number);
  const [endY, endM] = endMonth.split('-').map(Number);
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 120) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return months;
}
