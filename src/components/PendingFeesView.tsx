import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  History,
  Lock,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedFile,
  getFinancialToken,
  setFinancialToken,
} from '../lib/api';
import { formatCurrencyPKR, getKarachiToday } from '../lib/timezone';
import type { ClassSummaryCard, PendingFeeItem, PendingFeesResponse } from '../types';
import { FinancialLockGate } from './FinancialLockGate';
import { StudentFeeHistoryModal } from './StudentFeeHistoryModal';

interface PendingFeesViewProps {
  classes: ClassSummaryCard[];
  onPaymentRecorded: () => Promise<void>;
  onAuthStateChange?: () => void;
}

export const PendingFeesView: React.FC<PendingFeesViewProps> = ({
  classes,
  onPaymentRecorded,
  onAuthStateChange,
}) => {
  const [unlocked, setUnlocked] = useState(Boolean(getFinancialToken()));

  const [data, setData] = useState<PendingFeesResponse | null>(null);
  const [classId, setClassId] = useState('ALL');
  const [feeMonth, setFeeMonth] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Payment modal for a specific pending row
  const [payingItem, setPayingItem] = useState<PendingFeeItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getKarachiToday());
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  // Student history modal
  const [historyStudentId, setHistoryStudentId] = useState<number | null>(null);

  const handleLockedResponse = useCallback(
    (err: unknown): boolean => {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'FINANCIAL_LOCKED') {
        setFinancialToken(null);
        setUnlocked(false);
        setData(null);
        onAuthStateChange?.();
        return true;
      }
      return false;
    },
    [onAuthStateChange]
  );

  const loadPending = useCallback(async () => {
    if (!unlocked) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ classId, feeMonth, search });
      const res = await apiFetch<PendingFeesResponse>(`/api/fees/pending?${qs.toString()}`);
      setData(res);
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Unable to load pending fees.');
      }
    } finally {
      setLoading(false);
    }
  }, [unlocked, classId, feeMonth, search, handleLockedResponse]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  const handleManualLock = async () => {
    await apiFetch('/api/auth/financial/lock', { method: 'POST' }).catch(() => {});
    setFinancialToken(null);
    setUnlocked(false);
    setData(null);
    onAuthStateChange?.();
  };

  if (!unlocked) {
    return (
      <FinancialLockGate
        title="Pending Fees"
        description="Overdue student balances, pending amounts, and payment collection controls require administrator Lock Key verification."
        onUnlocked={() => {
          setUnlocked(true);
          onAuthStateChange?.();
        }}
      />
    );
  }

  const openPaymentModal = (item: PendingFeeItem) => {
    setPayingItem(item);
    setPayAmount(String(item.remainingAmount));
    setPayDate(getKarachiToday());
    setPayMethod('Cash');
    setPayNotes('');
    setError(null);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingItem) return;
    setPayBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const idempotencyKey = `pending-${payingItem.studentId}-${payingItem.feeMonth}-${payAmount}-${Date.now()}`;
      const res = await apiFetch<{
        ok: boolean;
        payment: { receiptNo: string; studentName: string };
      }>('/api/fees/payments', {
        method: 'POST',
        body: JSON.stringify({
          studentId: payingItem.studentId,
          paymentType: 'MONTHLY_FEE',
          feeMonth: payingItem.feeMonth,
          amount: Number(payAmount),
          paymentDate: payDate,
          paymentMethod: payMethod,
          notes: payNotes,
          idempotencyKey,
        }),
      });
      setSuccessMsg(
        `Recorded ${formatCurrencyPKR(Number(payAmount))} (${res.payment.receiptNo}) for ${
          res.payment.studentName
        } (${payingItem.feeMonth}).`
      );
      setPayingItem(null);
      await loadPending();
      await onPaymentRecorded();
    } catch (err) {
      if (!handleLockedResponse(err)) {
        setError(err instanceof Error ? err.message : 'Unable to process payment.');
      }
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/35 text-rose-300 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">PENDING FEES</h2>
            <p className="text-xs text-blue-200/80">
              Automatically identifies students overdue after their monthly due date (default:{' '}
              {data?.defaultDueDay ?? 30}th · Asia/Karachi: {data?.todayDate || getKarachiToday()})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/pending-fees?classId=${encodeURIComponent(
                  classId
                )}&feeMonth=${encodeURIComponent(feeMonth)}&search=${encodeURIComponent(
                  search
                )}&format=xlsx`,
                `talent-academy-pending-fees-${getKarachiToday()}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/pending-fees?classId=${encodeURIComponent(
                  classId
                )}&feeMonth=${encodeURIComponent(feeMonth)}&search=${encodeURIComponent(
                  search
                )}&format=csv`,
                `talent-academy-pending-fees-${getKarachiToday()}.csv`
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

      {/* KPI Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-2xl eb-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-300">Total Pending Students</span>
            <Wallet className="w-4 h-4 text-rose-300" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-rose-300 tabular-nums">
            {data?.totalPendingStudents ?? 0}
          </div>
          <p className="text-xs text-blue-200/75 mt-1">
            Students with unpaid fees past due date
          </p>
        </div>

        <div className="rounded-2xl eb-card-bright p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-300">
              Total Outstanding Fee Amount
            </span>
            <CreditCard className="w-4 h-4 text-sky-300" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-white font-mono tabular-nums">
            {formatCurrencyPKR(data?.totalOutstandingAmount ?? 0)}
          </div>
          <p className="text-xs text-blue-200/75 mt-1">
            Excludes upcoming fees not yet due &amp; never counted as collected sales
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="eb-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Search by Student Name
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, ID, or Father’s name"
              className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Filter by Class
          </label>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl eb-input text-sm"
          >
            <option value="ALL">All Classes</option>
            {classes.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.className}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Filter by Fee Month
          </label>
          <select
            value={feeMonth}
            onChange={(e) => setFeeMonth(e.target.value)}
            className="w-full px-3 py-2 rounded-xl eb-input text-sm font-mono"
          >
            <option value="ALL">All Overdue Months</option>
            {(data?.availableMonths || []).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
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

      {/* Overdue Table */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-blue-200/80">
            Calculating overdue balances from payment records...
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-emerald-300">
              No overdue pending fees found for the current filter.
            </p>
            <p className="text-xs text-blue-200/75">
              Students appear here automatically once their monthly fee due date passes with an
              unpaid balance.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-950/55 border-b border-blue-500/25 font-semibold text-blue-200">
                  <th className="py-3 px-3.5">Student ID</th>
                  <th className="py-3 px-3.5">Student Name</th>
                  <th className="py-3 px-3.5">Class</th>
                  <th className="py-3 px-3.5">Father’s Name</th>
                  <th className="py-3 px-3.5">Parent Contact</th>
                  <th className="py-3 px-3.5">Fee Month</th>
                  <th className="py-3 px-3.5">Due Date</th>
                  <th className="py-3 px-3.5 text-right">Monthly Fee</th>
                  <th className="py-3 px-3.5 text-right">Paid</th>
                  <th className="py-3 px-3.5 text-right">Remaining</th>
                  <th className="py-3 px-3.5">Status</th>
                  <th className="py-3 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-500/15">
                {data.items.map((item) => (
                  <tr
                    key={`${item.studentId}:${item.feeMonth}`}
                    className="hover:bg-blue-950/35 transition-colors"
                  >
                    <td className="py-3 px-3.5 font-mono font-semibold text-sky-300">
                      {item.studentCode}
                    </td>
                    <td className="py-3 px-3.5 font-semibold text-white">{item.studentName}</td>
                    <td className="py-3 px-3.5 text-slate-300">{item.className}</td>
                    <td className="py-3 px-3.5 text-blue-200/80">{item.fatherName}</td>
                    <td className="py-3 px-3.5 font-mono text-blue-200/80">
                      {item.parentPhone}
                    </td>
                    <td className="py-3 px-3.5 font-mono font-semibold text-white">
                      {item.feeMonth}
                    </td>
                    <td className="py-3 px-3.5 font-mono text-blue-200/80">{item.dueDate}</td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-blue-100">
                      {formatCurrencyPKR(item.monthlyFeeAmount)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums text-emerald-300">
                      {formatCurrencyPKR(item.amountPaid)}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-bold tabular-nums text-rose-300">
                      {formatCurrencyPKR(item.remainingAmount)}
                    </td>
                    <td className="py-3 px-3.5">
                      <span className="inline-block font-mono font-bold px-2 py-0.5 rounded bg-rose-500/15 border border-rose-400/35 text-rose-300">
                        {item.paymentStatus}
                      </span>
                    </td>
                    <td className="py-3 px-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openPaymentModal(item)}
                          className="px-2.5 py-1.5 rounded-lg eb-btn-primary font-semibold cursor-pointer whitespace-nowrap"
                        >
                          Record Payment
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryStudentId(item.studentId)}
                          title="Open Student Fee History"
                          className="p-1.5 rounded-lg eb-btn-secondary cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Direct Payment Modal */}
      {payingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Pending Fee Payment"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0284C7] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div>
                <h3 className="font-display font-bold text-base">Record Fee Payment</h3>
                <p className="text-xs text-blue-100/85">
                  {payingItem.studentName} ({payingItem.studentCode}) · {payingItem.feeMonth}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingItem(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitPayment} className="p-5 space-y-4">
              <div className="rounded-xl eb-card-soft p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Monthly Fee:</span>
                  <span className="font-mono font-semibold text-white">
                    {formatCurrencyPKR(payingItem.monthlyFeeAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Already Paid:</span>
                  <span className="font-mono text-emerald-300">
                    {formatCurrencyPKR(payingItem.amountPaid)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-blue-500/25">
                  <span className="font-semibold text-white">Remaining Balance:</span>
                  <span className="font-mono font-bold text-rose-300">
                    {formatCurrencyPKR(payingItem.remainingAmount)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Amount Received (supports full or partial payment)
                </label>
                <input
                  type="number"
                  min="1"
                  max={payingItem.remainingAmount}
                  step="1"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl eb-input font-mono text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl eb-input font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Easypaisa">Easypaisa</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Online">Online</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="Optional receipt note"
                  className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingItem(null)}
                  className="px-4 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={payBusy}
                  className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {payBusy ? 'Saving...' : 'Confirm Payment'}
                </button>
              </div>
            </form>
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
