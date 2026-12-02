import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  History,
  Lock,
  Printer,
  Receipt,
  Search,
  UserCheck,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedFile,
  getFinancialToken,
  setFinancialToken,
} from '../lib/api';
import {
  formatCurrencyPKR,
  formatMonthYearLabel,
  getClassTheme,
  getKarachiCurrentMonth,
  getKarachiToday,
} from '../lib/timezone';
import type {
  ClassSummaryCard,
  MonthlyFeeOverviewResponse,
  MonthlyFeeStatus,
  MonthlyFeeStudentRow,
  PaymentReceiptData,
  StudentMonthlyFeeDetailResponse,
  StudentRecord,
} from '../types';
import { FinancialLockGate } from './FinancialLockGate';
import { StudentFeeHistoryModal } from './StudentFeeHistoryModal';

interface FeeManagementViewProps {
  classes: ClassSummaryCard[];
  onPaymentRecorded: () => Promise<void>;
  onAuthStateChange?: () => void;
}

const MONTH_OPTIONS = [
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

const PAYMENT_METHODS = [
  'Cash',
  'Bank Transfer',
  'JazzCash',
  'Easypaisa',
  'Cheque',
  'Online',
] as const;

function getStatusBadgeClasses(status: MonthlyFeeStatus): string {
  switch (status) {
    case 'PAID':
      return 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35';
    case 'PARTIALLY PAID':
      return 'bg-sky-500/15 text-sky-300 border border-sky-400/35';
    case 'PENDING':
      return 'bg-rose-500/15 text-rose-300 border border-rose-400/35';
    case 'UNPAID':
    default:
      return 'bg-amber-500/15 text-amber-300 border border-amber-400/35';
  }
}

export const FeeManagementView: React.FC<FeeManagementViewProps> = ({
  onPaymentRecorded,
  onAuthStateChange,
}) => {
  const [unlocked, setUnlocked] = useState(Boolean(getFinancialToken()));

  const defaultMonth = getKarachiCurrentMonth();
  const [selectedYear, setSelectedYear] = useState(defaultMonth.slice(0, 4));
  const [selectedMonthNum, setSelectedMonthNum] = useState(defaultMonth.slice(5, 7));
  const selectedMonth = `${selectedYear}-${selectedMonthNum}`;

  const [selectedClassId, setSelectedClassId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [overview, setOverview] = useState<MonthlyFeeOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Due Date Policy
  const [dueDayInput, setDueDayInput] = useState('30');
  const [savingDueDay, setSavingDueDay] = useState(false);

  // Individual Student Fee Details Modal
  const [detailStudent, setDetailStudent] = useState<StudentMonthlyFeeDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Collect Fee Modal
  const [collectTarget, setCollectTarget] = useState<MonthlyFeeStudentRow | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectDate, setCollectDate] = useState(getKarachiToday());
  const [collectMethod, setCollectMethod] = useState<string>('Cash');
  const [collectNotes, setCollectNotes] = useState('');
  const [collecting, setCollecting] = useState(false);

  // Admission / Other Fee Payment Modal
  const [admissionModalOpen, setAdmissionModalOpen] = useState(false);
  const [activeStudents, setActiveStudents] = useState<StudentRecord[]>([]);
  const [admStudentId, setAdmStudentId] = useState('');
  const [admAmount, setAdmAmount] = useState('');
  const [admDate, setAdmDate] = useState(getKarachiToday());
  const [admMethod, setAdmMethod] = useState<string>('Cash');
  const [admNotes, setAdmNotes] = useState('');
  const [savingAdm, setSavingAdm] = useState(false);

  // Generated Payment Receipt Modal
  const [receiptData, setReceiptData] = useState<PaymentReceiptData | null>(null);

  // Full Lifetime Ledger Modal
  const [historyStudentId, setHistoryStudentId] = useState<number | null>(null);

  const currentYearNum = Number(defaultMonth.slice(0, 4));
  const yearOptions = Array.from({ length: 7 }, (_, i) => String(currentYearNum - 2 + i));

  const handleLockedResponse = useCallback(
    (err: unknown): boolean => {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'FINANCIAL_LOCKED') {
        setFinancialToken(null);
        setUnlocked(false);
        setOverview(null);
        onAuthStateChange?.();
        return true;
      }
      return false;
    },
    [onAuthStateChange]
  );

  const loadOverview = useCallback(async () => {
    if (!unlocked) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        month: selectedMonth,
        classId: selectedClassId,
        search: searchQuery,
      });
      const res = await apiFetch<MonthlyFeeOverviewResponse>(
        `/api/fees/monthly-overview?${qs.toString()}`
      );
      setOverview(res);
      setDueDayInput(String(res.defaultDueDay));
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Unable to load monthly fee records.');
      }
    } finally {
      setLoading(false);
    }
  }, [unlocked, selectedMonth, selectedClassId, searchQuery, handleLockedResponse]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleManualLock = async () => {
    await apiFetch('/api/auth/financial/lock', { method: 'POST' }).catch(() => {});
    setFinancialToken(null);
    setUnlocked(false);
    setOverview(null);
    onAuthStateChange?.();
  };

  if (!unlocked) {
    return (
      <FinancialLockGate
        title="Fee Management"
        description="Student fee ledgers, monthly collection records, payment entry, and due policy settings require administrator Lock Key verification."
        onUnlocked={() => {
          setUnlocked(true);
          onAuthStateChange?.();
        }}
      />
    );
  }

  const openStudentFeeDetail = async (studentId: number) => {
    setDetailLoading(true);
    setError(null);
    try {
      const res = await apiFetch<StudentMonthlyFeeDetailResponse>(
        `/api/fees/monthly-student/${studentId}?month=${encodeURIComponent(selectedMonth)}`
      );
      setDetailStudent(res);
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Unable to load student fee details.');
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const openCollectModal = (row: MonthlyFeeStudentRow) => {
    setCollectTarget(row);
    setCollectAmount(String(row.remainingPendingFee > 0 ? row.remainingPendingFee : row.monthlyFee));
    setCollectDate(getKarachiToday());
    setCollectMethod('Cash');
    setCollectNotes('');
    setError(null);
  };

  const handleConfirmCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    setCollecting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const idempotencyKey = `collect-${collectTarget.studentId}-${selectedMonth}-${collectAmount}-${Date.now()}`;
      const res = await apiFetch<{
        ok: boolean;
        payment: PaymentReceiptData;
      }>('/api/fees/payments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: collectTarget.studentId,
          paymentType: 'MONTHLY_FEE',
          feeMonth: selectedMonth,
          amount: Number(collectAmount),
          paymentDate: collectDate,
          paymentMethod: collectMethod,
          notes: collectNotes,
          idempotencyKey,
        }),
      });

      setReceiptData(res.payment);
      setSuccessMsg(
        `Collected ${formatCurrencyPKR(res.payment.amount)} via ${res.payment.paymentMethod} (${res.payment.receiptNo}) for ${res.payment.studentName}.`
      );
      setCollectTarget(null);
      if (detailStudent && detailStudent.studentId === res.payment.studentId) {
        await openStudentFeeDetail(res.payment.studentId);
      }
      await loadOverview();
      await onPaymentRecorded();
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Unable to record fee collection.');
      }
    } finally {
      setCollecting(false);
    }
  };

  const openAdmissionPaymentModal = async () => {
    setAdmissionModalOpen(true);
    setError(null);
    try {
      const res = await apiFetch<{ students: StudentRecord[] }>('/api/students?status=ACTIVE');
      setActiveStudents(res.students);
      if (res.students.length > 0 && !admStudentId) {
        setAdmStudentId(String(res.students[0].id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load students.');
    }
  };

  const handleRecordAdmissionPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!admStudentId) return;
    setSavingAdm(true);
    setError(null);
    try {
      const idempotencyKey = `adm-pay-${admStudentId}-${admAmount}-${Date.now()}`;
      const res = await apiFetch<{
        ok: boolean;
        payment: PaymentReceiptData;
      }>('/api/fees/payments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: Number(admStudentId),
          paymentType: 'ADMISSION',
          amount: Number(admAmount),
          paymentDate: admDate,
          paymentMethod: admMethod,
          notes: admNotes || 'Admission fee collection',
          idempotencyKey,
        }),
      });
      setAdmissionModalOpen(false);
      setAdmAmount('');
      setAdmNotes('');
      setReceiptData(res.payment);
      setSuccessMsg(
        `Admission receipt ${res.payment.receiptNo} saved (${formatCurrencyPKR(res.payment.amount)}).`
      );
      await loadOverview();
      await onPaymentRecorded();
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Failed to save admission fee.');
      }
    } finally {
      setSavingAdm(false);
    }
  };

  const handleUpdateDueDay = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDueDay(true);
    setError(null);
    try {
      const res = await apiFetch<{ defaultDueDay: number }>('/api/fees/settings', {
        method: 'POST',
        body: JSON.stringify({ defaultDueDay: Number(dueDayInput) }),
      });
      setSuccessMsg(`Default monthly due date updated to day ${res.defaultDueDay} of each month.`);
      await loadOverview();
      await onPaymentRecorded();
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Failed to update default due day.');
      }
    } finally {
      setSavingDueDay(false);
    }
  };

  const summary = overview?.summary || {
    totalFeeCollected: 0,
    totalPendingFees: 0,
    totalExpectedFees: 0,
    paidStudentsCount: 0,
    pendingStudentsCount: 0,
    totalStudentsInMonth: 0,
  };

  const selectedClassName =
    selectedClassId === 'ALL'
      ? 'All Classes'
      : overview?.classes.find((c) => c.classId === selectedClassId)?.className || selectedClassId;

  return (
    <div className="space-y-6">
      {/* Header + Month/Year Controls */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_20px_rgba(37,99,235,0.45)] border border-blue-300/35">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Fee &amp; Financial Management
            </h2>
            <p className="text-xs text-blue-200/80">
              {formatMonthYearLabel(selectedMonth)} · All amounts in Pakistani Rupees (PKR / Rs.)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Month Selector */}
          <div className="flex items-center gap-2 bg-[#060E24] border border-blue-500/35 rounded-xl px-3 py-1.5">
            <Calendar className="w-4 h-4 text-sky-400" />
            <select
              aria-label="Select Month"
              value={selectedMonthNum}
              onChange={(e) => setSelectedMonthNum(e.target.value)}
              className="bg-transparent text-xs font-semibold text-white focus:outline-none cursor-pointer"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.value} value={m.value} className="bg-[#071128] text-white">
                  {m.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Select Year"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="bg-transparent text-xs font-mono font-bold text-sky-300 focus:outline-none cursor-pointer"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y} className="bg-[#071128] text-white">
                  {y}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={openAdmissionPaymentModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Receipt className="w-3.5 h-3.5 text-sky-300" />
            Admission Fee
          </button>

          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/exports/fees?format=xlsx',
                `talent-academy-fee-records-${getKarachiToday()}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/exports/fees?format=csv',
                `talent-academy-fee-records-${getKarachiToday()}.csv`
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleManualLock}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2.5 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-4 flex items-center gap-2.5 text-sm text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* A. Top 5 Financial Summary Cards (PKR Only) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-2xl eb-card-bright p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-300">Total Fee Collected</span>
            <CreditCard className="w-4 h-4 text-emerald-300" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-emerald-300 font-mono tabular-nums">
            {formatCurrencyPKR(summary.totalFeeCollected)}
          </div>
          <p className="text-[11px] text-blue-200/75 mt-1">{formatMonthYearLabel(selectedMonth)}</p>
        </div>

        <div className="rounded-2xl eb-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-300">Total Pending Fees</span>
            <Wallet className="w-4 h-4 text-rose-300" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-rose-300 font-mono tabular-nums">
            {formatCurrencyPKR(summary.totalPendingFees)}
          </div>
          <p className="text-[11px] text-blue-200/75 mt-1">Remaining for selected month</p>
        </div>

        <div className="rounded-2xl eb-card-bright p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-300">Total Expected Fees</span>
            <BookOpen className="w-4 h-4 text-sky-300" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-white font-mono tabular-nums">
            {formatCurrencyPKR(summary.totalExpectedFees)}
          </div>
          <p className="text-[11px] text-blue-200/75 mt-1">
            Across {summary.totalStudentsInMonth} active students
          </p>
        </div>

        <div className="rounded-2xl eb-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cyan-300">Students Paid</span>
            <UserCheck className="w-4 h-4 text-cyan-300" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
            {summary.paidStudentsCount}
          </div>
          <p className="text-[11px] text-blue-200/75 mt-1">Fully cleared for month</p>
        </div>

        <div className="rounded-2xl eb-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300">Students Pending</span>
            <UserX className="w-4 h-4 text-amber-300" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-amber-300 tabular-nums">
            {summary.pendingStudentsCount}
          </div>
          <p className="text-[11px] text-blue-200/75 mt-1">Partial, unpaid, or overdue</p>
        </div>
      </div>

      {/* C. Class Selection Boxes (Every Actual DB Class) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Select Class ({formatMonthYearLabel(selectedMonth)})
            </h3>
            <p className="text-xs text-blue-200/75">
              Click any class card below to view enrolled students and collect monthly fees
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedClassId('ALL')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              selectedClassId === 'ALL' ? 'eb-btn-primary' : 'eb-btn-secondary'
            }`}
          >
            All Classes ({summary.totalStudentsInMonth})
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {(overview?.classes || []).map((cls, idx) => {
            const theme = getClassTheme(idx);
            const active = selectedClassId === cls.classId;
            return (
              <button
                key={cls.classId}
                type="button"
                onClick={() => setSelectedClassId(cls.classId)}
                className={`text-left rounded-2xl border p-3 transition-all cursor-pointer ${
                  active
                    ? 'bg-gradient-to-br from-[#2563EB] via-[#1D4ED8] to-[#0284C7] text-white border-sky-300/70 shadow-[0_0_24px_rgba(37,99,235,0.55)] ring-1 ring-sky-300/60'
                    : `${theme.bg} ${theme.border} ${theme.hoverBorder}`
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`font-display text-xs font-bold truncate ${
                      active ? 'text-white' : theme.accentText
                    }`}
                  >
                    {cls.className}
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                      active ? 'bg-black/25 text-white' : `${theme.chipBg} ${theme.accentText}`
                    }`}
                  >
                    {cls.totalStudents}
                  </span>
                </div>
                <div
                  className={`mt-2 text-[10px] font-mono tabular-nums ${
                    active ? 'text-sky-100' : 'text-blue-200/80'
                  }`}
                >
                  Paid: {cls.paidCount}/{cls.totalStudents}
                </div>
                <div
                  className={`text-[10px] font-mono font-semibold tabular-nums ${
                    active ? 'text-white' : 'text-rose-300'
                  }`}
                >
                  Due: {formatCurrencyPKR(cls.pendingAmount)}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* D. Student List Inside Selected Class */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        <div className="p-4 bg-gradient-to-r from-[#0E2252]/80 via-[#081330]/90 to-[#060E24] border-b border-blue-500/25 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-white">
              {selectedClassName} — Fee Roster ({overview?.students.length ?? 0})
            </h3>
            <p className="text-xs text-blue-200/75">
              Click any student’s name to inspect full monthly details, prior payments &amp;
              outstanding fee
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student name or roll no..."
              className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-blue-950/55 border-b border-blue-500/25 text-blue-200">
                <th className="py-3 px-4">Student ID</th>
                <th className="py-3 px-4">Student Name</th>
                <th className="py-3 px-4">Class</th>
                <th className="py-3 px-4 text-right">Monthly Fee</th>
                <th className="py-3 px-4 text-right">Paid Amount</th>
                <th className="py-3 px-4 text-right">Pending Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-500/15">
              {loading && !overview ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-blue-200/75">
                    Loading monthly fee ledger...
                  </td>
                </tr>
              ) : !overview || overview.students.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-blue-200/75">
                    No active students matched this class and search criteria for{' '}
                    {formatMonthYearLabel(selectedMonth)}.
                  </td>
                </tr>
              ) : (
                overview.students.map((st) => (
                  <tr key={st.studentId} className="hover:bg-blue-950/35 transition-colors">
                    <td className="py-3 px-4 font-mono font-semibold text-sky-300">
                      {st.studentCode}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openStudentFeeDetail(st.studentId)}
                        className="font-semibold text-white hover:text-sky-300 hover:underline text-left cursor-pointer"
                      >
                        {st.fullName}
                      </button>
                      <div className="text-[11px] text-blue-200/65">Father: {st.fatherName}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-300">{st.className}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-100">
                      {formatCurrencyPKR(st.monthlyFee)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-300 tabular-nums">
                      {formatCurrencyPKR(st.currentMonthPaidAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-rose-300 tabular-nums">
                      {formatCurrencyPKR(st.remainingPendingFee)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block font-mono text-[11px] font-bold px-2.5 py-0.5 rounded-md whitespace-nowrap ${getStatusBadgeClasses(
                          st.paymentStatus
                        )}`}
                      >
                        {st.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {st.remainingPendingFee > 0 ? (
                          <button
                            type="button"
                            onClick={() => openCollectModal(st)}
                            className="px-3 py-1.5 rounded-lg eb-btn-primary font-semibold cursor-pointer whitespace-nowrap"
                          >
                            Collect Fee
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openStudentFeeDetail(st.studentId)}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 font-semibold hover:bg-emerald-500/25 cursor-pointer whitespace-nowrap"
                          >
                            Details
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setHistoryStudentId(st.studentId)}
                          title="Lifetime Fee History"
                          className="p-1.5 rounded-lg eb-btn-secondary cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* H. Recent Transactions + Monthly Due Date Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-9 eb-panel rounded-2xl overflow-hidden">
          <div className="p-4 bg-gradient-to-r from-[#0E2252]/80 via-[#081330]/90 to-[#060E24] border-b border-blue-500/25 flex items-center justify-between">
            <div>
              <h3 className="font-display font-bold text-base text-white">
                Recent Transactions — {formatMonthYearLabel(selectedMonth)} (
                {overview?.recentTransactions.length ?? 0})
              </h3>
              <p className="text-xs text-blue-200/75">
                Click any receipt number to preview or print the official fee receipt
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-950/55 border-b border-blue-500/25 text-blue-200">
                  <th className="py-3 px-4">Receipt No</th>
                  <th className="py-3 px-4">Student Name</th>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-4">Payment Date</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-500/15">
                {!overview || overview.recentTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-blue-200/75">
                      No fee transactions recorded for {formatMonthYearLabel(selectedMonth)}.
                    </td>
                  </tr>
                ) : (
                  overview.recentTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-blue-950/35">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() =>
                            setReceiptData({
                              id: tx.id,
                              receiptNo: tx.receipt_no,
                              studentId: tx.student_id,
                              studentCode: tx.student_code,
                              studentName: tx.student_name,
                              fatherName: tx.father_name || '',
                              className: tx.class_name,
                              paymentType: tx.payment_type,
                              feeMonth: tx.fee_month,
                              amount: tx.amount,
                              paymentDate: tx.payment_date,
                              paymentMethod: tx.payment_method || 'Cash',
                              notes: tx.notes,
                              recordedBy: tx.recorded_by,
                              createdAt: tx.created_at,
                            })
                          }
                          className="font-mono font-semibold text-sky-300 hover:underline cursor-pointer"
                        >
                          {tx.receipt_no}
                        </button>
                      </td>
                      <td className="py-3 px-4 font-semibold text-white">
                        {tx.student_name}
                        <span className="ml-1.5 font-mono text-[11px] font-normal text-blue-200/65">
                          ({tx.student_code})
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-300">{tx.class_name}</td>
                      <td className="py-3 px-4 font-mono text-blue-200/80">{tx.payment_date}</td>
                      <td className="py-3 px-4">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-blue-500/15 border border-blue-400/30 text-sky-200 font-medium">
                          {tx.payment_method || 'Cash'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-300 tabular-nums">
                        {formatCurrencyPKR(tx.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Monthly Fee Due Date Policy Card */}
        <div className="lg:col-span-3">
          <form onSubmit={handleUpdateDueDay} className="eb-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
              <Calendar className="w-4 h-4" />
              Monthly Fee Due Date Policy
            </div>
            <p className="text-xs text-blue-200/80 leading-relaxed">
              Students unpaid past this day of the month are marked{' '}
              <span className="font-mono font-bold text-rose-300">PENDING</span> and surfaced in
              Pending Fees.
            </p>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="31"
                value={dueDayInput}
                onChange={(e) => setDueDayInput(e.target.value)}
                className="w-20 px-3 py-2 rounded-xl eb-input text-sm font-mono"
              />
              <button
                type="submit"
                disabled={savingDueDay}
                className="flex-1 px-3 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingDueDay ? 'Saving...' : 'Update Day'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* E. Individual Student Fee Details Modal */}
      {(detailStudent || detailLoading) && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Student Fee Details"
        >
          <div className="w-full max-w-xl eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0284C7] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div>
                <h3 className="font-display font-bold text-base">
                  Individual Student Fee Details
                </h3>
                {detailStudent && (
                  <p className="text-xs text-blue-100/85">
                    {detailStudent.fullName} · {detailStudent.studentCode} ·{' '}
                    {detailStudent.className}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailStudent(null)}
                aria-label="Close student fee details"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading && !detailStudent ? (
              <div className="p-8 text-center text-sm text-blue-200/80">
                Loading student fee details...
              </div>
            ) : detailStudent ? (
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl eb-card-soft p-3">
                    <div className="text-blue-200/70">Student Name</div>
                    <div className="font-bold text-white mt-0.5">{detailStudent.fullName}</div>
                  </div>
                  <div className="rounded-xl eb-card-soft p-3">
                    <div className="text-blue-200/70">Student ID / Class</div>
                    <div className="font-mono font-bold text-sky-300 mt-0.5">
                      {detailStudent.studentCode} · {detailStudent.className}
                    </div>
                  </div>
                  <div className="rounded-xl eb-card-soft p-3">
                    <div className="text-sky-300">Selected Month</div>
                    <div className="font-bold text-white mt-0.5">
                      {formatMonthYearLabel(detailStudent.selectedMonth)}
                    </div>
                  </div>
                  <div className="rounded-xl eb-card-soft p-3">
                    <div className="text-sky-300">Payment Status</div>
                    <div className="mt-1">
                      <span
                        className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-md ${getStatusBadgeClasses(
                          detailStudent.paymentStatus
                        )}`}
                      >
                        {detailStudent.paymentStatus}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl eb-card-soft p-4 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-blue-200/80">Monthly Fee Amount:</span>
                    <span className="font-mono font-bold text-white">
                      {formatCurrencyPKR(detailStudent.monthlyFee)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-200/80">
                      Previously Paid Amount (prior months):
                    </span>
                    <span className="font-mono font-semibold text-blue-100">
                      {formatCurrencyPKR(detailStudent.previouslyPaidAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-blue-200/80">Current Month Paid Amount:</span>
                    <span className="font-mono font-semibold text-emerald-300">
                      {formatCurrencyPKR(detailStudent.currentMonthPaidAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-blue-500/25">
                    <span className="font-semibold text-white">
                      Remaining Pending Fee ({formatMonthYearLabel(detailStudent.selectedMonth)}):
                    </span>
                    <span className="font-mono font-bold text-rose-300">
                      {formatCurrencyPKR(detailStudent.remainingPendingFee)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-semibold text-white">Total Outstanding Fee:</span>
                    <span className="font-mono font-bold text-amber-300">
                      {formatCurrencyPKR(detailStudent.totalOutstandingFee)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const sid = detailStudent.studentId;
                      setDetailStudent(null);
                      setHistoryStudentId(sid);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5" />
                    Full Payment History
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailStudent(null)}
                      className="px-4 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                    >
                      Close
                    </button>
                    {detailStudent.remainingPendingFee > 0 && (
                      <button
                        type="button"
                        onClick={() => openCollectModal(detailStudent)}
                        className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        Collect Fee
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* F. Collect Fee Modal */}
      {collectTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Collect Monthly Fee"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0284C7] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div>
                <h3 className="font-display font-bold text-base">Collect Monthly Fee</h3>
                <p className="text-xs text-blue-100/85">
                  {collectTarget.fullName} ({collectTarget.studentCode}) ·{' '}
                  {formatMonthYearLabel(selectedMonth)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                aria-label="Close collect fee modal"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCollection} className="p-5 space-y-4">
              <div className="rounded-xl eb-card-soft p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Monthly Fee:</span>
                  <span className="font-mono font-semibold text-white">
                    {formatCurrencyPKR(collectTarget.monthlyFee)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Paid for {selectedMonth}:</span>
                  <span className="font-mono text-emerald-300">
                    {formatCurrencyPKR(collectTarget.currentMonthPaidAmount)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-blue-500/25">
                  <span className="font-semibold text-white">Remaining Pending Fee:</span>
                  <span className="font-mono font-bold text-rose-300">
                    {formatCurrencyPKR(collectTarget.remainingPendingFee)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1">
                    Payment Amount (PKR)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max={collectTarget.remainingPendingFee}
                    step="1"
                    required
                    value={collectAmount}
                    onChange={(e) => setCollectAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl eb-input font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={collectDate}
                    onChange={(e) => setCollectDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl eb-input font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Payment Method
                </label>
                <select
                  value={collectMethod}
                  onChange={(e) => setCollectMethod(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method} className="bg-[#071128] text-white">
                      {method}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Optional Note
                </label>
                <input
                  type="text"
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  placeholder="Receipt remark (optional)"
                  className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCollectTarget(null)}
                  className="px-4 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={collecting}
                  className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {collecting ? 'Confirming...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admission Fee Collection Modal */}
      {admissionModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Admission Fee"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0284C7] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div>
                <h3 className="font-display font-bold text-base">Record Admission Fee</h3>
                <p className="text-xs text-blue-100/85">All amounts in Pakistani Rupees (PKR)</p>
              </div>
              <button
                type="button"
                onClick={() => setAdmissionModalOpen(false)}
                aria-label="Close admission payment modal"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRecordAdmissionPayment} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Select Student
                </label>
                <select
                  required
                  value={admStudentId}
                  onChange={(e) => setAdmStudentId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
                >
                  {activeStudents.map((s) => (
                    <option key={s.id} value={s.id} className="bg-[#071128] text-white">
                      {s.full_name} ({s.student_code}) · {s.class_name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1">
                    Amount (PKR)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={admAmount}
                    onChange={(e) => setAdmAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl eb-input font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={admDate}
                    onChange={(e) => setAdmDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl eb-input font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Payment Method
                </label>
                <select
                  value={admMethod}
                  onChange={(e) => setAdmMethod(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method} className="bg-[#071128] text-white">
                      {method}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">Note</label>
                <input
                  type="text"
                  value={admNotes}
                  onChange={(e) => setAdmNotes(e.target.value)}
                  placeholder="Optional remark"
                  className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdmissionModalOpen(false)}
                  className="px-4 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAdm || !admStudentId}
                  className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {savingAdm ? 'Saving...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Payment Receipt Modal */}
      {receiptData && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Fee Payment Receipt"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0284C7] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div className="flex items-center gap-2">
                <Receipt className="w-5 h-5 text-sky-200" />
                <div>
                  <h3 className="font-display font-bold text-base">Official Fee Receipt</h3>
                  <p className="font-mono text-xs text-sky-100">{receiptData.receiptNo}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReceiptData(null)}
                aria-label="Close receipt"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="text-center border-b border-dashed border-blue-500/30 pb-3">
                <div className="font-display font-bold text-sm text-white">TALENT ACADEMY</div>
                <div className="text-blue-200/75">Authorized Fee Payment Voucher</div>
              </div>

              <div className="space-y-2">
                <div className="flex justify-between">
                  <span className="text-blue-200/70">Student Name:</span>
                  <span className="font-semibold text-white">{receiptData.studentName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/70">Student ID:</span>
                  <span className="font-mono font-semibold text-sky-300">
                    {receiptData.studentCode}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/70">Class:</span>
                  <span className="font-semibold text-white">{receiptData.className}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/70">Category / Month:</span>
                  <span className="font-mono font-semibold text-white">
                    {receiptData.paymentType === 'ADMISSION'
                      ? 'Admission Fee'
                      : receiptData.feeMonth
                      ? formatMonthYearLabel(receiptData.feeMonth)
                      : 'Monthly Fee'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/70">Payment Date:</span>
                  <span className="font-mono text-blue-100">{receiptData.paymentDate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/70">Payment Method:</span>
                  <span className="font-semibold text-sky-300">{receiptData.paymentMethod}</span>
                </div>
                {receiptData.notes && (
                  <div className="flex justify-between">
                    <span className="text-blue-200/70">Notes:</span>
                    <span className="text-slate-200">{receiptData.notes}</span>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 p-3.5 flex items-center justify-between">
                <span className="font-bold text-emerald-200">Amount Received:</span>
                <span className="font-mono text-lg font-bold text-emerald-300 tabular-nums">
                  {formatCurrencyPKR(receiptData.amount)}
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print Receipt
                </button>
                <button
                  type="button"
                  onClick={() => setReceiptData(null)}
                  className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <StudentFeeHistoryModal
        studentId={historyStudentId}
        onClose={() => setHistoryStudentId(null)}
      />
    </div>
  );
};
