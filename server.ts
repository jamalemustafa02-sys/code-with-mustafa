import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import {
  askAiFindStudentAndTodayAttendance,
  computePendingFees,
  getAttendanceClassOverview,
  getClassHistoryDetails,
  getClassStudentsForHistory,
  getDailySummaryData,
  getDashboardSummary,
  getDefaultDueDay,
  getFinancialSummaryData,
  getMonthlyClassAttendanceRegister,
  getMonthlyFeeOverview,
  getNextRollNumberForClass,
  getStudentFeeDetails,
  getStudentFullAttendanceHistory,
  getStudentMonthlyFeeDetail,
} from './server/academyService.js';
import {
  createTestUser,
  getDuesReceivedClassDetail,
  getDuesReceivedOverview,
  getTestDuesClassSheet,
  getTestDuesPending,
  getTestDuesSheetOverview,
  getTestUserDetail,
  listStudentsWithTestDuesConfig,
  recordTestDuesPayment,
  removePendingStudentForCurrentPeriod,
  setTestDuesPeriodStatus,
  updateEntityTestDuesConfig,
} from './server/testUserService.js';
import {
  type AuthedRequest,
  checkRateLimit,
  claimInitialSecurity,
  getAuthorizedGmail,
  getSecurityStatus,
  isAuthorizedGmail,
  issueSessionToken,
  requireDailySummaryAuth,
  requireFinancialAuth,
  requireFinancialOrDailyAuth,
  requireMainAuth,
  requireTestDuesAuth,
  revokeAllSessions,
  revokeSessionToken,
  verifyDailySummaryPassword,
  verifyFinancialLockKey,
  verifySessionToken,
  verifyTestDuesPassword,
  verifyWebsitePassword,
} from './server/auth.js';
import {
  createDatabaseBackup,
  ensureScheduledBackups,
  getBackupById,
  getDb,
  getOffsiteBackupsDir,
  listBackups,
  resolveBackupFilePath,
  resolveOffsiteBackupFilePath,
  restoreDatabaseFromBackup,
  runInTransaction,
  verifyBackupFile,
  writeAuditLog,
} from './server/db.js';
import {
  getKarachiDateString,
  getKarachiISOString,
  getKarachiMonthString,
  isValidDateString,
  isValidMonthString,
} from './server/timezone.js';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function normalizePhoneForWhatsApp(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  const onlyDigits = digits.replace(/\+/g, '');
  if (onlyDigits.length < 10 || onlyDigits.length > 15) return null;
  if (digits.startsWith('+')) return onlyDigits;
  if (onlyDigits.startsWith('03') && onlyDigits.length === 11) {
    return `92${onlyDigits.slice(1)}`;
  }
  if (onlyDigits.startsWith('00')) {
    return onlyDigits.slice(2);
  }
  return onlyDigits;
}

function isWhatsAppConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

function generateStudentCode(db: ReturnType<typeof getDb>, admissionDate: string): string {
  const year = admissionDate.slice(0, 4);
  const rows = db
    .prepare('SELECT student_code FROM students WHERE student_code LIKE ?')
    .all(`TA-${year}-%`) as Array<{ student_code: string }>;

  let maxSeq = 0;
  for (const r of rows) {
    const parts = r.student_code.split('-');
    const num = Number(parts[2]);
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }
  return `TA-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
}

function generateReceiptNo(db: ReturnType<typeof getDb>, paymentDate: string): string {
  const compact = paymentDate.replace(/-/g, '');
  const row = db
    .prepare('SELECT COUNT(*) AS c FROM payments WHERE payment_date = ?')
    .get(paymentDate) as { c: number };
  const seq = Number(row?.c || 0) + 1;
  const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `RCP-${compact}-${String(seq).padStart(3, '0')}-${suffix}`;
}

function generateStaffCode(db: ReturnType<typeof getDb>): string {
  const rows = db
    .prepare('SELECT staff_code FROM staff')
    .all() as Array<{ staff_code: string }>;
  let maxSeq = 0;
  for (const r of rows) {
    const num = Number(String(r.staff_code).replace(/^STF-/, ''));
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }
  return `STF-${String(maxSeq + 1).padStart(4, '0')}`;
}

const VALID_PAYMENT_METHODS = [
  'Cash',
  'Bank Transfer',
  'JazzCash',
  'Easypaisa',
  'Cheque',
  'Online',
] as const;

function normalizePaymentMethod(raw: unknown): string {
  if (typeof raw !== 'string') return 'Cash';
  const trimmed = raw.trim();
  const match = VALID_PAYMENT_METHODS.find(
    (m) => m.toLowerCase() === trimmed.toLowerCase()
  );
  return match || 'Cash';
}

function sanitizeCsvCell(val: unknown): string {
  const raw = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

async function sendExport(
  res: express.Response,
  filenameBase: string,
  format: string,
  sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }>
): Promise<void> {
  if (format === 'csv') {
    const firstSheet = sheets[0] || { name: 'Report', rows: [] };
    const rows = firstSheet.rows;
    if (rows.length === 0) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.csv"`);
      res.send('Notice\nNo records for selection\n');
      return;
    }
    const headers = Object.keys(rows[0]);
    const lines = [
      headers.map(sanitizeCsvCell).join(','),
      ...rows.map((r) => headers.map((h) => sanitizeCsvCell(r[h])).join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.csv"`);
    res.send(lines.join('\r\n'));
    return;
  }

  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) {
    const safeRows = sheet.rows.length > 0 ? sheet.rows : [{ Notice: 'No records for selection' }];
    const ws = wb.addWorksheet(sheet.name.slice(0, 31));
    const keys = Object.keys(safeRows[0]);
    ws.columns = keys.map((k) => ({ header: k, key: k, width: 20 }));
    ws.addRows(safeRows);
  }
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.xlsx"`);
  res.send(buffer);
}

function asyncHandler(
  fn: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<void> | void
): express.RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

async function startServer(): Promise<void> {
  // Initialize DB & verify automatic scheduled backups on startup
  getDb();
  try {
    await ensureScheduledBackups();
  } catch (err) {
    console.error('Startup scheduled backup error:', err);
  }

  // Periodic hourly check for daily/weekly automatic backups
  setInterval(() => {
    ensureScheduledBackups().catch((err) => {
      console.error('Scheduled backup timer error:', err);
    });
  }, 60 * 60 * 1000);

  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, academy: 'TALENT ACADEMY', timezone: 'Asia/Karachi' });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // AUTHENTICATION ROUTES
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/auth/status', (_req, res) => {
    res.json(getSecurityStatus());
  });

  app.post('/api/auth/bootstrap-claim', (req, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`bootstrap:${ip}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many requests. Retry in ${rate.retryAfterSeconds}s.` });
      return;
    }

    const { email, websitePassword, financialLockKey } = req.body || {};
    if (typeof email !== 'string' || typeof websitePassword !== 'string' || typeof financialLockKey !== 'string') {
      res.status(400).json({ error: 'All fields are required.' });
      return;
    }
    try {
      claimInitialSecurity(email, websitePassword, financialLockKey, ip);
      res.json({ ok: true, message: 'Administrator security credentials configured.' });
    } catch (err) {
      res.status(403).json({ error: err instanceof Error ? err.message : 'Setup denied' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`login:${ip}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many login attempts. Try again in ${rate.retryAfterSeconds}s.` });
      return;
    }

    const status = getSecurityStatus();
    if (status.bootstrapRequired) {
      res.status(409).json({
        error: 'Initial security setup is required before logging in.',
        bootstrapRequired: true,
      });
      return;
    }

    const { email, password } = req.body || {};
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'Email address and password are required.' });
      return;
    }

    if (!isAuthorizedGmail(email)) {
      writeAuditLog(email || 'unknown', 'LOGIN_REJECTED_EMAIL', 'auth', 'main', 'Non-allowlisted Gmail attempt', ip);
      res.status(403).json({
        error: 'Access denied. Only the authorized administrator Gmail address is allowed.',
      });
      return;
    }

    if (!verifyWebsitePassword(password)) {
      writeAuditLog(getAuthorizedGmail(), 'LOGIN_BAD_PASSWORD', 'auth', 'main', 'Invalid website password', ip);
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }

    const session = issueSessionToken('MAIN', 12 * 60 * 60 * 1000);
    writeAuditLog(getAuthorizedGmail(), 'MAIN_LOGIN_SUCCESS', 'session', 'main', 'Password verified', ip);
    res.json({
      ok: true,
      token: session.token,
      expiresAt: session.expiresAt,
      email: getAuthorizedGmail(),
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined;
    revokeSessionToken(token);
    const dailyToken = req.headers['x-daily-summary-token'];
    if (typeof dailyToken === 'string') revokeSessionToken(dailyToken);
    const finToken = req.headers['x-financial-token'];
    if (typeof finToken === 'string') revokeSessionToken(finToken);
    const tdToken = req.headers['x-test-dues-token'];
    if (typeof tdToken === 'string') revokeSessionToken(tdToken);
    revokeAllSessions();
    res.json({ ok: true });
  });

  app.get('/api/auth/session', requireMainAuth, (req: AuthedRequest, res) => {
    const dailyToken =
      typeof req.headers['x-daily-summary-token'] === 'string'
        ? req.headers['x-daily-summary-token']
        : undefined;
    const finToken =
      typeof req.headers['x-financial-token'] === 'string'
        ? req.headers['x-financial-token']
        : undefined;
    const tdToken =
      typeof req.headers['x-test-dues-token'] === 'string'
        ? req.headers['x-test-dues-token']
        : undefined;

    res.json({
      authenticated: true,
      email: req.adminEmail,
      dailySummaryUnlocked: verifySessionToken(dailyToken, 'DAILY_SUMMARY', 15 * 60 * 1000).valid,
      financialUnlocked: verifySessionToken(finToken, 'FINANCIAL', 5 * 60 * 1000).valid,
      testDuesUnlocked:
        verifySessionToken(tdToken, 'TEST_DUES', 15 * 60 * 1000).valid ||
        verifySessionToken(dailyToken, 'DAILY_SUMMARY', 15 * 60 * 1000).valid,
    });
  });

  // Daily Summary unlock via configured Gmail + existing password
  app.post('/api/auth/daily-summary/unlock', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`daily_unlock:${ip}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many requests. Retry in ${rate.retryAfterSeconds}s.` });
      return;
    }

    const { email, password } = req.body || {};
    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'Configured Gmail address and existing password are required.' });
      return;
    }
    if (!isAuthorizedGmail(email)) {
      writeAuditLog(email, 'DAILY_SUMMARY_REJECTED_EMAIL', 'auth', 'daily_summary', '', ip);
      res.status(403).json({ error: 'Only the authorized administrator Gmail is allowed.' });
      return;
    }
    if (!verifyDailySummaryPassword(password)) {
      writeAuditLog(req.adminEmail!, 'DAILY_SUMMARY_BAD_PASSWORD', 'auth', 'daily_summary', '', ip);
      res.status(401).json({ error: 'Invalid email address or internal lock password.' });
      return;
    }

    const unlocked = issueSessionToken('DAILY_SUMMARY', 30 * 60 * 1000);
    writeAuditLog(req.adminEmail!, 'DAILY_SUMMARY_UNLOCKED', 'session', 'daily_summary', '', ip);
    res.json({ ok: true, dailySummaryToken: unlocked.token, expiresAt: unlocked.expiresAt });
  });

  app.post('/api/auth/daily-summary/lock', requireMainAuth, (req, res) => {
    const dailyToken = req.headers['x-daily-summary-token'];
    if (typeof dailyToken === 'string') revokeSessionToken(dailyToken);
    res.json({ ok: true });
  });

  // Financial Summary Lock Key
  app.post('/api/auth/financial/unlock', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`fin:${ip}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({ error: `Too many lock key attempts. Try again in ${rate.retryAfterSeconds}s.` });
      return;
    }
    const { lockKey } = req.body || {};
    if (typeof lockKey !== 'string' || !lockKey.trim()) {
      res.status(400).json({ error: 'Financial Lock Key is required.' });
      return;
    }
    if (!verifyFinancialLockKey(lockKey)) {
      writeAuditLog(req.adminEmail!, 'FINANCIAL_BAD_LOCK_KEY', 'auth', 'financial', '', ip);
      res.status(401).json({ error: 'Invalid Financial Lock Key.' });
      return;
    }
    const unlocked = issueSessionToken('FINANCIAL', 15 * 60 * 1000);
    writeAuditLog(req.adminEmail!, 'FINANCIAL_UNLOCKED', 'session', 'financial', '', ip);
    res.json({ ok: true, financialToken: unlocked.token, expiresAt: unlocked.expiresAt });
  });

  app.post('/api/auth/financial/lock', requireMainAuth, (req, res) => {
    const finToken = req.headers['x-financial-token'];
    if (typeof finToken === 'string') revokeSessionToken(finToken);
    res.json({ ok: true });
  });

  app.post('/api/auth/test-dues/unlock', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`testdues:${ip}`, 10, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many authorization attempts. Try again in ${rate.retryAfterSeconds}s.`,
      });
      return;
    }
    const { email, password } = req.body || {};
    if (typeof email === 'string' && email.trim() && !isAuthorizedGmail(email)) {
      writeAuditLog(email, 'TEST_DUES_REJECTED_EMAIL', 'auth', 'test_dues', '', ip);
      res.status(403).json({ error: 'Only the authorized administrator Gmail is allowed.' });
      return;
    }
    if (typeof password !== 'string' || !password.trim()) {
      res.status(400).json({ error: 'Administrator password is required.' });
      return;
    }
    const valid =
      verifyTestDuesPassword(password) ||
      verifyFinancialLockKey(password);
    if (!valid) {
      writeAuditLog(req.adminEmail!, 'TEST_DUES_BAD_PASSWORD', 'auth', 'test_dues', '', ip);
      res.status(403).json({ error: 'Invalid administrator authorization password.' });
      return;
    }
    const unlocked = issueSessionToken('TEST_DUES', 15 * 60 * 1000);
    writeAuditLog(req.adminEmail!, 'TEST_DUES_UNLOCKED', 'session', 'test_dues', '', ip);
    res.json({ ok: true, testDuesToken: unlocked.token, expiresAt: unlocked.expiresAt });
  });

  app.post('/api/auth/test-dues/lock', requireMainAuth, (req, res) => {
    const tdToken = req.headers['x-test-dues-token'];
    if (typeof tdToken === 'string') revokeSessionToken(tdToken);
    res.json({ ok: true });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // MAIN DASHBOARD & CLASSES
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/dashboard', requireMainAuth, (_req, res) => {
    res.json(getDashboardSummary());
  });

  app.get('/api/classes', requireMainAuth, (_req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT id, name, sort_order, default_monthly_fee FROM classes ORDER BY sort_order ASC')
      .all();
    res.json({ classes: rows });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // STAFF DIRECTORY (DB-BACKED STAFF COUNT & RECORDS)
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/staff', requireMainAuth, (_req, res) => {
    const db = getDb();
    const staff = db
      .prepare('SELECT * FROM staff ORDER BY status ASC, full_name ASC')
      .all();
    res.json({ staff });
  });

  app.post('/api/staff', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const {
      fullName,
      role,
      phone = '',
      monthlySalary = 0,
      joiningDate,
    } = req.body || {};

    if (
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      typeof role !== 'string' ||
      !role.trim()
    ) {
      res.status(400).json({ error: 'Staff full name and role are required.' });
      return;
    }

    const salary = Number(monthlySalary || 0);
    if (!Number.isFinite(salary) || salary < 0) {
      res.status(400).json({ error: 'Monthly salary cannot be negative.' });
      return;
    }

    const joinDate =
      typeof joiningDate === 'string' && isValidDateString(joiningDate)
        ? joiningDate
        : getKarachiDateString();

    const db = getDb();
    const nowIso = getKarachiISOString();
    const staffCode = generateStaffCode(db);
    const info = db
      .prepare(
        `INSERT INTO staff (
          staff_code, full_name, role, phone, monthly_salary, joining_date, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run(
        staffCode,
        fullName.trim(),
        role.trim(),
        typeof phone === 'string' ? phone.trim() : '',
        salary,
        joinDate,
        nowIso,
        nowIso
      );

    const created = db
      .prepare('SELECT * FROM staff WHERE id = ?')
      .get(Number(info.lastInsertRowid));

    writeAuditLog(
      req.adminEmail!,
      'STAFF_ADDED',
      'staff',
      String(info.lastInsertRowid),
      `${staffCode} (${fullName.trim()} - ${role.trim()})`,
      ip
    );
    res.status(201).json({ staff: created });
  });

  app.patch('/api/staff/:id', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid staff ID.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT * FROM staff WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }

    const { fullName, role, phone, monthlySalary, status } = req.body || {};
    const nextName =
      typeof fullName === 'string' && fullName.trim()
        ? fullName.trim()
        : String(existing.full_name);
    const nextRole =
      typeof role === 'string' && role.trim() ? role.trim() : String(existing.role);
    const nextPhone =
      typeof phone === 'string' ? phone.trim() : String(existing.phone || '');
    const nextSalary =
      monthlySalary !== undefined && Number.isFinite(Number(monthlySalary)) && Number(monthlySalary) >= 0
        ? Number(monthlySalary)
        : Number(existing.monthly_salary);
    const nextStatus =
      status === 'ACTIVE' || status === 'INACTIVE' ? status : String(existing.status);

    db.prepare(
      `UPDATE staff
       SET full_name = ?, role = ?, phone = ?, monthly_salary = ?, status = ?, updated_at = ?
       WHERE id = ?`
    ).run(nextName, nextRole, nextPhone, nextSalary, nextStatus, getKarachiISOString(), id);

    const updated = db.prepare('SELECT * FROM staff WHERE id = ?').get(id);
    writeAuditLog(
      req.adminEmail!,
      'STAFF_UPDATED',
      'staff',
      String(id),
      `${nextName} (${nextStatus})`,
      ip
    );
    res.json({ staff: updated });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // STUDENTS & NEW ADMISSIONS
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/students', requireMainAuth, (req, res) => {
    const db = getDb();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'ACTIVE';

    let sql = `
      SELECT s.*, c.name AS class_name
      FROM students s
      INNER JOIN classes c ON c.id = s.class_id
      WHERE 1=1
    `;
    const params: Array<string | number> = [];

    if (status !== 'ALL') {
      sql += ' AND s.status = ?';
      params.push(status);
    }
    if (classId && classId !== 'ALL') {
      sql += ' AND s.class_id = ?';
      params.push(classId);
    }
    if (search) {
      sql += ` AND (
        lower(s.full_name) LIKE ? OR
        lower(s.father_name) LIKE ? OR
        lower(s.student_code) LIKE ? OR
        lower(COALESCE(s.roll_number, '')) LIKE ? OR
        lower(s.parent_phone) LIKE ?
      )`;
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    sql += ' ORDER BY c.sort_order ASC, s.full_name ASC';
    const students = db.prepare(sql).all(...params);
    res.json({ students });
  });

  app.get('/api/students/:id', requireMainAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const db = getDb();
    const feeDetails = getStudentFeeDetails(id);
    if (!feeDetails) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    const attendanceHistory = db
      .prepare(
        `SELECT id, attendance_date, status, marked_by, marked_at, updated_at
         FROM attendance
         WHERE student_id = ?
         ORDER BY attendance_date DESC
         LIMIT 90`
      )
      .all(id);

    res.json({
      ...feeDetails,
      attendanceHistory,
    });
  });

  app.post('/api/students', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const {
      fullName,
      fatherName,
      motherName = '',
      parentPhone,
      classId,
      admissionDate,
      admissionFeeReceived = 0,
      monthlyFee,
      feeDueDay,
      rollNumber,
      whatsappConsent = true,
    } = req.body || {};

    if (
      typeof fullName !== 'string' ||
      !fullName.trim() ||
      typeof fatherName !== 'string' ||
      !fatherName.trim() ||
      typeof parentPhone !== 'string' ||
      typeof classId !== 'string' ||
      !classId.trim()
    ) {
      res.status(400).json({
        error: 'Student Full Name, Father’s Name, Parent Contact Number, and Class are required.',
      });
      return;
    }

    if (!/^\d{11}$/.test(parentPhone)) {
      res.status(400).json({
        error:
          'Contact Number must be exactly 11 numeric digits (e.g. 03001234567) with no letters, spaces, or special characters.',
      });
      return;
    }

    const admDate =
      typeof admissionDate === 'string' && isValidDateString(admissionDate)
        ? admissionDate
        : getKarachiDateString();

    const receivedAmount = Number(admissionFeeReceived || 0);
    if (!Number.isFinite(receivedAmount) || receivedAmount < 0) {
      res.status(400).json({ error: 'Admission amount received cannot be negative.' });
      return;
    }

    const db = getDb();
    const cls = db
      .prepare('SELECT id, name, default_monthly_fee FROM classes WHERE id = ?')
      .get(classId) as { id: string; name: string; default_monthly_fee: number } | undefined;

    if (!cls) {
      res.status(400).json({ error: 'Selected class does not exist.' });
      return;
    }

    const existingDup = db
      .prepare(
        `SELECT id, student_code
         FROM students
         WHERE lower(trim(full_name)) = lower(trim(?))
           AND lower(trim(father_name)) = lower(trim(?))
           AND class_id = ?`
      )
      .get(fullName, fatherName, classId) as { id: number; student_code: string } | undefined;

    if (existingDup) {
      res.status(409).json({
        error: `Duplicate student prevented: ${fullName.trim()} (Father: ${fatherName.trim()}) is already enrolled in ${cls.name} with ID ${existingDup.student_code}.`,
      });
      return;
    }

    const resolvedMonthlyFee =
      monthlyFee !== undefined && Number.isFinite(Number(monthlyFee)) && Number(monthlyFee) >= 0
        ? Number(monthlyFee)
        : cls.default_monthly_fee;
    const resolvedDueDay =
      feeDueDay !== undefined &&
      Number.isInteger(Number(feeDueDay)) &&
      Number(feeDueDay) >= 1 &&
      Number(feeDueDay) <= 31
        ? Number(feeDueDay)
        : getDefaultDueDay();

    const result = runInTransaction((tx) => {
      const nowIso = getKarachiISOString();
      const studentCode = generateStudentCode(tx, admDate);
      const assignedRoll =
        typeof rollNumber === 'string' && rollNumber.trim()
          ? rollNumber.trim()
          : getNextRollNumberForClass(tx, cls.id);
      const insertStudent = tx
        .prepare(
          `INSERT INTO students (
            student_code, roll_number, full_name, father_name, mother_name, parent_phone,
            whatsapp_consent, class_id, admission_date, monthly_fee, fee_due_day,
            admission_fee_total, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
        )
        .run(
          studentCode,
          assignedRoll,
          fullName.trim(),
          fatherName.trim(),
          typeof motherName === 'string' ? motherName.trim() : '',
          parentPhone,
          whatsappConsent ? 1 : 0,
          cls.id,
          admDate,
          resolvedMonthlyFee,
          resolvedDueDay,
          receivedAmount,
          nowIso,
          nowIso
        );

      const newStudentId = Number(insertStudent.lastInsertRowid);
      let receiptNo: string | null = null;

      if (receivedAmount > 0) {
        receiptNo = generateReceiptNo(tx, admDate);
        tx.prepare(
          `INSERT INTO payments (
            receipt_no, student_id, payment_type, fee_month, amount,
            payment_date, notes, idempotency_key, recorded_by, created_at
          ) VALUES (?, ?, 'ADMISSION', ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          receiptNo,
          newStudentId,
          admDate.slice(0, 7),
          receivedAmount,
          admDate,
          'Initial admission fee received',
          `adm-${newStudentId}-${admDate}`,
          req.adminEmail!,
          nowIso
        );
      }

      return { newStudentId, studentCode, receiptNo };
    });

    writeAuditLog(
      req.adminEmail!,
      'STUDENT_ADMITTED',
      'student',
      String(result.newStudentId),
      `${result.studentCode} (${fullName.trim()}) admitted to ${cls.name} on ${admDate}, received=${receivedAmount}`,
      ip
    );

    const created = db
      .prepare(
        `SELECT s.*, c.name AS class_name
         FROM students s
         INNER JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(result.newStudentId);

    res.status(201).json({
      student: created,
      receiptNo: result.receiptNo,
    });
  });

  app.patch('/api/students/:id', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT * FROM students WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const {
      fullName,
      fatherName,
      motherName,
      parentPhone,
      classId,
      rollNumber,
      monthlyFee,
      feeDueDay,
      status,
      whatsappConsent,
    } = req.body || {};

    if (parentPhone !== undefined && (typeof parentPhone !== 'string' || !/^\d{11}$/.test(parentPhone))) {
      res.status(400).json({
        error:
          'Contact Number must be exactly 11 numeric digits (e.g. 03001234567) with no letters, spaces, or special characters.',
      });
      return;
    }

    const previousClassId = String(existing.class_id);
    const nextFullName = typeof fullName === 'string' && fullName.trim() ? fullName.trim() : String(existing.full_name);
    const nextFatherName = typeof fatherName === 'string' && fatherName.trim() ? fatherName.trim() : String(existing.father_name);
    const nextMotherName = typeof motherName === 'string' ? motherName.trim() : String(existing.mother_name || '');
    const nextPhone = typeof parentPhone === 'string' ? parentPhone : String(existing.parent_phone);
    const nextClassId = typeof classId === 'string' && classId.trim() ? classId.trim() : previousClassId;
    const classChanged = nextClassId !== previousClassId;
    const nextMonthlyFee =
      monthlyFee !== undefined && Number.isFinite(Number(monthlyFee)) && Number(monthlyFee) >= 0
        ? Number(monthlyFee)
        : Number(existing.monthly_fee);
    const nextDueDay =
      feeDueDay !== undefined && Number.isInteger(Number(feeDueDay)) && Number(feeDueDay) >= 1 && Number(feeDueDay) <= 31
        ? Number(feeDueDay)
        : Number(existing.fee_due_day);
    const nextStatus = status === 'INACTIVE' || status === 'ACTIVE' ? status : String(existing.status);
    const nextConsent =
      typeof whatsappConsent === 'boolean' ? (whatsappConsent ? 1 : 0) : Number(existing.whatsapp_consent);

    const cls = db.prepare('SELECT id, name FROM classes WHERE id = ?').get(nextClassId) as
      | { id: string; name: string }
      | undefined;
    if (!cls) {
      res.status(400).json({ error: 'Invalid class selected.' });
      return;
    }

    const nowIso = getKarachiISOString();
    const resolvedRollNumber =
      typeof rollNumber === 'string' && rollNumber.trim()
        ? rollNumber.trim()
        : classChanged
        ? getNextRollNumberForClass(db, nextClassId)
        : String(existing.roll_number || '');

    try {
      runInTransaction((tx) => {
        tx.prepare(
          `UPDATE students
           SET full_name = ?, father_name = ?, mother_name = ?, parent_phone = ?,
               class_id = ?, roll_number = ?, monthly_fee = ?, fee_due_day = ?, status = ?,
               whatsapp_consent = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          nextFullName,
          nextFatherName,
          nextMotherName,
          nextPhone,
          nextClassId,
          resolvedRollNumber,
          nextMonthlyFee,
          nextDueDay,
          nextStatus,
          nextConsent,
          nowIso,
          id
        );

        if (classChanged) {
          tx.prepare(
            `INSERT INTO student_class_transfers (
              student_id, from_class_id, to_class_id, transferred_at, transferred_by
            ) VALUES (?, ?, ?, ?, ?)`
          ).run(id, previousClassId, nextClassId, nowIso, req.adminEmail!);
        }
      });
    } catch {
      res.status(409).json({
        error: 'Update conflicts with an existing student record in the same class.',
      });
      return;
    }

    writeAuditLog(
      req.adminEmail!,
      classChanged ? 'STUDENT_CLASS_TRANSFERRED' : 'STUDENT_UPDATED',
      'student',
      String(id),
      classChanged
        ? `${nextFullName} transferred from ${previousClassId} to ${nextClassId} (attendance history preserved)`
        : `Updated ${nextFullName}`,
      ip
    );
    const updated = db
      .prepare(
        `SELECT s.*, c.name AS class_name
         FROM students s
         INNER JOIN classes c ON c.id = s.class_id
         WHERE s.id = ?`
      )
      .get(id);
    res.json({ student: updated });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // ATTENDANCE MANAGEMENT & HISTORY
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/attendance/overview', requireMainAuth, (req, res) => {
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();
    res.json(getAttendanceClassOverview(dateStr));
  });

  app.get('/api/attendance/monthly-register', requireMainAuth, (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const monthStr =
      typeof req.query.month === 'string' && isValidMonthString(req.query.month)
        ? req.query.month
        : getKarachiMonthString();
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    if (!classId) {
      res.status(400).json({ error: 'classId is required.' });
      return;
    }

    const data = getMonthlyClassAttendanceRegister(classId, monthStr, search);
    if (!data) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    res.json(data);
  });

  app.get('/api/attendance/history/class-students', requireMainAuth, (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const search = typeof req.query.search === 'string' ? req.query.search : '';

    if (!classId) {
      res.status(400).json({ error: 'classId is required.' });
      return;
    }

    const data = getClassStudentsForHistory(classId, search);
    if (!data) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    res.json(data);
  });

  app.get('/api/attendance/history/student/:id', requireMainAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const monthStr =
      typeof req.query.month === 'string' && isValidMonthString(req.query.month)
        ? req.query.month
        : undefined;

    const history = getStudentFullAttendanceHistory(id, monthStr);
    if (!history) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    res.json(history);
  });

  app.get('/api/attendance', requireMainAuth, (req, res) => {
    const db = getDb();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();

    if (!classId) {
      res.status(400).json({ error: 'classId is required.' });
      return;
    }

    const students = db
      .prepare(
        `SELECT s.id, s.student_code, s.roll_number, s.full_name, s.father_name, s.parent_phone,
                s.class_id, c.name AS class_name, s.admission_date,
                COALESCE(a.status, 'NOT_MARKED') AS attendance_status,
                a.marked_at
         FROM students s
         INNER JOIN classes c ON c.id = s.class_id
         LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
         WHERE s.status = 'ACTIVE' AND s.class_id = ? AND s.admission_date <= ?
         ORDER BY CAST(CASE WHEN glob('[0-9]*', s.roll_number) THEN s.roll_number ELSE '999999' END AS INTEGER) ASC,
                  s.full_name ASC`
      )
      .all(dateStr, classId, dateStr);

    res.json({ date: dateStr, classId, students });
  });

  app.post('/api/attendance/mark', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const { studentId, status, date } = req.body || {};
    const parsedId = Number(studentId);
    if (
      !Number.isInteger(parsedId) ||
      parsedId <= 0 ||
      (status !== 'P' && status !== 'A' && status !== 'CLEAR')
    ) {
      res.status(400).json({ error: 'Valid studentId and status (P, A, or CLEAR) are required.' });
      return;
    }

    const targetDate =
      typeof date === 'string' && isValidDateString(date) ? date : getKarachiDateString();

    const db = getDb();
    const student = db
      .prepare('SELECT id, full_name, class_id, admission_date, status FROM students WHERE id = ?')
      .get(parsedId) as
      | { id: number; full_name: string; class_id: string; admission_date: string; status: string }
      | undefined;

    if (!student || student.status !== 'ACTIVE') {
      res.status(404).json({ error: 'Active student not found.' });
      return;
    }
    if (student.admission_date > targetDate) {
      res.status(400).json({
        error: `Cannot mark attendance for ${targetDate} before student's admission date (${student.admission_date}).`,
      });
      return;
    }

    const existingAtt = db
      .prepare('SELECT id, status, marked_at FROM attendance WHERE student_id = ? AND attendance_date = ?')
      .get(student.id, targetDate) as
      | { id: number; status: 'P' | 'A'; marked_at: string }
      | undefined;

    const nowIso = getKarachiISOString();
    if (status === 'CLEAR') {
      db.prepare('DELETE FROM attendance WHERE student_id = ? AND attendance_date = ?').run(
        student.id,
        targetDate
      );
      writeAuditLog(
        req.adminEmail!,
        'ATTENDANCE_CLEARED',
        'attendance',
        `${student.id}:${targetDate}`,
        `${student.full_name} cleared on ${targetDate} by ${req.adminEmail!}`,
        ip
      );
      res.json({
        ok: true,
        studentId: student.id,
        classId: student.class_id,
        date: targetDate,
        status: 'NOT_MARKED',
        markedBy: req.adminEmail!,
        markedAt: null,
        updatedAt: nowIso,
        wasCorrection: Boolean(existingAtt),
      });
      return;
    }

    db.prepare(
      `INSERT INTO attendance (student_id, class_id, attendance_date, status, marked_by, marked_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(student_id, attendance_date) DO UPDATE SET
         status = excluded.status,
         marked_by = excluded.marked_by,
         updated_at = excluded.updated_at`
    ).run(student.id, student.class_id, targetDate, status, req.adminEmail!, nowIso, nowIso);

    const isCorrection = Boolean(existingAtt && existingAtt.status !== status);
    writeAuditLog(
      req.adminEmail!,
      isCorrection ? 'ATTENDANCE_CORRECTED' : 'ATTENDANCE_MARKED',
      'attendance',
      `${student.id}:${targetDate}`,
      isCorrection
        ? `${student.full_name}: ${existingAtt!.status} -> ${status} on ${targetDate} by ${req.adminEmail!}`
        : `${student.full_name} -> ${status} on ${targetDate} by ${req.adminEmail!}`,
      ip
    );

    res.json({
      ok: true,
      studentId: student.id,
      classId: student.class_id,
      date: targetDate,
      status,
      markedBy: req.adminEmail!,
      markedAt: existingAtt?.marked_at || nowIso,
      updatedAt: nowIso,
      wasCorrection: Boolean(existingAtt),
    });
  });

  app.get('/api/attendance/history', requireMainAuth, (req, res) => {
    const db = getDb();
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    let sql = `
      SELECT s.id, s.student_code, s.roll_number, s.full_name, s.father_name, s.parent_phone,
             s.class_id, c.name AS class_name,
             s.admission_date,
             COALESCE(a.status, 'NOT_MARKED') AS attendance_status,
             a.marked_at, a.updated_at
      FROM students s
      INNER JOIN classes c ON c.id = s.class_id
      LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
      WHERE s.status = 'ACTIVE' AND s.admission_date <= ?
    `;
    const params: Array<string> = [dateStr, dateStr];

    if (classId && classId !== 'ALL') {
      sql += ' AND s.class_id = ?';
      params.push(classId);
    }
    if (search) {
      sql += ` AND (
        lower(s.full_name) LIKE ? OR
        lower(s.student_code) LIKE ? OR
        lower(COALESCE(s.roll_number, '')) LIKE ? OR
        lower(s.father_name) LIKE ?
      )`;
      const p = `%${search}%`;
      params.push(p, p, p, p);
    }
    sql += ' ORDER BY c.sort_order ASC, s.full_name ASC';

    const records = db.prepare(sql).all(...params) as Array<{
      id: number;
      student_code: string;
      roll_number: string;
      full_name: string;
      father_name: string;
      parent_phone: string;
      class_id: string;
      class_name: string;
      admission_date: string;
      attendance_status: 'P' | 'A' | 'NOT_MARKED';
      marked_at: string | null;
      updated_at: string | null;
    }>;

    let present = 0;
    let absent = 0;
    let notMarked = 0;
    for (const r of records) {
      if (r.attendance_status === 'P') present += 1;
      else if (r.attendance_status === 'A') absent += 1;
      else notMarked += 1;
    }

    res.json({
      date: dateStr,
      summary: {
        total: records.length,
        present,
        absent,
        notMarked,
      },
      records,
    });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // ABSENT STUDENTS & META WHATSAPP CLOUD API
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/whatsapp/status', requireMainAuth, (_req, res) => {
    res.json({
      configured: isWhatsAppConfigured(),
      apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || 'v21.0',
      usingTemplate: Boolean(process.env.WHATSAPP_TEMPLATE_NAME?.trim()),
      templateName: process.env.WHATSAPP_TEMPLATE_NAME?.trim() || null,
    });
  });

  app.get('/api/absent-students', requireMainAuth, (req, res) => {
    const db = getDb();
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();

    const rows = db
      .prepare(
        `SELECT s.id AS student_id, s.student_code, s.full_name AS student_name,
                s.father_name AS parent_name, s.parent_phone, s.whatsapp_consent,
                s.class_id, c.name AS class_name, a.attendance_date, a.status AS attendance_status,
                (
                  SELECT w.id FROM whatsapp_logs w
                  WHERE w.student_id = s.id AND w.attendance_date = a.attendance_date
                  ORDER BY w.id DESC LIMIT 1
                ) AS last_log_id,
                (
                  SELECT w.status FROM whatsapp_logs w
                  WHERE w.student_id = s.id AND w.attendance_date = a.attendance_date
                  ORDER BY w.id DESC LIMIT 1
                ) AS whatsapp_status,
                (
                  SELECT w.error_message FROM whatsapp_logs w
                  WHERE w.student_id = s.id AND w.attendance_date = a.attendance_date
                  ORDER BY w.id DESC LIMIT 1
                ) AS whatsapp_error,
                (
                  SELECT w.updated_at FROM whatsapp_logs w
                  WHERE w.student_id = s.id AND w.attendance_date = a.attendance_date
                  ORDER BY w.id DESC LIMIT 1
                ) AS whatsapp_updated_at
         FROM attendance a
         INNER JOIN students s ON s.id = a.student_id
         INNER JOIN classes c ON c.id = s.class_id
         WHERE a.attendance_date = ? AND a.status = 'A' AND s.status = 'ACTIVE'
         ORDER BY c.sort_order ASC, s.full_name ASC`
      )
      .all(dateStr);

    res.json({ date: dateStr, absentStudents: rows });
  });

  async function dispatchMetaWhatsApp(toDigits: string, messageText: string) {
    const token = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();
    const version = process.env.WHATSAPP_API_VERSION?.trim() || 'v21.0';
    const templateName = process.env.WHATSAPP_TEMPLATE_NAME?.trim();
    const templateLang = process.env.WHATSAPP_TEMPLATE_LANG?.trim() || 'en_US';

    const payload = templateName
      ? {
          messaging_product: 'whatsapp',
          to: toDigits,
          type: 'template',
          template: {
            name: templateName,
            language: { code: templateLang },
          },
        }
      : {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: toDigits,
          type: 'text',
          text: { preview_url: false, body: messageText },
        };

    const response = await fetch(
      `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      }
    );

    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!response.ok) {
      return {
        ok: false,
        error: data?.error?.message || `Meta WhatsApp API error (${response.status})`,
      };
    }

    return {
      ok: true,
      messageId: data?.messages?.[0]?.id || null,
    };
  }

  app.post('/api/whatsapp/send', requireMainAuth, async (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    if (!isWhatsAppConfigured()) {
      res.status(503).json({
        error:
          'Meta WhatsApp Business Cloud API is not configured. Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in server environment secrets.',
        code: 'WHATSAPP_NOT_CONFIGURED',
      });
      return;
    }

    const { studentIds, date, message } = req.body || {};
    if (!Array.isArray(studentIds) || studentIds.length === 0 || typeof message !== 'string' || !message.trim()) {
      res.status(400).json({ error: 'Select at least one absent student and enter a message.' });
      return;
    }

    const dateStr = typeof date === 'string' && isValidDateString(date) ? date : getKarachiDateString();
    const db = getDb();
    const results: Array<{
      studentId: number;
      studentName: string;
      status: 'SENT' | 'FAILED' | 'SKIPPED';
      reason?: string;
    }> = [];

    for (const rawId of studentIds) {
      const studentId = Number(rawId);
      if (!Number.isInteger(studentId) || studentId <= 0) continue;

      const student = db
        .prepare(
          `SELECT s.id, s.full_name, s.parent_phone, s.whatsapp_consent, a.status AS att_status
           FROM students s
           INNER JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
           WHERE s.id = ? AND s.status = 'ACTIVE'`
        )
        .get(dateStr, studentId) as
        | {
            id: number;
            full_name: string;
            parent_phone: string;
            whatsapp_consent: number;
            att_status: string;
          }
        | undefined;

      if (!student || student.att_status !== 'A') {
        results.push({
          studentId,
          studentName: student?.full_name || `#${studentId}`,
          status: 'SKIPPED',
          reason: 'Student is not marked absent on this date.',
        });
        continue;
      }

      if (!student.whatsapp_consent) {
        results.push({
          studentId,
          studentName: student.full_name,
          status: 'SKIPPED',
          reason: 'Parent WhatsApp consent is disabled.',
        });
        continue;
      }

      const alreadySent = db
        .prepare(
          `SELECT id FROM whatsapp_logs
           WHERE student_id = ? AND attendance_date = ? AND status IN ('SENT', 'DELIVERED')`
        )
        .get(student.id, dateStr);
      if (alreadySent) {
        results.push({
          studentId,
          studentName: student.full_name,
          status: 'SKIPPED',
          reason: 'Notification already sent for this date (duplicate prevented).',
        });
        continue;
      }

      const normalizedPhone = normalizePhoneForWhatsApp(student.parent_phone);
      const nowIso = getKarachiISOString();
      if (!normalizedPhone) {
        db.prepare(
          `INSERT INTO whatsapp_logs (
            student_id, attendance_date, parent_phone, message_text,
            meta_message_id, status, error_message, sent_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, 'FAILED', ?, ?, ?, ?)`
        ).run(
          student.id,
          dateStr,
          student.parent_phone,
          message.trim(),
          'Invalid parent phone number format',
          req.adminEmail!,
          nowIso,
          nowIso
        );
        results.push({
          studentId,
          studentName: student.full_name,
          status: 'FAILED',
          reason: 'Invalid phone number format.',
        });
        continue;
      }

      try {
        const apiResult = await dispatchMetaWhatsApp(normalizedPhone, message.trim());
        if (apiResult.ok) {
          db.prepare(
            `INSERT INTO whatsapp_logs (
              student_id, attendance_date, parent_phone, message_text,
              meta_message_id, status, error_message, sent_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'SENT', NULL, ?, ?, ?)`
          ).run(
            student.id,
            dateStr,
            normalizedPhone,
            message.trim(),
            apiResult.messageId ?? null,
            req.adminEmail!,
            nowIso,
            nowIso
          );
          results.push({ studentId, studentName: student.full_name, status: 'SENT' });
        } else {
          db.prepare(
            `INSERT INTO whatsapp_logs (
              student_id, attendance_date, parent_phone, message_text,
              meta_message_id, status, error_message, sent_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, NULL, 'FAILED', ?, ?, ?, ?)`
          ).run(
            student.id,
            dateStr,
            normalizedPhone,
            message.trim(),
            apiResult.error || 'Unknown WhatsApp delivery failure',
            req.adminEmail!,
            nowIso,
            nowIso
          );
          results.push({
            studentId,
            studentName: student.full_name,
            status: 'FAILED',
            reason: apiResult.error,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error calling WhatsApp API';
        db.prepare(
          `INSERT INTO whatsapp_logs (
            student_id, attendance_date, parent_phone, message_text,
            meta_message_id, status, error_message, sent_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, 'FAILED', ?, ?, ?, ?)`
        ).run(
          student.id,
          dateStr,
          normalizedPhone,
          message.trim(),
          msg,
          req.adminEmail!,
          nowIso,
          nowIso
        );
        results.push({ studentId, studentName: student.full_name, status: 'FAILED', reason: msg });
      }
    }

    writeAuditLog(
      req.adminEmail!,
      'WHATSAPP_DISPATCH',
      'whatsapp',
      dateStr,
      `Processed ${results.length} messages`,
      ip
    );

    res.json({ ok: true, results });
  });

  app.post('/api/whatsapp/retry/:logId', requireMainAuth, asyncHandler(async (req: AuthedRequest, res) => {
    if (!isWhatsAppConfigured()) {
      res.status(503).json({
        error: 'Meta WhatsApp Business Cloud API is not configured.',
        code: 'WHATSAPP_NOT_CONFIGURED',
      });
      return;
    }
    const logId = Number(req.params.logId);
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM whatsapp_logs WHERE id = ?')
      .get(logId) as
      | {
          id: number;
          student_id: number;
          attendance_date: string;
          parent_phone: string;
          message_text: string;
          status: string;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Log entry not found.' });
      return;
    }
    if (row.status !== 'FAILED') {
      res.status(400).json({ error: 'Only failed messages can be retried.' });
      return;
    }

    const phone = normalizePhoneForWhatsApp(row.parent_phone);
    if (!phone) {
      res.status(400).json({ error: 'Phone number format is invalid.' });
      return;
    }

    const apiResult = await dispatchMetaWhatsApp(phone, row.message_text);
    const nowIso = getKarachiISOString();
    if (apiResult.ok) {
      db.prepare(
        `UPDATE whatsapp_logs SET status = 'SENT', meta_message_id = ?, error_message = NULL, updated_at = ? WHERE id = ?`
      ).run(apiResult.messageId ?? null, nowIso, row.id);
      res.json({ ok: true, status: 'SENT' });
    } else {
      db.prepare(
        `UPDATE whatsapp_logs SET error_message = ?, updated_at = ? WHERE id = ?`
      ).run(apiResult.error || 'Retry failed', nowIso, row.id);
      res.status(502).json({ error: apiResult.error || 'Retry failed' });
    }
  }));

  // ──────────────────────────────────────────────────────────────────────────
  // FEE MANAGEMENT & AUTOMATED PENDING FEES (LOCK-KEY PROTECTED)
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/fees/monthly-overview', requireMainAuth, requireFinancialAuth, (req, res) => {
    const rawMonth = typeof req.query.month === 'string' ? req.query.month : '';
    const monthStr = isValidMonthString(rawMonth) ? rawMonth : getKarachiMonthString();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    res.json(getMonthlyFeeOverview(monthStr, { classId, search }));
  });

  app.get('/api/fees/monthly-student/:id', requireMainAuth, requireFinancialAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const rawMonth = typeof req.query.month === 'string' ? req.query.month : '';
    const monthStr = isValidMonthString(rawMonth) ? rawMonth : getKarachiMonthString();
    const detail = getStudentMonthlyFeeDetail(id, monthStr);
    if (!detail) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    res.json(detail);
  });

  app.get('/api/fees/pending', requireMainAuth, requireFinancialAuth, (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : 'ALL';
    const feeMonth = typeof req.query.feeMonth === 'string' ? req.query.feeMonth : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    res.json(computePendingFees({ classId, feeMonth, search }));
  });

  app.get('/api/fees/payments', requireMainAuth, requireFinancialAuth, (req, res) => {
    const db = getDb();
    const classId = typeof req.query.classId === 'string' ? req.query.classId : 'ALL';
    const feeMonth = typeof req.query.feeMonth === 'string' ? req.query.feeMonth : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    let sql = `
      SELECT p.id, p.receipt_no, p.student_id, s.student_code, s.full_name AS student_name,
             s.father_name, s.class_id, c.name AS class_name,
             p.payment_type, p.fee_month, p.amount, p.payment_date, p.payment_method,
             p.notes, p.recorded_by, p.created_at
      FROM payments p
      INNER JOIN students s ON s.id = p.student_id
      INNER JOIN classes c ON c.id = s.class_id
      WHERE 1=1
    `;
    const params: Array<string> = [];
    if (classId !== 'ALL') {
      sql += ' AND s.class_id = ?';
      params.push(classId);
    }
    if (feeMonth !== 'ALL') {
      sql += ' AND p.fee_month = ?';
      params.push(feeMonth);
    }
    if (search) {
      sql += ` AND (
        lower(s.full_name) LIKE ? OR
        lower(s.student_code) LIKE ? OR
        lower(p.receipt_no) LIKE ?
      )`;
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }
    sql += ' ORDER BY p.payment_date DESC, p.id DESC LIMIT 250';

    const payments = db.prepare(sql).all(...params);
    res.json({
      defaultDueDay: getDefaultDueDay(),
      currentMonth: getKarachiMonthString(),
      payments,
    });
  });

  app.get('/api/fees/student/:id', requireMainAuth, requireFinancialOrDailyAuth, (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const details = getStudentFeeDetails(id);
    if (!details) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    res.json(details);
  });

  app.post('/api/fees/payments', requireMainAuth, requireFinancialAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const {
      studentId,
      paymentType,
      feeMonth,
      amount,
      paymentDate,
      paymentMethod,
      notes = '',
      idempotencyKey,
    } = req.body || {};

    const parsedStudentId = Number(studentId);
    const parsedAmount = Number(amount);
    if (!Number.isInteger(parsedStudentId) || parsedStudentId <= 0) {
      res.status(400).json({ error: 'Valid student is required.' });
      return;
    }
    if (paymentType !== 'MONTHLY_FEE' && paymentType !== 'ADMISSION') {
      res.status(400).json({ error: 'paymentType must be MONTHLY_FEE or ADMISSION.' });
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      res.status(400).json({ error: 'Payment amount must be greater than zero.' });
      return;
    }

    const payDate =
      typeof paymentDate === 'string' && isValidDateString(paymentDate)
        ? paymentDate
        : getKarachiDateString();
    const resolvedMethod = normalizePaymentMethod(paymentMethod);
    const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

    let resolvedMonth: string | null = null;
    if (paymentType === 'MONTHLY_FEE') {
      if (typeof feeMonth !== 'string' || !isValidMonthString(feeMonth)) {
        res.status(400).json({ error: 'Valid feeMonth (YYYY-MM) is required for monthly fee payments.' });
        return;
      }
      resolvedMonth = feeMonth;
    } else {
      resolvedMonth = payDate.slice(0, 7);
    }

    const db = getDb();
    if (typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
      const dup = db
        .prepare('SELECT id, receipt_no FROM payments WHERE idempotency_key = ?')
        .get(idempotencyKey.trim()) as { id: number; receipt_no: string } | undefined;
      if (dup) {
        res.status(409).json({
          error: `Duplicate payment prevented (already recorded under receipt ${dup.receipt_no}).`,
        });
        return;
      }
    }

    try {
      const paymentResult = runInTransaction((tx) => {
        const student = tx
          .prepare(
            `SELECT s.id, s.student_code, s.full_name, s.father_name, s.monthly_fee, s.status, c.name AS class_name
             FROM students s
             INNER JOIN classes c ON c.id = s.class_id
             WHERE s.id = ?`
          )
          .get(parsedStudentId) as
          | {
              id: number;
              student_code: string;
              full_name: string;
              father_name: string;
              monthly_fee: number;
              status: string;
              class_name: string;
            }
          | undefined;

        if (!student || student.status !== 'ACTIVE') {
          throw new Error('Active student not found.');
        }

        if (paymentType === 'MONTHLY_FEE' && resolvedMonth) {
          const paidRow = tx
            .prepare(
              `SELECT COALESCE(SUM(amount), 0) AS total_paid
               FROM payments
               WHERE student_id = ? AND payment_type = 'MONTHLY_FEE' AND fee_month = ?`
            )
            .get(student.id, resolvedMonth) as { total_paid: number };

          const alreadyPaid = Number(paidRow?.total_paid || 0);
          const remaining = Math.max(0, Number((student.monthly_fee - alreadyPaid).toFixed(2)));
          if (remaining <= 0) {
            throw new Error(`Monthly fee for ${resolvedMonth} is already fully paid. Duplicate payment blocked.`);
          }
          if (parsedAmount > remaining + 0.001) {
            throw new Error(
              `Payment amount (${parsedAmount}) exceeds remaining balance (${remaining}) for ${resolvedMonth}.`
            );
          }
        }

        const nowIso = getKarachiISOString();
        const receiptNo = generateReceiptNo(tx, payDate);
        const info = tx
          .prepare(
            `INSERT INTO payments (
              receipt_no, student_id, payment_type, fee_month, amount,
              payment_date, payment_method, notes, idempotency_key, recorded_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            receiptNo,
            student.id,
            paymentType,
            resolvedMonth,
            parsedAmount,
            payDate,
            resolvedMethod,
            cleanNotes,
            typeof idempotencyKey === 'string' && idempotencyKey.trim()
              ? idempotencyKey.trim()
              : null,
            req.adminEmail!,
            nowIso
          );

        return {
          id: Number(info.lastInsertRowid),
          receiptNo,
          studentId: student.id,
          studentCode: student.student_code,
          studentName: student.full_name,
          fatherName: student.father_name,
          className: student.class_name,
          paymentType,
          feeMonth: resolvedMonth,
          amount: parsedAmount,
          paymentDate: payDate,
          paymentMethod: resolvedMethod,
          notes: cleanNotes,
          recordedBy: req.adminEmail!,
          createdAt: nowIso,
        };
      });

      writeAuditLog(
        req.adminEmail!,
        'PAYMENT_RECORDED',
        'payment',
        String(paymentResult.id),
        `${paymentResult.receiptNo} for ${paymentResult.studentName} (${paymentType}, ${resolvedMonth}, method=${resolvedMethod}, amount=${parsedAmount})`,
        ip
      );

      res.status(201).json({ ok: true, payment: paymentResult });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Unable to record payment.' });
    }
  });

  app.post('/api/fees/settings', requireMainAuth, requireFinancialAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const dueDay = Number(req.body?.defaultDueDay);
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
      res.status(400).json({ error: 'Default due day must be an integer between 1 and 31.' });
      return;
    }
    const db = getDb();
    db.prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('default_due_day', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(String(dueDay), getKarachiISOString());

    writeAuditLog(req.adminEmail!, 'FEE_DUE_DAY_UPDATED', 'app_settings', 'default_due_day', `Set to ${dueDay}`, ip);
    res.json({ ok: true, defaultDueDay: dueDay });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // PROTECTED DAILY SUMMARY & CLASS HISTORICAL INVESTIGATION
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/daily-summary', requireMainAuth, requireDailySummaryAuth, (req, res) => {
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();

    res.json(getDailySummaryData(dateStr));
  });

  app.get('/api/daily-summary/class-history', requireMainAuth, requireDailySummaryAuth, (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();
    const monthStr =
      typeof req.query.month === 'string' && isValidMonthString(req.query.month)
        ? req.query.month
        : dateStr.slice(0, 7);

    if (!classId) {
      res.status(400).json({ error: 'classId is required.' });
      return;
    }
    const data = getClassHistoryDetails(classId, dateStr, monthStr);
    if (!data) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }
    res.json(data);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // PROTECTED FINANCIAL SUMMARY
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/financial-summary', requireMainAuth, requireFinancialAuth, (_req, res) => {
    res.json(getFinancialSummaryData());
  });

  // ──────────────────────────────────────────────────────────────────────────
  // ASK AI (STRICTLY FIND STUDENT + TODAY'S ATTENDANCE)
  // ──────────────────────────────────────────────────────────────────────────
  app.post('/api/ask-ai', requireMainAuth, (req, res) => {
    const { studentName, fatherName, studentId } = req.body || {};
    const parsedId = studentId !== undefined ? Number(studentId) : undefined;
    const result = askAiFindStudentAndTodayAttendance({
      studentName: typeof studentName === 'string' ? studentName : undefined,
      fatherName: typeof fatherName === 'string' ? fatherName : undefined,
      studentId: parsedId && Number.isInteger(parsedId) ? parsedId : undefined,
    });
    res.json(result);
  });

  // ──────────────────────────────────────────────────────────────────────────
  // TEST USER & TEST DUES MANAGEMENT SYSTEM (CONNECTED TO EXISTING STUDENTS DB)
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/test-users/existing-students', requireMainAuth, (_req, res) => {
    res.json(listStudentsWithTestDuesConfig());
  });

  app.post('/api/test-users', requireMainAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const {
      existingStudentId,
      fullName,
      fatherName,
      contactNumber,
      classId,
      admissionDate,
      feeAmount,
      duesFrequency,
      customIntervalDays,
      dueDate,
    } = req.body || {};

    const parsedExistingId =
      existingStudentId !== undefined && existingStudentId !== null
        ? Number(existingStudentId)
        : undefined;

    if (!parsedExistingId) {
      if (
        typeof fullName !== 'string' ||
        !fullName.trim() ||
        typeof fatherName !== 'string' ||
        !fatherName.trim() ||
        typeof contactNumber !== 'string' ||
        typeof classId !== 'string' ||
        !classId.trim() ||
        typeof dueDate !== 'string'
      ) {
        res.status(400).json({
          error:
            'Student Full Name, Father Name, Contact Number, Class, Frequency, Fee, and Due Date are required.',
        });
        return;
      }

      if (!/^\d{11}$/.test(contactNumber)) {
        res.status(400).json({
          error:
            'Contact Number must be exactly 11 numeric digits (e.g. 03001234567) with no letters, spaces, or special characters.',
        });
        return;
      }
    }

    const parsedFee = Number(feeAmount);
    const cleanFreq =
      duesFrequency === 'YEARLY'
        ? 'YEARLY'
        : duesFrequency === 'CUSTOM'
        ? 'CUSTOM'
        : duesFrequency === 'MONTHLY'
        ? 'MONTHLY'
        : null;
    if (!cleanFreq) {
      res.status(400).json({ error: 'Test Dues Frequency must be MONTHLY, YEARLY, or CUSTOM.' });
      return;
    }

    const parsedCustomDays =
      customIntervalDays !== undefined && customIntervalDays !== null && customIntervalDays !== ''
        ? Number(customIntervalDays)
        : null;

    if (
      cleanFreq === 'CUSTOM' &&
      (!parsedCustomDays || !Number.isInteger(parsedCustomDays) || parsedCustomDays < 1 || parsedCustomDays > 3650)
    ) {
      res.status(400).json({ error: 'Custom interval days must be an integer between 1 and 3650.' });
      return;
    }

    const admDate =
      typeof admissionDate === 'string' && isValidDateString(admissionDate)
        ? admissionDate
        : getKarachiDateString();

    try {
      const created = createTestUser({
        existingStudentId:
          parsedExistingId && Number.isInteger(parsedExistingId) && parsedExistingId > 0
            ? parsedExistingId
            : undefined,
        fullName: typeof fullName === 'string' ? fullName : '',
        fatherName: typeof fatherName === 'string' ? fatherName : '',
        contactNumber: typeof contactNumber === 'string' ? contactNumber : '',
        classId: typeof classId === 'string' ? classId : '',
        admissionDate: admDate,
        feeAmount: parsedFee,
        duesFrequency: cleanFreq,
        customIntervalDays: cleanFreq === 'CUSTOM' ? parsedCustomDays : null,
        dueDate: typeof dueDate === 'string' ? dueDate : '',
        actorEmail: req.adminEmail || getAuthorizedGmail(),
        ipAddress: ip,
      });
      res.status(created.linkedExistingStudent ? 200 : 201).json(created);
    } catch (err) {
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 400;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Unable to save Test User.',
      });
    }
  });

  app.put('/api/test-users/config', requireMainAuth, requireTestDuesAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const { entityType, entityId, feeAmount, duesFrequency, customIntervalDays, dueDate } = req.body || {};
    const cleanType = entityType === 'TEST_USER' ? 'TEST_USER' : entityType === 'STUDENT' ? 'STUDENT' : null;
    const parsedId = Number(entityId);
    const parsedFee = Number(feeAmount);
    const cleanFreq =
      duesFrequency === 'YEARLY'
        ? 'YEARLY'
        : duesFrequency === 'CUSTOM'
        ? 'CUSTOM'
        : duesFrequency === 'MONTHLY'
        ? 'MONTHLY'
        : null;
    const parsedCustomDays =
      customIntervalDays !== undefined && customIntervalDays !== null && customIntervalDays !== ''
        ? Number(customIntervalDays)
        : null;

    if (!cleanType || !Number.isInteger(parsedId) || parsedId <= 0) {
      res.status(400).json({ error: 'Valid student reference is required.' });
      return;
    }
    if (!cleanFreq || !Number.isFinite(parsedFee) || parsedFee <= 0 || typeof dueDate !== 'string') {
      res.status(400).json({ error: 'Valid fee amount, frequency, and due date are required.' });
      return;
    }
    if (
      cleanFreq === 'CUSTOM' &&
      (!parsedCustomDays || !Number.isInteger(parsedCustomDays) || parsedCustomDays < 1 || parsedCustomDays > 3650)
    ) {
      res.status(400).json({ error: 'Custom interval days must be an integer between 1 and 3650.' });
      return;
    }

    try {
      const updated = updateEntityTestDuesConfig({
        entityType: cleanType,
        entityId: parsedId,
        feeAmount: parsedFee,
        duesFrequency: cleanFreq,
        customIntervalDays: cleanFreq === 'CUSTOM' ? parsedCustomDays : null,
        dueDate,
        actorEmail: req.adminEmail || getAuthorizedGmail(),
        ipAddress: ip,
      });
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update Test Dues configuration.',
      });
    }
  });

  app.get('/api/test-dues/pending', requireMainAuth, requireTestDuesAuth, (req, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : 'ALL';
    const frequency = typeof req.query.frequency === 'string' ? req.query.frequency : 'ALL';
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    res.json(getTestDuesPending({ classId, frequency, search }));
  });

  app.post('/api/test-dues/pending/remove', requireMainAuth, requireTestDuesAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const rate = checkRateLimit(`td-remove:${ip}`, 15, 15 * 60 * 1000);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many authorization attempts. Try again in ${rate.retryAfterSeconds}s.`,
      });
      return;
    }

    const { entityType, entityId, cycleId, password, mode, reshowDate } = req.body || {};
    if (typeof password !== 'string' || !password.trim()) {
      res.status(400).json({ error: 'Administrator password is required.' });
      return;
    }

    if (!verifyTestDuesPassword(password) && !verifyFinancialLockKey(password)) {
      writeAuditLog(
        req.adminEmail!,
        'TEST_DUES_REMOVE_DENIED',
        'test_dues_pending',
        String(entityId || ''),
        'Incorrect administrator password attempt',
        ip
      );
      res.status(403).json({
        error: 'Incorrect administrator password. Authorization denied.',
      });
      return;
    }

    const cleanType =
      entityType === 'TEST_USER' ? 'TEST_USER' : entityType === 'STUDENT' ? 'STUDENT' : null;
    const parsedEntityId = Number(entityId);
    const parsedCycleId = Number(cycleId);
    if (
      !cleanType ||
      !Number.isInteger(parsedEntityId) ||
      parsedEntityId <= 0 ||
      !Number.isInteger(parsedCycleId) ||
      parsedCycleId <= 0
    ) {
      res.status(400).json({ error: 'Valid student and billing period cycleId are required.' });
      return;
    }

    const cleanMode =
      mode === 'CURRENT_YEAR'
        ? 'CURRENT_YEAR'
        : mode === 'CUSTOM_DATE'
        ? 'CUSTOM_DATE'
        : 'CURRENT_MONTH';

    try {
      const result = removePendingStudentForCurrentPeriod({
        entityType: cleanType,
        entityId: parsedEntityId,
        cycleId: parsedCycleId,
        mode: cleanMode,
        reshowDate: typeof reshowDate === 'string' ? reshowDate.trim() : undefined,
        actorEmail: req.adminEmail || getAuthorizedGmail(),
        ipAddress: ip,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to remove student from Pending Dues for the current billing period.',
      });
    }
  });

  // Protected Test Dues Sheet & Dues Received routes (enforced by server-side TEST_DUES token)
  app.get('/api/test-dues/sheet/overview', requireMainAuth, requireTestDuesAuth, (_req, res) => {
    res.json(getTestDuesSheetOverview());
  });

  app.get(
    '/api/test-dues/sheet/class/:classId',
    requireMainAuth,
    requireTestDuesAuth,
    (req, res) => {
      const classId = String(req.params.classId || '').trim();
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      if (!classId) {
        res.status(400).json({ error: 'Valid classId is required.' });
        return;
      }
      try {
        res.json(getTestDuesClassSheet(classId, search));
      } catch (err) {
        res.status(404).json({
          error: err instanceof Error ? err.message : 'Class not found.',
        });
      }
    }
  );

  app.get(
    '/api/test-dues/received/overview',
    requireMainAuth,
    requireTestDuesAuth,
    (_req, res) => {
      res.json(getDuesReceivedOverview());
    }
  );

  app.get(
    '/api/test-dues/received/class/:classId',
    requireMainAuth,
    requireTestDuesAuth,
    (req, res) => {
      const classId = String(req.params.classId || '').trim();
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      if (!classId) {
        res.status(400).json({ error: 'Valid classId is required.' });
        return;
      }
      try {
        res.json(getDuesReceivedClassDetail(classId, search));
      } catch (err) {
        res.status(404).json({
          error: err instanceof Error ? err.message : 'Class not found.',
        });
      }
    }
  );

  app.post('/api/test-dues/status', requireMainAuth, requireTestDuesAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const { entityType, entityId, cycleId, action, paymentDate, paymentMethod, notes } =
      req.body || {};

    const cleanType =
      entityType === 'TEST_USER' ? 'TEST_USER' : entityType === 'STUDENT' ? 'STUDENT' : null;
    const parsedEntityId = Number(entityId);
    const parsedCycleId =
      cycleId !== undefined && cycleId !== null ? Number(cycleId) : undefined;
    const cleanAction =
      action === 'RECEIVED' ? 'RECEIVED' : action === 'NOT_RECEIVED' ? 'NOT_RECEIVED' : null;

    if (!cleanType || !Number.isInteger(parsedEntityId) || parsedEntityId <= 0 || !cleanAction) {
      res.status(400).json({ error: 'Valid student reference and action are required.' });
      return;
    }

    try {
      const result = setTestDuesPeriodStatus({
        entityType: cleanType,
        entityId: parsedEntityId,
        cycleId: parsedCycleId,
        action: cleanAction,
        paymentDate: typeof paymentDate === 'string' ? paymentDate : undefined,
        paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'Cash',
        notes: typeof notes === 'string' ? notes : '',
        actorEmail: req.adminEmail || getAuthorizedGmail(),
        ipAddress: ip,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to update Test Dues status.',
      });
    }
  });

  app.get('/api/test-users/:id', requireMainAuth, requireTestDuesAuth, (req, res) => {
    const parsedId = Number(req.params.id);
    const entityType = req.query.entityType === 'TEST_USER' ? 'TEST_USER' : 'STUDENT';
    if (!Number.isInteger(parsedId) || parsedId <= 0) {
      res.status(400).json({ error: 'Valid student ID is required.' });
      return;
    }
    try {
      res.json(getTestUserDetail(entityType, parsedId));
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Student Test Dues record not found.',
      });
    }
  });

  app.post('/api/test-dues/payments', requireMainAuth, requireTestDuesAuth, (req: AuthedRequest, res) => {
    const ip = getClientIp(req);
    const {
      entityType,
      entityId,
      testUserId,
      cycleId,
      amount,
      paymentDate,
      paymentMethod,
      notes,
      idempotencyKey,
    } = req.body || {};

    const cleanType = entityType === 'TEST_USER' ? 'TEST_USER' : 'STUDENT';
    const parsedUserId = Number(entityId ?? testUserId);
    const parsedCycleId = cycleId !== undefined && cycleId !== null ? Number(cycleId) : undefined;
    const parsedAmount = Number(amount);

    if (!Number.isInteger(parsedUserId) || parsedUserId <= 0) {
      res.status(400).json({ error: 'Valid student ID is required.' });
      return;
    }
    if (parsedCycleId !== undefined && (!Number.isInteger(parsedCycleId) || parsedCycleId <= 0)) {
      res.status(400).json({ error: 'Invalid cycleId.' });
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      res.status(400).json({ error: 'Valid positive payment amount is required.' });
      return;
    }

    try {
      const result = recordTestDuesPayment({
        entityType: cleanType,
        testUserId: parsedUserId,
        cycleId: parsedCycleId,
        amount: parsedAmount,
        paymentDate: typeof paymentDate === 'string' ? paymentDate : undefined,
        paymentMethod: typeof paymentMethod === 'string' ? paymentMethod : 'Cash',
        notes: typeof notes === 'string' ? notes : '',
        idempotencyKey: typeof idempotencyKey === 'string' ? idempotencyKey : undefined,
        actorEmail: req.adminEmail || getAuthorizedGmail(),
        ipAddress: ip,
      });
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to record Test Dues payment.',
      });
    }
  });

  // ──────────────────────────────────────────────────────────────────────────
  // EXPORTS (EXCEL & CSV)
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/exports/students', requireMainAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const rows = db
      .prepare(
        `SELECT s.student_code AS "Student ID", s.full_name AS "Student Name",
                s.father_name AS "Father Name", s.mother_name AS "Mother Name",
                c.name AS "Class", s.parent_phone AS "Parent Phone",
                s.admission_date AS "Admission Date", s.monthly_fee AS "Monthly Fee",
                s.fee_due_day AS "Due Day", s.status AS "Status"
         FROM students s
         INNER JOIN classes c ON c.id = s.class_id
         ORDER BY c.sort_order ASC, s.full_name ASC`
      )
      .all() as Array<Record<string, unknown>>;

    writeAuditLog(req.adminEmail!, 'EXPORT_STUDENTS', 'export', format, `${rows.length} rows`, getClientIp(req));
    await sendExport(res, `talent-academy-students-${getKarachiDateString()}`, format, [
      { name: 'Students', rows },
    ]);
  }));

  app.get('/api/exports/attendance', requireMainAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const dateStr =
      typeof req.query.date === 'string' && isValidDateString(req.query.date)
        ? req.query.date
        : getKarachiDateString();

    const rows = db
      .prepare(
        `SELECT s.student_code AS "Student ID", s.full_name AS "Student Name",
                s.father_name AS "Father Name", c.name AS "Class",
                ? AS "Date", COALESCE(a.status, 'NOT MARKED') AS "Attendance Status",
                COALESCE(a.marked_at, '') AS "Marked At"
         FROM students s
         INNER JOIN classes c ON c.id = s.class_id
         LEFT JOIN attendance a ON a.student_id = s.id AND a.attendance_date = ?
         WHERE s.status = 'ACTIVE' AND s.admission_date <= ?
         ORDER BY c.sort_order ASC, s.full_name ASC`
      )
      .all(dateStr, dateStr, dateStr) as Array<Record<string, unknown>>;

    writeAuditLog(req.adminEmail!, 'EXPORT_ATTENDANCE', 'export', dateStr, `${rows.length} rows`, getClientIp(req));
    await sendExport(res, `talent-academy-attendance-${dateStr}`, format, [
      { name: `Attendance ${dateStr}`, rows },
    ]);
  }));

  app.get('/api/exports/attendance-monthly', requireMainAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const monthStr =
      typeof req.query.month === 'string' && isValidMonthString(req.query.month)
        ? req.query.month
        : getKarachiMonthString();
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';

    const data = getMonthlyClassAttendanceRegister(classId, monthStr);
    if (!data) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    const rows = data.students.map((st) => {
      const base: Record<string, unknown> = {
        'Roll No': st.rollNumber,
        'Student ID': st.studentCode,
        'Student Name': st.fullName,
        'Father Name': st.fatherName,
        'Contact Number': st.parentPhone,
      };
      for (const d of data.dates) {
        const dayNum = d.slice(8);
        base[`D${dayNum}`] = st.attendanceByDate[d] || '';
      }
      base['Present'] = st.monthSummary.presentCount;
      base['Absent'] = st.monthSummary.absentCount;
      base['Attendance %'] = `${st.monthSummary.attendancePercentage}%`;
      return base;
    });

    writeAuditLog(
      req.adminEmail!,
      'EXPORT_MONTHLY_ATTENDANCE',
      'export',
      `${classId}:${monthStr}`,
      `${format} (${rows.length} students)`,
      getClientIp(req)
    );
    await sendExport(res, `talent-academy-attendance-${classId}-${monthStr}`, format, [
      { name: `${data.className} ${monthStr}`, rows },
    ]);
  }));

  app.get('/api/exports/attendance-monthly-pdf', requireMainAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const monthStr =
      typeof req.query.month === 'string' && isValidMonthString(req.query.month)
        ? req.query.month
        : getKarachiMonthString();

    const data = getMonthlyClassAttendanceRegister(classId, monthStr);
    if (!data) {
      res.status(404).json({ error: 'Class not found.' });
      return;
    }

    writeAuditLog(
      req.adminEmail!,
      'EXPORT_MONTHLY_ATTENDANCE_PDF',
      'export',
      `${classId}:${monthStr}`,
      `${data.students.length} students`,
      getClientIp(req)
    );

    const doc = new PDFDocument({
      layout: 'landscape',
      size: 'A4',
      margin: 24,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#0F172A').text(
        `TALENT ACADEMY — MONTHLY ATTENDANCE REGISTER`,
        { align: 'left' }
      );
      doc.font('Helvetica').fontSize(9.5).fillColor('#334155').text(
        `Class: ${data.className}   |   Month: ${data.selectedMonth}   |   Students: ${data.students.length}   |   Present Today: ${data.todaySummary.present}   |   Absent Today: ${data.todaySummary.absent}   |   Month Attendance Rate: ${data.monthSummary.attendancePercentage}%`,
        { align: 'left' }
      );
      doc.moveDown(0.6);

      const startX = 24;
      const rollW = 36;
      const nameW = 92;
      const fatherW = 82;
      const phoneW = 68;
      const pctW = 36;
      const dayCount = data.dates.length;
      const availDaysW = 794 - (rollW + nameW + fatherW + phoneW + pctW);
      const dayW = Math.floor(availDaysW / dayCount);
      const rowH = 18;

      const drawTableHeader = (yPos: number) => {
        doc.rect(startX, yPos, rollW + nameW + fatherW + phoneW + dayW * dayCount + pctW, 20).fill('#0F172A');
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7);
        let x = startX + 3;
        doc.text('Roll', x, yPos + 6, { width: rollW - 4 });
        x += rollW;
        doc.text('Student Name', x, yPos + 6, { width: nameW - 4 });
        x += nameW;
        doc.text('Father Name', x, yPos + 6, { width: fatherW - 4 });
        x += fatherW;
        doc.text('Contact', x, yPos + 6, { width: phoneW - 4 });
        x += phoneW;
        for (const d of data.dates) {
          doc.text(d.slice(8), x, yPos + 6, { width: dayW, align: 'center' });
          x += dayW;
        }
        doc.text('Rate', x, yPos + 6, { width: pctW, align: 'center' });
        return yPos + 20;
      };

      let y = drawTableHeader(doc.y);

      if (data.students.length === 0) {
        doc.font('Helvetica').fontSize(10).fillColor('#475569').text(
          'No active students enrolled in this class for the selected month.',
          startX,
          y + 12
        );
      } else {
        for (let idx = 0; idx < data.students.length; idx += 1) {
          if (y + rowH > 560) {
            doc.addPage();
            y = drawTableHeader(24);
          }
          const st = data.students[idx];
          const totalW = rollW + nameW + fatherW + phoneW + dayW * dayCount + pctW;
          if (idx % 2 === 1) {
            doc.rect(startX, y, totalW, rowH).fill('#F8FAFC');
          }
          doc.rect(startX, y, totalW, rowH).strokeColor('#CBD5E1').lineWidth(0.4).stroke();

          let x = startX + 3;
          doc.font('Helvetica-Bold').fontSize(7).fillColor('#0F172A').text(st.rollNumber, x, y + 5, {
            width: rollW - 4,
            ellipsis: true,
          });
          x += rollW;
          doc.font('Helvetica-Bold').fontSize(7).fillColor('#0F172A').text(st.fullName, x, y + 5, {
            width: nameW - 4,
            ellipsis: true,
          });
          x += nameW;
          doc.font('Helvetica').fontSize(6.8).fillColor('#334155').text(st.fatherName, x, y + 5, {
            width: fatherW - 4,
            ellipsis: true,
          });
          x += fatherW;
          doc.font('Helvetica').fontSize(6.8).fillColor('#334155').text(st.parentPhone, x, y + 5, {
            width: phoneW - 4,
            ellipsis: true,
          });
          x += phoneW;

          for (const d of data.dates) {
            const code = st.attendanceByDate[d] || '-';
            const color = code === 'P' ? '#047857' : code === 'A' ? '#BE123C' : '#94A3B8';
            doc.font('Helvetica-Bold').fontSize(7).fillColor(color).text(code, x, y + 5, {
              width: dayW,
              align: 'center',
            });
            x += dayW;
          }
          doc.font('Helvetica-Bold').fontSize(7).fillColor('#1E3A8A').text(
            `${st.monthSummary.attendancePercentage}%`,
            x,
            y + 5,
            { width: pctW, align: 'center' }
          );
          y += rowH;
        }
      }

      doc.end();
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="talent-academy-${classId}-${monthStr}-attendance.pdf"`
    );
    res.send(pdfBuffer);
  }));

  app.get('/api/exports/student-attendance-pdf', requireMainAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const studentId = Number(req.query.studentId);
    if (!Number.isInteger(studentId) || studentId <= 0) {
      res.status(400).json({ error: 'Valid studentId is required.' });
      return;
    }
    const monthStr =
      typeof req.query.month === 'string' && isValidMonthString(req.query.month)
        ? req.query.month
        : undefined;

    const history = getStudentFullAttendanceHistory(studentId, monthStr);
    if (!history) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    writeAuditLog(
      req.adminEmail!,
      'EXPORT_STUDENT_ATTENDANCE_PDF',
      'export',
      String(studentId),
      `${history.student.fullName} (${history.selectedMonth})`,
      getClientIp(req)
    );

    const doc = new PDFDocument({
      layout: 'portrait',
      size: 'A4',
      margin: 36,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.font('Helvetica-Bold').fontSize(16).fillColor('#0F172A').text(
        'TALENT ACADEMY — STUDENT ATTENDANCE REPORT'
      );
      doc.moveDown(0.3);
      doc.font('Helvetica').fontSize(10).fillColor('#334155').text(
        `Student: ${history.student.fullName}   |   Father: ${history.student.fatherName}   |   Class: ${history.student.className}`
      );
      doc.text(
        `Roll No: ${history.student.rollNumber}   |   Student ID: ${history.student.studentCode}   |   Contact: ${history.student.parentPhone}`
      );
      doc.text(
        `Admission Date: ${history.student.admissionDate}   |   Report Date: ${history.todayDate}`
      );

      if (history.classTransfers.length > 0) {
        doc.moveDown(0.3);
        doc.font('Helvetica-Bold').fontSize(9).fillColor('#1D4ED8').text('Class Transfer History:');
        doc.font('Helvetica').fontSize(9).fillColor('#334155');
        for (const tr of history.classTransfers) {
          doc.text(`• ${tr.fromClassName} -> ${tr.toClassName} on ${tr.transferredAt.slice(0, 10)}`);
        }
      }

      doc.moveDown(0.7);
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#0F172A').text('Lifetime Attendance Summary');
      doc.font('Helvetica').fontSize(10).fillColor('#1E293B').text(
        `Total Days Recorded: ${history.lifetimeStats.totalSchoolDaysRecorded}   |   Present: ${history.lifetimeStats.totalPresentDays}   |   Absent: ${history.lifetimeStats.totalAbsentDays}   |   Not Marked: ${history.lifetimeStats.totalNotMarkedDays}   |   Attendance Rate: ${history.lifetimeStats.attendancePercentage}%`
      );

      doc.moveDown(0.7);
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#0F172A').text(
        `Full Month Details (${history.selectedMonthData.month})`
      );
      doc.font('Helvetica').fontSize(10).fillColor('#1E293B').text(
        `Present: ${history.selectedMonthData.presentDays}   |   Absent: ${history.selectedMonthData.absentDays}   |   Not Marked: ${history.selectedMonthData.notMarkedDays}   |   Monthly Percentage: ${history.selectedMonthData.attendancePercentage}%`
      );
      doc.moveDown(0.3);
      const presentDatesText =
        history.selectedMonthData.presentDates.length > 0
          ? history.selectedMonthData.presentDates.map((d) => d.date).join(', ')
          : 'None';
      const absentDatesText =
        history.selectedMonthData.absentDates.length > 0
          ? history.selectedMonthData.absentDates.map((d) => d.date).join(', ')
          : 'None';
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#047857').text(`Dates Present: `, { continued: true });
      doc.font('Helvetica').fillColor('#334155').text(presentDatesText);
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#BE123C').text(`Dates Absent: `, { continued: true });
      doc.font('Helvetica').fillColor('#334155').text(absentDatesText);

      doc.moveDown(0.7);
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#0F172A').text('Monthly Breakdown Since Admission');
      doc.moveDown(0.3);
      for (const ms of history.monthlySummaries) {
        if (doc.y > 740) doc.addPage();
        doc.font('Helvetica').fontSize(9.5).fillColor('#1E293B').text(
          `${ms.month}  —  Present: ${ms.presentDays}  |  Absent: ${ms.absentDays}  |  Not Marked: ${ms.notMarkedDays}  |  Rate: ${ms.attendancePercentage}%`
        );
      }

      doc.moveDown(0.7);
      doc.font('Helvetica-Bold').fontSize(12).fillColor('#0F172A').text(
        `Complete Recorded Date-Wise History (${history.allRecordedEntries.length} entries)`
      );
      doc.moveDown(0.3);
      if (history.allRecordedEntries.length === 0) {
        doc.font('Helvetica').fontSize(9.5).fillColor('#64748B').text('No attendance entries recorded yet.');
      } else {
        for (const entry of history.allRecordedEntries) {
          if (doc.y > 750) doc.addPage();
          const label = entry.status === 'P' ? 'PRESENT (P)' : 'ABSENT (A)';
          doc.font('Helvetica').fontSize(9).fillColor(entry.status === 'P' ? '#047857' : '#BE123C').text(
            `${entry.date}   |   ${label}   |   Class: ${entry.className}`
          );
        }
      }

      doc.end();
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="student-${history.student.studentCode}-attendance-history.pdf"`
    );
    res.send(pdfBuffer);
  }));

  app.get('/api/exports/fees', requireMainAuth, requireFinancialAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const db = getDb();
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const rows = db
      .prepare(
        `SELECT p.receipt_no AS "Receipt No", s.student_code AS "Student ID",
                s.full_name AS "Student Name", c.name AS "Class",
                p.payment_type AS "Category", COALESCE(p.fee_month, '') AS "Fee Month",
                p.amount AS "Amount Received (PKR)", p.payment_method AS "Payment Method",
                p.payment_date AS "Payment Date", p.notes AS "Notes"
         FROM payments p
         INNER JOIN students s ON s.id = p.student_id
         INNER JOIN classes c ON c.id = s.class_id
         ORDER BY p.payment_date DESC, p.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    writeAuditLog(req.adminEmail!, 'EXPORT_FEES', 'export', format, `${rows.length} rows`, getClientIp(req));
    await sendExport(res, `talent-academy-fee-records-${getKarachiDateString()}`, format, [
      { name: 'Fee Records', rows },
    ]);
  }));

  app.get('/api/exports/pending-fees', requireMainAuth, requireFinancialAuth, asyncHandler(async (req: AuthedRequest, res) => {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const pending = computePendingFees({
      classId: typeof req.query.classId === 'string' ? req.query.classId : 'ALL',
      feeMonth: typeof req.query.feeMonth === 'string' ? req.query.feeMonth : 'ALL',
      search: typeof req.query.search === 'string' ? req.query.search : '',
    });

    const rows = pending.items.map((item) => ({
      'Student ID': item.studentCode,
      'Student Name': item.studentName,
      Class: item.className,
      "Father's Name": item.fatherName,
      'Parent Contact': item.parentPhone,
      'Fee Month': item.feeMonth,
      'Due Date': item.dueDate,
      'Monthly Fee': item.monthlyFeeAmount,
      'Amount Paid': item.amountPaid,
      'Remaining Amount': item.remainingAmount,
      Status: item.paymentStatus,
    }));

    writeAuditLog(req.adminEmail!, 'EXPORT_PENDING_FEES', 'export', format, `${rows.length} rows`, getClientIp(req));
    await sendExport(res, `talent-academy-pending-fees-${getKarachiDateString()}`, format, [
      { name: 'Pending Fees', rows },
    ]);
  }));

  app.get(
    '/api/exports/daily-summary',
    requireMainAuth,
    requireDailySummaryAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      const dateStr =
        typeof req.query.date === 'string' && isValidDateString(req.query.date)
          ? req.query.date
          : getKarachiDateString();

      const summary = getDailySummaryData(dateStr);
      writeAuditLog(req.adminEmail!, 'EXPORT_DAILY_SUMMARY', 'export', dateStr, format, getClientIp(req));

      await sendExport(res, `talent-academy-daily-summary-${dateStr}`, format, [
        {
          name: 'Summary',
          rows: [
            {
              'Selected Date': summary.selectedDate,
              'Admissions on Date': summary.summaryBoxes.admissionsOnSelectedDate,
              'Total Present': summary.summaryBoxes.totalPresent,
              'Total Absent': summary.summaryBoxes.totalAbsent,
              'Not Marked Yet': summary.summaryBoxes.notMarkedYet,
              'Admission Collected': summary.summaryBoxes.totalAdmissionAmountCollected,
              'Fees Collected': summary.summaryBoxes.totalFeesCollected,
              'Total Received': summary.summaryBoxes.totalAmountReceived,
            },
          ],
        },
        {
          name: 'Class Attendance',
          rows: summary.classBreakdown.map((c) => ({
            Class: c.className,
            'Total Students': c.totalStudents,
            'Present (P)': c.present,
            'Absent (A)': c.absent,
            'Not Marked': c.notMarked,
            'Admissions on Date': c.admissionsOnDate,
          })),
        },
        {
          name: 'Admissions',
          rows: summary.admissionsOnSelectedDate.map((a) => ({
            'Student ID': a.studentCode,
            'Student Name': a.studentName,
            Class: a.className,
            'Admission Date': a.admissionDate,
            'Amount Received': a.admissionAmountReceived,
            Status: a.paymentStatus,
          })),
        },
        {
          name: 'Present Students',
          rows: summary.presentStudents.map((s) => ({
            'Student ID': s.studentCode,
            'Student Name': s.fullName,
            "Father's Name": s.fatherName,
            Class: s.className,
            Status: 'P',
          })),
        },
        {
          name: 'Absent Students',
          rows: summary.absentStudents.map((s) => ({
            'Student ID': s.studentCode,
            'Student Name': s.fullName,
            "Father's Name": s.fatherName,
            Class: s.className,
            Status: 'A',
          })),
        },
        {
          name: 'Not Marked',
          rows: summary.notMarkedStudents.map((s) => ({
            'Student ID': s.studentCode,
            'Student Name': s.fullName,
            "Father's Name": s.fatherName,
            Class: s.className,
            Status: 'NOT MARKED',
          })),
        },
        {
          name: 'Collections',
          rows: summary.paymentsOnSelectedDate.map((p) => ({
            'Receipt No': p.receipt_no,
            'Student ID': p.student_code,
            'Student Name': p.student_name,
            Class: p.class_name,
            Category: p.payment_type,
            'Fee Month': p.fee_month || '',
            Amount: p.amount,
            'Payment Date': p.payment_date,
          })),
        },
      ]);
    })
  );

  app.get(
    '/api/exports/monthly-financial',
    requireMainAuth,
    requireFinancialAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      const fin = getFinancialSummaryData();
      writeAuditLog(req.adminEmail!, 'EXPORT_MONTHLY_FINANCIAL', 'export', format, 'Financial summary export', getClientIp(req));
      await sendExport(res, `talent-academy-financial-report-${getKarachiDateString()}`, format, [
        {
          name: 'Monthly Reports',
          rows: fin.monthlyReports.map((m) => ({
            Month: m.month,
            'Admissions Collected': m.admissions_collected,
            'Fees Collected': m.fees_collected,
            'Total Collected': m.total_collected,
            'Payments Count': m.payment_count,
          })),
        },
        {
          name: 'Daily Sales History',
          rows: fin.dailySalesHistory.map((d) => ({
            Date: d.date,
            'Admissions Collected': d.admissions_collected,
            'Fees Collected': d.fees_collected,
            'Total Collected': d.total_collected,
            'Payments Count': d.payment_count,
          })),
        },
      ]);
    })
  );

  // ──────────────────────────────────────────────────────────────────────────
  // BACKUPS, RECOVERY & AUDIT LOGS
  // ──────────────────────────────────────────────────────────────────────────
  app.get('/api/backups', requireMainAuth, (_req, res) => {
    res.json({
      backups: listBackups(),
      offsiteLocationLabel: path.basename(getOffsiteBackupsDir()),
      encryptionAlgorithm: 'AES-256-GCM',
    });
  });

  app.post('/api/backups/create', requireMainAuth, async (req: AuthedRequest, res) => {
    try {
      const record = await createDatabaseBackup('MANUAL');
      writeAuditLog(req.adminEmail!, 'BACKUP_CREATED', 'backup', record.id, record.filename, getClientIp(req));
      res.status(201).json({ backup: record });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Backup creation failed.' });
    }
  });

  app.post('/api/backups/:id/verify', requireMainAuth, (req: AuthedRequest, res) => {
    const record = getBackupById(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    const filePath = resolveBackupFilePath(record.filename);
    const offsitePath = resolveOffsiteBackupFilePath(record.offsiteFilename || record.filename);
    const result = verifyBackupFile(
      filePath,
      record.sha256,
      offsitePath,
      record.payloadSha256
    );
    writeAuditLog(
      req.adminEmail!,
      'BACKUP_VERIFIED',
      'backup',
      record.id,
      `valid=${result.valid}, encrypted=${result.encrypted}, offsiteSynced=${result.offsiteSynced}, students=${result.studentCount}`,
      getClientIp(req)
    );
    res.json({ backupId: record.id, filename: record.filename, ...result });
  });

  app.get('/api/backups/:id/download', requireMainAuth, (req: AuthedRequest, res) => {
    const record = getBackupById(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Backup not found.' });
      return;
    }
    const filePath = resolveBackupFilePath(record.filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Backup file missing.' });
      return;
    }
    writeAuditLog(req.adminEmail!, 'BACKUP_DOWNLOADED', 'backup', record.id, record.filename, getClientIp(req));
    res.download(filePath, record.filename);
  });

  app.post('/api/backups/:id/restore', requireMainAuth, async (req: AuthedRequest, res) => {
    if (req.body?.confirmRestore !== true) {
      res.status(400).json({ error: 'Explicit administrator confirmation is required to restore database.' });
      return;
    }
    try {
      const result = await restoreDatabaseFromBackup(req.params.id, req.adminEmail!, getClientIp(req));
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
    }
  });

  app.get('/api/audit-logs', requireMainAuth, (_req, res) => {
    const db = getDb();
    const logs = db
      .prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100')
      .all();
    res.json({ logs });
  });

  // Return JSON 404 for unmatched /api/* endpoints instead of falling through to SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global Express error handler to prevent Unhandled Errors from Express routes
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled Express route error:', err instanceof Error ? err.message : err);
    if (res.headersSent) return;
    const statusCode =
      typeof (err as { status?: number })?.status === 'number'
        ? (err as { status: number }).status
        : 500;
    const message = err instanceof Error ? err.message : 'Internal server error.';
    res.status(statusCode).json({ error: message });
  });

  // ──────────────────────────────────────────────────────────────────────────
  // VITE DEV MIDDLEWARE (WITH ATTACHED HTTP SERVER FOR WEBSOCKET) / PRODUCTION
  // ──────────────────────────────────────────────────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Talent Academy server running on http://0.0.0.0:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled Promise Rejection:', reason instanceof Error ? reason.message : reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
