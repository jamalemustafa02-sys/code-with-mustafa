import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb, writeAuditLog } from './db.js';
import { getKarachiISOString } from './timezone.js';

const RUNTIME_HMAC_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || RUNTIME_HMAC_SECRET;
}

export function getAuthorizedGmail(): string {
  return process.env.AUTHORIZED_GMAIL?.trim() || 'Jamalemustafa414@gmail.com';
}

export function isAuthorizedGmail(email: string): boolean {
  return email.trim().toLowerCase() === getAuthorizedGmail().toLowerCase();
}

export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(plain, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function constantTimeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getSecurityStatus(): {
  bootstrapRequired: boolean;
  authorizedGmailHint: string;
  hasEnvWebsitePassword: boolean;
  hasEnvFinancialKey: boolean;
} {
  const db = getDb();
  const hasEnvWebsitePassword = Boolean(process.env.ADMIN_WEBSITE_PASSWORD?.trim());
  const hasEnvFinancialKey = Boolean(process.env.FINANCIAL_LOCK_KEY?.trim());
  const dbWebsiteRow = db
    .prepare("SELECT value FROM app_security WHERE key = 'admin_password_hash'")
    .get() as { value: string } | undefined;
  const dbFinancialRow = db
    .prepare("SELECT value FROM app_security WHERE key = 'financial_lock_hash'")
    .get() as { value: string } | undefined;

  const websiteReady = hasEnvWebsitePassword || Boolean(dbWebsiteRow?.value);
  const financialReady = hasEnvFinancialKey || Boolean(dbFinancialRow?.value);

  return {
    bootstrapRequired: !(websiteReady && financialReady),
    authorizedGmailHint: getAuthorizedGmail(),
    hasEnvWebsitePassword,
    hasEnvFinancialKey,
  };
}

export function verifyWebsitePassword(candidate: string): boolean {
  const envPass = process.env.ADMIN_WEBSITE_PASSWORD?.trim();
  if (envPass) {
    return constantTimeStringEqual(candidate, envPass);
  }
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_security WHERE key = 'admin_password_hash'")
    .get() as { value: string } | undefined;
  if (!row?.value) return false;
  return verifySecret(candidate, row.value);
}

export function verifyTestDuesPassword(candidate: string): boolean {
  const envPass = process.env.TEST_DUES_ADMIN_PASSWORD?.trim();
  if (envPass) {
    return constantTimeStringEqual(candidate, envPass);
  }
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_security WHERE key = 'test_dues_admin_hash'")
    .get() as { value: string } | undefined;
  if (!row?.value) return false;
  return verifySecret(candidate, row.value);
}

export function verifyFinancialLockKey(candidate: string): boolean {
  const envKey = process.env.FINANCIAL_LOCK_KEY?.trim();
  if (envKey) {
    return constantTimeStringEqual(candidate, envKey);
  }
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_security WHERE key = 'financial_lock_hash'")
    .get() as { value: string } | undefined;
  if (!row?.value) return false;
  return verifySecret(candidate, row.value);
}

export function verifyDailySummaryPassword(candidate: string): boolean {
  const envPass = process.env.DAILY_SUMMARY_LOCK_PASSWORD?.trim();
  if (envPass) {
    return constantTimeStringEqual(candidate, envPass);
  }
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_security WHERE key = 'daily_summary_lock_hash'")
    .get() as { value: string } | undefined;
  if (!row?.value) return false;
  return verifySecret(candidate, row.value);
}

export function claimInitialSecurity(
  email: string,
  websitePassword: string,
  financialLockKey: string,
  ipAddress: string
): void {
  if (!isAuthorizedGmail(email)) {
    throw new Error('Only the authorized administrator Gmail can initialize security');
  }
  const status = getSecurityStatus();
  if (!status.bootstrapRequired) {
    throw new Error('Security credentials are already configured');
  }
  if (websitePassword.length < 8) {
    throw new Error('Website password must be at least 8 characters');
  }
  if (financialLockKey.length < 6) {
    throw new Error('Financial Lock Key must be at least 6 characters');
  }
  if (websitePassword === financialLockKey) {
    throw new Error('Financial Lock Key must be different from the Website Password');
  }

  const db = getDb();
  const nowIso = getKarachiISOString();
  if (!process.env.ADMIN_WEBSITE_PASSWORD?.trim()) {
    const existing = db
      .prepare("SELECT 1 FROM app_security WHERE key = 'admin_password_hash'")
      .get();
    if (!existing) {
      db.prepare(
        `INSERT INTO app_security (key, value, updated_at) VALUES ('admin_password_hash', ?, ?)`
      ).run(hashSecret(websitePassword), nowIso);
    }
  }
  if (!process.env.FINANCIAL_LOCK_KEY?.trim()) {
    const existing = db
      .prepare("SELECT 1 FROM app_security WHERE key = 'financial_lock_hash'")
      .get();
    if (!existing) {
      db.prepare(
        `INSERT INTO app_security (key, value, updated_at) VALUES ('financial_lock_hash', ?, ?)`
      ).run(hashSecret(financialLockKey), nowIso);
    }
  }

  writeAuditLog(
    getAuthorizedGmail(),
    'SECURITY_INITIALIZED',
    'app_security',
    'bootstrap',
    'Initial administrator password and financial lock key claimed',
    ipAddress
  );
}

function hashToken(rawToken: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(rawToken)
    .digest('hex');
}

// In-memory rate limiter for auth and sensitive endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const current = rateBuckets.get(bucketKey);
  if (!current || current.resetAt <= now) {
    rateBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSeconds: 0 };
  }
  if (current.count >= maxRequests) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }
  current.count += 1;
  return { allowed: true, retryAfterSeconds: 0 };
}

export function issueSessionToken(
  scope: 'MAIN' | 'DAILY_SUMMARY' | 'FINANCIAL' | 'TEST_DUES',
  ttlMs: number
): { token: string; expiresAt: number } {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + ttlMs;

  db.prepare(
    `INSERT INTO sessions (token_hash, email, scope, expires_at, last_activity_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, getAuthorizedGmail(), scope, expiresAt, now, now);

  // Clean up expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);

  return { token: rawToken, expiresAt };
}

export function verifySessionToken(
  rawToken: string | undefined,
  requiredScope: 'MAIN' | 'DAILY_SUMMARY' | 'FINANCIAL' | 'TEST_DUES',
  inactivityLimitMs?: number
): { valid: boolean; email?: string } {
  if (!rawToken) return { valid: false };
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const now = Date.now();

  const row = db
    .prepare(
      `SELECT token_hash, email, scope, expires_at, last_activity_at
       FROM sessions
       WHERE token_hash = ? AND scope = ?`
    )
    .get(tokenHash, requiredScope) as
    | {
        token_hash: string;
        email: string;
        scope: string;
        expires_at: number;
        last_activity_at: number;
      }
    | undefined;

  if (!row) return { valid: false };
  if (now > row.expires_at) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return { valid: false };
  }
  if (inactivityLimitMs && now - row.last_activity_at > inactivityLimitMs) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return { valid: false };
  }
  if (!isAuthorizedGmail(row.email)) {
    return { valid: false };
  }

  db.prepare('UPDATE sessions SET last_activity_at = ? WHERE token_hash = ?').run(now, tokenHash);
  return { valid: true, email: row.email };
}

export function revokeSessionToken(rawToken: string | undefined): void {
  if (!rawToken) return;
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

export function revokeAllSessions(): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions').run();
}

export interface AuthedRequest extends Request {
  adminEmail?: string;
}

export function requireMainAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
  const check = verifySessionToken(token, 'MAIN', 12 * 60 * 60 * 1000);
  if (!check.valid || !check.email) {
    res.status(401).json({
      error: 'Authentication required. Please sign in with your authorized Gmail and password.',
    });
    return;
  }
  req.adminEmail = check.email;
  next();
}

export function requireDailySummaryAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = req.headers['x-daily-summary-token'];
  const rawToken = typeof token === 'string' ? token.trim() : undefined;
  const check = verifySessionToken(rawToken, 'DAILY_SUMMARY', 15 * 60 * 1000);
  if (!check.valid) {
    res.status(403).json({
      error: 'Daily Summary requires authorized Gmail and password verification.',
      code: 'DAILY_SUMMARY_LOCKED',
    });
    return;
  }
  next();
}

export function requireFinancialAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = req.headers['x-financial-token'];
  const rawToken = typeof token === 'string' ? token.trim() : undefined;
  const check = verifySessionToken(rawToken, 'FINANCIAL', 5 * 60 * 1000);
  if (!check.valid) {
    res.status(403).json({
      error: 'Financial & Fee Management records are locked. Please enter your administrator Lock Key.',
      code: 'FINANCIAL_LOCKED',
    });
    return;
  }
  next();
}

export function requireFinancialOrDailyAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const finToken = req.headers['x-financial-token'];
  const rawFin = typeof finToken === 'string' ? finToken.trim() : undefined;
  if (verifySessionToken(rawFin, 'FINANCIAL', 5 * 60 * 1000).valid) {
    next();
    return;
  }
  const dailyToken = req.headers['x-daily-summary-token'];
  const rawDaily = typeof dailyToken === 'string' ? dailyToken.trim() : undefined;
  if (verifySessionToken(rawDaily, 'DAILY_SUMMARY', 15 * 60 * 1000).valid) {
    next();
    return;
  }
  res.status(403).json({
    error: 'Financial & Fee records are locked. Please unlock with your administrator Lock Key.',
    code: 'FINANCIAL_LOCKED',
  });
}

export function requireTestDuesAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = req.headers['x-test-dues-token'];
  const rawToken = typeof token === 'string' ? token.trim() : undefined;
  if (verifySessionToken(rawToken, 'TEST_DUES', 15 * 60 * 1000).valid) {
    next();
    return;
  }
  const dailyToken = req.headers['x-daily-summary-token'];
  const rawDaily = typeof dailyToken === 'string' ? dailyToken.trim() : undefined;
  if (verifySessionToken(rawDaily, 'DAILY_SUMMARY', 15 * 60 * 1000).valid) {
    next();
    return;
  }
  res.status(403).json({
    error: 'Test Dues section is locked. Please enter your administrator authorization password.',
    code: 'TEST_DUES_LOCKED',
  });
}
