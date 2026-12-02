import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import {
  ACADEMY_CLASSES,
  getKarachiDateString,
  getKarachiISOString,
  getKarachiISOWeek,
} from './timezone.js';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const DB_PATH = path.join(DATA_DIR, 'talent_academy.db');
export const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
export const BACKUP_MANIFEST_PATH = path.join(BACKUPS_DIR, 'manifest.json');
const BACKUP_KEY_PATH = path.join(DATA_DIR, '.backup.key');
const BACKUP_MAGIC = Buffer.from('TABK1', 'ascii');

export interface BackupRecord {
  id: string;
  backupType: 'DAILY' | 'WEEKLY' | 'MANUAL' | 'PRE_RESTORE';
  filename: string;
  sha256: string;
  payloadSha256?: string;
  sizeBytes: number;
  studentCount: number;
  staffCount?: number;
  attendanceCount: number;
  paymentCount: number;
  encrypted?: boolean;
  offsiteSynced?: boolean;
  offsiteFilename?: string;
  verified: boolean;
  createdAt: string;
}

let dbInstance: DatabaseSync | null = null;

export function getOffsiteBackupsDir(): string {
  const configured = process.env.BACKUP_OFFSITE_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(DATA_DIR, 'offsite_backups');
}

function ensureDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
  }
  const offsiteDir = getOffsiteBackupsDir();
  if (!fs.existsSync(offsiteDir)) {
    fs.mkdirSync(offsiteDir, { recursive: true });
  }
}

function getBackupEncryptionKey(): Buffer {
  const envKey = process.env.BACKUP_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }
  ensureDirectories();
  if (fs.existsSync(BACKUP_KEY_PATH)) {
    const hex = fs.readFileSync(BACKUP_KEY_PATH, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const freshKey = crypto.randomBytes(32);
  fs.writeFileSync(BACKUP_KEY_PATH, freshKey.toString('hex'), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return freshKey;
}

function encryptBackupBuffer(plainBuffer: Buffer): Buffer {
  const key = getBackupEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([BACKUP_MAGIC, iv, authTag, encrypted]);
}

function isEncryptedPayload(buf: Buffer): boolean {
  return buf.length > BACKUP_MAGIC.length + 12 + 16 && buf.subarray(0, 5).equals(BACKUP_MAGIC);
}

function decryptBackupBuffer(rawBuffer: Buffer): { plain: Buffer; encrypted: boolean } {
  if (!isEncryptedPayload(rawBuffer)) {
    // Support legacy unencrypted SQLite .db files transparently
    return { plain: rawBuffer, encrypted: false };
  }
  const key = getBackupEncryptionKey();
  const ivStart = BACKUP_MAGIC.length;
  const tagStart = ivStart + 12;
  const dataStart = tagStart + 16;

  const iv = rawBuffer.subarray(ivStart, tagStart);
  const authTag = rawBuffer.subarray(tagStart, dataStart);
  const ciphertext = rawBuffer.subarray(dataStart);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return { plain, encrypted: true };
}

function computeBufferSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      sort_order INTEGER NOT NULL,
      default_monthly_fee REAL NOT NULL DEFAULT 3000
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      father_name TEXT NOT NULL,
      mother_name TEXT NOT NULL DEFAULT '',
      parent_phone TEXT NOT NULL,
      whatsapp_consent INTEGER NOT NULL DEFAULT 1,
      class_id TEXT NOT NULL REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      admission_date TEXT NOT NULL,
      monthly_fee REAL NOT NULL DEFAULT 3000,
      fee_due_day INTEGER NOT NULL DEFAULT 30,
      admission_fee_total REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_students_unique_identity
      ON students (lower(trim(full_name)), lower(trim(father_name)), class_id);

    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_students_admission_date ON students(admission_date);

    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      monthly_salary REAL NOT NULL DEFAULT 0,
      joining_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_staff_status ON staff(status);

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id TEXT NOT NULL REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      attendance_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('P', 'A')),
      marked_by TEXT NOT NULL,
      marked_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, attendance_date)
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(attendance_date);
    CREATE INDEX IF NOT EXISTS idx_attendance_class_date ON attendance(class_id, attendance_date);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      payment_type TEXT NOT NULL CHECK (payment_type IN ('ADMISSION', 'MONTHLY_FEE')),
      fee_month TEXT,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      notes TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
    CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
    CREATE INDEX IF NOT EXISTS idx_payments_type_month ON payments(payment_type, fee_month);

    CREATE TABLE IF NOT EXISTS whatsapp_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      attendance_date TEXT NOT NULL,
      parent_phone TEXT NOT NULL,
      message_text TEXT NOT NULL,
      meta_message_id TEXT,
      status TEXT NOT NULL CHECK (status IN ('SENT', 'DELIVERED', 'FAILED')),
      error_message TEXT,
      sent_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_whatsapp_student_date ON whatsapp_logs(student_id, attendance_date);

    CREATE TABLE IF NOT EXISTS app_security (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('MAIN_LOGIN', 'DAILY_SUMMARY')),
      otp_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      used INTEGER NOT NULL DEFAULT 0,
      invalidated INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_challenges (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      used INTEGER NOT NULL DEFAULT 0,
      invalidated INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      scope TEXT NOT NULL CHECK (scope IN ('MAIN', 'DAILY_SUMMARY', 'FINANCIAL', 'TEST_DUES')),
      expires_at INTEGER NOT NULL,
      last_activity_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_class_transfers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      from_class_id TEXT NOT NULL REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      to_class_id TEXT NOT NULL REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      transferred_at TEXT NOT NULL,
      transferred_by TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_student_transfers_student ON student_class_transfers(student_id);

    -- Isolated Test User & Test Dues Management tables (never mixed with regular students/fees)
    CREATE TABLE IF NOT EXISTS test_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_user_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      father_name TEXT NOT NULL,
      contact_number TEXT NOT NULL,
      class_id TEXT NOT NULL REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
      admission_date TEXT NOT NULL,
      fee_amount REAL NOT NULL CHECK (fee_amount > 0),
      dues_frequency TEXT NOT NULL CHECK (dues_frequency IN ('MONTHLY', 'YEARLY', 'CUSTOM')),
      custom_interval_days INTEGER CHECK (custom_interval_days IS NULL OR custom_interval_days BETWEEN 1 AND 3650),
      due_date TEXT NOT NULL,
      anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_test_users_unique_identity
      ON test_users (lower(trim(full_name)), lower(trim(father_name)), class_id);

    CREATE INDEX IF NOT EXISTS idx_test_users_class ON test_users(class_id);
    CREATE INDEX IF NOT EXISTS idx_test_users_status ON test_users(status);

    CREATE TABLE IF NOT EXISTS test_dues_cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      test_user_id INTEGER NOT NULL REFERENCES test_users(id) ON DELETE CASCADE,
      cycle_index INTEGER NOT NULL CHECK (cycle_index >= 1),
      period_key TEXT NOT NULL,
      due_date TEXT NOT NULL,
      due_month TEXT NOT NULL,
      amount_due REAL NOT NULL CHECK (amount_due > 0),
      amount_paid REAL NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
      status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID')),
      paid_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(test_user_id, cycle_index),
      UNIQUE(test_user_id, period_key)
    );

    CREATE INDEX IF NOT EXISTS idx_test_dues_cycles_user ON test_dues_cycles(test_user_id);
    CREATE INDEX IF NOT EXISTS idx_test_dues_cycles_due ON test_dues_cycles(due_date, status);
    CREATE INDEX IF NOT EXISTS idx_test_dues_cycles_month ON test_dues_cycles(due_month);

    CREATE TABLE IF NOT EXISTS test_dues_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      test_user_id INTEGER NOT NULL REFERENCES test_users(id) ON DELETE CASCADE,
      cycle_id INTEGER NOT NULL REFERENCES test_dues_cycles(id) ON DELETE RESTRICT,
      period_key TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      notes TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_test_dues_payments_user ON test_dues_payments(test_user_id);
    CREATE INDEX IF NOT EXISTS idx_test_dues_payments_cycle ON test_dues_payments(cycle_id);
    CREATE INDEX IF NOT EXISTS idx_test_dues_payments_date ON test_dues_payments(payment_date);

    -- Connected Test Dues tables linked by foreign key to existing school students(id)
    CREATE TABLE IF NOT EXISTS student_test_dues_config (
      student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
      fee_amount REAL NOT NULL CHECK (fee_amount > 0),
      dues_frequency TEXT NOT NULL DEFAULT 'MONTHLY' CHECK (dues_frequency IN ('MONTHLY', 'YEARLY', 'CUSTOM')),
      custom_interval_days INTEGER CHECK (custom_interval_days IS NULL OR custom_interval_days BETWEEN 1 AND 3650),
      due_date TEXT NOT NULL,
      anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS student_test_dues_cycles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      cycle_index INTEGER NOT NULL CHECK (cycle_index >= 1),
      period_key TEXT NOT NULL,
      due_date TEXT NOT NULL,
      due_month TEXT NOT NULL,
      amount_due REAL NOT NULL CHECK (amount_due > 0),
      amount_paid REAL NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
      status TEXT NOT NULL DEFAULT 'UNPAID' CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID')),
      paid_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, cycle_index),
      UNIQUE(student_id, period_key)
    );

    CREATE INDEX IF NOT EXISTS idx_student_test_cycles_student ON student_test_dues_cycles(student_id);
    CREATE INDEX IF NOT EXISTS idx_student_test_cycles_due ON student_test_dues_cycles(due_date, status);
    CREATE INDEX IF NOT EXISTS idx_student_test_cycles_month ON student_test_dues_cycles(due_month);

    CREATE TABLE IF NOT EXISTS student_test_dues_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      cycle_id INTEGER NOT NULL REFERENCES student_test_dues_cycles(id) ON DELETE RESTRICT,
      class_id_at_payment TEXT NOT NULL,
      period_key TEXT NOT NULL,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'Cash',
      notes TEXT NOT NULL DEFAULT '',
      idempotency_key TEXT UNIQUE,
      recorded_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_student_test_pay_student ON student_test_dues_payments(student_id);
    CREATE INDEX IF NOT EXISTS idx_student_test_pay_cycle ON student_test_dues_payments(cycle_id);
    CREATE INDEX IF NOT EXISTS idx_student_test_pay_date ON student_test_dues_payments(payment_date);

    -- Period/year/custom-date exclusions from Test Dues Pending (never deletes student or records)
    CREATE TABLE IF NOT EXISTS test_dues_pending_exclusions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entity_type TEXT NOT NULL CHECK (entity_type IN ('STUDENT', 'TEST_USER')),
      entity_id INTEGER NOT NULL,
      cycle_id INTEGER NOT NULL,
      period_key TEXT NOT NULL,
      exclusion_mode TEXT NOT NULL DEFAULT 'CURRENT_MONTH' CHECK (exclusion_mode IN ('CURRENT_MONTH', 'CURRENT_YEAR', 'CUSTOM_DATE')),
      excluded_year TEXT,
      reshow_date TEXT,
      removed_by TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT 'Authorized removal',
      created_at TEXT NOT NULL,
      UNIQUE(entity_type, entity_id, cycle_id)
    );

    CREATE INDEX IF NOT EXISTS idx_test_pending_excl_lookup
      ON test_dues_pending_exclusions(entity_type, entity_id, period_key);
  `);

  // Safe migration for existing sessions table lacking 'TEST_DUES' in CHECK constraint
  const sessionsMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sessions'")
    .get() as { sql?: string } | undefined;
  if (sessionsMeta?.sql && !sessionsMeta.sql.includes("'TEST_DUES'")) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE sessions_v2 (
        token_hash TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        scope TEXT NOT NULL CHECK (scope IN ('MAIN', 'DAILY_SUMMARY', 'FINANCIAL', 'TEST_DUES')),
        expires_at INTEGER NOT NULL,
        last_activity_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      INSERT INTO sessions_v2 (token_hash, email, scope, expires_at, last_activity_at, created_at)
        SELECT token_hash, email, scope, expires_at, last_activity_at, created_at FROM sessions;
      DROP TABLE sessions;
      ALTER TABLE sessions_v2 RENAME TO sessions;
      COMMIT;
    `);
  }

  // Safe migration for existing test_users table lacking 'CUSTOM' frequency & custom_interval_days
  const testUsersMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'test_users'")
    .get() as { sql?: string } | undefined;
  if (testUsersMeta?.sql && !testUsersMeta.sql.includes("'CUSTOM'")) {
    db.exec(`PRAGMA foreign_keys = OFF;`);
    try {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE test_users_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          test_user_code TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          father_name TEXT NOT NULL,
          contact_number TEXT NOT NULL,
          class_id TEXT NOT NULL REFERENCES classes(id) ON UPDATE CASCADE ON DELETE RESTRICT,
          admission_date TEXT NOT NULL,
          fee_amount REAL NOT NULL CHECK (fee_amount > 0),
          dues_frequency TEXT NOT NULL CHECK (dues_frequency IN ('MONTHLY', 'YEARLY', 'CUSTOM')),
          custom_interval_days INTEGER CHECK (custom_interval_days IS NULL OR custom_interval_days BETWEEN 1 AND 3650),
          due_date TEXT NOT NULL,
          anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO test_users_v2 (
          id, test_user_code, full_name, father_name, contact_number,
          class_id, admission_date, fee_amount, dues_frequency, custom_interval_days,
          due_date, anchor_day, status, created_at, updated_at
        )
        SELECT id, test_user_code, full_name, father_name, contact_number,
               class_id, admission_date, fee_amount, dues_frequency, NULL,
               due_date, anchor_day, status, created_at, updated_at
        FROM test_users;
        DROP TABLE test_users;
        ALTER TABLE test_users_v2 RENAME TO test_users;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_test_users_unique_identity
          ON test_users (lower(trim(full_name)), lower(trim(father_name)), class_id);
        CREATE INDEX IF NOT EXISTS idx_test_users_class ON test_users(class_id);
        CREATE INDEX IF NOT EXISTS idx_test_users_status ON test_users(status);
        COMMIT;
      `);
    } finally {
      db.exec(`PRAGMA foreign_keys = ON;`);
    }
  }

  // Safe migration for existing student_test_dues_config table lacking 'CUSTOM' frequency & custom_interval_days
  const stuCfgMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'student_test_dues_config'")
    .get() as { sql?: string } | undefined;
  if (stuCfgMeta?.sql && !stuCfgMeta.sql.includes("'CUSTOM'")) {
    db.exec(`PRAGMA foreign_keys = OFF;`);
    try {
      db.exec(`
        BEGIN IMMEDIATE;
        CREATE TABLE student_test_dues_config_v2 (
          student_id INTEGER PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE,
          fee_amount REAL NOT NULL CHECK (fee_amount > 0),
          dues_frequency TEXT NOT NULL DEFAULT 'MONTHLY' CHECK (dues_frequency IN ('MONTHLY', 'YEARLY', 'CUSTOM')),
          custom_interval_days INTEGER CHECK (custom_interval_days IS NULL OR custom_interval_days BETWEEN 1 AND 3650),
          due_date TEXT NOT NULL,
          anchor_day INTEGER NOT NULL CHECK (anchor_day BETWEEN 1 AND 31),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        INSERT INTO student_test_dues_config_v2 (
          student_id, fee_amount, dues_frequency, custom_interval_days,
          due_date, anchor_day, created_at, updated_at
        )
        SELECT student_id, fee_amount, dues_frequency, NULL,
               due_date, anchor_day, created_at, updated_at
        FROM student_test_dues_config;
        DROP TABLE student_test_dues_config;
        ALTER TABLE student_test_dues_config_v2 RENAME TO student_test_dues_config;
        COMMIT;
      `);
    } finally {
      db.exec(`PRAGMA foreign_keys = ON;`);
    }
  }

  // Safe migration for existing test_dues_pending_exclusions lacking exclusion_mode / excluded_year / reshow_date
  const exclMeta = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'test_dues_pending_exclusions'")
    .get() as { sql?: string } | undefined;
  if (exclMeta?.sql && !exclMeta.sql.includes('exclusion_mode')) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE test_dues_pending_exclusions_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('STUDENT', 'TEST_USER')),
        entity_id INTEGER NOT NULL,
        cycle_id INTEGER NOT NULL,
        period_key TEXT NOT NULL,
        exclusion_mode TEXT NOT NULL DEFAULT 'CURRENT_MONTH' CHECK (exclusion_mode IN ('CURRENT_MONTH', 'CURRENT_YEAR', 'CUSTOM_DATE')),
        excluded_year TEXT,
        reshow_date TEXT,
        removed_by TEXT NOT NULL,
        reason TEXT NOT NULL DEFAULT 'Authorized removal',
        created_at TEXT NOT NULL,
        UNIQUE(entity_type, entity_id, cycle_id)
      );
      INSERT INTO test_dues_pending_exclusions_v2 (
        id, entity_type, entity_id, cycle_id, period_key,
        exclusion_mode, excluded_year, reshow_date,
        removed_by, reason, created_at
      )
      SELECT id, entity_type, entity_id, cycle_id, period_key,
             'CURRENT_MONTH', substr(period_key, 1, 4), NULL,
             removed_by, reason, created_at
      FROM test_dues_pending_exclusions;
      DROP TABLE test_dues_pending_exclusions;
      ALTER TABLE test_dues_pending_exclusions_v2 RENAME TO test_dues_pending_exclusions;
      CREATE INDEX IF NOT EXISTS idx_test_pending_excl_lookup
        ON test_dues_pending_exclusions(entity_type, entity_id, period_key);
      CREATE INDEX IF NOT EXISTS idx_test_pending_excl_mode
        ON test_dues_pending_exclusions(entity_type, entity_id, exclusion_mode);
      COMMIT;
    `);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_test_pending_excl_mode ON test_dues_pending_exclusions(entity_type, entity_id, exclusion_mode);`);

  // Safe additive migration for existing DBs created before payment_method was added
  const paymentCols = db.prepare('PRAGMA table_info(payments)').all() as Array<{ name: string }>;
  if (!paymentCols.some((c) => c.name === 'payment_method')) {
    db.exec(`ALTER TABLE payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'Cash';`);
  }

  // Safe additive migration for student roll_number & backfill by class order
  const studentCols = db.prepare('PRAGMA table_info(students)').all() as Array<{ name: string }>;
  if (!studentCols.some((c) => c.name === 'roll_number')) {
    db.exec(`ALTER TABLE students ADD COLUMN roll_number TEXT NOT NULL DEFAULT '';`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_students_class_roll ON students(class_id, roll_number);`);

  const missingRolls = db
    .prepare(
      `SELECT id, class_id
       FROM students
       WHERE trim(COALESCE(roll_number, '')) = ''
       ORDER BY class_id ASC, admission_date ASC, id ASC`
    )
    .all() as Array<{ id: number; class_id: string }>;

  if (missingRolls.length > 0) {
    const maxByClass = new Map<string, number>();
    const existingRolls = db
      .prepare(
        `SELECT class_id, roll_number
         FROM students
         WHERE trim(COALESCE(roll_number, '')) != ''`
      )
      .all() as Array<{ class_id: string; roll_number: string }>;

    for (const r of existingRolls) {
      const parsed = Number.parseInt(r.roll_number, 10);
      if (Number.isFinite(parsed) && parsed > (maxByClass.get(r.class_id) || 0)) {
        maxByClass.set(r.class_id, parsed);
      }
    }

    const updateRoll = db.prepare('UPDATE students SET roll_number = ? WHERE id = ?');
    for (const row of missingRolls) {
      const nextNum = (maxByClass.get(row.class_id) || 0) + 1;
      maxByClass.set(row.class_id, nextNum);
      updateRoll.run(String(nextNum).padStart(2, '0'), row.id);
    }
  }

  const insertClass = db.prepare(`
    INSERT INTO classes (id, name, sort_order, default_monthly_fee)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      sort_order = excluded.sort_order
  `);

  for (const cls of ACADEMY_CLASSES) {
    insertClass.run(cls.id, cls.name, cls.sortOrder, cls.defaultMonthlyFee);
  }

  const nowIso = getKarachiISOString();
  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value, updated_at)
    VALUES (?, ?, ?)
  `);
  insertSetting.run('default_due_day', '30', nowIso);
  insertSetting.run('academy_name', 'TALENT ACADEMY', nowIso);
  insertSetting.run('default_test_dues_fee', '1000', nowIso);

  // Seed salted scrypt hashes for internal administrator locks (never stores plaintext)
  db.prepare(
    `INSERT OR IGNORE INTO app_security (key, value, updated_at)
     VALUES ('test_dues_admin_hash', ?, ?)`
  ).run(
    '6b6279116e5db1d6acf0785fa5e9de6d:4fc84cbeca71f735f2847a7ec30ad528cfe2a96174f52f3d95600e97c6edd3ec38f6b59a693dda6015d1138f393dacb0465bfc786891f25410c58ec630ca6682',
    nowIso
  );
  db.prepare(
    `INSERT OR IGNORE INTO app_security (key, value, updated_at)
     VALUES ('daily_summary_lock_hash', ?, ?)`
  ).run(
    'f00025e8a67c56488edd46b2ceb927b5:e5f8b1da01dbf3445fb81f3fa54d6400be5591392be843082f6187035b99cd757374600db3db0fcec3ce5521149b3692414cc7244bc4aadf07d8f6146a056f99',
    nowIso
  );
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    ensureDirectories();
    dbInstance = new DatabaseSync(DB_PATH);
    initSchema(dbInstance);
  }
  return dbInstance;
}

export function writeAuditLog(
  actorEmail: string,
  action: string,
  targetType: string,
  targetId: string,
  details = '',
  ipAddress = ''
): void {
  try {
    const db = getDb();
    db.prepare(
      `INSERT INTO audit_logs (actor_email, action, target_type, target_id, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(actorEmail, action, targetType, targetId, details, ipAddress, getKarachiISOString());
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

export function runInTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore if SQLite already rolled back automatically
    }
    throw err;
  }
}

function readBackupManifest(): BackupRecord[] {
  ensureDirectories();
  if (!fs.existsSync(BACKUP_MANIFEST_PATH)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(BACKUP_MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBackupManifest(records: BackupRecord[]): void {
  ensureDirectories();
  fs.writeFileSync(BACKUP_MANIFEST_PATH, JSON.stringify(records, null, 2), 'utf8');
}

export function resolveBackupFilePath(filename: string): string {
  const safeName = path.basename(filename);
  const resolved = path.resolve(BACKUPS_DIR, safeName);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    throw new Error('Invalid backup path');
  }
  return resolved;
}

export function resolveOffsiteBackupFilePath(filename: string): string {
  const offsiteDir = getOffsiteBackupsDir();
  const safeName = path.basename(filename);
  const resolved = path.resolve(offsiteDir, safeName);
  if (!resolved.startsWith(offsiteDir + path.sep)) {
    throw new Error('Invalid off-site backup path');
  }
  return resolved;
}

export function verifyBackupFile(
  filePath: string,
  expectedSha256?: string,
  offsitePath?: string,
  expectedPayloadSha256?: string
): {
  valid: boolean;
  sha256: string;
  payloadSha256: string;
  sizeBytes: number;
  studentCount: number;
  staffCount: number;
  attendanceCount: number;
  paymentCount: number;
  encrypted: boolean;
  offsiteSynced: boolean;
  error?: string;
} {
  if (!fs.existsSync(filePath)) {
    return {
      valid: false,
      sha256: '',
      payloadSha256: '',
      sizeBytes: 0,
      studentCount: 0,
      staffCount: 0,
      attendanceCount: 0,
      paymentCount: 0,
      encrypted: false,
      offsiteSynced: false,
      error: 'Backup file does not exist on disk',
    };
  }

  const rawBuffer = fs.readFileSync(filePath);
  const sha256 = computeBufferSha256(rawBuffer);
  const sizeBytes = rawBuffer.length;

  if (expectedSha256 && sha256 !== expectedSha256) {
    return {
      valid: false,
      sha256,
      payloadSha256: '',
      sizeBytes,
      studentCount: 0,
      staffCount: 0,
      attendanceCount: 0,
      paymentCount: 0,
      encrypted: isEncryptedPayload(rawBuffer),
      offsiteSynced: false,
      error: 'SHA-256 integrity checksum mismatch',
    };
  }

  let decrypted: { plain: Buffer; encrypted: boolean };
  try {
    decrypted = decryptBackupBuffer(rawBuffer);
  } catch (err) {
    return {
      valid: false,
      sha256,
      payloadSha256: '',
      sizeBytes,
      studentCount: 0,
      staffCount: 0,
      attendanceCount: 0,
      paymentCount: 0,
      encrypted: true,
      offsiteSynced: false,
      error: `Backup decryption/authentication failed: ${err instanceof Error ? err.message : 'Invalid key or tampered data'}`,
    };
  }

  const payloadSha256 = computeBufferSha256(decrypted.plain);
  if (expectedPayloadSha256 && payloadSha256 !== expectedPayloadSha256) {
    return {
      valid: false,
      sha256,
      payloadSha256,
      sizeBytes,
      studentCount: 0,
      staffCount: 0,
      attendanceCount: 0,
      paymentCount: 0,
      encrypted: decrypted.encrypted,
      offsiteSynced: false,
      error: 'Decrypted payload SHA-256 checksum mismatch',
    };
  }

  let offsiteSynced = false;
  if (offsitePath && fs.existsSync(offsitePath)) {
    try {
      const offsiteHash = computeBufferSha256(fs.readFileSync(offsitePath));
      offsiteSynced = offsiteHash === sha256;
    } catch {
      offsiteSynced = false;
    }
  }

  const tmpDbPath = path.join(
    os.tmpdir(),
    `ta-verify-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.db`
  );
  let checkDb: DatabaseSync | null = null;
  try {
    fs.writeFileSync(tmpDbPath, decrypted.plain);
    checkDb = new DatabaseSync(tmpDbPath, { readOnly: true });
    const integrity = checkDb.prepare('PRAGMA integrity_check').get() as
      | { integrity_check: string }
      | undefined;
    if (!integrity || integrity.integrity_check !== 'ok') {
      return {
        valid: false,
        sha256,
        payloadSha256,
        sizeBytes,
        studentCount: 0,
        staffCount: 0,
        attendanceCount: 0,
        paymentCount: 0,
        encrypted: decrypted.encrypted,
        offsiteSynced,
        error: 'SQLite PRAGMA integrity_check failed',
      };
    }
    const sRow = checkDb.prepare('SELECT COUNT(*) AS c FROM students').get() as { c: number };
    const aRow = checkDb.prepare('SELECT COUNT(*) AS c FROM attendance').get() as { c: number };
    const pRow = checkDb.prepare('SELECT COUNT(*) AS c FROM payments').get() as { c: number };
    let staffCount = 0;
    try {
      const stRow = checkDb.prepare('SELECT COUNT(*) AS c FROM staff').get() as { c: number };
      staffCount = Number(stRow?.c ?? 0);
    } catch {
      staffCount = 0;
    }

    return {
      valid: true,
      sha256,
      payloadSha256,
      sizeBytes,
      studentCount: Number(sRow?.c ?? 0),
      staffCount,
      attendanceCount: Number(aRow?.c ?? 0),
      paymentCount: Number(pRow?.c ?? 0),
      encrypted: decrypted.encrypted,
      offsiteSynced,
    };
  } catch (err) {
    return {
      valid: false,
      sha256,
      payloadSha256,
      sizeBytes,
      studentCount: 0,
      staffCount: 0,
      attendanceCount: 0,
      paymentCount: 0,
      encrypted: decrypted.encrypted,
      offsiteSynced,
      error: err instanceof Error ? err.message : 'Verification error',
    };
  } finally {
    checkDb?.close();
    try {
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

export async function createDatabaseBackup(
  backupType: BackupRecord['backupType'],
  customTag?: string
): Promise<BackupRecord> {
  const db = getDb();
  ensureDirectories();
  const stamp = getKarachiISOString().replace(/[:+]/g, '-');
  const tag = customTag ? `-${customTag}` : '';
  const id = crypto.randomUUID();
  const filename = `talent-academy-${backupType.toLowerCase()}${tag}-${stamp}-${id.slice(0, 8)}.db.enc`;
  const targetPath = resolveBackupFilePath(filename);
  const offsitePath = resolveOffsiteBackupFilePath(filename);

  const tmpRawPath = path.join(
    os.tmpdir(),
    `ta-raw-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.db`
  );

  try {
    await sqliteBackup(db, tmpRawPath);
    const plainBuffer = fs.readFileSync(tmpRawPath);
    const encryptedBuffer = encryptBackupBuffer(plainBuffer);

    fs.writeFileSync(targetPath, encryptedBuffer, { mode: 0o600 });
    fs.copyFileSync(targetPath, offsitePath);
  } finally {
    try {
      if (fs.existsSync(tmpRawPath)) fs.unlinkSync(tmpRawPath);
    } catch {
      // ignore temp cleanup error
    }
  }

  const verification = verifyBackupFile(targetPath, undefined, offsitePath);
  if (!verification.valid) {
    throw new Error(`Backup verification failed: ${verification.error}`);
  }

  const record: BackupRecord = {
    id,
    backupType,
    filename,
    sha256: verification.sha256,
    payloadSha256: verification.payloadSha256,
    sizeBytes: verification.sizeBytes,
    studentCount: verification.studentCount,
    staffCount: verification.staffCount,
    attendanceCount: verification.attendanceCount,
    paymentCount: verification.paymentCount,
    encrypted: verification.encrypted,
    offsiteSynced: verification.offsiteSynced,
    offsiteFilename: filename,
    verified: true,
    createdAt: getKarachiISOString(),
  };

  const manifest = readBackupManifest();
  manifest.unshift(record);
  // Keep manifest clean (retain up to 60 backups)
  const trimmed = manifest.slice(0, 60);
  const removed = manifest.slice(60);
  for (const old of removed) {
    try {
      const oldPath = resolveBackupFilePath(old.filename);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    } catch {
      // ignore cleanup errors
    }
    try {
      const oldOffsite = resolveOffsiteBackupFilePath(old.offsiteFilename || old.filename);
      if (fs.existsSync(oldOffsite)) fs.unlinkSync(oldOffsite);
    } catch {
      // ignore off-site cleanup errors
    }
  }
  writeBackupManifest(trimmed);
  return record;
}

export function listBackups(): BackupRecord[] {
  const manifest = readBackupManifest();
  return manifest
    .filter((b) => {
      try {
        return fs.existsSync(resolveBackupFilePath(b.filename));
      } catch {
        return false;
      }
    })
    .map((b) => {
      let offsiteSynced = Boolean(b.offsiteSynced);
      try {
        const offsitePath = resolveOffsiteBackupFilePath(b.offsiteFilename || b.filename);
        offsiteSynced = fs.existsSync(offsitePath);
      } catch {
        offsiteSynced = false;
      }
      return {
        ...b,
        encrypted: b.encrypted ?? b.filename.endsWith('.enc'),
        staffCount: b.staffCount ?? 0,
        offsiteSynced,
      };
    });
}

export function getBackupById(id: string): BackupRecord | undefined {
  return listBackups().find((b) => b.id === id);
}

export async function restoreDatabaseFromBackup(
  id: string,
  actorEmail: string,
  ipAddress: string
): Promise<{ restored: BackupRecord; preRestoreBackup: BackupRecord }> {
  const target = getBackupById(id);
  if (!target) {
    throw new Error('Backup not found');
  }
  const sourcePath = resolveBackupFilePath(target.filename);
  const offsitePath = resolveOffsiteBackupFilePath(target.offsiteFilename || target.filename);
  const verification = verifyBackupFile(
    sourcePath,
    target.sha256,
    offsitePath,
    target.payloadSha256
  );
  if (!verification.valid) {
    throw new Error(`Backup integrity check failed: ${verification.error}`);
  }

  // Decrypt verified backup payload into temporary SQLite file BEFORE touching live DB
  const decrypted = decryptBackupBuffer(fs.readFileSync(sourcePath));
  const tmpRestorePath = path.join(
    os.tmpdir(),
    `ta-restore-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.db`
  );

  try {
    fs.writeFileSync(tmpRestorePath, decrypted.plain);

    // Always create a verified pre-restore safety backup before replacing live DB
    const preRestoreBackup = await createDatabaseBackup('PRE_RESTORE', 'safety');

    const db = getDb();
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint errors
    }
    db.close();
    dbInstance = null;

    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(DB_PATH + suffix)) {
        fs.unlinkSync(DB_PATH + suffix);
      }
    }

    fs.copyFileSync(tmpRestorePath, DB_PATH);

    // Re-open, ensure schema upgrades exist, and verify restored database
    const restoredDb = getDb();
    const integrity = restoredDb.prepare('PRAGMA integrity_check').get() as
      | { integrity_check: string }
      | undefined;
    if (!integrity || integrity.integrity_check !== 'ok') {
      throw new Error('Restored database failed integrity check');
    }

    writeAuditLog(
      actorEmail,
      'BACKUP_RESTORED',
      'backup',
      target.id,
      `Restored from ${target.filename} (encrypted=${verification.encrypted}, safety backup: ${preRestoreBackup.filename})`,
      ipAddress
    );

    return { restored: target, preRestoreBackup };
  } finally {
    try {
      if (fs.existsSync(tmpRestorePath)) fs.unlinkSync(tmpRestorePath);
    } catch {
      // ignore temp cleanup failure
    }
  }
}

export async function ensureScheduledBackups(): Promise<void> {
  const db = getDb();
  const today = getKarachiDateString();
  const currentWeek = getKarachiISOWeek(today);

  const lastDailyRow = db
    .prepare("SELECT value FROM app_settings WHERE key = 'last_daily_backup_date'")
    .get() as { value: string } | undefined;

  if (!lastDailyRow || lastDailyRow.value !== today) {
    await createDatabaseBackup('DAILY', today);
    db.prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('last_daily_backup_date', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(today, getKarachiISOString());
  }

  const lastWeeklyRow = db
    .prepare("SELECT value FROM app_settings WHERE key = 'last_weekly_backup_week'")
    .get() as { value: string } | undefined;

  if (!lastWeeklyRow || lastWeeklyRow.value !== currentWeek) {
    await createDatabaseBackup('WEEKLY', currentWeek);
    db.prepare(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('last_weekly_backup_week', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(currentWeek, getKarachiISOString());
  }
}
