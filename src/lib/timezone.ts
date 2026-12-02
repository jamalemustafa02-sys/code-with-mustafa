export const KARACHI_TZ = 'Asia/Karachi';

export function getKarachiToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: KARACHI_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getKarachiCurrentMonth(): string {
  return getKarachiToday().slice(0, 7);
}

export function formatDisplayDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(dt);
}

export function formatCurrencyPKR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `PKR ${safe.toLocaleString('en-PK', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function formatMonthYearLabel(monthStr: string): string {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr;
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

export const MONTH_OPTIONS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
];

export function shiftMonthString(monthStr: string, deltaMonths: number): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return getKarachiCurrentMonth();
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function getMonthFirstWeekdayOffset(monthStr: string): number {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return 0;
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
}

export function formatShortWeekday(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
  }).format(dt);
}

export interface ClassCardTheme {
  bg: string;
  border: string;
  hoverBorder: string;
  accentText: string;
  chipBg: string;
}

const ELECTRIC_BLUE_THEMES: ClassCardTheme[] = [
  // Crystal Indigo to Electric Blue
  {
    bg: 'bg-gradient-to-br from-[#312e81]/42 via-[#09183e]/54 to-[#030714]/68 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(224,242,254,0.24),0_12px_30px_rgba(2,6,23,0.52),0_0_20px_rgba(79,70,229,0.14)]',
    border: 'border-indigo-300/32',
    hoverBorder: 'hover:-translate-y-0.5 hover:border-cyan-300/65 hover:shadow-[inset_0_1px_0_rgba(236,254,255,0.36),0_0_32px_rgba(56,189,248,0.28),0_0_20px_rgba(139,92,246,0.22)] transition-all duration-300 ease-out',
    accentText: 'text-sky-200',
    chipBg: 'bg-indigo-500/20 border border-cyan-300/30 backdrop-blur-md',
  },
  // Crystal Azure to Radiant Cyan
  {
    bg: 'bg-gradient-to-br from-[#0e3a78]/44 via-[#07183c]/54 to-[#030713]/68 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(207,250,254,0.24),0_12px_30px_rgba(2,6,23,0.52),0_0_20px_rgba(14,165,233,0.14)]',
    border: 'border-cyan-300/32',
    hoverBorder: 'hover:-translate-y-0.5 hover:border-cyan-200/70 hover:shadow-[inset_0_1px_0_rgba(236,254,255,0.36),0_0_32px_rgba(34,211,238,0.28)] transition-all duration-300 ease-out',
    accentText: 'text-cyan-200',
    chipBg: 'bg-cyan-500/20 border border-cyan-300/35 backdrop-blur-md',
  },
  // Violet Crystal to Electric Cobalt
  {
    bg: 'bg-gradient-to-br from-[#4c1d95]/38 via-[#0a173d]/54 to-[#030612]/68 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(233,213,255,0.24),0_12px_30px_rgba(2,6,23,0.52),0_0_20px_rgba(139,92,246,0.15)]',
    border: 'border-violet-300/32',
    hoverBorder: 'hover:-translate-y-0.5 hover:border-violet-200/70 hover:shadow-[inset_0_1px_0_rgba(243,232,255,0.36),0_0_32px_rgba(139,92,246,0.3),0_0_18px_rgba(56,189,248,0.18)] transition-all duration-300 ease-out',
    accentText: 'text-violet-200',
    chipBg: 'bg-violet-500/20 border border-violet-300/35 backdrop-blur-md',
  },
  // Sapphire Crystal to Ocean Cyan
  {
    bg: 'bg-gradient-to-br from-[#0f3a6d]/44 via-[#071a38]/54 to-[#030713]/68 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(186,230,253,0.24),0_12px_30px_rgba(2,6,23,0.52),0_0_20px_rgba(6,182,212,0.14)]',
    border: 'border-sky-300/32',
    hoverBorder: 'hover:-translate-y-0.5 hover:border-cyan-200/68 hover:shadow-[inset_0_1px_0_rgba(236,254,255,0.36),0_0_32px_rgba(6,182,212,0.28)] transition-all duration-300 ease-out',
    accentText: 'text-cyan-200',
    chipBg: 'bg-sky-500/20 border border-cyan-300/30 backdrop-blur-md',
  },
  // Royal Sapphire to Midnight Prism
  {
    bg: 'bg-gradient-to-br from-[#1d4ed8]/38 via-[#0a1a44]/54 to-[#030714]/68 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(219,234,254,0.25),0_12px_30px_rgba(2,6,23,0.52),0_0_20px_rgba(37,99,235,0.16)]',
    border: 'border-blue-300/34',
    hoverBorder: 'hover:-translate-y-0.5 hover:border-sky-200/70 hover:shadow-[inset_0_1px_0_rgba(224,242,254,0.38),0_0_32px_rgba(59,130,246,0.32)] transition-all duration-300 ease-out',
    accentText: 'text-blue-100',
    chipBg: 'bg-blue-500/22 border border-sky-300/35 backdrop-blur-md',
  },
  // Deep Violet-Cyan Prism
  {
    bg: 'bg-gradient-to-br from-[#2e1065]/36 via-[#0a2352]/52 to-[#030610]/68 backdrop-blur-2xl shadow-[inset_0_1px_0_rgba(186,230,253,0.24),0_12px_30px_rgba(2,6,23,0.52),0_0_20px_rgba(56,189,248,0.14)]',
    border: 'border-cyan-300/30',
    hoverBorder: 'hover:-translate-y-0.5 hover:border-cyan-200/68 hover:shadow-[inset_0_1px_0_rgba(224,242,254,0.36),0_0_32px_rgba(56,189,248,0.28),0_0_18px_rgba(139,92,246,0.18)] transition-all duration-300 ease-out',
    accentText: 'text-sky-100',
    chipBg: 'bg-sky-500/20 border border-cyan-300/32 backdrop-blur-md',
  },
];

export function getClassTheme(index: number): ClassCardTheme {
  return ELECTRIC_BLUE_THEMES[index % ELECTRIC_BLUE_THEMES.length];
}
