import type { DatabaseSync } from 'node:sqlite';
import { getDb, runInTransaction, writeAuditLog } from './db.js';
import {
  getKarachiDateString,
  getKarachiISOString,
  getKarachiMonthString,
  getMonthDueDate,
  isValidDateString,
} from './timezone.js';

export type TestDuesEntityType = 'STUDENT' | 'TEST_USER';
export type TestDuesFrequency = 'MONTHLY' | 'YEARLY' | 'CUSTOM';
export type TestDuesRemovalMode = 'CURRENT_MONTH' | 'CURRENT_YEAR' | 'CUSTOM_DATE';
export type TestCycleStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type ThisMonthStatus = 'Came' | 'Not Came';
export type TestSheetPaymentStatus =
  | 'PAID'
  | 'PARTIALLY PAID'
  | 'PENDING'
  | 'DUE TODAY'
  | 'UPCOMING';

interface ActiveStudentRow {
  id: number;
  student_code: string;
  roll_number: string;
  full_name: string;
  father_name: string;
  parent_phone: string;
  class_id: string;
  class_name: string;
  admission_date: string;
  fee_due_day: number;
  status: 'ACTIVE' | 'INACTIVE';
}

interface StudentConfigRow {
  student_id: number;
  fee_amount: number;
  dues_frequency: TestDuesFrequency;
  custom_interval_days: number | null;
  due_date: string;
  anchor_day: number;
  created_at: string;
  updated_at: string;
}

export interface TestUserRow {
  id: number;
  test_user_code: string;
  full_name: string;
  father_name: string;
  contact_number: string;
  class_id: string;
  class_name?: string;
  admission_date: string;
  fee_amount: number;
  dues_frequency: TestDuesFrequency;
  custom_interval_days: number | null;
  due_date: string;
  anchor_day: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  updated_at: string;
}

export interface GenericDueCycleRow {
  id: number;
  entity_id: number;
  cycle_index: number;
  period_key: string;
  due_date: string;
  due_month: string;
  amount_due: number;
  amount_paid: number;
  status: TestCycleStatus;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GenericDuePaymentRow {
  id: number;
  receipt_no: string;
  entity_id: number;
  cycle_id: number;
  period_key: string;
  amount: number;
  payment_date: string;
  payment_method: string;
  notes: string;
  idempotency_key: string | null;
  recorded_by: string;
  created_at: string;
}

function getDaysInMonthUTC(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function addDaysToIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function computeCycleSchedule(
  initialDueDate: string,
  anchorDay: number,
  frequency: TestDuesFrequency,
  cycleIndex: number,
  customIntervalDays?: number | null
): { dueDate: string; dueMonth: string; periodKey: string } {
  if (frequency === 'CUSTOM') {
    const stepDays =
      customIntervalDays && Number.isInteger(customIntervalDays) && customIntervalDays >= 1
        ? customIntervalDays
        : 30;
    const dueDate = addDaysToIsoDate(initialDueDate, (cycleIndex - 1) * stepDays);
    const dueMonth = dueDate.slice(0, 7);
    return { dueDate, dueMonth, periodKey: dueDate };
  }

  const [startYear, startMonth] = initialDueDate.split('-').map(Number);
  const monthsOffset = frequency === 'MONTHLY' ? cycleIndex - 1 : (cycleIndex - 1) * 12;

  const totalMonths = startYear * 12 + (startMonth - 1) + monthsOffset;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const maxDays = getDaysInMonthUTC(targetYear, targetMonth);
  const clampedDay = Math.max(1, Math.min(anchorDay, maxDays));

  const dueMonth = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
  const dueDate = `${dueMonth}-${String(clampedDay).padStart(2, '0')}`;
  const periodKey = frequency === 'MONTHLY' ? dueMonth : String(targetYear);

  return { dueDate, dueMonth, periodKey };
}

function getDefaultTestDuesFee(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'default_test_dues_fee'")
    .get() as { value: string } | undefined;
  const parsed = Number(row?.value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1000;
}

function computeDefaultStudentInitialDueDate(admissionDate: string, dueDay: number): string {
  const admMonth = admissionDate.slice(0, 7);
  const candidate = getMonthDueDate(admMonth, dueDay || 30);
  if (candidate >= admissionDate) {
    return candidate;
  }
  const [y, m] = admMonth.split('-').map(Number);
  const nextDt = new Date(Date.UTC(y, m, 1));
  const nextMonth = `${nextDt.getUTCFullYear()}-${String(nextDt.getUTCMonth() + 1).padStart(2, '0')}`;
  return getMonthDueDate(nextMonth, dueDay || 30);
}

function ensureStudentTestDuesConfig(
  db: DatabaseSync,
  student: ActiveStudentRow,
  defaultFee: number
): StudentConfigRow {
  const existing = db
    .prepare('SELECT * FROM student_test_dues_config WHERE student_id = ?')
    .get(student.id) as unknown as StudentConfigRow | undefined;

  if (existing) {
    return existing;
  }

  const initialDueDate = computeDefaultStudentInitialDueDate(
    student.admission_date,
    student.fee_due_day || 30
  );
  const anchorDay = Math.max(1, Math.min(31, student.fee_due_day || Number(initialDueDate.slice(8, 10)) || 30));
  const nowIso = getKarachiISOString();

  db.prepare(
    `INSERT OR IGNORE INTO student_test_dues_config (
       student_id, fee_amount, dues_frequency, due_date, anchor_day, created_at, updated_at
     ) VALUES (?, ?, 'MONTHLY', ?, ?, ?, ?)`
  ).run(student.id, defaultFee, initialDueDate, anchorDay, nowIso, nowIso);

  return db
    .prepare('SELECT * FROM student_test_dues_config WHERE student_id = ?')
    .get(student.id) as unknown as StudentConfigRow;
}

function generateTestUserCode(db: DatabaseSync, admissionDate: string): string {
  const year = admissionDate.slice(0, 4);
  const rows = db
    .prepare('SELECT test_user_code FROM test_users WHERE test_user_code LIKE ?')
    .all(`TU-${year}-%`) as Array<{ test_user_code: string }>;

  let maxSeq = 0;
  for (const r of rows) {
    const parts = r.test_user_code.split('-');
    const num = Number(parts[2]);
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }
  return `TU-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
}

function generateTestDuesReceiptNo(
  db: DatabaseSync,
  entityType: TestDuesEntityType,
  paymentDate: string
): string {
  const compact = paymentDate.replace(/-/g, '');
  const prefix = entityType === 'STUDENT' ? `STD-${compact}-` : `TDR-${compact}-`;
  const table =
    entityType === 'STUDENT' ? 'student_test_dues_payments' : 'test_dues_payments';
  const rows = db
    .prepare(`SELECT receipt_no FROM ${table} WHERE receipt_no LIKE ?`)
    .all(`${prefix}%`) as Array<{ receipt_no: string }>;

  let maxSeq = 0;
  for (const r of rows) {
    const num = Number(r.receipt_no.slice(prefix.length));
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function syncCyclesForEntity(
  db: DatabaseSync,
  entityType: TestDuesEntityType,
  entityId: number,
  initialDueDate: string,
  anchorDay: number,
  frequency: TestDuesFrequency,
  feeAmount: number,
  todayStr: string,
  customIntervalDays?: number | null
): GenericDueCycleRow[] {
  const table =
    entityType === 'STUDENT' ? 'student_test_dues_cycles' : 'test_dues_cycles';
  const fkCol = entityType === 'STUDENT' ? 'student_id' : 'test_user_id';
  const nowIso = getKarachiISOString();

  const insertCycle = db.prepare(`
    INSERT OR IGNORE INTO ${table} (
      ${fkCol}, cycle_index, period_key, due_date, due_month,
      amount_due, amount_paid, status, paid_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, 'UNPAID', NULL, ?, ?)
  `);

  const fetchCycles = () =>
    db
      .prepare(
        `SELECT id, ${fkCol} AS entity_id, cycle_index, period_key, due_date, due_month,
                amount_due, amount_paid, status, paid_at, created_at, updated_at
         FROM ${table}
         WHERE ${fkCol} = ?
         ORDER BY cycle_index ASC`
      )
      .all(entityId) as unknown as GenericDueCycleRow[];

  let cycles = fetchCycles();
  if (cycles.length === 0) {
    const first = computeCycleSchedule(
      initialDueDate,
      anchorDay,
      frequency,
      1,
      customIntervalDays
    );
    insertCycle.run(
      entityId,
      1,
      first.periodKey,
      first.dueDate,
      first.dueMonth,
      feeAmount,
      nowIso,
      nowIso
    );
    cycles = fetchCycles();
  }

  let nextIdx = (cycles[cycles.length - 1]?.cycle_index || 0) + 1;
  let guard = 0;
  while (guard < 240) {
    guard += 1;
    const sched = computeCycleSchedule(
      initialDueDate,
      anchorDay,
      frequency,
      nextIdx,
      customIntervalDays
    );
    if (sched.dueDate > todayStr) {
      break;
    }
    insertCycle.run(
      entityId,
      nextIdx,
      sched.periodKey,
      sched.dueDate,
      sched.dueMonth,
      feeAmount,
      nowIso,
      nowIso
    );
    nextIdx += 1;
  }

  cycles = fetchCycles();
  const latest = cycles[cycles.length - 1];
  if (latest && latest.status === 'PAID') {
    const nextCycleIndex = latest.cycle_index + 1;
    const nextSched = computeCycleSchedule(
      initialDueDate,
      anchorDay,
      frequency,
      nextCycleIndex,
      customIntervalDays
    );
    insertCycle.run(
      entityId,
      nextCycleIndex,
      nextSched.periodKey,
      nextSched.dueDate,
      nextSched.dueMonth,
      feeAmount,
      nowIso,
      nowIso
    );
    cycles = fetchCycles();
  }

  return cycles;
}

export function syncAllTestDuesMonitoring(db: DatabaseSync, todayStr: string): void {
  const defaultFee = getDefaultTestDuesFee(db);

  const activeStudents = db
    .prepare(
      `SELECT s.id, s.student_code, COALESCE(NULLIF(s.roll_number, ''), s.student_code) AS roll_number,
              s.full_name, s.father_name, s.parent_phone, s.class_id, c.name AS class_name,
              s.admission_date, s.fee_due_day, s.status
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.status = 'ACTIVE'
       ORDER BY c.sort_order ASC, s.id ASC`
    )
    .all() as unknown as ActiveStudentRow[];

  for (const st of activeStudents) {
    const cfg = ensureStudentTestDuesConfig(db, st, defaultFee);
    syncCyclesForEntity(
      db,
      'STUDENT',
      st.id,
      cfg.due_date,
      cfg.anchor_day,
      cfg.dues_frequency,
      cfg.fee_amount,
      todayStr,
      cfg.custom_interval_days
    );
  }

  const standaloneUsers = db
    .prepare("SELECT * FROM test_users WHERE status = 'ACTIVE' ORDER BY id ASC")
    .all() as unknown as TestUserRow[];

  for (const tu of standaloneUsers) {
    syncCyclesForEntity(
      db,
      'TEST_USER',
      tu.id,
      tu.due_date,
      tu.anchor_day,
      tu.dues_frequency,
      tu.fee_amount,
      todayStr,
      tu.custom_interval_days
    );
  }
}

export function listStudentsWithTestDuesConfig() {
  const db = getDb();
  const todayStr = getKarachiDateString();

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const rows = db
    .prepare(
      `SELECT s.id AS studentId, s.student_code AS studentCode,
              s.full_name AS fullName, s.father_name AS fatherName,
              s.parent_phone AS contactNumber, s.class_id AS classId,
              c.name AS className, s.admission_date AS admissionDate,
              cfg.fee_amount AS feeAmount, cfg.dues_frequency AS duesFrequency,
              cfg.custom_interval_days AS customIntervalDays,
              cfg.due_date AS dueDate
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       INNER JOIN student_test_dues_config cfg ON cfg.student_id = s.id
       WHERE s.status = 'ACTIVE'
       ORDER BY c.sort_order ASC, s.full_name ASC`
    )
    .all() as Array<{
    studentId: number;
    studentCode: string;
    fullName: string;
    fatherName: string;
    contactNumber: string;
    classId: string;
    className: string;
    admissionDate: string;
    feeAmount: number;
    duesFrequency: TestDuesFrequency;
    customIntervalDays: number | null;
    dueDate: string;
  }>;

  return { students: rows };
}

export function updateEntityTestDuesConfig(params: {
  entityType: TestDuesEntityType;
  entityId: number;
  feeAmount: number;
  duesFrequency: TestDuesFrequency;
  customIntervalDays?: number | null;
  dueDate: string;
  actorEmail: string;
  ipAddress: string;
}) {
  if (!Number.isFinite(params.feeAmount) || params.feeAmount <= 0) {
    throw new Error('Test Dues fee amount must be greater than zero.');
  }
  if (
    params.duesFrequency !== 'MONTHLY' &&
    params.duesFrequency !== 'YEARLY' &&
    params.duesFrequency !== 'CUSTOM'
  ) {
    throw new Error('Test Dues frequency must be MONTHLY, YEARLY, or CUSTOM.');
  }
  let resolvedInterval: number | null = null;
  if (params.duesFrequency === 'CUSTOM') {
    const rawDays = Number(params.customIntervalDays ?? 30);
    if (!Number.isInteger(rawDays) || rawDays < 1 || rawDays > 3650) {
      throw new Error('Custom schedule interval must be between 1 and 3650 days.');
    }
    resolvedInterval = rawDays;
  }
  if (!isValidDateString(params.dueDate)) {
    throw new Error('Valid Due Date (YYYY-MM-DD) is required.');
  }

  const todayStr = getKarachiDateString();
  const anchorDay = Number(params.dueDate.slice(8, 10));
  const nowIso = getKarachiISOString();
  const cleanFee = Number(params.feeAmount.toFixed(2));

  return runInTransaction((db) => {
    if (params.entityType === 'STUDENT') {
      const student = db
        .prepare(
          `SELECT s.*, c.name AS class_name
           FROM students s
           INNER JOIN classes c ON c.id = s.class_id
           WHERE s.id = ? AND s.status = 'ACTIVE'`
        )
        .get(params.entityId) as (ActiveStudentRow & { class_name: string }) | undefined;
      if (!student) {
        throw new Error('Active student not found.');
      }

      db.prepare(
        `INSERT INTO student_test_dues_config (
           student_id, fee_amount, dues_frequency, custom_interval_days, due_date, anchor_day, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(student_id) DO UPDATE SET
           fee_amount = excluded.fee_amount,
           dues_frequency = excluded.dues_frequency,
           custom_interval_days = excluded.custom_interval_days,
           due_date = excluded.due_date,
           anchor_day = excluded.anchor_day,
           updated_at = excluded.updated_at`
      ).run(
        student.id,
        cleanFee,
        params.duesFrequency,
        resolvedInterval,
        params.dueDate,
        anchorDay,
        nowIso,
        nowIso
      );

      // Update future/current unpaid cycles with zero payments safely
      db.prepare(
        `DELETE FROM student_test_dues_cycles
         WHERE student_id = ? AND status = 'UNPAID' AND amount_paid = 0 AND due_date >= ?`
      ).run(student.id, todayStr);

      db.prepare(
        `UPDATE student_test_dues_cycles
         SET amount_due = ?, updated_at = ?
         WHERE student_id = ? AND status = 'UNPAID' AND amount_paid = 0`
      ).run(cleanFee, nowIso, student.id);

      const cycles = syncCyclesForEntity(
        db,
        'STUDENT',
        student.id,
        params.dueDate,
        anchorDay,
        params.duesFrequency,
        cleanFee,
        todayStr,
        resolvedInterval
      );

      writeAuditLog(
        params.actorEmail,
        'STUDENT_TEST_DUES_CONFIGURED',
        'student',
        student.student_code,
        `Configured Test Dues for ${student.full_name} (${student.class_name}): Fee ${cleanFee}, ${params.duesFrequency}${
          resolvedInterval ? ` (${resolvedInterval}d)` : ''
        }, Due ${params.dueDate}`,
        params.ipAddress
      );

      return {
        linkedExistingStudent: true,
        entityType: 'STUDENT' as const,
        testUser: {
          id: student.id,
          test_user_code: student.student_code,
          full_name: student.full_name,
          father_name: student.father_name,
          contact_number: student.parent_phone,
          class_id: student.class_id,
          class_name: student.class_name,
          admission_date: student.admission_date,
          fee_amount: cleanFee,
          dues_frequency: params.duesFrequency,
          custom_interval_days: resolvedInterval,
          due_date: params.dueDate,
          anchor_day: anchorDay,
          status: student.status,
          created_at: nowIso,
          updated_at: nowIso,
        },
        initialCycle: cycles[0] || null,
        upcomingCyclesCount: cycles.length,
      };
    } else {
      const tu = db
        .prepare(
          `SELECT tu.*, c.name AS class_name
           FROM test_users tu
           INNER JOIN classes c ON c.id = tu.class_id
           WHERE tu.id = ? AND tu.status = 'ACTIVE'`
        )
        .get(params.entityId) as (TestUserRow & { class_name: string }) | undefined;
      if (!tu) {
        throw new Error('Active student record not found.');
      }

      db.prepare(
        `UPDATE test_users
         SET fee_amount = ?, dues_frequency = ?, custom_interval_days = ?, due_date = ?, anchor_day = ?, updated_at = ?
         WHERE id = ?`
      ).run(cleanFee, params.duesFrequency, resolvedInterval, params.dueDate, anchorDay, nowIso, tu.id);

      db.prepare(
        `DELETE FROM test_dues_cycles
         WHERE test_user_id = ? AND status = 'UNPAID' AND amount_paid = 0 AND due_date >= ?`
      ).run(tu.id, todayStr);

      db.prepare(
        `UPDATE test_dues_cycles
         SET amount_due = ?, updated_at = ?
         WHERE test_user_id = ? AND status = 'UNPAID' AND amount_paid = 0`
      ).run(cleanFee, nowIso, tu.id);

      const cycles = syncCyclesForEntity(
        db,
        'TEST_USER',
        tu.id,
        params.dueDate,
        anchorDay,
        params.duesFrequency,
        cleanFee,
        todayStr,
        resolvedInterval
      );

      writeAuditLog(
        params.actorEmail,
        'TEST_USER_CONFIGURED',
        'test_user',
        tu.test_user_code,
        `Updated Test Dues for ${tu.full_name} (${tu.class_name}): Fee ${cleanFee}, ${params.duesFrequency}${
          resolvedInterval ? ` (${resolvedInterval}d)` : ''
        }, Due ${params.dueDate}`,
        params.ipAddress
      );

      return {
        linkedExistingStudent: false,
        entityType: 'TEST_USER' as const,
        testUser: {
          ...tu,
          fee_amount: cleanFee,
          dues_frequency: params.duesFrequency,
          custom_interval_days: resolvedInterval,
          due_date: params.dueDate,
          anchor_day: anchorDay,
          updated_at: nowIso,
        },
        initialCycle: cycles[0] || null,
        upcomingCyclesCount: cycles.length,
      };
    }
  });
}

export function createTestUser(params: {
  existingStudentId?: number;
  fullName: string;
  fatherName: string;
  contactNumber: string;
  classId: string;
  admissionDate: string;
  feeAmount: number;
  duesFrequency: TestDuesFrequency;
  customIntervalDays?: number | null;
  dueDate: string;
  actorEmail: string;
  ipAddress: string;
}) {
  if (params.existingStudentId) {
    return updateEntityTestDuesConfig({
      entityType: 'STUDENT',
      entityId: params.existingStudentId,
      feeAmount: params.feeAmount,
      duesFrequency: params.duesFrequency,
      customIntervalDays: params.customIntervalDays,
      dueDate: params.dueDate,
      actorEmail: params.actorEmail,
      ipAddress: params.ipAddress,
    });
  }

  const cleanName = params.fullName.trim();
  const cleanFather = params.fatherName.trim();
  const cleanPhone = params.contactNumber;
  const cleanClassId = params.classId.trim();

  if (!cleanName || !cleanFather) {
    throw new Error('Student Full Name and Father Name are required.');
  }
  if (!/^\d{11}$/.test(cleanPhone)) {
    throw new Error(
      'Contact Number must be exactly 11 numeric digits (e.g. 03001234567) with no letters, spaces, or special characters.'
    );
  }
  if (!isValidDateString(params.admissionDate)) {
    throw new Error('Valid Date of Admission (YYYY-MM-DD) is required.');
  }
  if (!isValidDateString(params.dueDate)) {
    throw new Error('Valid Due Date (YYYY-MM-DD) is required.');
  }
  if (!Number.isFinite(params.feeAmount) || params.feeAmount <= 0) {
    throw new Error('Test Dues Fee must be a positive amount greater than zero.');
  }
  if (
    params.duesFrequency !== 'MONTHLY' &&
    params.duesFrequency !== 'YEARLY' &&
    params.duesFrequency !== 'CUSTOM'
  ) {
    throw new Error('Test Dues Frequency must be Monthly, Yearly, or Custom Schedule.');
  }
  let resolvedInterval: number | null = null;
  if (params.duesFrequency === 'CUSTOM') {
    const rawDays = Number(params.customIntervalDays ?? 30);
    if (!Number.isInteger(rawDays) || rawDays < 1 || rawDays > 3650) {
      throw new Error('Custom schedule interval must be between 1 and 3650 days.');
    }
    resolvedInterval = rawDays;
  }

  const db = getDb();
  // Check if student already exists in New Admission (students table) — NEVER create duplicate!
  const matchedExistingStudent = db
    .prepare(
      `SELECT id
       FROM students
       WHERE status = 'ACTIVE'
         AND lower(trim(full_name)) = lower(trim(?))
         AND lower(trim(father_name)) = lower(trim(?))
         AND class_id = ?`
    )
    .get(cleanName, cleanFather, cleanClassId) as { id: number } | undefined;

  if (matchedExistingStudent) {
    return updateEntityTestDuesConfig({
      entityType: 'STUDENT',
      entityId: matchedExistingStudent.id,
      feeAmount: params.feeAmount,
      duesFrequency: params.duesFrequency,
      customIntervalDays: resolvedInterval,
      dueDate: params.dueDate,
      actorEmail: params.actorEmail,
      ipAddress: params.ipAddress,
    });
  }

  const todayStr = getKarachiDateString();
  const anchorDay = Number(params.dueDate.slice(8, 10));

  return runInTransaction((txDb) => {
    const classRow = txDb
      .prepare('SELECT id, name FROM classes WHERE id = ?')
      .get(cleanClassId) as { id: string; name: string } | undefined;
    if (!classRow) {
      throw new Error('Selected school class was not found.');
    }

    const dup = txDb
      .prepare(
        `SELECT id, test_user_code
         FROM test_users
         WHERE lower(trim(full_name)) = lower(trim(?))
           AND lower(trim(father_name)) = lower(trim(?))
           AND class_id = ?`
      )
      .get(cleanName, cleanFather, cleanClassId) as
      | { id: number; test_user_code: string }
      | undefined;
    if (dup) {
      const err = new Error(
        `A student record with name "${cleanName}" (Father: "${cleanFather}") already exists in ${classRow.name} (${dup.test_user_code}).`
      ) as Error & { status?: number };
      err.status = 409;
      throw err;
    }

    const nowIso = getKarachiISOString();
    const testUserCode = generateTestUserCode(txDb, params.admissionDate);

    const insertResult = txDb
      .prepare(
        `INSERT INTO test_users (
           test_user_code, full_name, father_name, contact_number,
           class_id, admission_date, fee_amount, dues_frequency, custom_interval_days,
           due_date, anchor_day, status, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`
      )
      .run(
        testUserCode,
        cleanName,
        cleanFather,
        cleanPhone,
        cleanClassId,
        params.admissionDate,
        Number(params.feeAmount.toFixed(2)),
        params.duesFrequency,
        resolvedInterval,
        params.dueDate,
        anchorDay,
        nowIso,
        nowIso
      );

    const newId = Number(insertResult.lastInsertRowid);
    const createdUser = txDb
      .prepare(
        `SELECT tu.*, c.name AS class_name
         FROM test_users tu
         INNER JOIN classes c ON c.id = tu.class_id
         WHERE tu.id = ?`
      )
      .get(newId) as unknown as TestUserRow & { class_name: string };

    const cycles = syncCyclesForEntity(
      txDb,
      'TEST_USER',
      createdUser.id,
      createdUser.due_date,
      createdUser.anchor_day,
      createdUser.dues_frequency,
      createdUser.fee_amount,
      todayStr,
      createdUser.custom_interval_days
    );

    writeAuditLog(
      params.actorEmail,
      'TEST_USER_CREATED',
      'test_user',
      testUserCode,
      `Admitted Test Dues student ${cleanName} in ${classRow.name} (${params.duesFrequency}${
        resolvedInterval ? ` ${resolvedInterval}d` : ''
      }, Fee ${params.feeAmount}, Due ${params.dueDate})`,
      params.ipAddress
    );

    return {
      linkedExistingStudent: false,
      entityType: 'TEST_USER' as const,
      testUser: createdUser,
      initialCycle: cycles[0] || null,
      upcomingCyclesCount: cycles.length,
    };
  });
}

function getCurrentBillingPeriodCycle(
  cycles: GenericDueCycleRow[],
  frequency: TestDuesFrequency,
  todayStr: string,
  currentMonth: string
): GenericDueCycleRow | null {
  if (frequency === 'MONTHLY') {
    const exact = cycles.find((c) => c.period_key === currentMonth);
    if (exact) return exact;
  } else if (frequency === 'YEARLY') {
    const exact = cycles.find((c) => c.period_key === todayStr.slice(0, 4));
    if (exact) return exact;
  } else {
    const inMonth = cycles.find((c) => c.due_month === currentMonth && c.status !== 'PAID');
    if (inMonth) return inMonth;
  }
  const unpaid = cycles.find((c) => c.status !== 'PAID');
  return unpaid || cycles[cycles.length - 1] || null;
}

function evaluateUnifiedDuesMetrics(
  frequency: TestDuesFrequency,
  cycles: GenericDueCycleRow[],
  payments: GenericDuePaymentRow[],
  todayStr: string,
  currentMonth: string
) {
  const overdueCycles = cycles.filter((c) => c.status !== 'PAID' && c.due_date < todayStr);
  const dueTodayCycles = cycles.filter((c) => c.status !== 'PAID' && c.due_date === todayStr);
  const unpaidCycles = cycles.filter((c) => c.status !== 'PAID');
  const earliestUnpaid = unpaidCycles[0] || null;

  const pendingAmount = Number(
    overdueCycles
      .reduce((acc, c) => acc + Math.max(0, c.amount_due - c.amount_paid), 0)
      .toFixed(2)
  );

  let thisMonthStatus: ThisMonthStatus = 'Not Came';
  if (frequency === 'MONTHLY') {
    const currentMonthCycle = cycles.find((c) => c.due_month === currentMonth);
    if (currentMonthCycle && currentMonthCycle.status === 'PAID') {
      thisMonthStatus = 'Came';
    } else if (
      payments.some((p) => p.payment_date.startsWith(currentMonth)) &&
      overdueCycles.length === 0 &&
      dueTodayCycles.length === 0
    ) {
      thisMonthStatus = 'Came';
    }
  } else {
    const hasUnpaidDueOrOverdue = overdueCycles.length > 0 || dueTodayCycles.length > 0;
    const paidCycles = cycles.filter((c) => c.status === 'PAID');
    const latestPaid = paidCycles[paidCycles.length - 1] || null;
    if (
      !hasUnpaidDueOrOverdue &&
      latestPaid &&
      (latestPaid.due_month === currentMonth ||
        payments.some((p) => p.payment_date.startsWith(currentMonth)) ||
        (latestPaid.due_month <= currentMonth &&
          (!earliestUnpaid || earliestUnpaid.due_date > todayStr)))
    ) {
      thisMonthStatus = 'Came';
    }
  }

  let paymentStatus: TestSheetPaymentStatus;
  if (overdueCycles.length > 0) {
    paymentStatus = overdueCycles.some((c) => c.amount_paid > 0)
      ? 'PARTIALLY PAID'
      : 'PENDING';
  } else if (dueTodayCycles.length > 0) {
    paymentStatus = dueTodayCycles[0].amount_paid > 0 ? 'PARTIALLY PAID' : 'DUE TODAY';
  } else if (thisMonthStatus === 'Came') {
    paymentStatus = 'PAID';
  } else if (earliestUnpaid && earliestUnpaid.amount_paid > 0) {
    paymentStatus = 'PARTIALLY PAID';
  } else {
    paymentStatus = 'UPCOMING';
  }

  const currentPeriodCycle = getCurrentBillingPeriodCycle(cycles, frequency, todayStr, currentMonth);
  const currentPeriodPaid = Boolean(
    currentPeriodCycle?.status === 'PAID' || thisMonthStatus === 'Came'
  );
  const activeCycle = earliestUnpaid || cycles[cycles.length - 1] || null;
  const activeCycleRemaining = activeCycle
    ? Number(Math.max(0, activeCycle.amount_due - activeCycle.amount_paid).toFixed(2))
    : 0;

  return {
    overdueCycles,
    unpaidCycles,
    activeCycle,
    currentPeriodCycle,
    currentPeriodPaid,
    activeCycleRemaining,
    pendingAmount,
    thisMonthStatus,
    paymentStatus,
    totalPaidLifetime: Number(
      payments.reduce((acc, p) => acc + Number(p.amount || 0), 0).toFixed(2)
    ),
  };
}

export function getTestDuesPending(filters?: {
  classId?: string;
  frequency?: string;
  search?: string;
}) {
  const db = getDb();
  const todayStr = getKarachiDateString();

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const classes = db
    .prepare(
      'SELECT id AS classId, name AS className, sort_order AS sortOrder FROM classes ORDER BY sort_order ASC'
    )
    .all() as Array<{ classId: string; className: string; sortOrder: number }>;

  const activeStudentsCount = (
    db.prepare("SELECT COUNT(*) AS c FROM students WHERE status = 'ACTIVE'").get() as {
      c: number;
    }
  ).c;
  const activeStandaloneCount = (
    db.prepare("SELECT COUNT(*) AS c FROM test_users WHERE status = 'ACTIVE'").get() as {
      c: number;
    }
  ).c;

  // Load exclusions supporting CURRENT_MONTH, CURRENT_YEAR, and CUSTOM_DATE re-appearance
  const exclusions = db
    .prepare(
      `SELECT entity_type, entity_id, cycle_id, period_key,
              exclusion_mode, excluded_year, reshow_date
       FROM test_dues_pending_exclusions`
    )
    .all() as Array<{
    entity_type: TestDuesEntityType;
    entity_id: number;
    cycle_id: number;
    period_key: string;
    exclusion_mode: TestDuesRemovalMode;
    excluded_year: string | null;
    reshow_date: string | null;
  }>;

  const isExcluded = (
    entityType: TestDuesEntityType,
    entityId: number,
    cycleId: number,
    periodKey: string,
    dueDate: string
  ) =>
    exclusions.some((ex) => {
      if (ex.entity_type !== entityType || ex.entity_id !== entityId) return false;
      if (ex.exclusion_mode === 'CURRENT_YEAR') {
        const dueYear = dueDate.slice(0, 4);
        const targetYear = ex.excluded_year || ex.period_key.slice(0, 4);
        return dueYear === targetYear;
      }
      if (ex.exclusion_mode === 'CUSTOM_DATE') {
        if (!ex.reshow_date) return false;
        // Hidden while today <= reshow_date; automatically reappears once today > reshow_date if still overdue
        return todayStr <= ex.reshow_date;
      }
      // CURRENT_MONTH: scoped to that cycle/billing period only
      return ex.cycle_id === cycleId || ex.period_key === periodKey;
    });

  const studentOverdueRows = db
    .prepare(
      `SELECT stdc.*, s.student_code AS entity_code, s.full_name, s.father_name,
              s.parent_phone AS contact_number, s.class_id, cfg.dues_frequency,
              cfg.custom_interval_days, cfg.fee_amount, c.name AS class_name, c.sort_order
       FROM student_test_dues_cycles stdc
       INNER JOIN students s ON s.id = stdc.student_id
       INNER JOIN student_test_dues_config cfg ON cfg.student_id = s.id
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.status = 'ACTIVE'
         AND stdc.status != 'PAID'
         AND stdc.due_date < ?
       ORDER BY stdc.due_date ASC, c.sort_order ASC, s.full_name ASC`
    )
    .all(todayStr) as unknown as Array<{
    id: number;
    student_id: number;
    cycle_index: number;
    period_key: string;
    due_date: string;
    due_month: string;
    amount_due: number;
    amount_paid: number;
    status: TestCycleStatus;
    entity_code: string;
    full_name: string;
    father_name: string;
    contact_number: string;
    class_id: string;
    dues_frequency: TestDuesFrequency;
    custom_interval_days: number | null;
    fee_amount: number;
    class_name: string;
    sort_order: number;
  }>;

  const testUserOverdueRows = db
    .prepare(
      `SELECT tdc.*, tu.test_user_code AS entity_code, tu.full_name, tu.father_name,
              tu.contact_number, tu.class_id, tu.dues_frequency,
              tu.custom_interval_days, tu.fee_amount, c.name AS class_name, c.sort_order
       FROM test_dues_cycles tdc
       INNER JOIN test_users tu ON tu.id = tdc.test_user_id
       INNER JOIN classes c ON c.id = tu.class_id
       WHERE tu.status = 'ACTIVE'
         AND tdc.status != 'PAID'
         AND tdc.due_date < ?
       ORDER BY tdc.due_date ASC, c.sort_order ASC, tu.full_name ASC`
    )
    .all(todayStr) as unknown as Array<{
    id: number;
    test_user_id: number;
    cycle_index: number;
    period_key: string;
    due_date: string;
    due_month: string;
    amount_due: number;
    amount_paid: number;
    status: TestCycleStatus;
    entity_code: string;
    full_name: string;
    father_name: string;
    contact_number: string;
    class_id: string;
    dues_frequency: TestDuesFrequency;
    custom_interval_days: number | null;
    fee_amount: number;
    class_name: string;
    sort_order: number;
  }>;

  const combined = [
    ...studentOverdueRows.map((r) => ({
      entityType: 'STUDENT' as const,
      entityId: r.student_id,
      cycleId: r.id,
      studentCode: r.entity_code,
      studentName: r.full_name,
      fatherName: r.father_name,
      contactNumber: r.contact_number,
      classId: r.class_id,
      className: r.class_name,
      sortOrder: r.sort_order,
      duesFrequency: r.dues_frequency,
      customIntervalDays: r.custom_interval_days,
      periodKey: r.period_key,
      dueDate: r.due_date,
      amountDue: r.amount_due,
      amountPaid: r.amount_paid,
    })),
    ...testUserOverdueRows.map((r) => ({
      entityType: 'TEST_USER' as const,
      entityId: r.test_user_id,
      cycleId: r.id,
      studentCode: r.entity_code,
      studentName: r.full_name,
      fatherName: r.father_name,
      contactNumber: r.contact_number,
      classId: r.class_id,
      className: r.class_name,
      sortOrder: r.sort_order,
      duesFrequency: r.dues_frequency,
      customIntervalDays: r.custom_interval_days,
      periodKey: r.period_key,
      dueDate: r.due_date,
      amountDue: r.amount_due,
      amountPaid: r.amount_paid,
    })),
  ].filter(
    (row) => !isExcluded(row.entityType, row.entityId, row.cycleId, row.periodKey, row.dueDate)
  );

  const searchQ = (filters?.search || '').trim().toLowerCase();
  const classFilter = filters?.classId && filters.classId !== 'ALL' ? filters.classId : null;
  const freqFilter =
    filters?.frequency === 'MONTHLY' ||
    filters?.frequency === 'YEARLY' ||
    filters?.frequency === 'CUSTOM'
      ? filters.frequency
      : null;

  const todayMs = Date.parse(`${todayStr}T00:00:00Z`);

  const items = combined
    .map((row) => {
      const remainingAmount = Number(Math.max(0, row.amountDue - row.amountPaid).toFixed(2));
      const dueMs = Date.parse(`${row.dueDate}T00:00:00Z`);
      const overdueDays = Math.max(1, Math.round((todayMs - dueMs) / 86400000));

      return {
        entityType: row.entityType,
        entityId: row.entityId,
        cycleId: row.cycleId,
        testUserId: row.entityId,
        testUserCode: row.studentCode,
        studentCode: row.studentCode,
        studentName: row.studentName,
        fatherName: row.fatherName,
        contactNumber: row.contactNumber,
        classId: row.classId,
        className: row.className,
        sortOrder: row.sortOrder,
        duesFrequency: row.duesFrequency,
        customIntervalDays: row.customIntervalDays,
        periodKey: row.periodKey,
        dueDate: row.dueDate,
        amountDue: row.amountDue,
        amountPaid: row.amountPaid,
        pendingAmount: remainingAmount,
        overdueDays,
        pendingStatus: (row.amountPaid > 0 ? 'PARTIALLY PAID' : 'OVERDUE') as
          | 'OVERDUE'
          | 'PARTIALLY PAID',
      };
    })
    .filter((item) => {
      if (classFilter && item.classId !== classFilter) return false;
      if (freqFilter && item.duesFrequency !== freqFilter) return false;
      if (searchQ) {
        const hay = `${item.studentName} ${item.fatherName} ${item.studentCode} ${item.contactNumber} ${item.className} ${item.periodKey}`.toLowerCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    })
    .sort((a, b) =>
      a.dueDate !== b.dueDate
        ? a.dueDate.localeCompare(b.dueDate)
        : a.sortOrder !== b.sortOrder
        ? a.sortOrder - b.sortOrder
        : a.studentName.localeCompare(b.studentName)
    );

  const uniquePendingKeys = new Set(items.map((i) => `${i.entityType}:${i.entityId}`));
  const totalPendingAmount = Number(items.reduce((acc, i) => acc + i.pendingAmount, 0).toFixed(2));

  return {
    todayDate: todayStr,
    totalActiveTestUsers: activeStudentsCount + activeStandaloneCount,
    totalPendingStudents: uniquePendingKeys.size,
    totalOverdueItems: items.length,
    totalPendingAmount,
    classes,
    items,
  };
}

export function removePendingStudentForCurrentPeriod(params: {
  entityType: TestDuesEntityType;
  entityId: number;
  cycleId: number;
  mode?: TestDuesRemovalMode;
  reshowDate?: string;
  actorEmail: string;
  ipAddress: string;
}) {
  const mode: TestDuesRemovalMode =
    params.mode === 'CURRENT_YEAR' || params.mode === 'CUSTOM_DATE'
      ? params.mode
      : 'CURRENT_MONTH';
  const todayStr = getKarachiDateString();

  if (mode === 'CUSTOM_DATE') {
    if (!params.reshowDate || !isValidDateString(params.reshowDate)) {
      throw new Error('Valid Re-show Date (YYYY-MM-DD) is required for custom date removal.');
    }
    if (params.reshowDate < todayStr) {
      throw new Error('Custom Re-show Date cannot be in the past.');
    }
  }

  return runInTransaction((db) => {
    const cycleTable =
      params.entityType === 'STUDENT' ? 'student_test_dues_cycles' : 'test_dues_cycles';
    const fkCol = params.entityType === 'STUDENT' ? 'student_id' : 'test_user_id';
    const cycle = db
      .prepare(
        `SELECT id, ${fkCol} AS entity_id, period_key, due_date
         FROM ${cycleTable} WHERE id = ? AND ${fkCol} = ?`
      )
      .get(params.cycleId, params.entityId) as
      | { id: number; entity_id: number; period_key: string; due_date: string }
      | undefined;

    if (!cycle) {
      throw new Error('Matching overdue billing cycle not found.');
    }

    const entityNameRow =
      params.entityType === 'STUDENT'
        ? (db
            .prepare('SELECT full_name, student_code AS code FROM students WHERE id = ?')
            .get(params.entityId) as { full_name: string; code: string } | undefined)
        : (db
            .prepare('SELECT full_name, test_user_code AS code FROM test_users WHERE id = ?')
            .get(params.entityId) as { full_name: string; code: string } | undefined);

    if (!entityNameRow) {
      throw new Error('Student record not found.');
    }

    const nowIso = getKarachiISOString();
    const excludedYear = cycle.due_date.slice(0, 4);
    const reshowDate = mode === 'CUSTOM_DATE' ? params.reshowDate! : null;
    const reasonText =
      mode === 'CURRENT_YEAR'
        ? `Authorized exclusion for year ${excludedYear}`
        : mode === 'CUSTOM_DATE'
        ? `Authorized exclusion until ${reshowDate}`
        : `Authorized monthly removal for period ${cycle.period_key}`;

    db.prepare(
      `INSERT INTO test_dues_pending_exclusions (
         entity_type, entity_id, cycle_id, period_key,
         exclusion_mode, excluded_year, reshow_date,
         removed_by, reason, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(entity_type, entity_id, cycle_id) DO UPDATE SET
         period_key = excluded.period_key,
         exclusion_mode = excluded.exclusion_mode,
         excluded_year = excluded.excluded_year,
         reshow_date = excluded.reshow_date,
         removed_by = excluded.removed_by,
         reason = excluded.reason,
         created_at = excluded.created_at`
    ).run(
      params.entityType,
      params.entityId,
      cycle.id,
      cycle.period_key,
      mode,
      excludedYear,
      reshowDate,
      params.actorEmail,
      reasonText,
      nowIso
    );

    writeAuditLog(
      params.actorEmail,
      'TEST_DUES_PENDING_REMOVED',
      params.entityType.toLowerCase(),
      entityNameRow.code,
      `${reasonText} (${entityNameRow.full_name}; student & history preserved)`,
      params.ipAddress
    );

    const responseMsg =
      mode === 'CURRENT_YEAR'
        ? `Student hidden from Pending Test Dues for ${excludedYear} (reappears automatically next year if unpaid).`
        : mode === 'CUSTOM_DATE'
        ? `Student hidden from Pending Test Dues until ${reshowDate} (reappears automatically after ${reshowDate} if unpaid).`
        : 'Student removed from Pending Test Dues for the current billing period (reappears in next unpaid cycle).';

    return {
      ok: true,
      mode,
      reshowDate,
      excludedYear: mode === 'CURRENT_YEAR' ? excludedYear : null,
      message: responseMsg,
      periodKey: cycle.period_key,
    };
  });
}

function buildAllEntitySummaries(db: DatabaseSync, todayStr: string, currentMonth: string) {
  const activeStudents = db
    .prepare(
      `SELECT s.id, s.student_code, s.full_name, s.father_name, s.parent_phone AS contact_number,
              s.class_id, c.name AS class_name, s.admission_date,
              cfg.fee_amount, cfg.dues_frequency, cfg.custom_interval_days, cfg.due_date
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       INNER JOIN student_test_dues_config cfg ON cfg.student_id = s.id
       WHERE s.status = 'ACTIVE'
       ORDER BY c.sort_order ASC, s.full_name ASC`
    )
    .all() as Array<{
    id: number;
    student_code: string;
    full_name: string;
    father_name: string;
    contact_number: string;
    class_id: string;
    class_name: string;
    admission_date: string;
    fee_amount: number;
    dues_frequency: TestDuesFrequency;
    custom_interval_days: number | null;
    due_date: string;
  }>;

  const studentCycles = db
    .prepare(
      `SELECT id, student_id AS entity_id, cycle_index, period_key, due_date, due_month,
              amount_due, amount_paid, status, paid_at, created_at, updated_at
       FROM student_test_dues_cycles
       ORDER BY student_id ASC, cycle_index ASC`
    )
    .all() as unknown as GenericDueCycleRow[];

  const studentPayments = db
    .prepare(
      `SELECT id, receipt_no, student_id AS entity_id, cycle_id, period_key, amount,
              payment_date, payment_method, notes, idempotency_key, recorded_by, created_at
       FROM student_test_dues_payments
       ORDER BY payment_date DESC, id DESC`
    )
    .all() as unknown as GenericDuePaymentRow[];

  const standaloneUsers = db
    .prepare(
      `SELECT tu.id, tu.test_user_code AS student_code, tu.full_name, tu.father_name,
              tu.contact_number, tu.class_id, c.name AS class_name, tu.admission_date,
              tu.fee_amount, tu.dues_frequency, tu.custom_interval_days, tu.due_date
       FROM test_users tu
       INNER JOIN classes c ON c.id = tu.class_id
       WHERE tu.status = 'ACTIVE'
       ORDER BY c.sort_order ASC, tu.full_name ASC`
    )
    .all() as Array<{
    id: number;
    student_code: string;
    full_name: string;
    father_name: string;
    contact_number: string;
    class_id: string;
    class_name: string;
    admission_date: string;
    fee_amount: number;
    dues_frequency: TestDuesFrequency;
    custom_interval_days: number | null;
    due_date: string;
  }>;

  const testUserCycles = db
    .prepare(
      `SELECT id, test_user_id AS entity_id, cycle_index, period_key, due_date, due_month,
              amount_due, amount_paid, status, paid_at, created_at, updated_at
       FROM test_dues_cycles
       ORDER BY test_user_id ASC, cycle_index ASC`
    )
    .all() as unknown as GenericDueCycleRow[];

  const testUserPayments = db
    .prepare(
      `SELECT id, receipt_no, test_user_id AS entity_id, cycle_id, period_key, amount,
              payment_date, payment_method, notes, idempotency_key, recorded_by, created_at
       FROM test_dues_payments
       ORDER BY payment_date DESC, id DESC`
    )
    .all() as unknown as GenericDuePaymentRow[];

  const groupByEntity = <T extends { entity_id: number }>(rows: T[]) => {
    const map = new Map<number, T[]>();
    for (const r of rows) {
      const arr = map.get(r.entity_id) || [];
      arr.push(r);
      map.set(r.entity_id, arr);
    }
    return map;
  };

  const sCycleMap = groupByEntity(studentCycles);
  const sPayMap = groupByEntity(studentPayments);
  const tCycleMap = groupByEntity(testUserCycles);
  const tPayMap = groupByEntity(testUserPayments);

  const entities = [
    ...activeStudents.map((st) => ({
      entityType: 'STUDENT' as const,
      entityId: st.id,
      studentCode: st.student_code,
      fullName: st.full_name,
      fatherName: st.father_name,
      contactNumber: st.contact_number,
      classId: st.class_id,
      className: st.class_name,
      admissionDate: st.admission_date,
      feeAmount: st.fee_amount,
      duesFrequency: st.dues_frequency,
      customIntervalDays: st.custom_interval_days,
      initialDueDate: st.due_date,
      cycles: sCycleMap.get(st.id) || [],
      payments: sPayMap.get(st.id) || [],
    })),
    ...standaloneUsers.map((tu) => ({
      entityType: 'TEST_USER' as const,
      entityId: tu.id,
      studentCode: tu.student_code,
      fullName: tu.full_name,
      fatherName: tu.father_name,
      contactNumber: tu.contact_number,
      classId: tu.class_id,
      className: tu.class_name,
      admissionDate: tu.admission_date,
      feeAmount: tu.fee_amount,
      duesFrequency: tu.dues_frequency,
      customIntervalDays: tu.custom_interval_days,
      initialDueDate: tu.due_date,
      cycles: tCycleMap.get(tu.id) || [],
      payments: tPayMap.get(tu.id) || [],
    })),
  ];

  return entities.map((e) => ({
    ...e,
    metrics: evaluateUnifiedDuesMetrics(
      e.duesFrequency,
      e.cycles,
      e.payments,
      todayStr,
      currentMonth
    ),
  }));
}

export function getTestDuesSheetOverview() {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const classes = db
    .prepare('SELECT id, name, sort_order FROM classes ORDER BY sort_order ASC')
    .all() as Array<{ id: string; name: string; sort_order: number }>;

  const entities = buildAllEntitySummaries(db, todayStr, currentMonth);

  const classMap = new Map<
    string,
    {
      classId: string;
      className: string;
      sortOrder: number;
      totalTestUsers: number;
      cameCount: number;
      notCameCount: number;
      overdueUsersCount: number;
      totalPendingAmount: number;
    }
  >();

  for (const cls of classes) {
    classMap.set(cls.id, {
      classId: cls.id,
      className: cls.name,
      sortOrder: cls.sort_order,
      totalTestUsers: 0,
      cameCount: 0,
      notCameCount: 0,
      overdueUsersCount: 0,
      totalPendingAmount: 0,
    });
  }

  let totalCame = 0;
  let totalNotCame = 0;
  let totalOverdueUsers = 0;
  let grandTotalPending = 0;

  for (const ent of entities) {
    const bucket = classMap.get(ent.classId);
    if (!bucket) continue;

    bucket.totalTestUsers += 1;
    if (ent.metrics.currentPeriodPaid) {
      bucket.cameCount += 1;
      totalCame += 1;
    } else {
      bucket.notCameCount += 1;
      totalNotCame += 1;
    }
    if (ent.metrics.overdueCycles.length > 0) {
      bucket.overdueUsersCount += 1;
      totalOverdueUsers += 1;
    }
    bucket.totalPendingAmount = Number(
      (bucket.totalPendingAmount + ent.metrics.pendingAmount).toFixed(2)
    );
    grandTotalPending = Number((grandTotalPending + ent.metrics.pendingAmount).toFixed(2));
  }

  return {
    todayDate: todayStr,
    currentMonth,
    totals: {
      totalClasses: classes.length,
      totalTestUsers: entities.length,
      totalCame,
      totalNotCame,
      totalOverdueUsers,
      totalPendingAmount: grandTotalPending,
    },
    classes: Array.from(classMap.values()).sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

export function getTestDuesClassSheet(classId: string, search?: string) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  const classRow = db
    .prepare('SELECT id, name, sort_order FROM classes WHERE id = ?')
    .get(classId) as { id: string; name: string; sort_order: number } | undefined;

  if (!classRow) {
    throw new Error('Selected school class was not found.');
  }

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const searchQ = (search || '').trim().toLowerCase();
  const entities = buildAllEntitySummaries(db, todayStr, currentMonth).filter(
    (e) => e.classId === classId
  );

  const rows = entities
    .filter((e) => {
      if (!searchQ) return true;
      return `${e.fullName} ${e.fatherName} ${e.contactNumber} ${e.studentCode}`
        .toLowerCase()
        .includes(searchQ);
    })
    .map((e) => ({
      entityType: e.entityType,
      entityId: e.entityId,
      testUserId: e.entityId,
      testUserCode: e.studentCode,
      studentCode: e.studentCode,
      studentName: e.fullName,
      fatherName: e.fatherName,
      contactNumber: e.contactNumber,
      classId: e.classId,
      className: e.className,
      admissionDate: e.admissionDate,
      duesFrequency: e.duesFrequency,
      customIntervalDays: e.customIntervalDays,
      testDuesAmount: e.feeAmount,
      dueDate:
        e.metrics.currentPeriodCycle?.due_date ||
        e.metrics.activeCycle?.due_date ||
        e.initialDueDate,
      currentPeriodKey: e.metrics.currentPeriodCycle?.period_key || currentMonth,
      currentPeriodPaid: e.metrics.currentPeriodPaid,
      activeCycleId:
        e.metrics.activeCycle?.id || e.metrics.currentPeriodCycle?.id || null,
      activePeriodKey:
        e.metrics.activeCycle?.period_key || e.metrics.currentPeriodCycle?.period_key || null,
      activeCycleRemaining: e.metrics.activeCycleRemaining,
      activeCyclePaid: e.metrics.activeCycle?.amount_paid ?? 0,
      activeCycleStatus: e.metrics.activeCycle?.status || 'UNPAID',
      thisMonthStatus: e.metrics.thisMonthStatus,
      paymentStatus: e.metrics.paymentStatus,
      pendingAmount: e.metrics.pendingAmount,
      overdueCount: e.metrics.overdueCycles.length,
      totalPaidLifetime: e.metrics.totalPaidLifetime,
    }));

  return {
    classId: classRow.id,
    className: classRow.name,
    todayDate: todayStr,
    currentMonth,
    summary: {
      totalStudents: rows.length,
      cameCount: rows.filter((r) => r.currentPeriodPaid).length,
      notCameCount: rows.filter((r) => !r.currentPeriodPaid).length,
      overdueStudentsCount: rows.filter((r) => r.overdueCount > 0).length,
      totalPendingAmount: Number(
        rows.reduce((acc, r) => acc + r.pendingAmount, 0).toFixed(2)
      ),
    },
    rows,
  };
}

export function getDuesReceivedOverview() {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const classes = db
    .prepare('SELECT id, name, sort_order FROM classes ORDER BY sort_order ASC')
    .all() as Array<{ id: string; name: string; sort_order: number }>;

  const entities = buildAllEntitySummaries(db, todayStr, currentMonth);

  const classMap = new Map<
    string,
    {
      classId: string;
      className: string;
      sortOrder: number;
      totalStudents: number;
      receivedCount: number;
      totalAmountReceived: number;
    }
  >();

  for (const cls of classes) {
    classMap.set(cls.id, {
      classId: cls.id,
      className: cls.name,
      sortOrder: cls.sort_order,
      totalStudents: 0,
      receivedCount: 0,
      totalAmountReceived: 0,
    });
  }

  let totalStudents = 0;
  let totalReceivedCount = 0;
  let totalAmountReceived = 0;

  for (const ent of entities) {
    const bucket = classMap.get(ent.classId);
    if (!bucket) continue;

    bucket.totalStudents += 1;
    totalStudents += 1;

    const currentCycle = ent.metrics.currentPeriodCycle;
    const isReceived = Boolean(currentCycle && currentCycle.status === 'PAID');
    if (isReceived && currentCycle) {
      bucket.receivedCount += 1;
      totalReceivedCount += 1;
      bucket.totalAmountReceived = Number(
        (bucket.totalAmountReceived + currentCycle.amount_paid).toFixed(2)
      );
      totalAmountReceived = Number((totalAmountReceived + currentCycle.amount_paid).toFixed(2));
    }
  }

  return {
    todayDate: todayStr,
    currentMonth,
    totals: {
      totalStudents,
      totalReceivedCount,
      totalAmountReceived,
    },
    classes: Array.from(classMap.values()).sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

export function getDuesReceivedClassDetail(classId: string, search?: string) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  const classRow = db
    .prepare('SELECT id, name, sort_order FROM classes WHERE id = ?')
    .get(classId) as { id: string; name: string; sort_order: number } | undefined;

  if (!classRow) {
    throw new Error('Selected school class was not found.');
  }

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const searchQ = (search || '').trim().toLowerCase();
  const entities = buildAllEntitySummaries(db, todayStr, currentMonth).filter(
    (e) => e.classId === classId
  );

  const currentPeriodReceived: Array<{
    entityType: TestDuesEntityType;
    entityId: number;
    studentCode: string;
    studentName: string;
    fatherName: string;
    className: string;
    amountReceived: number;
    paymentDate: string;
    billingPeriod: string;
    paymentStatus: 'PAID';
  }> = [];

  const historicalPayments: Array<{
    entityType: TestDuesEntityType;
    entityId: number;
    receiptNo: string;
    studentCode: string;
    studentName: string;
    className: string;
    amountReceived: number;
    paymentDate: string;
    billingPeriod: string;
    paymentMethod: string;
    paymentStatus: 'PAID';
  }> = [];

  for (const ent of entities) {
    const matchesSearch =
      !searchQ ||
      `${ent.fullName} ${ent.fatherName} ${ent.studentCode}`.toLowerCase().includes(searchQ);
    if (!matchesSearch) continue;

    const currentCycle = ent.metrics.currentPeriodCycle;
    if (currentCycle && currentCycle.status === 'PAID') {
      const cyclePay = ent.payments.find((p) => p.cycle_id === currentCycle.id);
      currentPeriodReceived.push({
        entityType: ent.entityType,
        entityId: ent.entityId,
        studentCode: ent.studentCode,
        studentName: ent.fullName,
        fatherName: ent.fatherName,
        className: ent.className,
        amountReceived: currentCycle.amount_paid,
        paymentDate: cyclePay?.payment_date || currentCycle.paid_at || todayStr,
        billingPeriod: currentCycle.period_key,
        paymentStatus: 'PAID',
      });
    }

    for (const p of ent.payments) {
      historicalPayments.push({
        entityType: ent.entityType,
        entityId: ent.entityId,
        receiptNo: p.receipt_no,
        studentCode: ent.studentCode,
        studentName: ent.fullName,
        className: ent.className,
        amountReceived: p.amount,
        paymentDate: p.payment_date,
        billingPeriod: p.period_key,
        paymentMethod: p.payment_method,
        paymentStatus: 'PAID',
      });
    }
  }

  historicalPayments.sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));

  return {
    classId: classRow.id,
    className: classRow.name,
    todayDate: todayStr,
    currentMonth,
    totalStudentsInClass: entities.length,
    totalReceivedAmount: Number(
      currentPeriodReceived.reduce((acc, r) => acc + r.amountReceived, 0).toFixed(2)
    ),
    currentPeriodReceived,
    historicalPayments,
  };
}

export function getTestUserDetail(entityType: TestDuesEntityType, entityId: number) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  runInTransaction((txDb) => {
    syncAllTestDuesMonitoring(txDb, todayStr);
  });

  const entities = buildAllEntitySummaries(db, todayStr, currentMonth);
  const found = entities.find(
    (e) => e.entityType === entityType && e.entityId === entityId
  );

  if (!found) {
    throw new Error('Student Test Dues record not found.');
  }

  return {
    todayDate: todayStr,
    currentMonth,
    entityType: found.entityType,
    entityId: found.entityId,
    testUser: {
      id: found.entityId,
      testUserCode: found.studentCode,
      fullName: found.fullName,
      fatherName: found.fatherName,
      contactNumber: found.contactNumber,
      classId: found.classId,
      className: found.className,
      admissionDate: found.admissionDate,
      feeAmount: found.feeAmount,
      duesFrequency: found.duesFrequency,
      customIntervalDays: found.customIntervalDays,
      initialDueDate: found.initialDueDate,
      status: 'ACTIVE' as const,
      createdAt: found.admissionDate,
    },
    summary: {
      thisMonthStatus: found.metrics.thisMonthStatus,
      paymentStatus: found.metrics.paymentStatus,
      pendingAmount: found.metrics.pendingAmount,
      overdueCount: found.metrics.overdueCycles.length,
      totalPaidLifetime: found.metrics.totalPaidLifetime,
      nextDueDate: found.metrics.activeCycle?.due_date || found.initialDueDate,
    },
    cycles: found.cycles.map((c) => {
      const remaining = Number(Math.max(0, c.amount_due - c.amount_paid).toFixed(2));
      const isOverdue = c.status !== 'PAID' && c.due_date < todayStr;
      const isDueToday = c.status !== 'PAID' && c.due_date === todayStr;
      return {
        id: c.id,
        cycleIndex: c.cycle_index,
        periodKey: c.period_key,
        dueDate: c.due_date,
        dueMonth: c.due_month,
        amountDue: c.amount_due,
        amountPaid: c.amount_paid,
        remainingAmount: remaining,
        status: c.status,
        isOverdue,
        isDueToday,
        paidAt: c.paid_at,
      };
    }),
    payments: found.payments.map((p) => ({
      id: p.id,
      receiptNo: p.receipt_no,
      cycleId: p.cycle_id,
      periodKey: p.period_key,
      amount: p.amount,
      paymentDate: p.payment_date,
      paymentMethod: p.payment_method,
      notes: p.notes,
      recordedBy: p.recorded_by,
      createdAt: p.created_at,
    })),
  };
}

export function recordTestDuesPayment(params: {
  entityType?: TestDuesEntityType;
  testUserId: number;
  cycleId?: number;
  amount: number;
  paymentDate?: string;
  paymentMethod?: string;
  notes?: string;
  idempotencyKey?: string;
  actorEmail: string;
  ipAddress: string;
}) {
  const entityType: TestDuesEntityType = params.entityType || 'STUDENT';
  const payDate =
    params.paymentDate && isValidDateString(params.paymentDate)
      ? params.paymentDate
      : getKarachiDateString();
  const todayStr = getKarachiDateString();

  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  return runInTransaction((db) => {
    syncAllTestDuesMonitoring(db, todayStr);

    const payTable =
      entityType === 'STUDENT' ? 'student_test_dues_payments' : 'test_dues_payments';
    const cycleTable =
      entityType === 'STUDENT' ? 'student_test_dues_cycles' : 'test_dues_cycles';
    const fkCol = entityType === 'STUDENT' ? 'student_id' : 'test_user_id';

    const cleanIdem = params.idempotencyKey?.trim() || null;
    if (cleanIdem) {
      const existing = db
        .prepare(`SELECT * FROM ${payTable} WHERE idempotency_key = ?`)
        .get(cleanIdem) as unknown as (GenericDuePaymentRow & { student_id?: number; test_user_id?: number }) | undefined;
      if (existing) {
        const eid = entityType === 'STUDENT' ? existing.student_id! : existing.test_user_id!;
        const entityMeta =
          entityType === 'STUDENT'
            ? (db
                .prepare(
                  `SELECT s.full_name, c.name AS class_name
                   FROM students s INNER JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
                )
                .get(eid) as { full_name: string; class_name: string })
            : (db
                .prepare(
                  `SELECT tu.full_name, c.name AS class_name
                   FROM test_users tu INNER JOIN classes c ON c.id = tu.class_id WHERE tu.id = ?`
                )
                .get(eid) as { full_name: string; class_name: string });

        const nextUnpaid = db
          .prepare(
            `SELECT due_date FROM ${cycleTable}
             WHERE ${fkCol} = ? AND status != 'PAID'
             ORDER BY cycle_index ASC LIMIT 1`
          )
          .get(eid) as { due_date: string } | undefined;

        return {
          deduplicated: true,
          receipt: {
            id: existing.id,
            receiptNo: existing.receipt_no,
            testUserId: eid,
            entityType,
            entityId: eid,
            studentName: entityMeta?.full_name || '',
            className: entityMeta?.class_name || '',
            periodKey: existing.period_key,
            amount: existing.amount,
            paymentDate: existing.payment_date,
            paymentMethod: existing.payment_method,
          },
          cycleCompleted: true,
          nextDueDate: nextUnpaid?.due_date || null,
        };
      }
    }

    const entity =
      entityType === 'STUDENT'
        ? (db
            .prepare(
              `SELECT s.id, s.student_code AS code, s.full_name, s.class_id, c.name AS class_name,
                      cfg.fee_amount, cfg.dues_frequency, cfg.custom_interval_days, cfg.due_date, cfg.anchor_day
               FROM students s
               INNER JOIN classes c ON c.id = s.class_id
               INNER JOIN student_test_dues_config cfg ON cfg.student_id = s.id
               WHERE s.id = ? AND s.status = 'ACTIVE'`
            )
            .get(params.testUserId) as
            | {
                id: number;
                code: string;
                full_name: string;
                class_id: string;
                class_name: string;
                fee_amount: number;
                dues_frequency: TestDuesFrequency;
                custom_interval_days: number | null;
                due_date: string;
                anchor_day: number;
              }
            | undefined)
        : (db
            .prepare(
              `SELECT tu.id, tu.test_user_code AS code, tu.full_name, tu.class_id, c.name AS class_name,
                      tu.fee_amount, tu.dues_frequency, tu.custom_interval_days, tu.due_date, tu.anchor_day
               FROM test_users tu
               INNER JOIN classes c ON c.id = tu.class_id
               WHERE tu.id = ? AND tu.status = 'ACTIVE'`
            )
            .get(params.testUserId) as
            | {
                id: number;
                code: string;
                full_name: string;
                class_id: string;
                class_name: string;
                fee_amount: number;
                dues_frequency: TestDuesFrequency;
                custom_interval_days: number | null;
                due_date: string;
                anchor_day: number;
              }
            | undefined);

    if (!entity) {
      throw new Error('Active student record not found.');
    }

    const syncedCycles = syncCyclesForEntity(
      db,
      entityType,
      entity.id,
      entity.due_date,
      entity.anchor_day,
      entity.dues_frequency,
      entity.fee_amount,
      todayStr,
      entity.custom_interval_days
    );

    const targetCycle = params.cycleId
      ? syncedCycles.find((c) => c.id === params.cycleId)
      : syncedCycles.find((c) => c.status !== 'PAID');

    if (!targetCycle) {
      throw new Error('No pending or active due cycle found for this student.');
    }
    if (targetCycle.status === 'PAID') {
      throw new Error(`Dues for period ${targetCycle.period_key} are already marked Paid.`);
    }

    const remaining = Number(
      Math.max(0, targetCycle.amount_due - targetCycle.amount_paid).toFixed(2)
    );
    const payAmt = Number(params.amount.toFixed(2));
    if (payAmt > remaining + 0.001) {
      throw new Error(
        `Payment amount (${payAmt}) exceeds remaining due (${remaining}) for period ${targetCycle.period_key}.`
      );
    }

    const nowIso = getKarachiISOString();
    const receiptNo = generateTestDuesReceiptNo(db, entityType, payDate);
    const method = (params.paymentMethod || 'Cash').trim() || 'Cash';
    const notes = (params.notes || '').trim();

    let payResId: number;
    if (entityType === 'STUDENT') {
      const r = db
        .prepare(
          `INSERT INTO student_test_dues_payments (
             receipt_no, student_id, cycle_id, class_id_at_payment, period_key, amount,
             payment_date, payment_method, notes, idempotency_key, recorded_by, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          receiptNo,
          entity.id,
          targetCycle.id,
          entity.class_id,
          targetCycle.period_key,
          payAmt,
          payDate,
          method,
          notes,
          cleanIdem,
          params.actorEmail,
          nowIso
        );
      payResId = Number(r.lastInsertRowid);
    } else {
      const r = db
        .prepare(
          `INSERT INTO test_dues_payments (
             receipt_no, test_user_id, cycle_id, period_key, amount,
             payment_date, payment_method, notes, idempotency_key, recorded_by, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          receiptNo,
          entity.id,
          targetCycle.id,
          targetCycle.period_key,
          payAmt,
          payDate,
          method,
          notes,
          cleanIdem,
          params.actorEmail,
          nowIso
        );
      payResId = Number(r.lastInsertRowid);
    }

    const newPaid = Number((targetCycle.amount_paid + payAmt).toFixed(2));
    const fullyPaid = newPaid + 0.001 >= targetCycle.amount_due;
    const nextStatus: TestCycleStatus = fullyPaid ? 'PAID' : 'PARTIAL';

    db.prepare(
      `UPDATE ${cycleTable}
       SET amount_paid = ?, status = ?, paid_at = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      fullyPaid ? targetCycle.amount_due : newPaid,
      nextStatus,
      fullyPaid ? payDate : targetCycle.paid_at,
      nowIso,
      targetCycle.id
    );

    if (fullyPaid) {
      db.prepare(
        `DELETE FROM test_dues_pending_exclusions
         WHERE entity_type = ? AND entity_id = ? AND cycle_id = ?`
      ).run(entityType, entity.id, targetCycle.id);
    }

    const refreshedCycles = syncCyclesForEntity(
      db,
      entityType,
      entity.id,
      entity.due_date,
      entity.anchor_day,
      entity.dues_frequency,
      entity.fee_amount,
      todayStr,
      entity.custom_interval_days
    );
    const nextUnpaid = refreshedCycles.find((c) => c.status !== 'PAID') || null;

    writeAuditLog(
      params.actorEmail,
      'TEST_DUES_PAYMENT_RECORDED',
      entityType.toLowerCase(),
      receiptNo,
      `Recorded ${payAmt} for ${entity.full_name} (${entity.code}) · Period ${targetCycle.period_key} · Status ${nextStatus}`,
      params.ipAddress
    );

    return {
      deduplicated: false,
      receipt: {
        id: payResId,
        receiptNo,
        testUserId: entity.id,
        entityType,
        entityId: entity.id,
        studentName: entity.full_name,
        className: entity.class_name,
        periodKey: targetCycle.period_key,
        amount: payAmt,
        paymentDate: payDate,
        paymentMethod: method,
      },
      cycleCompleted: fullyPaid,
      cycleStatus: nextStatus,
      nextDueDate: nextUnpaid?.due_date || null,
    };
  });
}

export function setTestDuesPeriodStatus(params: {
  entityType: TestDuesEntityType;
  entityId: number;
  cycleId?: number;
  action: 'RECEIVED' | 'NOT_RECEIVED';
  paymentDate?: string;
  paymentMethod?: string;
  notes?: string;
  actorEmail: string;
  ipAddress: string;
}) {
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  if (params.action === 'RECEIVED') {
    const detail = getTestUserDetail(params.entityType, params.entityId);
    const currentCycle =
      (params.cycleId ? detail.cycles.find((c) => c.id === params.cycleId) : null) ||
      detail.cycles.find((c) => c.dueMonth === currentMonth && c.status !== 'PAID') ||
      detail.cycles.find((c) => c.status !== 'PAID');

    if (!currentCycle) {
      throw new Error('Current billing period dues are already marked Paid.');
    }
    if (currentCycle.status === 'PAID') {
      return {
        ok: true,
        status: 'PAID' as const,
        message: `${detail.testUser.fullName} is already marked Paid for period ${currentCycle.periodKey}.`,
      };
    }

    const res = recordTestDuesPayment({
      entityType: params.entityType,
      testUserId: params.entityId,
      cycleId: currentCycle.id,
      amount: currentCycle.remainingAmount,
      paymentDate: params.paymentDate || todayStr,
      paymentMethod: params.paymentMethod || 'Cash',
      notes: params.notes || 'Marked Dues Received from Test Dues Sheet',
      actorEmail: params.actorEmail,
      ipAddress: params.ipAddress,
    });

    return {
      ok: true,
      status: 'PAID' as const,
      receipt: res.receipt,
      nextDueDate: res.nextDueDate,
      message: `Marked Dues Received (${res.receipt.periodKey}) for ${detail.testUser.fullName}.`,
    };
  }

  // NOT_RECEIVED -> revert/ensure current billing period is UNPAID and remove any pending exclusion
  return runInTransaction((db) => {
    syncAllTestDuesMonitoring(db, todayStr);

    const cycleTable =
      params.entityType === 'STUDENT' ? 'student_test_dues_cycles' : 'test_dues_cycles';
    const payTable =
      params.entityType === 'STUDENT' ? 'student_test_dues_payments' : 'test_dues_payments';
    const fkCol = params.entityType === 'STUDENT' ? 'student_id' : 'test_user_id';

    const cycles = db
      .prepare(
        `SELECT id, ${fkCol} AS entity_id, cycle_index, period_key, due_date, due_month,
                amount_due, amount_paid, status, paid_at
         FROM ${cycleTable}
         WHERE ${fkCol} = ?
         ORDER BY cycle_index ASC`
      )
      .all(params.entityId) as unknown as GenericDueCycleRow[];

    if (cycles.length === 0) {
      throw new Error('No billing cycles found for this student.');
    }

    const freqRow =
      params.entityType === 'STUDENT'
        ? (db
            .prepare('SELECT dues_frequency FROM student_test_dues_config WHERE student_id = ?')
            .get(params.entityId) as { dues_frequency: TestDuesFrequency } | undefined)
        : (db
            .prepare('SELECT dues_frequency FROM test_users WHERE id = ?')
            .get(params.entityId) as { dues_frequency: TestDuesFrequency } | undefined);

    const freq = freqRow?.dues_frequency || 'MONTHLY';
    const currentKey = freq === 'MONTHLY' ? currentMonth : todayStr.slice(0, 4);

    const targetCycle =
      (params.cycleId ? cycles.find((c) => c.id === params.cycleId) : null) ||
      (freq === 'CUSTOM'
        ? cycles.find((c) => c.due_month === currentMonth) ||
          cycles.find((c) => c.status !== 'PAID')
        : cycles.find((c) => c.period_key === currentKey) ||
          cycles.find((c) => c.status !== 'PAID')) ||
      cycles[cycles.length - 1];

    const nowIso = getKarachiISOString();

    if (targetCycle.amount_paid > 0 || targetCycle.status !== 'UNPAID') {
      db.prepare(`DELETE FROM ${payTable} WHERE cycle_id = ?`).run(targetCycle.id);
      db.prepare(
        `UPDATE ${cycleTable}
         SET amount_paid = 0, status = 'UNPAID', paid_at = NULL, updated_at = ?
         WHERE id = ?`
      ).run(nowIso, targetCycle.id);
    }

    db.prepare(
      `DELETE FROM test_dues_pending_exclusions
       WHERE entity_type = ? AND entity_id = ? AND (cycle_id = ? OR period_key = ?)`
    ).run(params.entityType, params.entityId, targetCycle.id, targetCycle.period_key);

    writeAuditLog(
      params.actorEmail,
      'TEST_DUES_MARKED_NOT_RECEIVED',
      params.entityType.toLowerCase(),
      String(params.entityId),
      `Marked period ${targetCycle.period_key} as Unpaid (Dues Not Received)`,
      params.ipAddress
    );

    return {
      ok: true,
      status: 'UNPAID' as const,
      periodKey: targetCycle.period_key,
      message: `Period ${targetCycle.period_key} set to Unpaid (Dues Not Received).`,
    };
  });
}
