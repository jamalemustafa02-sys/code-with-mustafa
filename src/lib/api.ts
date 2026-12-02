// In-memory token store only (never stored in localStorage or sessionStorage)
let mainToken: string | null = null;
let dailySummaryToken: string | null = null;
let financialToken: string | null = null;
let testDuesToken: string | null = null;

export function setMainToken(token: string | null): void {
  mainToken = token;
}

export function getMainToken(): string | null {
  return mainToken;
}

export function setDailySummaryToken(token: string | null): void {
  dailySummaryToken = token;
}

export function getDailySummaryToken(): string | null {
  return dailySummaryToken;
}

export function setFinancialToken(token: string | null): void {
  financialToken = token;
}

export function getFinancialToken(): string | null {
  return financialToken;
}

export function setTestDuesToken(token: string | null): void {
  testDuesToken = token;
}

export function getTestDuesToken(): string | null {
  return testDuesToken;
}

export function clearAllTokens(): void {
  mainToken = null;
  dailySummaryToken = null;
  financialToken = null;
  testDuesToken = null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'TalentAcademy');
  if (mainToken) {
    headers.set('Authorization', `Bearer ${mainToken}`);
  }
  if (dailySummaryToken) {
    headers.set('X-Daily-Summary-Token', dailySummaryToken);
  }
  if (financialToken) {
    headers.set('X-Financial-Token', financialToken);
  }
  if (testDuesToken) {
    headers.set('X-Test-Dues-Token', testDuesToken);
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : {};

  if (!res.ok) {
    if (
      (res.status === 401 || res.status === 403) &&
      url !== '/api/auth/login' &&
      url !== '/api/auth/daily-summary/unlock' &&
      url !== '/api/auth/financial/unlock' &&
      url !== '/api/auth/test-dues/unlock'
    ) {
      if (data?.code === 'DAILY_SUMMARY_LOCKED') {
        dailySummaryToken = null;
      } else if (data?.code === 'FINANCIAL_LOCKED') {
        financialToken = null;
      } else if (data?.code === 'TEST_DUES_LOCKED') {
        testDuesToken = null;
      }
    }
    throw new ApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.code
    );
  }

  return data as T;
}

export async function downloadProtectedFile(url: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-Requested-With', 'TalentAcademy');
  if (mainToken) headers.set('Authorization', `Bearer ${mainToken}`);
  if (dailySummaryToken) headers.set('X-Daily-Summary-Token', dailySummaryToken);
  if (financialToken) headers.set('X-Financial-Token', financialToken);
  if (testDuesToken) headers.set('X-Test-Dues-Token', testDuesToken);

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new ApiError(err?.error || `Download failed (${res.status})`, res.status, err?.code);
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match ? match[1] : fallbackFilename;

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
