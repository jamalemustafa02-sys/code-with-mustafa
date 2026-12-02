import { getDb } from './db.js';
import {
  enumerateMonths,
  getKarachiDateString,
  getKarachiMonthString,
  getMonthDueDate,
} from './timezone.js';
import { getTestUserDetail } from './testUserService.js';

export interface StudentRow {
  id: number;
  student_code: string;
  roll_number?: string;
  full_name: string;
  father_name: string;
  mother_name: string;
  parent_phone: string;
  whatsapp_consent: number;
  class_id: string;
  class_name?: string;
  admission_date: string;
  monthly_fee: number;
  fee_due_day: number;
  admission_fee_total: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  updated_at: string;
}

export interface PendingFeeItem {
  studentId: number;
  studentCode: string;
  studentName: string;
  fatherName: string;
  parentPhone: string;
  classId: string;
  className: string;
  feeMonth: string;
  dueDate: string;
  monthlyFeeAmount: number;
  amountPaid: number;
  remainingAmount: number;
  paymentStatus: 'PENDING';
}

export function getDefaultDueDay(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = 'default_due_day'")
    .get() as { value: string } | undefined;
  const parsed = Number(row?.value ?? 30);
  if (!Number.isFinite(parsed) || parsed < 1 || parsed > 31) return 30;
  return Math.floor(parsed);
}

function shiftMonthString(monthStr: string, deltaMonths: number): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatShortMonthLabel(monthStr: string): string {
  const [y, m] = monthStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    year: '2-digit',
  }).format(dt);
}

export function getDashboardSummary() {
  const db = getDb();
  const today = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  const classes = db
    .prepare('SELECT id, name, sort_order, default_monthly_fee FROM classes ORDER BY sort_order ASC')
    .all() as Array<{ id: string; name: string; sort_order: number; default_monthly_fee: number }>;

  const studentCounts = db
    .prepare(
      `SELECT class_id, COUNT(*) AS total
       FROM students
       WHERE status = 'ACTIVE'
       GROUP BY class_id`
    )
    .all() as Array<{ class_id: string; total: number }>;

  const staffRow = db
    .prepare("SELECT COUNT(*) AS c FROM staff WHERE status = 'ACTIVE'")
    .get() as { c: number } | undefined;
  const totalStaff = Number(staffRow?.c ?? 0);

  const attendanceCounts = db
    .prepare(
      `SELECT s.class_id,
              SUM(CASE WHEN a.status = 'P' THEN 1 ELSE 0 END) AS present_count,
              SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) AS absent_count
       FROM attendance a
       INNER JOIN students s ON s.id = a.student_id
       WHERE a.attendance_date = ? AND s.status = 'ACTIVE'
       GROUP BY s.class_id`
    )
    .all(today) as Array<{ class_id: string; present_count: number; absent_count: number }>;

  const studentMap = new Map(studentCounts.map((r) => [r.class_id, Number(r.total)]));
  const attMap = new Map(
    attendanceCounts.map((r) => [
      r.class_id,
      { present: Number(r.present_count || 0), absent: Number(r.absent_count || 0) },
    ])
  );

  let totalStudents = 0;
  let todayPresent = 0;
  let todayAbsent = 0;

  const classSummary = classes.map((cls) => {
    const total = studentMap.get(cls.id) ?? 0;
    const att = attMap.get(cls.id) ?? { present: 0, absent: 0 };
    const notMarked = Math.max(0, total - att.present - att.absent);
    totalStudents += total;
    todayPresent += att.present;
    todayAbsent += att.absent;

    return {
      classId: cls.id,
      className: cls.name,
      sortOrder: cls.sort_order,
      defaultMonthlyFee: cls.default_monthly_fee,
      totalStudents: total,
      presentToday: att.present,
      absentToday: att.absent,
      notMarkedToday: notMarked,
    };
  });

  const todayNotMarked = Math.max(0, totalStudents - todayPresent - todayAbsent);
  const markedTotalToday = todayPresent + todayAbsent;
  const attendanceRatePercent =
    markedTotalToday > 0 ? Math.round((todayPresent / markedTotalToday) * 100) : 0;

  // Current month fee collection in PKR (all receipts dated in currentMonth)
  const currentMonthFeeRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM payments
       WHERE substr(payment_date, 1, 7) = ?`
    )
    .get(currentMonth) as { total: number } | undefined;
  const monthlyFeeCollected = Number(currentMonthFeeRow?.total ?? 0);

  // Pending fees (overdue across active students from DB)
  const pendingSummary = computePendingFees();
  const totalPendingFees = pendingSummary.totalOutstandingAmount;
  const overdueStudentsSet = new Set(pendingSummary.items.map((i) => i.studentId));

  // Monthly Statistics for last 6 months (collections + attendance rate)
  const monthWindow = enumerateMonths(shiftMonthString(currentMonth, -5), currentMonth);
  const payByMonthRows = db
    .prepare(
      `SELECT substr(payment_date, 1, 7) AS m,
              COALESCE(SUM(CASE WHEN payment_type = 'MONTHLY_FEE' THEN amount ELSE 0 END), 0) AS fee_collected,
              COALESCE(SUM(CASE WHEN payment_type = 'ADMISSION' THEN amount ELSE 0 END), 0) AS adm_collected,
              COALESCE(SUM(amount), 0) AS total_collected
       FROM payments
       WHERE substr(payment_date, 1, 7) >= ? AND substr(payment_date, 1, 7) <= ?
       GROUP BY substr(payment_date, 1, 7)`
    )
    .all(monthWindow[0] || currentMonth, currentMonth) as Array<{
    m: string;
    fee_collected: number;
    adm_collected: number;
    total_collected: number;
  }>;
  const payByMonthMap = new Map(payByMonthRows.map((r) => [r.m, r]));

  const attByMonthRows = db
    .prepare(
      `SELECT substr(attendance_date, 1, 7) AS m,
              SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) AS p_count,
              COUNT(*) AS total_count
       FROM attendance
       WHERE substr(attendance_date, 1, 7) >= ? AND substr(attendance_date, 1, 7) <= ?
       GROUP BY substr(attendance_date, 1, 7)`
    )
    .all(monthWindow[0] || currentMonth, currentMonth) as Array<{
    m: string;
    p_count: number;
    total_count: number;
  }>;
  const attByMonthMap = new Map(attByMonthRows.map((r) => [r.m, r]));

  const monthlyStats = monthWindow.map((m) => {
    const payRow = payByMonthMap.get(m);
    const attRow = attByMonthMap.get(m);
    const attTotal = Number(attRow?.total_count || 0);
    const attPresent = Number(attRow?.p_count || 0);
    return {
      month: m,
      label: formatShortMonthLabel(m),
      feeCollected: Number(payRow?.fee_collected || 0),
      admissionCollected: Number(payRow?.adm_collected || 0),
      totalCollected: Number(payRow?.total_collected || 0),
      attendanceRate: attTotal > 0 ? Math.round((attPresent / attTotal) * 100) : 0,
    };
  });

  // Student Performance Analytics (Class attendance rate + Fee compliance rate from real DB)
  const classAllAttRows = db
    .prepare(
      `SELECT a.class_id,
              SUM(CASE WHEN a.status = 'P' THEN 1 ELSE 0 END) AS p_count,
              COUNT(*) AS total_count
       FROM attendance a
       INNER JOIN students s ON s.id = a.student_id
       WHERE s.status = 'ACTIVE'
       GROUP BY a.class_id`
    )
    .all() as Array<{ class_id: string; p_count: number; total_count: number }>;
  const classAttPerfMap = new Map(classAllAttRows.map((r) => [r.class_id, r]));

  const classMonthCollectedRows = db
    .prepare(
      `SELECT s.class_id, COALESCE(SUM(p.amount), 0) AS total_collected
       FROM payments p
       INNER JOIN students s ON s.id = p.student_id
       WHERE substr(p.payment_date, 1, 7) = ? AND s.status = 'ACTIVE'
       GROUP BY s.class_id`
    )
    .all(currentMonth) as Array<{ class_id: string; total_collected: number }>;
  const classMonthColMap = new Map(
    classMonthCollectedRows.map((r) => [r.class_id, Number(r.total_collected || 0)])
  );

  const overdueByClass = new Map<string, Set<number>>();
  for (const item of pendingSummary.items) {
    const set = overdueByClass.get(item.classId) || new Set<number>();
    set.add(item.studentId);
    overdueByClass.set(item.classId, set);
  }

  let totalAllAttPresent = 0;
  let totalAllAttMarked = 0;
  for (const r of classAllAttRows) {
    totalAllAttPresent += Number(r.p_count || 0);
    totalAllAttMarked += Number(r.total_count || 0);
  }

  const classPerformance = classes
    .map((cls) => {
      const stuCount = studentMap.get(cls.id) ?? 0;
      const attStats = classAttPerfMap.get(cls.id);
      const attTotal = Number(attStats?.total_count || 0);
      const attPresent = Number(attStats?.p_count || 0);
      const attRate = attTotal > 0 ? Math.round((attPresent / attTotal) * 100) : 0;
      const overdueCount = overdueByClass.get(cls.id)?.size ?? 0;
      const feeComplianceRate =
        stuCount > 0 ? Math.round(((stuCount - overdueCount) / stuCount) * 100) : 100;
      return {
        classId: cls.id,
        className: cls.name,
        studentCount: stuCount,
        attendanceRate: attRate,
        feeComplianceRate,
        collectedCurrentMonth: classMonthColMap.get(cls.id) ?? 0,
        hasAttendanceRecords: attTotal > 0,
      };
    })
    .filter((c) => c.studentCount > 0 || c.hasAttendanceRecords || c.collectedCurrentMonth > 0);

  const overallAttendanceRate =
    totalAllAttMarked > 0 ? Math.round((totalAllAttPresent / totalAllAttMarked) * 100) : 0;
  const overallFeeComplianceRate =
    totalStudents > 0
      ? Math.round(((totalStudents - overdueStudentsSet.size) / totalStudents) * 100)
      : 100;

  return {
    todayDate: today,
    currentMonth,
    totalClasses: classes.length,
    totalStudents,
    totalStaff,
    todayPresent,
    todayAbsent,
    todayNotMarked,
    attendanceRatePercent,
    monthlyFeeCollected,
    totalPendingFees,
    pendingStudentsCount: pendingSummary.totalPendingStudents,
    monthlyStats,
    performanceAnalytics: {
      overallAttendanceRate,
      overallFeeComplianceRate,
      classPerformance,
    },
    classSummary,
  };
}

export function computePendingFees(filters?: {
  classId?: string;
  feeMonth?: string;
  search?: string;
}): {
  todayDate: string;
  defaultDueDay: number;
  totalPendingStudents: number;
  totalOutstandingAmount: number;
  availableMonths: string[];
  items: PendingFeeItem[];
} {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();
  const defaultDueDay = getDefaultDueDay();

  const students = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.status = 'ACTIVE'
       ORDER BY c.sort_order ASC, s.full_name ASC`
    )
    .all() as unknown as StudentRow[];

  const paymentSums = db
    .prepare(
      `SELECT student_id, fee_month, SUM(amount) AS total_paid
       FROM payments
       WHERE payment_type = 'MONTHLY_FEE' AND fee_month IS NOT NULL
       GROUP BY student_id, fee_month`
    )
    .all() as Array<{ student_id: number; fee_month: string; total_paid: number }>;

  const paidMap = new Map<string, number>();
  for (const row of paymentSums) {
    paidMap.set(`${row.student_id}:${row.fee_month}`, Number(row.total_paid || 0));
  }

  const allItems: PendingFeeItem[] = [];
  const monthSet = new Set<string>();

  for (const st of students) {
    if (st.monthly_fee <= 0) continue;
    const startMonth = st.admission_date.slice(0, 7);
    const months = enumerateMonths(startMonth, currentMonth);
    const effectiveDueDay = st.fee_due_day || defaultDueDay;

    for (const month of months) {
      const dueDate = getMonthDueDate(month, effectiveDueDay);
      // Skip month if student was admitted after that month's due date
      if (st.admission_date > dueDate) continue;
      // Only mark overdue if today is strictly past the due date (in Asia/Karachi)
      if (todayStr <= dueDate) continue;

      const amountPaid = paidMap.get(`${st.id}:${month}`) ?? 0;
      const remainingAmount = Math.max(0, Number((st.monthly_fee - amountPaid).toFixed(2)));
      if (remainingAmount <= 0) continue;

      monthSet.add(month);
      allItems.push({
        studentId: st.id,
        studentCode: st.student_code,
        studentName: st.full_name,
        fatherName: st.father_name,
        parentPhone: st.parent_phone,
        classId: st.class_id,
        className: st.class_name || st.class_id,
        feeMonth: month,
        dueDate,
        monthlyFeeAmount: st.monthly_fee,
        amountPaid,
        remainingAmount,
        paymentStatus: 'PENDING',
      });
    }
  }

  const searchLower = filters?.search?.trim().toLowerCase() || '';
  const filtered = allItems.filter((item) => {
    if (filters?.classId && filters.classId !== 'ALL' && item.classId !== filters.classId) {
      return false;
    }
    if (filters?.feeMonth && filters.feeMonth !== 'ALL' && item.feeMonth !== filters.feeMonth) {
      return false;
    }
    if (searchLower) {
      const match =
        item.studentName.toLowerCase().includes(searchLower) ||
        item.studentCode.toLowerCase().includes(searchLower) ||
        item.fatherName.toLowerCase().includes(searchLower);
      if (!match) return false;
    }
    return true;
  });

  const uniquePendingStudents = new Set(filtered.map((i) => i.studentId)).size;
  const totalOutstandingAmount = filtered.reduce((acc, i) => acc + i.remainingAmount, 0);

  return {
    todayDate: todayStr,
    defaultDueDay,
    totalPendingStudents: uniquePendingStudents,
    totalOutstandingAmount: Number(totalOutstandingAmount.toFixed(2)),
    availableMonths: Array.from(monthSet).sort().reverse(),
    items: filtered,
  };
}

export function getStudentFeeDetails(studentId: number) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();
  const defaultDueDay = getDefaultDueDay();

  const student = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(studentId) as StudentRow | undefined;

  if (!student) return null;

  const payments = db
    .prepare(
      `SELECT id, receipt_no, student_id, payment_type, fee_month, amount, payment_date, payment_method, notes, recorded_by, created_at
       FROM payments
       WHERE student_id = ?
       ORDER BY payment_date DESC, id DESC`
    )
    .all(studentId) as Array<{
    id: number;
    receipt_no: string;
    student_id: number;
    payment_type: 'ADMISSION' | 'MONTHLY_FEE';
    fee_month: string | null;
    amount: number;
    payment_date: string;
    payment_method: string;
    notes: string;
    recorded_by: string;
    created_at: string;
  }>;

  const paidByMonth = new Map<string, number>();
  let totalAdmissionPaid = 0;
  let totalMonthlyPaid = 0;

  for (const p of payments) {
    if (p.payment_type === 'ADMISSION') {
      totalAdmissionPaid += p.amount;
    } else if (p.payment_type === 'MONTHLY_FEE' && p.fee_month) {
      totalMonthlyPaid += p.amount;
      paidByMonth.set(p.fee_month, (paidByMonth.get(p.fee_month) || 0) + p.amount);
    }
  }

  const startMonth = student.admission_date.slice(0, 7);
  const months = enumerateMonths(startMonth, currentMonth);
  const effectiveDueDay = student.fee_due_day || defaultDueDay;

  const monthlyLedger = months
    .map((month) => {
      const dueDate = getMonthDueDate(month, effectiveDueDay);
      if (student.admission_date > dueDate) return null;
      const paid = paidByMonth.get(month) ?? 0;
      const remaining = Math.max(0, Number((student.monthly_fee - paid).toFixed(2)));
      let status: 'PAID' | 'PENDING' | 'UPCOMING' = 'UPCOMING';
      if (remaining <= 0) {
        status = 'PAID';
      } else if (todayStr > dueDate) {
        status = 'PENDING';
      }
      return {
        feeMonth: month,
        dueDate,
        monthlyFeeAmount: student.monthly_fee,
        amountPaid: paid,
        remainingAmount: remaining,
        status,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .reverse();

  return {
    student,
    todayDate: todayStr,
    totalAdmissionPaid: Number(totalAdmissionPaid.toFixed(2)),
    totalMonthlyPaid: Number(totalMonthlyPaid.toFixed(2)),
    totalPaid: Number((totalAdmissionPaid + totalMonthlyPaid).toFixed(2)),
    monthlyLedger,
    payments,
  };
}

export function getDailySummaryData(dateStr: string) {
  const db = getDb();

  const classes = db
    .prepare('SELECT id, name, sort_order FROM classes ORDER BY sort_order ASC')
    .all() as Array<{ id: string; name: string; sort_order: number }>;

  // Students who existed on or before dateStr
  const studentsOnDate = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.status = 'ACTIVE' AND s.admission_date <= ?
       ORDER BY c.sort_order ASC, s.full_name ASC`
    )
    .all(dateStr) as unknown as StudentRow[];

  const attendanceRows = db
    .prepare(
      `SELECT a.student_id, a.class_id, a.status, a.marked_at
       FROM attendance a
       WHERE a.attendance_date = ?`
    )
    .all(dateStr) as Array<{
    student_id: number;
    class_id: string;
    status: 'P' | 'A';
    marked_at: string;
  }>;

  const attendanceMap = new Map(attendanceRows.map((r) => [r.student_id, r]));

  const admissionsOnDateRows = db
    .prepare(
      `SELECT s.id, s.student_code, s.full_name, s.father_name, s.class_id, c.name AS class_name,
              s.admission_date, s.admission_fee_total,
              COALESCE((
                SELECT SUM(p.amount)
                FROM payments p
                WHERE p.student_id = s.id AND p.payment_type = 'ADMISSION' AND p.payment_date = ?
              ), 0) AS amount_received_on_date
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.admission_date = ?
       ORDER BY s.id DESC`
    )
    .all(dateStr, dateStr) as Array<{
    id: number;
    student_code: string;
    full_name: string;
    father_name: string;
    class_id: string;
    class_name: string;
    admission_date: string;
    admission_fee_total: number;
    amount_received_on_date: number;
  }>;

  const paymentsOnDate = db
    .prepare(
      `SELECT p.id, p.receipt_no, p.student_id, s.student_code, s.full_name AS student_name,
              c.name AS class_name, p.payment_type, p.fee_month, p.amount, p.payment_date, p.payment_method, p.notes, p.created_at
       FROM payments p
       INNER JOIN students s ON s.id = p.student_id
       INNER JOIN classes c ON c.id = s.class_id
       WHERE p.payment_date = ?
       ORDER BY p.id DESC`
    )
    .all(dateStr) as Array<{
    id: number;
    receipt_no: string;
    student_id: number;
    student_code: string;
    student_name: string;
    class_name: string;
    payment_type: 'ADMISSION' | 'MONTHLY_FEE';
    fee_month: string | null;
    amount: number;
    payment_date: string;
    payment_method: string;
    notes: string;
    created_at: string;
  }>;

  let admissionAmountCollected = 0;
  let feesCollected = 0;
  for (const p of paymentsOnDate) {
    if (p.payment_type === 'ADMISSION') admissionAmountCollected += p.amount;
    else feesCollected += p.amount;
  }

  let totalPresent = 0;
  let totalAbsent = 0;
  let totalNotMarked = 0;

  const presentStudents: Array<{ id: number; studentCode: string; fullName: string; fatherName: string; className: string }> = [];
  const absentStudents: Array<{ id: number; studentCode: string; fullName: string; fatherName: string; className: string }> = [];
  const notMarkedStudents: Array<{ id: number; studentCode: string; fullName: string; fatherName: string; className: string }> = [];

  const classMap = new Map<
    string,
    {
      classId: string;
      className: string;
      totalStudents: number;
      present: number;
      absent: number;
      notMarked: number;
      admissionsOnDate: number;
    }
  >();

  for (const cls of classes) {
    classMap.set(cls.id, {
      classId: cls.id,
      className: cls.name,
      totalStudents: 0,
      present: 0,
      absent: 0,
      notMarked: 0,
      admissionsOnDate: 0,
    });
  }

  for (const adm of admissionsOnDateRows) {
    const bucket = classMap.get(adm.class_id);
    if (bucket) bucket.admissionsOnDate += 1;
  }

  for (const st of studentsOnDate) {
    const bucket = classMap.get(st.class_id);
    if (bucket) bucket.totalStudents += 1;

    const att = attendanceMap.get(st.id);
    const summaryEntry = {
      id: st.id,
      studentCode: st.student_code,
      fullName: st.full_name,
      fatherName: st.father_name,
      className: st.class_name || st.class_id,
    };

    if (att?.status === 'P') {
      totalPresent += 1;
      if (bucket) bucket.present += 1;
      presentStudents.push(summaryEntry);
    } else if (att?.status === 'A') {
      totalAbsent += 1;
      if (bucket) bucket.absent += 1;
      absentStudents.push(summaryEntry);
    } else {
      totalNotMarked += 1;
      if (bucket) bucket.notMarked += 1;
      notMarkedStudents.push(summaryEntry);
    }
  }

  const admissionsList = admissionsOnDateRows.map((a) => ({
    studentId: a.id,
    studentCode: a.student_code,
    studentName: a.full_name,
    fatherName: a.father_name,
    classId: a.class_id,
    className: a.class_name,
    admissionDate: a.admission_date,
    admissionAmountReceived: Number(a.amount_received_on_date || 0),
    paymentStatus:
      Number(a.amount_received_on_date || 0) > 0
        ? a.admission_fee_total > a.amount_received_on_date
          ? 'PARTIAL'
          : 'PAID'
        : 'UNPAID',
  }));

  return {
    selectedDate: dateStr,
    summaryBoxes: {
      admissionsOnSelectedDate: admissionsList.length,
      totalPresent,
      totalAbsent,
      notMarkedYet: totalNotMarked,
      totalAdmissionAmountCollected: Number(admissionAmountCollected.toFixed(2)),
      totalFeesCollected: Number(feesCollected.toFixed(2)),
      totalAmountReceived: Number((admissionAmountCollected + feesCollected).toFixed(2)),
    },
    classBreakdown: Array.from(classMap.values()),
    admissionsOnSelectedDate: admissionsList,
    paymentsOnSelectedDate: paymentsOnDate,
    presentStudents,
    absentStudents,
    notMarkedStudents,
  };
}

export function getClassHistoryDetails(classId: string, dateStr: string, monthStr: string) {
  const db = getDb();
  const classRow = db
    .prepare('SELECT id, name FROM classes WHERE id = ?')
    .get(classId) as { id: string; name: string } | undefined;

  if (!classRow) return null;

  const students = db
    .prepare(
      `SELECT *
       FROM students
       WHERE status = 'ACTIVE' AND class_id = ?
       ORDER BY full_name ASC`
    )
    .all(classId) as unknown as StudentRow[];

  const selectedDateAttendance = db
    .prepare(
      `SELECT student_id, status, marked_at
       FROM attendance
       WHERE class_id = ? AND attendance_date = ?`
    )
    .all(classId, dateStr) as Array<{ student_id: number; status: 'P' | 'A'; marked_at: string }>;

  const dateMap = new Map(selectedDateAttendance.map((r) => [r.student_id, r.status]));

  const monthPrefix = `${monthStr}-%`;
  const monthAttendance = db
    .prepare(
      `SELECT student_id, attendance_date, status
       FROM attendance
       WHERE class_id = ? AND attendance_date LIKE ?
       ORDER BY attendance_date DESC`
    )
    .all(classId, monthPrefix) as Array<{
    student_id: number;
    attendance_date: string;
    status: 'P' | 'A';
  }>;

  const monthHistoryByStudent = new Map<
    number,
    Array<{ date: string; status: 'P' | 'A' }>
  >();
  for (const row of monthAttendance) {
    const arr = monthHistoryByStudent.get(row.student_id) || [];
    arr.push({ date: row.attendance_date, status: row.status });
    monthHistoryByStudent.set(row.student_id, arr);
  }

  const feeSums = db
    .prepare(
      `SELECT student_id,
              SUM(CASE WHEN payment_type = 'ADMISSION' THEN amount ELSE 0 END) AS admission_paid,
              SUM(CASE WHEN payment_type = 'MONTHLY_FEE' THEN amount ELSE 0 END) AS monthly_paid
       FROM payments
       GROUP BY student_id`
    )
    .all() as Array<{ student_id: number; admission_paid: number; monthly_paid: number }>;
  const feeMap = new Map(feeSums.map((r) => [r.student_id, r]));

  return {
    classId: classRow.id,
    className: classRow.name,
    selectedDate: dateStr,
    selectedMonth: monthStr,
    students: students.map((s) => {
      const existedOnDate = s.admission_date <= dateStr;
      const statusOnSelectedDate = !existedOnDate
        ? 'NOT_ADMITTED_YET'
        : dateMap.get(s.id) || 'NOT_MARKED';
      const fees = feeMap.get(s.id);
      return {
        id: s.id,
        studentCode: s.student_code,
        fullName: s.full_name,
        fatherName: s.father_name,
        admissionDate: s.admission_date,
        statusOnSelectedDate,
        monthAttendance: monthHistoryByStudent.get(s.id) || [],
        totalAdmissionPaid: Number(fees?.admission_paid || 0),
        totalMonthlyPaid: Number(fees?.monthly_paid || 0),
      };
    }),
  };
}

export function getFinancialSummaryData() {
  const db = getDb();
  const todayStr = getKarachiDateString();

  const lifetime = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_type = 'MONTHLY_FEE' THEN amount ELSE 0 END), 0) AS total_fees,
         COALESCE(SUM(CASE WHEN payment_type = 'ADMISSION' THEN amount ELSE 0 END), 0) AS total_admissions,
         COALESCE(SUM(amount), 0) AS total_all
       FROM payments`
    )
    .get() as { total_fees: number; total_admissions: number; total_all: number };

  const today = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_type = 'MONTHLY_FEE' THEN amount ELSE 0 END), 0) AS today_fees,
         COALESCE(SUM(CASE WHEN payment_type = 'ADMISSION' THEN amount ELSE 0 END), 0) AS today_admissions,
         COALESCE(SUM(amount), 0) AS today_all
       FROM payments
       WHERE payment_date = ?`
    )
    .get(todayStr) as { today_fees: number; today_admissions: number; today_all: number };

  const dailySalesHistory = db
    .prepare(
      `SELECT payment_date AS date,
              COALESCE(SUM(CASE WHEN payment_type = 'ADMISSION' THEN amount ELSE 0 END), 0) AS admissions_collected,
              COALESCE(SUM(CASE WHEN payment_type = 'MONTHLY_FEE' THEN amount ELSE 0 END), 0) AS fees_collected,
              COALESCE(SUM(amount), 0) AS total_collected,
              COUNT(*) AS payment_count
       FROM payments
       GROUP BY payment_date
       ORDER BY payment_date DESC
       LIMIT 90`
    )
    .all() as Array<{
    date: string;
    admissions_collected: number;
    fees_collected: number;
    total_collected: number;
    payment_count: number;
  }>;

  const monthlyReports = db
    .prepare(
      `SELECT substr(payment_date, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN payment_type = 'ADMISSION' THEN amount ELSE 0 END), 0) AS admissions_collected,
              COALESCE(SUM(CASE WHEN payment_type = 'MONTHLY_FEE' THEN amount ELSE 0 END), 0) AS fees_collected,
              COALESCE(SUM(amount), 0) AS total_collected,
              COUNT(*) AS payment_count
       FROM payments
       GROUP BY substr(payment_date, 1, 7)
       ORDER BY month DESC`
    )
    .all() as Array<{
    month: string;
    admissions_collected: number;
    fees_collected: number;
    total_collected: number;
    payment_count: number;
  }>;

  const pending = computePendingFees();
  const pendingByStudent = new Map<number, number>();
  for (const item of pending.items) {
    pendingByStudent.set(
      item.studentId,
      (pendingByStudent.get(item.studentId) || 0) + item.remainingAmount
    );
  }

  const studentFeeRows = db
    .prepare(
      `SELECT s.id, s.student_code, s.full_name, s.father_name, c.name AS class_name,
              s.monthly_fee,
              COALESCE(SUM(CASE WHEN p.payment_type = 'ADMISSION' THEN p.amount ELSE 0 END), 0) AS admission_paid,
              COALESCE(SUM(CASE WHEN p.payment_type = 'MONTHLY_FEE' THEN p.amount ELSE 0 END), 0) AS monthly_paid,
              COALESCE(SUM(p.amount), 0) AS total_paid,
              MAX(p.payment_date) AS last_payment_date
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       LEFT JOIN payments p ON p.student_id = s.id
       WHERE s.status = 'ACTIVE'
       GROUP BY s.id
       ORDER BY c.sort_order ASC, s.full_name ASC`
    )
    .all() as Array<{
    id: number;
    student_code: string;
    full_name: string;
    father_name: string;
    class_name: string;
    monthly_fee: number;
    admission_paid: number;
    monthly_paid: number;
    total_paid: number;
    last_payment_date: string | null;
  }>;

  return {
    todayDate: todayStr,
    lifetimeTotalSales: Number(lifetime.total_all || 0),
    totalFeesCollected: Number(lifetime.total_fees || 0),
    totalAdmissionCollected: Number(lifetime.total_admissions || 0),
    todaySales: {
      total: Number(today.today_all || 0),
      fees: Number(today.today_fees || 0),
      admissions: Number(today.today_admissions || 0),
    },
    pendingFeesTotal: pending.totalOutstandingAmount,
    pendingStudentsCount: pending.totalPendingStudents,
    dailySalesHistory,
    monthlyReports,
    studentFeeHistory: studentFeeRows.map((r) => ({
      ...r,
      outstandingAmount: Number((pendingByStudent.get(r.id) || 0).toFixed(2)),
    })),
  };
}

function buildVerifiedAskAiStudentPayload(studentId: number, todayStr: string) {
  const db = getDb();
  const student = db
    .prepare(
      `SELECT s.id, s.student_code,
              COALESCE(NULLIF(s.roll_number, ''), s.student_code) AS roll_number,
              s.full_name, s.father_name, s.class_id, c.name AS class_name,
              s.monthly_fee, s.admission_date
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.id = ? AND s.status = 'ACTIVE'`
    )
    .get(studentId) as
    | {
        id: number;
        student_code: string;
        roll_number: string;
        full_name: string;
        father_name: string;
        class_id: string;
        class_name: string;
        monthly_fee: number;
        admission_date: string;
      }
    | undefined;

  if (!student) {
    return null;
  }

  const att = db
    .prepare(
      `SELECT status, marked_at
       FROM attendance
       WHERE student_id = ? AND attendance_date = ?`
    )
    .get(student.id, todayStr) as { status: 'P' | 'A'; marked_at: string } | undefined;

  const code: 'P' | 'A' | 'NOT MARKED' = att ? att.status : 'NOT MARKED';
  const message =
    code === 'P'
      ? `${student.full_name} is PRESENT today.`
      : code === 'A'
      ? `${student.full_name} is ABSENT today.`
      : `Today’s attendance for ${student.full_name} is NOT MARKED.`;

  const historyAgg = db
    .prepare(
      `SELECT COUNT(*) AS total_days,
              SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) AS present_days,
              SUM(CASE WHEN status = 'A' THEN 1 ELSE 0 END) AS absent_days
       FROM attendance
       WHERE student_id = ?`
    )
    .get(student.id) as
    | { total_days: number; present_days: number | null; absent_days: number | null }
    | undefined;

  const totalRecordedDays = Number(historyAgg?.total_days || 0);
  const presentDays = Number(historyAgg?.present_days || 0);
  const absentDays = Number(historyAgg?.absent_days || 0);
  const attendanceRatePercent =
    totalRecordedDays > 0 ? Math.round((presentDays / totalRecordedDays) * 100) : 0;

  const recentRecords = db
    .prepare(
      `SELECT attendance_date AS date, status
       FROM attendance
       WHERE student_id = ?
       ORDER BY attendance_date DESC
       LIMIT 5`
    )
    .all(student.id) as Array<{ date: string; status: 'P' | 'A' }>;

  const pendingMonthly = computePendingFees();
  const studentPendingItems = pendingMonthly.items.filter((item) => item.studentId === student.id);
  const totalPendingMonthlyAmount = Number(
    studentPendingItems.reduce((sum, item) => sum + item.remainingAmount, 0).toFixed(2)
  );

  let testDuesInfo = {
    hasConfig: false,
    feeAmount: 0,
    duesFrequency: null as 'MONTHLY' | 'YEARLY' | 'CUSTOM' | null,
    customIntervalDays: null as number | null,
    totalPendingAmount: 0,
    overdueCount: 0,
    nextDueDate: null as string | null,
    overdueItems: [] as Array<{
      periodKey: string;
      dueDate: string;
      remainingAmount: number;
    }>,
  };

  try {
    const td = getTestUserDetail('STUDENT', student.id);
    const hasConfig = td.testUser.feeAmount > 0;
    const overdueCycles = td.cycles.filter((c) => c.status !== 'PAID' && c.dueDate < todayStr);
    testDuesInfo = {
      hasConfig,
      feeAmount: td.testUser.feeAmount,
      duesFrequency: hasConfig ? td.testUser.duesFrequency : null,
      customIntervalDays: td.testUser.customIntervalDays ?? null,
      totalPendingAmount: Number(td.summary.pendingAmount || 0),
      overdueCount: td.summary.overdueCount,
      nextDueDate: hasConfig ? td.summary.nextDueDate : null,
      overdueItems: overdueCycles.map((c) => ({
        periodKey: c.periodKey,
        dueDate: c.dueDate,
        remainingAmount: c.remainingAmount,
      })),
    };
  } catch {
    // Student may not have test dues configured; keep zeroed defaults
  }

  return {
    status: 'FOUND_SINGLE' as const,
    todayDate: todayStr,
    student: {
      id: student.id,
      student_code: student.student_code,
      roll_number: student.roll_number,
      full_name: student.full_name,
      father_name: student.father_name,
      class_id: student.class_id,
      class_name: student.class_name,
    },
    attendanceCode: code,
    markedAt: att?.marked_at || null,
    attendanceHistory: {
      totalRecordedDays,
      presentDays,
      absentDays,
      attendanceRatePercent,
      recentRecords,
    },
    monthlyFees: {
      monthlyFee: Number(student.monthly_fee || 0),
      totalPendingAmount: totalPendingMonthlyAmount,
      overdueCount: studentPendingItems.length,
      overdueMonths: studentPendingItems.map((i) => ({
        feeMonth: i.feeMonth,
        dueDate: i.dueDate,
        remainingAmount: i.remainingAmount,
      })),
    },
    testDues: testDuesInfo,
    message,
  };
}

export function askAiFindStudentAndTodayAttendance(params: {
  studentName?: string;
  fatherName?: string;
  studentId?: number;
}) {
  const db = getDb();
  const todayStr = getKarachiDateString();

  if (params.studentId) {
    const found = buildVerifiedAskAiStudentPayload(params.studentId, todayStr);
    if (!found) {
      return {
        status: 'NOT_FOUND' as const,
        todayDate: todayStr,
        message: 'STUDENT NOT FOUND',
      };
    }
    return found;
  }

  const nameQuery = (params.studentName || '').trim();
  const fatherQuery = (params.fatherName || '').trim();
  if (!nameQuery) {
    return {
      status: 'INVALID_QUERY' as const,
      todayDate: todayStr,
      message: 'Please enter Student Full Name (and optional Father Name) to search.',
    };
  }

  const matches = fatherQuery
    ? (db
        .prepare(
          `SELECT s.id, s.student_code,
                  COALESCE(NULLIF(s.roll_number, ''), s.student_code) AS roll_number,
                  s.full_name, s.father_name, s.class_id, c.name AS class_name
           FROM students s
           INNER JOIN classes c ON c.id = s.class_id
           WHERE s.status = 'ACTIVE'
             AND lower(s.full_name) LIKE ?
             AND lower(s.father_name) LIKE ?
           ORDER BY c.sort_order ASC, s.full_name ASC`
        )
        .all(`%${nameQuery.toLowerCase()}%`, `%${fatherQuery.toLowerCase()}%`) as Array<{
        id: number;
        student_code: string;
        roll_number: string;
        full_name: string;
        father_name: string;
        class_id: string;
        class_name: string;
      }>)
    : (db
        .prepare(
          `SELECT s.id, s.student_code,
                  COALESCE(NULLIF(s.roll_number, ''), s.student_code) AS roll_number,
                  s.full_name, s.father_name, s.class_id, c.name AS class_name
           FROM students s
           INNER JOIN classes c ON c.id = s.class_id
           WHERE s.status = 'ACTIVE'
             AND (lower(s.full_name) LIKE ? OR lower(s.student_code) LIKE ?)
           ORDER BY c.sort_order ASC, s.full_name ASC`
        )
        .all(`%${nameQuery.toLowerCase()}%`, `%${nameQuery.toLowerCase()}%`) as Array<{
        id: number;
        student_code: string;
        roll_number: string;
        full_name: string;
        father_name: string;
        class_id: string;
        class_name: string;
      }>);

  if (matches.length === 0) {
    return {
      status: 'NOT_FOUND' as const,
      todayDate: todayStr,
      message: 'STUDENT NOT FOUND',
      detail: fatherQuery
        ? `No active student matching "${nameQuery}" (Father: "${fatherQuery}") exists in the database.`
        : `No active student matching "${nameQuery}" exists in the database.`,
    };
  }

  if (matches.length > 1) {
    return {
      status: 'MULTIPLE_MATCHES' as const,
      todayDate: todayStr,
      candidates: matches,
      message: `Found ${matches.length} matching students. Please select the correct student:`,
    };
  }

  return buildVerifiedAskAiStudentPayload(matches[0].id, todayStr) || {
    status: 'NOT_FOUND' as const,
    todayDate: todayStr,
    message: 'STUDENT NOT FOUND',
  };
}

export type MonthlyFeeStatus = 'PAID' | 'PARTIALLY PAID' | 'PENDING' | 'UNPAID';

function buildStudentMonthFeeMetrics(
  st: StudentRow,
  monthStr: string,
  todayStr: string,
  defaultDueDay: number,
  paidByStudentMonth: Map<string, number>,
  previouslyPaidByStudent: Map<number, number>
) {
  const effectiveDueDay = st.fee_due_day || defaultDueDay;
  const dueDate = getMonthDueDate(monthStr, effectiveDueDay);
  const monthlyFee = Number(st.monthly_fee || 0);
  const currentMonthPaidAmount = Number((paidByStudentMonth.get(`${st.id}:${monthStr}`) ?? 0).toFixed(2));
  const previouslyPaidAmount = Number((previouslyPaidByStudent.get(st.id) ?? 0).toFixed(2));
  const remainingPendingFee = Math.max(0, Number((monthlyFee - currentMonthPaidAmount).toFixed(2)));

  // Prior unpaid balance across months strictly earlier than monthStr
  let priorUnpaidAmount = 0;
  const admMonth = st.admission_date.slice(0, 7);
  if (admMonth < monthStr && monthlyFee > 0) {
    const prevEndMonth = shiftMonthString(monthStr, -1);
    const priorMonths = enumerateMonths(admMonth, prevEndMonth);
    for (const m of priorMonths) {
      const mDue = getMonthDueDate(m, effectiveDueDay);
      if (st.admission_date > mDue) continue;
      const mPaid = paidByStudentMonth.get(`${st.id}:${m}`) ?? 0;
      const mRem = Math.max(0, monthlyFee - mPaid);
      priorUnpaidAmount += mRem;
    }
  }
  const totalOutstandingFee = Number((remainingPendingFee + priorUnpaidAmount).toFixed(2));

  let paymentStatus: MonthlyFeeStatus = 'UNPAID';
  if (monthlyFee <= 0 || remainingPendingFee <= 0) {
    paymentStatus = 'PAID';
  } else if (currentMonthPaidAmount > 0 && remainingPendingFee > 0) {
    paymentStatus = 'PARTIALLY PAID';
  } else if (todayStr > dueDate) {
    paymentStatus = 'PENDING';
  } else {
    paymentStatus = 'UNPAID';
  }

  return {
    studentId: st.id,
    studentCode: st.student_code,
    fullName: st.full_name,
    fatherName: st.father_name,
    parentPhone: st.parent_phone,
    classId: st.class_id,
    className: st.class_name || st.class_id,
    admissionDate: st.admission_date,
    selectedMonth: monthStr,
    dueDate,
    monthlyFee,
    previouslyPaidAmount,
    currentMonthPaidAmount,
    remainingPendingFee,
    totalOutstandingFee,
    paymentStatus,
  };
}

export function getMonthlyFeeOverview(
  monthStr: string,
  filters?: { classId?: string; search?: string }
) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const defaultDueDay = getDefaultDueDay();

  const classes = db
    .prepare('SELECT id, name, sort_order, default_monthly_fee FROM classes ORDER BY sort_order ASC')
    .all() as Array<{ id: string; name: string; sort_order: number; default_monthly_fee: number }>;

  // Students active and admitted on or before the end of selected month
  const students = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.status = 'ACTIVE' AND substr(s.admission_date, 1, 7) <= ?
       ORDER BY c.sort_order ASC, s.full_name ASC`
    )
    .all(monthStr) as unknown as StudentRow[];

  const paymentSums = db
    .prepare(
      `SELECT student_id, fee_month, SUM(amount) AS total_paid
       FROM payments
       WHERE payment_type = 'MONTHLY_FEE' AND fee_month IS NOT NULL AND fee_month <= ?
       GROUP BY student_id, fee_month`
    )
    .all(monthStr) as Array<{ student_id: number; fee_month: string; total_paid: number }>;

  const paidByStudentMonth = new Map<string, number>();
  const previouslyPaidByStudent = new Map<number, number>();
  for (const row of paymentSums) {
    const val = Number(row.total_paid || 0);
    paidByStudentMonth.set(`${row.student_id}:${row.fee_month}`, val);
    if (row.fee_month < monthStr) {
      previouslyPaidByStudent.set(
        row.student_id,
        (previouslyPaidByStudent.get(row.student_id) || 0) + val
      );
    }
  }

  const allStudentRows = students.map((st) =>
    buildStudentMonthFeeMetrics(
      st,
      monthStr,
      todayStr,
      defaultDueDay,
      paidByStudentMonth,
      previouslyPaidByStudent
    )
  );

  // Aggregate Top 5 Summary Metrics strictly for monthStr
  let totalFeeCollected = 0;
  let totalPendingFees = 0;
  let totalExpectedFees = 0;
  let paidStudentsCount = 0;
  let pendingStudentsCount = 0;

  const classBucketMap = new Map<
    string,
    {
      classId: string;
      className: string;
      sortOrder: number;
      defaultMonthlyFee: number;
      totalStudents: number;
      paidCount: number;
      partialCount: number;
      pendingCount: number;
      unpaidCount: number;
      collectedAmount: number;
      pendingAmount: number;
      expectedAmount: number;
    }
  >();

  for (const cls of classes) {
    classBucketMap.set(cls.id, {
      classId: cls.id,
      className: cls.name,
      sortOrder: cls.sort_order,
      defaultMonthlyFee: cls.default_monthly_fee,
      totalStudents: 0,
      paidCount: 0,
      partialCount: 0,
      pendingCount: 0,
      unpaidCount: 0,
      collectedAmount: 0,
      pendingAmount: 0,
      expectedAmount: 0,
    });
  }

  for (const item of allStudentRows) {
    totalFeeCollected += item.currentMonthPaidAmount;
    totalPendingFees += item.remainingPendingFee;
    totalExpectedFees += item.monthlyFee;
    if (item.paymentStatus === 'PAID') {
      paidStudentsCount += 1;
    } else {
      pendingStudentsCount += 1;
    }

    const bucket = classBucketMap.get(item.classId);
    if (bucket) {
      bucket.totalStudents += 1;
      bucket.collectedAmount = Number((bucket.collectedAmount + item.currentMonthPaidAmount).toFixed(2));
      bucket.pendingAmount = Number((bucket.pendingAmount + item.remainingPendingFee).toFixed(2));
      bucket.expectedAmount = Number((bucket.expectedAmount + item.monthlyFee).toFixed(2));
      if (item.paymentStatus === 'PAID') bucket.paidCount += 1;
      else if (item.paymentStatus === 'PARTIALLY PAID') bucket.partialCount += 1;
      else if (item.paymentStatus === 'PENDING') bucket.pendingCount += 1;
      else bucket.unpaidCount += 1;
    }
  }

  const searchLower = filters?.search?.trim().toLowerCase() || '';
  const classFilter = filters?.classId?.trim() || 'ALL';

  const filteredStudents = allStudentRows.filter((item) => {
    if (classFilter && classFilter !== 'ALL' && item.classId !== classFilter) {
      return false;
    }
    if (searchLower) {
      const hit =
        item.fullName.toLowerCase().includes(searchLower) ||
        item.studentCode.toLowerCase().includes(searchLower) ||
        item.fatherName.toLowerCase().includes(searchLower);
      if (!hit) return false;
    }
    return true;
  });

  // Month-scoped transactions (plus class filter if set)
  let txSql = `
    SELECT p.id, p.receipt_no, p.student_id, s.student_code, s.full_name AS student_name,
           s.father_name, s.class_id, c.name AS class_name, p.payment_type, p.fee_month,
           p.amount, p.payment_date, p.payment_method, p.notes, p.recorded_by, p.created_at
    FROM payments p
    INNER JOIN students s ON s.id = p.student_id
    INNER JOIN classes c ON c.id = s.class_id
    WHERE (p.fee_month = ? OR (p.fee_month IS NULL AND substr(p.payment_date, 1, 7) = ?))
  `;
  const txParams: string[] = [monthStr, monthStr];
  if (classFilter && classFilter !== 'ALL') {
    txSql += ' AND s.class_id = ?';
    txParams.push(classFilter);
  }
  txSql += ' ORDER BY p.payment_date DESC, p.id DESC LIMIT 100';
  const recentTransactions = db.prepare(txSql).all(...txParams);

  return {
    selectedMonth: monthStr,
    todayDate: todayStr,
    defaultDueDay,
    summary: {
      totalFeeCollected: Number(totalFeeCollected.toFixed(2)),
      totalPendingFees: Number(totalPendingFees.toFixed(2)),
      totalExpectedFees: Number(totalExpectedFees.toFixed(2)),
      paidStudentsCount,
      pendingStudentsCount,
      totalStudentsInMonth: allStudentRows.length,
    },
    classes: Array.from(classBucketMap.values()),
    students: filteredStudents,
    recentTransactions,
  };
}

export function getStudentMonthlyFeeDetail(studentId: number, monthStr: string) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const defaultDueDay = getDefaultDueDay();

  const student = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(studentId) as StudentRow | undefined;

  if (!student) return null;

  const paymentSums = db
    .prepare(
      `SELECT student_id, fee_month, SUM(amount) AS total_paid
       FROM payments
       WHERE student_id = ? AND payment_type = 'MONTHLY_FEE' AND fee_month IS NOT NULL AND fee_month <= ?
       GROUP BY student_id, fee_month`
    )
    .all(studentId, monthStr) as Array<{ student_id: number; fee_month: string; total_paid: number }>;

  const paidByStudentMonth = new Map<string, number>();
  const previouslyPaidByStudent = new Map<number, number>();
  for (const row of paymentSums) {
    const val = Number(row.total_paid || 0);
    paidByStudentMonth.set(`${row.student_id}:${row.fee_month}`, val);
    if (row.fee_month < monthStr) {
      previouslyPaidByStudent.set(
        row.student_id,
        (previouslyPaidByStudent.get(row.student_id) || 0) + val
      );
    }
  }

  const metrics = buildStudentMonthFeeMetrics(
    student,
    monthStr,
    todayStr,
    defaultDueDay,
    paidByStudentMonth,
    previouslyPaidByStudent
  );

  const monthPayments = db
    .prepare(
      `SELECT id, receipt_no, student_id, payment_type, fee_month, amount, payment_date, payment_method, notes, recorded_by, created_at
       FROM payments
       WHERE student_id = ? AND (fee_month = ? OR (fee_month IS NULL AND substr(payment_date, 1, 7) = ?))
       ORDER BY payment_date DESC, id DESC`
    )
    .all(studentId, monthStr, monthStr);

  return {
    ...metrics,
    monthPayments,
  };
}

export function getNextRollNumberForClass(
  db: ReturnType<typeof getDb>,
  classId: string
): string {
  const rows = db
    .prepare('SELECT roll_number FROM students WHERE class_id = ?')
    .all(classId) as Array<{ roll_number: string }>;

  let maxNum = 0;
  for (const r of rows) {
    const num = Number.parseInt(String(r.roll_number || ''), 10);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  }
  return String(maxNum + 1).padStart(2, '0');
}

function getDaysCountInMonth(monthStr: string): number {
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function buildMonthDateStrings(monthStr: string): string[] {
  const days = getDaysCountInMonth(monthStr);
  const result: string[] = [];
  for (let d = 1; d <= days; d += 1) {
    result.push(`${monthStr}-${String(d).padStart(2, '0')}`);
  }
  return result;
}

function countElapsedCalendarDaysInclusive(startDate: string, endDate: string): number {
  if (startDate > endDate) return 0;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const startMs = Date.UTC(sy, sm - 1, sd);
  const endMs = Date.UTC(ey, em - 1, ed);
  return Math.floor((endMs - startMs) / 86400000) + 1;
}

export function getAttendanceClassOverview(dateStr?: string) {
  const db = getDb();
  const targetDate = dateStr || getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  const classes = db
    .prepare('SELECT id, name, sort_order FROM classes ORDER BY sort_order ASC')
    .all() as Array<{ id: string; name: string; sort_order: number }>;

  const studentCounts = db
    .prepare(
      `SELECT class_id, COUNT(*) AS total
       FROM students
       WHERE status = 'ACTIVE'
       GROUP BY class_id`
    )
    .all() as Array<{ class_id: string; total: number }>;

  const eligibleCounts = db
    .prepare(
      `SELECT class_id, COUNT(*) AS total
       FROM students
       WHERE status = 'ACTIVE' AND admission_date <= ?
       GROUP BY class_id`
    )
    .all(targetDate) as Array<{ class_id: string; total: number }>;

  const attCounts = db
    .prepare(
      `SELECT s.class_id,
              SUM(CASE WHEN a.status = 'P' THEN 1 ELSE 0 END) AS present_count,
              SUM(CASE WHEN a.status = 'A' THEN 1 ELSE 0 END) AS absent_count
       FROM attendance a
       INNER JOIN students s ON s.id = a.student_id
       WHERE a.attendance_date = ? AND s.status = 'ACTIVE' AND s.admission_date <= ?
       GROUP BY s.class_id`
    )
    .all(targetDate, targetDate) as Array<{
    class_id: string;
    present_count: number;
    absent_count: number;
  }>;

  const totalMap = new Map(studentCounts.map((r) => [r.class_id, Number(r.total || 0)]));
  const eligibleMap = new Map(eligibleCounts.map((r) => [r.class_id, Number(r.total || 0)]));
  const attMap = new Map(
    attCounts.map((r) => [
      r.class_id,
      { present: Number(r.present_count || 0), absent: Number(r.absent_count || 0) },
    ])
  );

  let grandTotal = 0;
  let grandEligible = 0;
  let grandPresent = 0;
  let grandAbsent = 0;

  const classCards = classes.map((cls) => {
    const totalStudents = totalMap.get(cls.id) ?? 0;
    const eligibleStudents = eligibleMap.get(cls.id) ?? 0;
    const att = attMap.get(cls.id) ?? { present: 0, absent: 0 };
    const notMarkedToday = Math.max(0, eligibleStudents - att.present - att.absent);
    const marked = att.present + att.absent;
    const attendancePercentage = marked > 0 ? Math.round((att.present / marked) * 100) : 0;

    grandTotal += totalStudents;
    grandEligible += eligibleStudents;
    grandPresent += att.present;
    grandAbsent += att.absent;

    return {
      classId: cls.id,
      className: cls.name,
      sortOrder: cls.sort_order,
      totalStudents,
      eligibleStudents,
      presentToday: att.present,
      absentToday: att.absent,
      notMarkedToday,
      attendancePercentage,
    };
  });

  const grandNotMarked = Math.max(0, grandEligible - grandPresent - grandAbsent);
  const grandMarked = grandPresent + grandAbsent;
  const grandPercentage = grandMarked > 0 ? Math.round((grandPresent / grandMarked) * 100) : 0;

  return {
    selectedDate: targetDate,
    todayDate: getKarachiDateString(),
    currentMonth,
    totals: {
      totalClasses: classes.length,
      totalStudents: grandTotal,
      eligibleStudents: grandEligible,
      presentToday: grandPresent,
      absentToday: grandAbsent,
      notMarkedToday: grandNotMarked,
      attendancePercentage: grandPercentage,
    },
    classes: classCards,
  };
}

export function getMonthlyClassAttendanceRegister(
  classId: string,
  monthStr?: string,
  search?: string
) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const activeMonth = monthStr || getKarachiMonthString();

  const classRow = db
    .prepare('SELECT id, name, sort_order FROM classes WHERE id = ?')
    .get(classId) as { id: string; name: string; sort_order: number } | undefined;

  if (!classRow) return null;

  const dates = buildMonthDateStrings(activeMonth);
  const monthStart = `${activeMonth}-01`;
  const monthEnd = dates[dates.length - 1];

  const allStudents = db
    .prepare(
      `SELECT id, student_code, roll_number, full_name, father_name, parent_phone,
              class_id, admission_date
       FROM students
       WHERE status = 'ACTIVE' AND class_id = ? AND substr(admission_date, 1, 7) <= ?
       ORDER BY CAST(CASE WHEN glob('[0-9]*', roll_number) THEN roll_number ELSE '999999' END AS INTEGER) ASC,
                roll_number ASC,
                full_name ASC`
    )
    .all(classId, activeMonth) as Array<{
    id: number;
    student_code: string;
    roll_number: string;
    full_name: string;
    father_name: string;
    parent_phone: string;
    class_id: string;
    admission_date: string;
  }>;

  const searchLower = (search || '').trim().toLowerCase();
  const filteredStudents = searchLower
    ? allStudents.filter(
        (s) =>
          s.full_name.toLowerCase().includes(searchLower) ||
          s.father_name.toLowerCase().includes(searchLower) ||
          s.student_code.toLowerCase().includes(searchLower) ||
          String(s.roll_number || '').toLowerCase().includes(searchLower) ||
          s.parent_phone.toLowerCase().includes(searchLower)
      )
    : allStudents;

  const studentIds = allStudents.map((s) => s.id);
  const attByStudentDate = new Map<
    number,
    Record<string, { status: 'P' | 'A'; classId: string; markedBy: string; updatedAt: string }>
  >();

  if (studentIds.length > 0) {
    const placeholders = studentIds.map(() => '?').join(', ');
    const attRows = db
      .prepare(
        `SELECT student_id, class_id, attendance_date, status, marked_by, updated_at
         FROM attendance
         WHERE student_id IN (${placeholders})
           AND attendance_date >= ?
           AND attendance_date <= ?`
      )
      .all(...studentIds, monthStart, monthEnd) as Array<{
      student_id: number;
      class_id: string;
      attendance_date: string;
      status: 'P' | 'A';
      marked_by: string;
      updated_at: string;
    }>;

    for (const r of attRows) {
      const bucket = attByStudentDate.get(r.student_id) || {};
      bucket[r.attendance_date] = {
        status: r.status,
        classId: r.class_id,
        markedBy: r.marked_by,
        updatedAt: r.updated_at,
      };
      attByStudentDate.set(r.student_id, bucket);
    }
  }

  // Also fetch today's exact attendance for all active students in this class (even when inspecting another month)
  const todayAttMap = new Map<
    number,
    { status: 'P' | 'A'; markedBy: string; updatedAt: string }
  >();
  if (studentIds.length > 0) {
    const placeholders = studentIds.map(() => '?').join(', ');
    const todayRows = db
      .prepare(
        `SELECT student_id, status, marked_by, updated_at
         FROM attendance
         WHERE student_id IN (${placeholders}) AND attendance_date = ?`
      )
      .all(...studentIds, todayStr) as Array<{
      student_id: number;
      status: 'P' | 'A';
      marked_by: string;
      updated_at: string;
    }>;
    for (const row of todayRows) {
      todayAttMap.set(row.student_id, {
        status: row.status,
        markedBy: row.marked_by,
        updatedAt: row.updated_at,
      });
    }
  }

  let todayPresent = 0;
  let todayAbsent = 0;
  let todayEligible = 0;
  for (const s of allStudents) {
    if (s.admission_date <= todayStr) {
      todayEligible += 1;
      const stToday = todayAttMap.get(s.id)?.status;
      if (stToday === 'P') todayPresent += 1;
      else if (stToday === 'A') todayAbsent += 1;
    }
  }
  const todayNotMarked = Math.max(0, todayEligible - todayPresent - todayAbsent);
  const todayMarked = todayPresent + todayAbsent;
  const todayPercentage = todayMarked > 0 ? Math.round((todayPresent / todayMarked) * 100) : 0;

  let monthTotalPresent = 0;
  let monthTotalAbsent = 0;

  const studentRows = filteredStudents.map((s) => {
    const dateMap = attByStudentDate.get(s.id) || {};
    let presentCount = 0;
    let absentCount = 0;
    let applicableDays = 0;
    const effectiveEnd = todayStr < monthEnd ? todayStr : monthEnd;

    for (const d of dates) {
      const rec = dateMap[d];
      if (rec?.status === 'P') presentCount += 1;
      else if (rec?.status === 'A') absentCount += 1;
      if (d >= s.admission_date && d <= effectiveEnd) {
        applicableDays += 1;
      }
    }
    const recordedDays = presentCount + absentCount;
    const notMarkedCount = Math.max(0, applicableDays - recordedDays);
    const attendancePercentage =
      recordedDays > 0 ? Math.round((presentCount / recordedDays) * 100) : 0;

    monthTotalPresent += presentCount;
    monthTotalAbsent += absentCount;

    const todayRec = todayAttMap.get(s.id);
    return {
      id: s.id,
      studentCode: s.student_code,
      rollNumber: s.roll_number || s.student_code,
      fullName: s.full_name,
      fatherName: s.father_name,
      parentPhone: s.parent_phone,
      classId: s.class_id,
      className: classRow.name,
      admissionDate: s.admission_date,
      todayStatus: todayRec?.status || ('NOT_MARKED' as const),
      todayMarkedBy: todayRec?.markedBy || null,
      todayUpdatedAt: todayRec?.updatedAt || null,
      attendanceByDate: Object.fromEntries(
        Object.entries(dateMap).map(([d, v]) => [d, v.status])
      ) as Record<string, 'P' | 'A'>,
      attendanceDetailsByDate: Object.fromEntries(
        Object.entries(dateMap).map(([d, v]) => [
          d,
          { status: v.status, markedBy: v.markedBy, updatedAt: v.updatedAt },
        ])
      ) as Record<string, { status: 'P' | 'A'; markedBy: string; updatedAt: string }>,
      monthSummary: {
        applicableDays,
        presentCount,
        absentCount,
        notMarkedCount,
        attendancePercentage,
      },
    };
  });

  const monthRecorded = monthTotalPresent + monthTotalAbsent;
  const monthAttendancePercentage =
    monthRecorded > 0 ? Math.round((monthTotalPresent / monthRecorded) * 100) : 0;

  return {
    classId: classRow.id,
    className: classRow.name,
    selectedMonth: activeMonth,
    currentMonth: getKarachiMonthString(),
    todayDate: todayStr,
    daysInMonth: dates.length,
    dates,
    todaySummary: {
      date: todayStr,
      totalStudents: todayEligible,
      present: todayPresent,
      absent: todayAbsent,
      notMarked: todayNotMarked,
      attendancePercentage: todayPercentage,
    },
    monthSummary: {
      totalStudents: filteredStudents.length,
      presentEntries: monthTotalPresent,
      absentEntries: monthTotalAbsent,
      attendancePercentage: monthAttendancePercentage,
    },
    students: studentRows,
  };
}

export function getClassStudentsForHistory(classId: string, search?: string) {
  const db = getDb();
  const todayStr = getKarachiDateString();

  const classRow = db
    .prepare('SELECT id, name, sort_order FROM classes WHERE id = ?')
    .get(classId) as { id: string; name: string; sort_order: number } | undefined;

  if (!classRow) return null;

  const students = db
    .prepare(
      `SELECT id, student_code, roll_number, full_name, father_name, parent_phone,
              class_id, admission_date
       FROM students
       WHERE status = 'ACTIVE' AND class_id = ?
       ORDER BY CAST(CASE WHEN glob('[0-9]*', roll_number) THEN roll_number ELSE '999999' END AS INTEGER) ASC,
                roll_number ASC,
                full_name ASC`
    )
    .all(classId) as Array<{
    id: number;
    student_code: string;
    roll_number: string;
    full_name: string;
    father_name: string;
    parent_phone: string;
    class_id: string;
    admission_date: string;
  }>;

  const searchLower = (search || '').trim().toLowerCase();
  const filtered = searchLower
    ? students.filter(
        (s) =>
          s.full_name.toLowerCase().includes(searchLower) ||
          String(s.roll_number || '').toLowerCase().includes(searchLower) ||
          s.student_code.toLowerCase().includes(searchLower) ||
          s.father_name.toLowerCase().includes(searchLower) ||
          s.parent_phone.toLowerCase().includes(searchLower)
      )
    : students;

  const studentIds = filtered.map((s) => s.id);
  const statsMap = new Map<
    number,
    { present: number; absent: number; recorded: number; lastDate: string | null }
  >();

  if (studentIds.length > 0) {
    const placeholders = studentIds.map(() => '?').join(', ');
    const aggRows = db
      .prepare(
        `SELECT student_id,
                SUM(CASE WHEN status = 'P' THEN 1 ELSE 0 END) AS p_count,
                SUM(CASE WHEN status = 'A' THEN 1 ELSE 0 END) AS a_count,
                COUNT(*) AS total_count,
                MAX(attendance_date) AS last_date
         FROM attendance
         WHERE student_id IN (${placeholders})
         GROUP BY student_id`
      )
      .all(...studentIds) as Array<{
      student_id: number;
      p_count: number;
      a_count: number;
      total_count: number;
      last_date: string | null;
    }>;

    for (const r of aggRows) {
      statsMap.set(r.student_id, {
        present: Number(r.p_count || 0),
        absent: Number(r.a_count || 0),
        recorded: Number(r.total_count || 0),
        lastDate: r.last_date,
      });
    }
  }

  return {
    classId: classRow.id,
    className: classRow.name,
    todayDate: todayStr,
    totalStudentsInClass: students.length,
    students: filtered.map((s) => {
      const st = statsMap.get(s.id) || { present: 0, absent: 0, recorded: 0, lastDate: null };
      const pct = st.recorded > 0 ? Math.round((st.present / st.recorded) * 100) : 0;
      return {
        id: s.id,
        studentCode: s.student_code,
        rollNumber: s.roll_number || s.student_code,
        fullName: s.full_name,
        fatherName: s.father_name,
        parentPhone: s.parent_phone,
        classId: s.class_id,
        className: classRow.name,
        admissionDate: s.admission_date,
        presentDays: st.present,
        absentDays: st.absent,
        recordedDays: st.recorded,
        attendancePercentage: pct,
        lastAttendanceDate: st.lastDate,
      };
    }),
  };
}

export function getStudentFullAttendanceHistory(studentId: number, monthStr?: string) {
  const db = getDb();
  const todayStr = getKarachiDateString();
  const currentMonth = getKarachiMonthString();

  const student = db
    .prepare(
      `SELECT s.*, c.name AS class_name
       FROM students s
       INNER JOIN classes c ON c.id = s.class_id
       WHERE s.id = ?`
    )
    .get(studentId) as StudentRow | undefined;

  if (!student) return null;

  const targetMonth = monthStr && /^\d{4}-\d{2}$/.test(monthStr) ? monthStr : currentMonth;

  const transfers = db
    .prepare(
      `SELECT t.id, t.from_class_id, fc.name AS from_class_name,
              t.to_class_id, tc.name AS to_class_name,
              t.transferred_at, t.transferred_by
       FROM student_class_transfers t
       INNER JOIN classes fc ON fc.id = t.from_class_id
       INNER JOIN classes tc ON tc.id = t.to_class_id
       WHERE t.student_id = ?
       ORDER BY t.id DESC`
    )
    .all(studentId) as Array<{
    id: number;
    from_class_id: string;
    from_class_name: string;
    to_class_id: string;
    to_class_name: string;
    transferred_at: string;
    transferred_by: string;
  }>;

  const allAttendance = db
    .prepare(
      `SELECT a.id, a.attendance_date, a.status, a.class_id,
              COALESCE(c.name, a.class_id) AS class_name,
              a.marked_by, a.marked_at, a.updated_at
       FROM attendance a
       LEFT JOIN classes c ON c.id = a.class_id
       WHERE a.student_id = ?
       ORDER BY a.attendance_date ASC`
    )
    .all(studentId) as Array<{
    id: number;
    attendance_date: string;
    status: 'P' | 'A';
    class_id: string;
    class_name: string;
    marked_by: string;
    marked_at: string;
    updated_at: string;
  }>;

  const attByDate = new Map(allAttendance.map((r) => [r.attendance_date, r]));
  const admMonth = student.admission_date.slice(0, 7);

  // Determine earliest and latest bounds for month enumeration
  let maxMonth = currentMonth;
  if (targetMonth > maxMonth) maxMonth = targetMonth;
  for (const r of allAttendance) {
    const rm = r.attendance_date.slice(0, 7);
    if (rm > maxMonth) maxMonth = rm;
  }
  const minMonth = admMonth < targetMonth ? admMonth : targetMonth;
  const allMonthsAsc = enumerateMonths(minMonth, maxMonth);

  // Build Month-by-Month Lifetime Summaries (from admission month through currentMonth / max recorded)
  const lifetimeMonthsAsc = enumerateMonths(admMonth, maxMonth);
  const monthlySummaries = lifetimeMonthsAsc
    .map((m) => {
      const mDates = buildMonthDateStrings(m);
      const mEnd = mDates[mDates.length - 1];
      const effectiveEnd = todayStr < mEnd ? todayStr : mEnd;
      let applicableDays = 0;
      let presentDays = 0;
      let absentDays = 0;

      for (const d of mDates) {
        const rec = attByDate.get(d);
        if (rec?.status === 'P') presentDays += 1;
        else if (rec?.status === 'A') absentDays += 1;
        if (d >= student.admission_date && d <= effectiveEnd) {
          applicableDays += 1;
        }
      }
      const recordedDays = presentDays + absentDays;
      const notMarkedDays = Math.max(0, applicableDays - recordedDays);
      const attendancePercentage =
        recordedDays > 0 ? Math.round((presentDays / recordedDays) * 100) : 0;

      return {
        month: m,
        applicableDays,
        recordedDays,
        presentDays,
        absentDays,
        notMarkedDays,
        attendancePercentage,
      };
    })
    .reverse();

  // Lifetime Totals
  let lifetimePresent = 0;
  let lifetimeAbsent = 0;
  for (const r of allAttendance) {
    if (r.status === 'P') lifetimePresent += 1;
    else if (r.status === 'A') lifetimeAbsent += 1;
  }
  const lifetimeRecorded = lifetimePresent + lifetimeAbsent;
  const lifetimeApplicableDays = countElapsedCalendarDaysInclusive(student.admission_date, todayStr);
  const lifetimeNotMarked = Math.max(0, lifetimeApplicableDays - lifetimeRecorded);
  const lifetimePercentage =
    lifetimeRecorded > 0 ? Math.round((lifetimePresent / lifetimeRecorded) * 100) : 0;

  // Selected Month Detailed Breakdown
  const monthDates = buildMonthDateStrings(targetMonth);
  const monthEnd = monthDates[monthDates.length - 1];
  const monthEffectiveEnd = todayStr < monthEnd ? todayStr : monthEnd;

  const monthCalendarDays = monthDates.map((d) => {
    const rec = attByDate.get(d);
    const isBeforeAdmission = d < student.admission_date;
    const isFuture = d > todayStr;
    let state: 'P' | 'A' | 'NOT_MARKED' | 'BEFORE_ADMISSION' | 'FUTURE' = 'NOT_MARKED';
    if (rec) {
      state = rec.status;
    } else if (isBeforeAdmission) {
      state = 'BEFORE_ADMISSION';
    } else if (isFuture) {
      state = 'FUTURE';
    }

    return {
      date: d,
      dayNumber: Number(d.slice(8, 10)),
      status: state,
      className: rec?.class_name || null,
      markedBy: rec?.marked_by || null,
      markedAt: rec?.marked_at || null,
      updatedAt: rec?.updated_at || null,
    };
  });

  const monthPresentDates: Array<{ date: string; className: string; markedAt: string }> = [];
  const monthAbsentDates: Array<{ date: string; className: string; markedAt: string }> = [];
  const monthNotMarkedDates: string[] = [];
  let monthApplicableDays = 0;

  for (const dayItem of monthCalendarDays) {
    if (dayItem.status === 'P') {
      monthPresentDates.push({
        date: dayItem.date,
        className: dayItem.className || student.class_name || student.class_id,
        markedAt: dayItem.markedAt || '',
      });
    } else if (dayItem.status === 'A') {
      monthAbsentDates.push({
        date: dayItem.date,
        className: dayItem.className || student.class_name || student.class_id,
        markedAt: dayItem.markedAt || '',
      });
    }
    if (dayItem.date >= student.admission_date && dayItem.date <= monthEffectiveEnd) {
      monthApplicableDays += 1;
      if (dayItem.status === 'NOT_MARKED') {
        monthNotMarkedDates.push(dayItem.date);
      }
    }
  }

  const monthRecordedDays = monthPresentDates.length + monthAbsentDates.length;
  const monthNotMarkedDays = Math.max(0, monthApplicableDays - monthRecordedDays);
  const monthPercentage =
    monthRecordedDays > 0 ? Math.round((monthPresentDates.length / monthRecordedDays) * 100) : 0;

  const presentHistoryDates = allAttendance
    .filter((r) => r.status === 'P')
    .map((r) => ({
      attendanceId: r.id,
      date: r.attendance_date,
      classId: r.class_id,
      className: r.class_name,
      markedBy: r.marked_by,
      markedAt: r.marked_at,
    }))
    .reverse();

  const absentHistoryDates = allAttendance
    .filter((r) => r.status === 'A')
    .map((r) => ({
      attendanceId: r.id,
      date: r.attendance_date,
      classId: r.class_id,
      className: r.class_name,
      markedBy: r.marked_by,
      markedAt: r.marked_at,
    }))
    .reverse();

  return {
    todayDate: todayStr,
    currentMonth,
    selectedMonth: targetMonth,
    availableMonths: [...allMonthsAsc].reverse(),
    student: {
      id: student.id,
      studentCode: student.student_code,
      rollNumber: student.roll_number || student.student_code,
      fullName: student.full_name,
      fatherName: student.father_name,
      parentPhone: student.parent_phone,
      classId: student.class_id,
      className: student.class_name || student.class_id,
      admissionDate: student.admission_date,
      status: student.status,
    },
    classTransfers: transfers.map((t) => ({
      id: t.id,
      fromClassId: t.from_class_id,
      fromClassName: t.from_class_name,
      toClassId: t.to_class_id,
      toClassName: t.to_class_name,
      transferredAt: t.transferred_at,
      transferredBy: t.transferred_by,
    })),
    lifetimeStats: {
      admissionDate: student.admission_date,
      todayDate: todayStr,
      totalApplicableDays: lifetimeApplicableDays,
      totalSchoolDaysRecorded: lifetimeRecorded,
      totalPresentDays: lifetimePresent,
      totalAbsentDays: lifetimeAbsent,
      totalNotMarkedDays: lifetimeNotMarked,
      attendancePercentage: lifetimePercentage,
    },
    selectedMonthData: {
      month: targetMonth,
      daysInMonth: monthDates.length,
      applicableDays: monthApplicableDays,
      recordedDays: monthRecordedDays,
      presentDays: monthPresentDates.length,
      absentDays: monthAbsentDates.length,
      notMarkedDays: monthNotMarkedDays,
      attendancePercentage: monthPercentage,
      calendarDays: monthCalendarDays,
      presentDates: monthPresentDates,
      absentDates: monthAbsentDates,
      notMarkedDates: monthNotMarkedDates,
    },
    monthlySummaries,
    presentHistoryDates,
    absentHistoryDates,
    allRecordedEntries: [...allAttendance]
      .reverse()
      .map((r) => ({
        attendanceId: r.id,
        date: r.attendance_date,
        status: r.status,
        classId: r.class_id,
        className: r.class_name,
        markedBy: r.marked_by,
        markedAt: r.marked_at,
        updatedAt: r.updated_at,
      })),
  };
}

