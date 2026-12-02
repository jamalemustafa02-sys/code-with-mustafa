import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  CreditCard,
  History,
  Lock,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiFetch,
  getDailySummaryToken,
  getTestDuesToken,
  setTestDuesToken,
} from '../lib/api';
import { formatCurrencyPKR, getKarachiToday } from '../lib/timezone';
import type {
  ClassSummaryCard,
  TestDuesPendingItem,
  TestDuesPendingResponse,
  TestDuesRemovalMode,
} from '../types';
import { TestDuesLockGate } from './TestDuesLockGate';
import { TestUserHistoryModal, type TestDuesTargetRef } from './TestUserHistoryModal';

interface TestDuesPendingViewProps {
  classes: ClassSummaryCard[];
  onAuthStateChange?: () => void;
}

export const TestDuesPendingView: React.FC<TestDuesPendingViewProps> = ({
  classes,
  onAuthStateChange,
}) => {
  const [unlocked, setUnlocked] = useState(
    Boolean(getTestDuesToken() || getDailySummaryToken())
  );

  const [data, setData] = useState<TestDuesPendingResponse | null>(null);
  const [classId, setClassId] = useState('ALL');
  const [frequency, setFrequency] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [payingItem, setPayingItem] = useState<TestDuesPendingItem | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getKarachiToday());
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  const [removingItem, setRemovingItem] = useState<TestDuesPendingItem | null>(null);
  const [removeMode, setRemoveMode] = useState<TestDuesRemovalMode>('CURRENT_MONTH');
  const [reshowDate, setReshowDate] = useState(getKarachiToday());
  const [removePassword, setRemovePassword] = useState('');
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const [historyTarget, setHistoryTarget] = useState<TestDuesTargetRef | null>(null);

  const handleLockedError = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && (err.code === 'TEST_DUES_LOCKED' || err.status === 403)) {
        setTestDuesToken(null);
        setUnlocked(false);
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
      const qs = new URLSearchParams({ classId, frequency, search });
      const res = await apiFetch<TestDuesPendingResponse>(
        `/api/test-dues/pending?${qs.toString()}`
      );
      setData(res);
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to load pending test dues.');
    } finally {
      setLoading(false);
    }
  }, [unlocked, classId, frequency, search, handleLockedError]);

  useEffect(() => {
    if (unlocked) {
      loadPending();
    }
  }, [unlocked, loadPending]);

  const handleLock = async () => {
    await apiFetch('/api/auth/test-dues/lock', { method: 'POST' }).catch(() => {});
    setTestDuesToken(null);
    setUnlocked(false);
    setData(null);
    onAuthStateChange?.();
  };

  if (!unlocked) {
    return (
      <TestDuesLockGate
        sectionName="Test Dues Pending"
        onUnlocked={() => {
          setUnlocked(true);
          onAuthStateChange?.();
        }}
      />
    );
  }

  const effectiveClasses =
    classes.length > 0
      ? classes.map((c) => ({ classId: c.classId, className: c.className }))
      : data?.classes || [];

  const openPaymentModal = (item: TestDuesPendingItem) => {
    setPayingItem(item);
    setPayAmount(String(item.pendingAmount));
    setPayDate(getKarachiToday());
    setPayMethod('Cash');
    setPayNotes('');
    setError(null);
    setSuccessMsg(null);
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingItem) return;
    setPayBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const idempotencyKey = `td-pending-${payingItem.entityType}-${payingItem.entityId}-${payingItem.cycleId}-${payAmount}-${Date.now()}`;
      const res = await apiFetch<{
        receipt: { receiptNo: string; studentName: string; periodKey: string };
        cycleCompleted: boolean;
        nextDueDate: string | null;
      }>('/api/test-dues/payments', {
        method: 'POST',
        body: JSON.stringify({
          entityType: payingItem.entityType,
          entityId: payingItem.entityId,
          testUserId: payingItem.testUserId,
          cycleId: payingItem.cycleId,
          amount: Number(payAmount),
          paymentDate: payDate,
          paymentMethod: payMethod,
          notes: payNotes,
          idempotencyKey,
        }),
      });
      setSuccessMsg(
        `Recorded ${formatCurrencyPKR(Number(payAmount))} (${res.receipt.receiptNo}) for ${
          res.receipt.studentName
        } · Period ${res.receipt.periodKey}.${
          res.cycleCompleted && res.nextDueDate
            ? ` Removed from pending & scheduled next due on ${res.nextDueDate}.`
            : ''
        }`
      );
      setPayingItem(null);
      await loadPending();
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to record Test Dues payment.');
    } finally {
      setPayBusy(false);
    }
  };

  const openRemoveModal = (item: TestDuesPendingItem) => {
    setRemovingItem(item);
    setRemoveMode('CURRENT_MONTH');
    setReshowDate(getKarachiToday());
    setRemovePassword('');
    setRemoveError(null);
  };

  const handleConfirmRemove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!removingItem) return;
    setRemoveError(null);

    if (removeMode === 'CUSTOM_DATE' && !reshowDate) {
      setRemoveError('Please select a valid Custom Date to hide dues until.');
      return;
    }

    setRemoveBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        '/api/test-dues/pending/remove',
        {
          method: 'POST',
          body: JSON.stringify({
            entityType: removingItem.entityType,
            entityId: removingItem.entityId,
            cycleId: removingItem.cycleId,
            password: removePassword,
            mode: removeMode,
            reshowDate: removeMode === 'CUSTOM_DATE' ? reshowDate : undefined,
          }),
        }
      );
      setSuccessMsg(res.message);
      setRemovingItem(null);
      setRemovePassword('');
      await loadPending();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'TEST_DUES_LOCKED') {
        handleLockedError(err);
        return;
      }
      setRemoveError(
        err instanceof Error
          ? err.message
          : 'Authorization failed or unable to hide pending entry.'
      );
    } finally {
      setRemoveBusy(false);
    }
  };

  const formatFreqText = (item: TestDuesPendingItem) => {
    if (item.duesFrequency === 'YEARLY') return 'Yearly';
    if (item.duesFrequency === 'CUSTOM') {
      return `Every ${item.customIntervalDays || 30}d`;
    }
    return 'Monthly';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/35 text-rose-300 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">Test Dues Pending</h2>
            <p className="text-xs text-blue-200/80">
              Automatically displays students whose monthly, yearly, or custom due date has passed
              unpaid (Asia/Karachi: {data?.todayDate || getKarachiToday()})
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLock}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer self-start sm:self-auto"
        >
          <Lock className="w-3.5 h-3.5 text-amber-300" />
          Lock Section
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl eb-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-300">Pending Students</span>
            <Wallet className="w-4 h-4 text-rose-300" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-rose-300 tabular-nums">
            {data?.totalPendingStudents ?? 0}
          </div>
          <p className="text-xs text-blue-200/75 mt-1">
            Out of {data?.totalActiveTestUsers ?? 0} active students
          </p>
        </div>

        <div className="rounded-2xl eb-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-300">Overdue Due Cycles</span>
            <Clock className="w-4 h-4 text-amber-300" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-amber-300 tabular-nums">
            {data?.totalOverdueItems ?? 0}
          </div>
          <p className="text-xs text-blue-200/75 mt-1">
            Upcoming dues not yet past due date stay hidden here
          </p>
        </div>

        <div className="rounded-2xl eb-card-bright p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-300">Total Pending Amount</span>
            <CreditCard className="w-4 h-4 text-sky-300" />
          </div>
          <div className="mt-2 font-display text-3xl font-bold text-white font-mono tabular-nums">
            {formatCurrencyPKR(data?.totalPendingAmount ?? 0)}
          </div>
          <p className="text-xs text-blue-200/75 mt-1">
            Overdue balance tracked permanently until payment
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="eb-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Search Student / Father / Contact
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, Father name, Student ID, or phone"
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
            {effectiveClasses.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.className}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Filter by Frequency
          </label>
          <select
            value={frequency}
            onChange={(e) => setFrequency(e.target.value)}
            className="w-full px-3 py-2 rounded-xl eb-input text-sm"
          >
            <option value="ALL">All Frequencies</option>
            <option value="MONTHLY">Monthly Dues</option>
            <option value="YEARLY">Yearly Dues</option>
            <option value="CUSTOM">Custom Day Interval</option>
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

      {/* Pending Table */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-blue-200/80">
            Checking student due dates against Asia/Karachi calendar...
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-emerald-300">
              No overdue Test Dues pending for the selected filter.
            </p>
            <p className="text-xs text-blue-200/75">
              Students whose due date is still in the future or hidden by administrator override
              stay hidden until due.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-950/55 border-b border-blue-500/25 font-semibold text-blue-200">
                  <th className="py-3 px-3.5">Student Name</th>
                  <th className="py-3 px-3.5">Father Name</th>
                  <th className="py-3 px-3.5">Class</th>
                  <th className="py-3 px-3.5">Contact Number</th>
                  <th className="py-3 px-3.5 text-right">Pending Amount</th>
                  <th className="py-3 px-3.5">Due Date</th>
                  <th className="py-3 px-3.5">Pending Status</th>
                  <th className="py-3 px-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-500/15">
                {data.items.map((item) => (
                  <tr
                    key={`${item.entityType}-${item.entityId}-${item.cycleId}`}
                    className="hover:bg-blue-950/35 transition-colors"
                  >
                    <td className="py-3 px-3.5">
                      <button
                        type="button"
                        onClick={() =>
                          setHistoryTarget({
                            entityType: item.entityType,
                            entityId: item.entityId,
                          })
                        }
                        className="text-left font-semibold text-white hover:text-sky-300 transition-colors cursor-pointer"
                      >
                        {item.studentName}
                      </button>
                      <div className="text-[11px] text-blue-200/70">
                        {item.studentCode} · {formatFreqText(item)} · {item.periodKey}
                      </div>
                    </td>
                    <td className="py-3 px-3.5 text-blue-100">{item.fatherName}</td>
                    <td className="py-3 px-3.5 text-sky-200 font-medium">{item.className}</td>
                    <td className="py-3 px-3.5 font-mono text-blue-200/85">
                      {item.contactNumber}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-bold tabular-nums text-rose-300">
                      {formatCurrencyPKR(item.pendingAmount)}
                      {item.amountPaid > 0 && (
                        <div className="text-[10px] font-normal text-emerald-300">
                          Paid {formatCurrencyPKR(item.amountPaid)} of{' '}
                          {formatCurrencyPKR(item.amountDue)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5 font-mono text-blue-100">
                      {item.dueDate}
                      <div className="text-[10px] text-rose-300/85">
                        {item.overdueDays} day{item.overdueDays === 1 ? '' : 's'} overdue
                      </div>
                    </td>
                    <td className="py-3 px-3.5">
                      <span
                        className={`font-semibold ${
                          item.pendingStatus === 'PARTIALLY PAID'
                            ? 'text-amber-300'
                            : 'text-rose-300'
                        }`}
                      >
                        {item.pendingStatus}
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
                          onClick={() => openRemoveModal(item)}
                          title="Remove from Pending List (Password Required)"
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-rose-200 hover:bg-rose-500/25 font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3 h-3" />
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setHistoryTarget({
                              entityType: item.entityType,
                              entityId: item.entityId,
                            })
                          }
                          title="View Student Test Dues History"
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

      {/* Record Payment Modal */}
      {payingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Record Test Dues Payment"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#5B21B6] via-[#1D4ED8] to-[#0891B2] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div>
                <h3 className="font-display font-bold text-base">Record Test Dues Payment</h3>
                <p className="text-xs text-blue-100/85">
                  {payingItem.studentName} ({payingItem.className}) · Period {payingItem.periodKey}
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
                  <span className="text-blue-200/75">Cycle Due Amount:</span>
                  <span className="font-mono font-semibold text-white">
                    {formatCurrencyPKR(payingItem.amountDue)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Already Paid:</span>
                  <span className="font-mono text-emerald-300">
                    {formatCurrencyPKR(payingItem.amountPaid)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-blue-500/25">
                  <span className="font-semibold text-white">Pending Balance:</span>
                  <span className="font-mono font-bold text-rose-300">
                    {formatCurrencyPKR(payingItem.pendingAmount)}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Amount Received (PKR)
                </label>
                <input
                  type="number"
                  min="1"
                  max={payingItem.pendingAmount}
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

      {/* Administrator 3-Mode Removal Modal */}
      {removingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Remove Pending Test Dues Entry"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#881337] via-[#7C3AED] to-[#1D4ED8] text-white px-5 py-4 flex items-center justify-between border-b border-rose-300/25">
              <div>
                <h3 className="font-display font-bold text-base">Remove Pending Test Dues</h3>
                <p className="text-xs text-blue-100/85">
                  {removingItem.studentName} ({removingItem.className}) ·{' '}
                  {formatCurrencyPKR(removingItem.pendingAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRemovingItem(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmRemove} className="p-5 space-y-4">
              <div className="rounded-xl bg-blue-950/55 border border-blue-400/25 p-3 text-[11px] text-blue-100/90 leading-relaxed">
                Non-destructive hide only: Student admission, attendance history, and past payment
                receipts are never deleted.
              </div>

              {removeError && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{removeError}</span>
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-blue-200">
                  Removal Duration Mode *
                </label>

                <label className="flex items-start gap-2.5 p-2.5 rounded-xl eb-card-soft cursor-pointer">
                  <input
                    type="radio"
                    name="removeMode"
                    value="CURRENT_MONTH"
                    checked={removeMode === 'CURRENT_MONTH'}
                    onChange={() => setRemoveMode('CURRENT_MONTH')}
                    className="mt-0.5 accent-blue-500"
                  />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Remove from Current Month / Period
                    </div>
                    <div className="text-[11px] text-blue-200/75">
                      Hides cycle {removingItem.periodKey}. Student reappears automatically on the
                      next unpaid cycle.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 rounded-xl eb-card-soft cursor-pointer">
                  <input
                    type="radio"
                    name="removeMode"
                    value="CURRENT_YEAR"
                    checked={removeMode === 'CURRENT_YEAR'}
                    onChange={() => setRemoveMode('CURRENT_YEAR')}
                    className="mt-0.5 accent-blue-500"
                  />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Hide for Entire Current Year ({getKarachiToday().slice(0, 4)})
                    </div>
                    <div className="text-[11px] text-blue-200/75">
                      Hides pending entries for the rest of this year; reappears next calendar year
                      if still unpaid.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 p-2.5 rounded-xl eb-card-soft cursor-pointer">
                  <input
                    type="radio"
                    name="removeMode"
                    value="CUSTOM_DATE"
                    checked={removeMode === 'CUSTOM_DATE'}
                    onChange={() => setRemoveMode('CUSTOM_DATE')}
                    className="mt-0.5 accent-blue-500"
                  />
                  <div className="flex-1">
                    <div className="text-xs font-semibold text-white">
                      Hide Until Custom Date
                    </div>
                    <div className="text-[11px] text-blue-200/75">
                      Hidden through selected date; reappears automatically once that date passes
                      unpaid.
                    </div>
                    {removeMode === 'CUSTOM_DATE' && (
                      <input
                        type="date"
                        required
                        min={getKarachiToday()}
                        value={reshowDate}
                        onChange={(e) => setReshowDate(e.target.value)}
                        className="mt-2 w-full px-3 py-2 rounded-lg eb-input text-xs font-mono"
                      />
                    )}
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Administrator Password Confirmation *
                </label>
                <input
                  type="password"
                  required
                  value={removePassword}
                  onChange={(e) => setRemovePassword(e.target.value)}
                  placeholder="Enter administrator password"
                  className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRemovingItem(null)}
                  className="px-4 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={removeBusy}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-rose-600 to-violet-600 text-white border border-rose-300/35 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {removeBusy ? 'Verifying...' : 'Confirm Remove'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TestUserHistoryModal
        target={historyTarget}
        onClose={() => setHistoryTarget(null)}
        onPaymentRecorded={loadPending}
      />
    </div>
  );
};
