export type NavTab =
  | 'dashboard'
  | 'admission'
  | 'attendance'
  | 'attendance-history'
  | 'absent-students'
  | 'fees'
  | 'pending-fees'
  | 'daily-summary'
  | 'financial-summary'
  | 'students'
  | 'reports-backups'
  | 'test-user'
  | 'test-dues-pending'
  | 'test-dues-sheet';

export interface AuthStatus {
  bootstrapRequired: boolean;
  authorizedGmailHint: string;
  hasEnvWebsitePassword: boolean;
  hasEnvFinancialKey: boolean;
}

export interface ClassSummaryCard {
  classId: string;
  className: string;
  sortOrder: number;
  defaultMonthlyFee: number;
  totalStudents: number;
  presentToday: number;
  absentToday: number;
  notMarkedToday: number;
}

export interface DashboardMonthlyStat {
  month: string;
  label: string;
  feeCollected: number;
  admissionCollected: number;
  totalCollected: number;
  attendanceRate: number;
}

export interface ClassPerformanceMetric {
  classId: string;
  className: string;
  studentCount: number;
  attendanceRate: number;
  feeComplianceRate: number;
  collectedCurrentMonth: number;
  hasAttendanceRecords: boolean;
}

export interface DashboardData {
  todayDate: string;
  currentMonth: string;
  totalClasses: number;
  totalStudents: number;
  totalStaff: number;
  todayPresent: number;
  todayAbsent: number;
  todayNotMarked: number;
  attendanceRatePercent: number;
  monthlyFeeCollected: number;
  totalPendingFees: number;
  pendingStudentsCount: number;
  monthlyStats: DashboardMonthlyStat[];
  performanceAnalytics: {
    overallAttendanceRate: number;
    overallFeeComplianceRate: number;
    classPerformance: ClassPerformanceMetric[];
  };
  classSummary: ClassSummaryCard[];
}

export interface StaffRecord {
  id: number;
  staff_code: string;
  full_name: string;
  role: string;
  phone: string;
  monthly_salary: number;
  joining_date: string;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  updated_at: string;
}

export interface StudentRecord {
  id: number;
  student_code: string;
  roll_number?: string;
  full_name: string;
  father_name: string;
  mother_name: string;
  parent_phone: string;
  whatsapp_consent: number;
  class_id: string;
  class_name: string;
  admission_date: string;
  monthly_fee: number;
  fee_due_day: number;
  admission_fee_total: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  updated_at: string;
}

export interface AttendanceStudentRow {
  id: number;
  student_code: string;
  roll_number?: string;
  full_name: string;
  father_name: string;
  parent_phone: string;
  class_id: string;
  class_name: string;
  admission_date: string;
  attendance_status: 'P' | 'A' | 'NOT_MARKED';
  marked_at: string | null;
  updated_at?: string | null;
}

export interface AbsentStudentRow {
  student_id: number;
  student_code: string;
  student_name: string;
  parent_name: string;
  parent_phone: string;
  whatsapp_consent: number;
  class_id: string;
  class_name: string;
  attendance_date: string;
  attendance_status: 'A';
  last_log_id: number | null;
  whatsapp_status: 'SENT' | 'DELIVERED' | 'FAILED' | null;
  whatsapp_error: string | null;
  whatsapp_updated_at: string | null;
}

export interface PaymentRecord {
  id: number;
  receipt_no: string;
  student_id: number;
  student_code: string;
  student_name: string;
  father_name?: string;
  class_id?: string;
  class_name: string;
  payment_type: 'ADMISSION' | 'MONTHLY_FEE';
  fee_month: string | null;
  amount: number;
  payment_date: string;
  payment_method?: string;
  notes: string;
  recorded_by: string;
  created_at: string;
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

export interface PendingFeesResponse {
  todayDate: string;
  defaultDueDay: number;
  totalPendingStudents: number;
  totalOutstandingAmount: number;
  availableMonths: string[];
  items: PendingFeeItem[];
}

export interface StudentFeeLedgerResponse {
  student: StudentRecord;
  todayDate: string;
  totalAdmissionPaid: number;
  totalMonthlyPaid: number;
  totalPaid: number;
  monthlyLedger: Array<{
    feeMonth: string;
    dueDate: string;
    monthlyFeeAmount: number;
    amountPaid: number;
    remainingAmount: number;
    status: 'PAID' | 'PENDING' | 'UPCOMING';
  }>;
  payments: Array<{
    id: number;
    receipt_no: string;
    payment_type: 'ADMISSION' | 'MONTHLY_FEE';
    fee_month: string | null;
    amount: number;
    payment_date: string;
    payment_method?: string;
    notes: string;
    recorded_by: string;
    created_at: string;
  }>;
}

export interface DailySummaryResponse {
  selectedDate: string;
  summaryBoxes: {
    admissionsOnSelectedDate: number;
    totalPresent: number;
    totalAbsent: number;
    notMarkedYet: number;
    totalAdmissionAmountCollected: number;
    totalFeesCollected: number;
    totalAmountReceived: number;
  };
  classBreakdown: Array<{
    classId: string;
    className: string;
    totalStudents: number;
    present: number;
    absent: number;
    notMarked: number;
    admissionsOnDate: number;
  }>;
  admissionsOnSelectedDate: Array<{
    studentId: number;
    studentCode: string;
    studentName: string;
    fatherName: string;
    classId: string;
    className: string;
    admissionDate: string;
    admissionAmountReceived: number;
    paymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
  }>;
  paymentsOnSelectedDate: PaymentRecord[];
  presentStudents: Array<{ id: number; studentCode: string; fullName: string; fatherName: string; className: string }>;
  absentStudents: Array<{ id: number; studentCode: string; fullName: string; fatherName: string; className: string }>;
  notMarkedStudents: Array<{ id: number; studentCode: string; fullName: string; fatherName: string; className: string }>;
}

export interface ClassHistoryResponse {
  classId: string;
  className: string;
  selectedDate: string;
  selectedMonth: string;
  students: Array<{
    id: number;
    studentCode: string;
    fullName: string;
    fatherName: string;
    admissionDate: string;
    statusOnSelectedDate: 'P' | 'A' | 'NOT_MARKED' | 'NOT_ADMITTED_YET';
    monthAttendance: Array<{ date: string; status: 'P' | 'A' }>;
    totalAdmissionPaid: number;
    totalMonthlyPaid: number;
  }>;
}

export interface FinancialSummaryResponse {
  todayDate: string;
  lifetimeTotalSales: number;
  totalFeesCollected: number;
  totalAdmissionCollected: number;
  todaySales: {
    total: number;
    fees: number;
    admissions: number;
  };
  pendingFeesTotal: number;
  pendingStudentsCount: number;
  dailySalesHistory: Array<{
    date: string;
    admissions_collected: number;
    fees_collected: number;
    total_collected: number;
    payment_count: number;
  }>;
  monthlyReports: Array<{
    month: string;
    admissions_collected: number;
    fees_collected: number;
    total_collected: number;
    payment_count: number;
  }>;
  studentFeeHistory: Array<{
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
    outstandingAmount: number;
  }>;
}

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

export type MonthlyFeeStatus = 'PAID' | 'PARTIALLY PAID' | 'PENDING' | 'UNPAID';

export interface MonthlyFeeClassBox {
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

export interface MonthlyFeeStudentRow {
  studentId: number;
  studentCode: string;
  fullName: string;
  fatherName: string;
  parentPhone: string;
  classId: string;
  className: string;
  admissionDate: string;
  selectedMonth: string;
  dueDate: string;
  monthlyFee: number;
  previouslyPaidAmount: number;
  currentMonthPaidAmount: number;
  remainingPendingFee: number;
  totalOutstandingFee: number;
  paymentStatus: MonthlyFeeStatus;
}

export interface MonthlyFeeOverviewResponse {
  selectedMonth: string;
  todayDate: string;
  defaultDueDay: number;
  summary: {
    totalFeeCollected: number;
    totalPendingFees: number;
    totalExpectedFees: number;
    paidStudentsCount: number;
    pendingStudentsCount: number;
    totalStudentsInMonth: number;
  };
  classes: MonthlyFeeClassBox[];
  students: MonthlyFeeStudentRow[];
  recentTransactions: PaymentRecord[];
}

export interface StudentMonthlyFeeDetailResponse extends MonthlyFeeStudentRow {
  monthPayments: Array<{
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
}

export interface PaymentReceiptData {
  id: number;
  receiptNo: string;
  studentId: number;
  studentCode: string;
  studentName: string;
  fatherName: string;
  className: string;
  paymentType: 'ADMISSION' | 'MONTHLY_FEE';
  feeMonth: string | null;
  amount: number;
  paymentDate: string;
  paymentMethod: string;
  notes: string;
  recordedBy: string;
  createdAt: string;
}

export interface AttendanceClassBox {
  classId: string;
  className: string;
  sortOrder: number;
  totalStudents: number;
  eligibleStudents: number;
  presentToday: number;
  absentToday: number;
  notMarkedToday: number;
  attendancePercentage: number;
}

export interface AttendanceClassOverviewResponse {
  selectedDate: string;
  todayDate: string;
  currentMonth: string;
  totals: {
    totalClasses: number;
    totalStudents: number;
    eligibleStudents: number;
    presentToday: number;
    absentToday: number;
    notMarkedToday: number;
    attendancePercentage: number;
  };
  classes: AttendanceClassBox[];
}

export interface MonthlyAttendanceRegisterStudent {
  id: number;
  studentCode: string;
  rollNumber: string;
  fullName: string;
  fatherName: string;
  parentPhone: string;
  classId: string;
  className: string;
  admissionDate: string;
  todayStatus: 'P' | 'A' | 'NOT_MARKED';
  todayMarkedBy?: string | null;
  todayUpdatedAt?: string | null;
  attendanceByDate: Record<string, 'P' | 'A'>;
  attendanceDetailsByDate?: Record<
    string,
    { status: 'P' | 'A'; markedBy: string; updatedAt: string }
  >;
  monthSummary: {
    applicableDays: number;
    presentCount: number;
    absentCount: number;
    notMarkedCount: number;
    attendancePercentage: number;
  };
}

export interface MonthlyAttendanceRegisterResponse {
  classId: string;
  className: string;
  selectedMonth: string;
  currentMonth: string;
  todayDate: string;
  daysInMonth: number;
  dates: string[];
  todaySummary: {
    date: string;
    totalStudents: number;
    present: number;
    absent: number;
    notMarked: number;
    attendancePercentage: number;
  };
  monthSummary: {
    totalStudents: number;
    presentEntries: number;
    absentEntries: number;
    attendancePercentage: number;
  };
  students: MonthlyAttendanceRegisterStudent[];
}

export interface AttendanceHistoryStudentListItem {
  id: number;
  studentCode: string;
  rollNumber: string;
  fullName: string;
  fatherName: string;
  parentPhone: string;
  classId: string;
  className: string;
  admissionDate: string;
  presentDays: number;
  absentDays: number;
  recordedDays: number;
  attendancePercentage: number;
  lastAttendanceDate: string | null;
}

export interface AttendanceHistoryClassStudentsResponse {
  classId: string;
  className: string;
  todayDate: string;
  totalStudentsInClass: number;
  students: AttendanceHistoryStudentListItem[];
}

export interface StudentFullAttendanceHistoryResponse {
  todayDate: string;
  currentMonth: string;
  selectedMonth: string;
  availableMonths: string[];
  student: {
    id: number;
    studentCode: string;
    rollNumber: string;
    fullName: string;
    fatherName: string;
    parentPhone: string;
    classId: string;
    className: string;
    admissionDate: string;
    status: 'ACTIVE' | 'INACTIVE';
  };
  classTransfers: Array<{
    id: number;
    fromClassId: string;
    fromClassName: string;
    toClassId: string;
    toClassName: string;
    transferredAt: string;
    transferredBy: string;
  }>;
  lifetimeStats: {
    admissionDate: string;
    todayDate: string;
    totalApplicableDays: number;
    totalSchoolDaysRecorded: number;
    totalPresentDays: number;
    totalAbsentDays: number;
    totalNotMarkedDays: number;
    attendancePercentage: number;
  };
  selectedMonthData: {
    month: string;
    daysInMonth: number;
    applicableDays: number;
    recordedDays: number;
    presentDays: number;
    absentDays: number;
    notMarkedDays: number;
    attendancePercentage: number;
    calendarDays: Array<{
      date: string;
      dayNumber: number;
      status: 'P' | 'A' | 'NOT_MARKED' | 'BEFORE_ADMISSION' | 'FUTURE';
      className: string | null;
      markedBy: string | null;
      markedAt: string | null;
      updatedAt: string | null;
    }>;
    presentDates: Array<{ date: string; className: string; markedAt: string }>;
    absentDates: Array<{ date: string; className: string; markedAt: string }>;
    notMarkedDates: string[];
  };
  monthlySummaries: Array<{
    month: string;
    applicableDays: number;
    recordedDays: number;
    presentDays: number;
    absentDays: number;
    notMarkedDays: number;
    attendancePercentage: number;
  }>;
  presentHistoryDates: Array<{
    attendanceId: number;
    date: string;
    classId: string;
    className: string;
    markedBy: string;
    markedAt: string;
  }>;
  absentHistoryDates: Array<{
    attendanceId: number;
    date: string;
    classId: string;
    className: string;
    markedBy: string;
    markedAt: string;
  }>;
  allRecordedEntries: Array<{
    attendanceId: number;
    date: string;
    status: 'P' | 'A';
    classId: string;
    className: string;
    markedBy: string;
    markedAt: string;
    updatedAt: string;
  }>;
}

export type TestDuesEntityType = 'STUDENT' | 'TEST_USER';
export type TestDuesFrequency = 'MONTHLY' | 'YEARLY' | 'CUSTOM';
export type TestDuesRemovalMode = 'CURRENT_MONTH' | 'CURRENT_YEAR' | 'CUSTOM_DATE';
export type TestCycleStatus = 'UNPAID' | 'PARTIAL' | 'PAID';
export type TestSheetPaymentStatus =
  | 'PAID'
  | 'PARTIALLY PAID'
  | 'PENDING'
  | 'DUE TODAY'
  | 'UPCOMING';

export interface ExistingStudentTestDuesConfig {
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
  customIntervalDays?: number | null;
  dueDate: string;
}

export interface TestUserRecord {
  id: number;
  test_user_code: string;
  full_name: string;
  father_name: string;
  contact_number: string;
  class_id: string;
  class_name: string;
  admission_date: string;
  fee_amount: number;
  dues_frequency: TestDuesFrequency;
  custom_interval_days?: number | null;
  due_date: string;
  anchor_day: number;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: string;
  updated_at: string;
}

export interface TestUserCreateResponse {
  linkedExistingStudent?: boolean;
  entityType?: TestDuesEntityType;
  testUser: TestUserRecord;
  initialCycle: {
    id: number;
    cycle_index: number;
    period_key: string;
    due_date: string;
    due_month: string;
    amount_due: number;
    status: TestCycleStatus;
  } | null;
  upcomingCyclesCount: number;
}

export interface TestDuesPendingItem {
  entityType: TestDuesEntityType;
  entityId: number;
  cycleId: number;
  testUserId: number;
  testUserCode: string;
  studentCode: string;
  studentName: string;
  fatherName: string;
  contactNumber: string;
  classId: string;
  className: string;
  duesFrequency: TestDuesFrequency;
  customIntervalDays?: number | null;
  periodKey: string;
  dueDate: string;
  amountDue: number;
  amountPaid: number;
  pendingAmount: number;
  overdueDays: number;
  pendingStatus: 'OVERDUE' | 'PARTIALLY PAID';
}

export interface TestDuesPendingResponse {
  todayDate: string;
  totalActiveTestUsers: number;
  totalPendingStudents: number;
  totalOverdueItems: number;
  totalPendingAmount: number;
  classes: Array<{ classId: string; className: string; sortOrder: number }>;
  items: TestDuesPendingItem[];
}

export interface TestDuesSheetClassBox {
  classId: string;
  className: string;
  sortOrder: number;
  totalTestUsers: number;
  cameCount: number;
  notCameCount: number;
  overdueUsersCount: number;
  totalPendingAmount: number;
}

export interface TestDuesSheetOverviewResponse {
  todayDate: string;
  currentMonth: string;
  totals: {
    totalClasses: number;
    totalTestUsers: number;
    totalCame: number;
    totalNotCame: number;
    totalOverdueUsers: number;
    totalPendingAmount: number;
  };
  classes: TestDuesSheetClassBox[];
}

export interface TestDuesClassSheetRow {
  entityType: TestDuesEntityType;
  entityId: number;
  testUserId: number;
  testUserCode: string;
  studentCode: string;
  studentName: string;
  fatherName: string;
  contactNumber: string;
  classId: string;
  className: string;
  admissionDate: string;
  duesFrequency: TestDuesFrequency;
  customIntervalDays?: number | null;
  testDuesAmount: number;
  dueDate: string;
  currentPeriodKey: string;
  currentPeriodPaid: boolean;
  activeCycleId: number | null;
  activePeriodKey: string | null;
  activeCycleRemaining: number;
  activeCyclePaid: number;
  activeCycleStatus: TestCycleStatus;
  thisMonthStatus: 'Came' | 'Not Came';
  paymentStatus: TestSheetPaymentStatus;
  pendingAmount: number;
  overdueCount: number;
  totalPaidLifetime: number;
}

export interface TestDuesClassSheetResponse {
  classId: string;
  className: string;
  todayDate: string;
  currentMonth: string;
  summary: {
    totalStudents: number;
    cameCount: number;
    notCameCount: number;
    overdueStudentsCount: number;
    totalPendingAmount: number;
  };
  rows: TestDuesClassSheetRow[];
}

export interface DuesReceivedClassBox {
  classId: string;
  className: string;
  sortOrder: number;
  totalStudents: number;
  receivedCount: number;
  totalAmountReceived: number;
}

export interface DuesReceivedOverviewResponse {
  todayDate: string;
  currentMonth: string;
  totals: {
    totalStudents: number;
    totalReceivedCount: number;
    totalAmountReceived: number;
  };
  classes: DuesReceivedClassBox[];
}

export interface DuesReceivedClassDetailResponse {
  classId: string;
  className: string;
  todayDate: string;
  currentMonth: string;
  totalStudentsInClass: number;
  totalReceivedAmount: number;
  currentPeriodReceived: Array<{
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
  }>;
  historicalPayments: Array<{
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
  }>;
}

export interface TestUserDetailResponse {
  todayDate: string;
  currentMonth: string;
  entityType: TestDuesEntityType;
  entityId: number;
  testUser: {
    id: number;
    testUserCode: string;
    fullName: string;
    fatherName: string;
    contactNumber: string;
    classId: string;
    className: string;
    admissionDate: string;
    feeAmount: number;
    duesFrequency: TestDuesFrequency;
    customIntervalDays?: number | null;
    initialDueDate: string;
    status: 'ACTIVE' | 'INACTIVE';
    createdAt: string;
  };
  summary: {
    thisMonthStatus: 'Came' | 'Not Came';
    paymentStatus: TestSheetPaymentStatus;
    pendingAmount: number;
    overdueCount: number;
    totalPaidLifetime: number;
    nextDueDate: string;
  };
  cycles: Array<{
    id: number;
    cycleIndex: number;
    periodKey: string;
    dueDate: string;
    dueMonth: string;
    amountDue: number;
    amountPaid: number;
    remainingAmount: number;
    status: TestCycleStatus;
    isOverdue: boolean;
    isDueToday: boolean;
    paidAt: string | null;
  }>;
  payments: Array<{
    id: number;
    receiptNo: string;
    cycleId: number;
    periodKey: string;
    amount: number;
    paymentDate: string;
    paymentMethod: string;
    notes: string;
    recordedBy: string;
    createdAt: string;
  }>;
}

export interface AskAiResponse {
  status: 'FOUND_SINGLE' | 'MULTIPLE_MATCHES' | 'NOT_FOUND' | 'INVALID_QUERY';
  todayDate: string;
  message: string;
  detail?: string;
  student?: {
    id: number;
    student_code: string;
    roll_number: string;
    full_name: string;
    father_name: string;
    class_id: string;
    class_name: string;
  };
  attendanceCode?: 'P' | 'A' | 'NOT MARKED';
  markedAt?: string | null;
  attendanceHistory?: {
    totalRecordedDays: number;
    presentDays: number;
    absentDays: number;
    attendanceRatePercent: number;
    recentRecords: Array<{ date: string; status: 'P' | 'A' }>;
  };
  monthlyFees?: {
    monthlyFee: number;
    totalPendingAmount: number;
    overdueCount: number;
    overdueMonths: Array<{ feeMonth: string; dueDate: string; remainingAmount: number }>;
  };
  testDues?: {
    hasConfig: boolean;
    feeAmount: number;
    duesFrequency: TestDuesFrequency | null;
    customIntervalDays: number | null;
    totalPendingAmount: number;
    overdueCount: number;
    nextDueDate: string | null;
    overdueItems: Array<{ periodKey: string; dueDate: string; remainingAmount: number }>;
  };
  candidates?: Array<{
    id: number;
    student_code: string;
    roll_number: string;
    full_name: string;
    father_name: string;
    class_id: string;
    class_name: string;
  }>;
}





