import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, CreditCard, History, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrencyPKR, formatDisplayDate, getKarachiToday } from '../lib/timezone';
import type { TestDuesEntityType, TestUserDetailResponse } from '../types';

export interface TestDuesTargetRef {
  entityType: TestDuesEntityType;
  entityId: number;
}

interface TestUserHistoryModalProps {
  target: TestDuesTargetRef | null;
  onClose: () => void;
  onPaymentRecorded?: () => Promise<void> | void;
}

export const TestUserHistoryModal: React.FC<TestUserHistoryModalProps> = ({
  target,
  onClose,
  onPaymentRecorded,
}) => {
  const [data, setData] = useState<TestUserDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [payCycleId, setPayCycleId] = useState<number | null>(null);
  const [payPeriodKey, setPayPeriodKey] = useState<string>('');
  const [payMaxAmount, setPayMaxAmount] = useState<number>(0);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getKarachiToday());
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!target) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<TestUserDetailResponse>(
        `/api/test-users/${target.entityId}?entityType=${encodeURIComponent(target.entityType)}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student Test Dues history.');
    } finally {
      setLoading(false);
    }
  }, [target]);

  useEffect(() => {
    if (target) {
      setSuccessMsg(null);
      setPayCycleId(null);
      loadDetail();
    } else {
      setData(null);
    }
  }, [target, loadDetail]);

  if (!target) return null;

  const openCyclePay = (cycleId: number, periodKey: string, remaining: number) => {
    setPayCycleId(cycleId);
    setPayPeriodKey(periodKey);
    setPayMaxAmount(remaining);
    setPayAmount(String(remaining));
    setPayDate(getKarachiToday());
    setPayMethod('Cash');
    setPayNotes('');
    setSuccessMsg(null);
    setError(null);
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data || !payCycleId) return;
    setPayBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const idempotencyKey = `tu-modal-${data.entityType}-${data.entityId}-${payCycleId}-${payAmount}-${Date.now()}`;
      const res = await apiFetch<{
        receipt: { receiptNo: string; amount: number; periodKey: string };
        nextDueDate: string | null;
      }>('/api/test-dues/payments', {
        method: 'POST',
        body: JSON.stringify({
          entityType: data.entityType,
          entityId: data.entityId,
          cycleId: payCycleId,
          amount: Number(payAmount),
          paymentDate: payDate,
          paymentMethod: payMethod,
          notes: payNotes,
          idempotencyKey,
        }),
      });
      setPayCycleId(null);
      setSuccessMsg(
        `Receipt ${res.receipt.receiptNo} recorded (${formatCurrencyPKR(res.receipt.amount)} for ${
          res.receipt.periodKey
        }).${res.nextDueDate ? ` Next due date: ${res.nextDueDate}.` : ''}`
      );
      await loadDetail();
      await onPaymentRecorded?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record Test Dues payment.');
    } finally {
      setPayBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Student Test Dues and Payment History"
    >
      <div className="w-full max-w-4xl eb-modal rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="bg-gradient-to-r from-[#0B1F4E] via-[#1D4ED8] to-[#0284C7] border-b border-blue-400/30 text-white px-6 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-black/30 border border-blue-300/35 flex items-center justify-center shrink-0">
              <History className="w-5 h-5 text-sky-300" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-base truncate">
                {data ? `${data.testUser.fullName} — Test Dues & Payment History` : 'Test Dues History'}
              </h3>
              {data && (
                <p className="text-xs text-blue-100/85 truncate">
                  {data.testUser.testUserCode} · Father: {data.testUser.fatherName} ·{' '}
                  {data.testUser.className} ·{' '}
                  {data.testUser.duesFrequency === 'MONTHLY'
                    ? 'Monthly Dues'
                    : data.testUser.duesFrequency === 'YEARLY'
                    ? 'Yearly Dues'
                    : `Custom (Every ${data.testUser.customIntervalDays || 30} days)`}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history modal"
            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {loading && !data ? (
            <div className="py-10 text-center text-sm text-blue-200/80">
              Loading student Test Dues schedule and payment receipts...
            </div>
          ) : error && !data ? (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2.5 text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          ) : data ? (
            <>
              {error && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 flex items-center gap-2 text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3 flex items-center gap-2 text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="eb-card-soft rounded-xl p-3.5">
                  <div className="text-[11px] text-blue-200/75">Contact &amp; Admitted</div>
                  <div className="mt-1 font-mono font-bold text-white">
                    {data.testUser.contactNumber}
                  </div>
                  <div className="text-[11px] text-blue-200/70 mt-0.5 font-mono">
                    {formatDisplayDate(data.testUser.admissionDate)}
                  </div>
                </div>

                <div className="eb-card-soft rounded-xl p-3.5">
                  <div className="text-[11px] text-blue-200/75">Test Dues Fee &amp; Next Due</div>
                  <div className="mt-1 font-mono font-bold text-sky-300 tabular-nums">
                    {formatCurrencyPKR(data.testUser.feeAmount)}
                  </div>
                  <div className="text-[11px] text-blue-200/75 mt-0.5 font-mono">
                    Due: {data.summary.nextDueDate}
                  </div>
                </div>

                <div className="eb-card-soft rounded-xl p-3.5">
                  <div className="text-[11px] text-blue-200/75">Current Status</div>
                  <div
                    className={`mt-1 font-display font-bold text-base ${
                      data.summary.paymentStatus === 'PAID'
                        ? 'text-emerald-300'
                        : 'text-amber-300'
                    }`}
                  >
                    {data.summary.paymentStatus}
                  </div>
                  <div className="text-[11px] text-blue-200/70 mt-0.5">
                    Month: {data.summary.thisMonthStatus}
                  </div>
                </div>

                <div className="eb-card-soft rounded-xl p-3.5">
                  <div className="text-[11px] text-blue-200/75">Overdue / Total Paid</div>
                  <div className="mt-1 font-mono font-bold text-rose-300 tabular-nums">
                    {formatCurrencyPKR(data.summary.pendingAmount)}
                  </div>
                  <div className="text-[11px] text-emerald-300 mt-0.5 font-mono tabular-nums">
                    Paid: {formatCurrencyPKR(data.summary.totalPaidLifetime)}
                  </div>
                </div>
              </div>

              {payCycleId && (
                <form
                  onSubmit={handlePaySubmit}
                  className="eb-card-bright rounded-xl p-4 space-y-3 border border-sky-400/40"
                >
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-white flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-sky-300" />
                      <span>
                        Record Payment for Period {payPeriodKey} (Remaining:{' '}
                        <span className="font-mono text-rose-300">
                          {formatCurrencyPKR(payMaxAmount)}
                        </span>
                        )
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPayCycleId(null)}
                      className="text-blue-200 hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] text-blue-200 mb-1">Amount (PKR)</label>
                      <input
                        type="number"
                        min="1"
                        max={payMaxAmount}
                        step="1"
                        required
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg eb-input font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-blue-200 mb-1">Payment Date</label>
                      <input
                        type="date"
                        required
                        value={payDate}
                        onChange={(e) => setPayDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg eb-input font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-blue-200 mb-1">Method</label>
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg eb-input text-xs"
                      >
                        <option value="Cash">Cash</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="JazzCash">JazzCash</option>
                        <option value="Easypaisa">Easypaisa</option>
                        <option value="Cheque">Cheque</option>
                        <option value="Online">Online</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-blue-200 mb-1">Notes</label>
                      <input
                        type="text"
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                        placeholder="Optional note"
                        className="w-full px-3 py-2 rounded-lg eb-input text-xs"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={payBusy}
                      className="px-4 py-2 rounded-lg eb-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {payBusy ? 'Saving...' : 'Confirm Payment'}
                    </button>
                  </div>
                </form>
              )}

              <div className="space-y-2">
                <h4 className="font-display font-bold text-sm text-white">
                  Test Dues Schedule (
                  {data.testUser.duesFrequency === 'MONTHLY'
                    ? 'Monthly'
                    : data.testUser.duesFrequency === 'YEARLY'
                    ? 'Yearly'
                    : `Custom Every ${data.testUser.customIntervalDays || 30} Days`}
                  )
                </h4>
                <div className="rounded-xl border border-blue-500/25 overflow-x-auto bg-[#040917]/55">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-blue-950/55 border-b border-blue-500/25 text-blue-200 font-semibold">
                        <th className="py-2.5 px-3">Cycle</th>
                        <th className="py-2.5 px-3">Period</th>
                        <th className="py-2.5 px-3">Due Date</th>
                        <th className="py-2.5 px-3 text-right">Due Amount</th>
                        <th className="py-2.5 px-3 text-right">Paid</th>
                        <th className="py-2.5 px-3 text-right">Remaining</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-500/15">
                      {data.cycles.map((c) => (
                        <tr key={c.id} className="hover:bg-blue-950/30">
                          <td className="py-2.5 px-3 font-mono text-blue-200/80">#{c.cycleIndex}</td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-white">{c.periodKey}</td>
                          <td className="py-2.5 px-3 font-mono text-blue-100">{c.dueDate}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-100">
                            {formatCurrencyPKR(c.amountDue)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-300">
                            {formatCurrencyPKR(c.amountPaid)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-rose-300">
                            {formatCurrencyPKR(c.remainingAmount)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold">
                            {c.status === 'PAID' ? (
                              <span className="text-emerald-300">PAID</span>
                            ) : c.isOverdue ? (
                              <span className="text-rose-300">
                                OVERDUE{c.amountPaid > 0 ? ' (PARTIAL)' : ''}
                              </span>
                            ) : c.isDueToday ? (
                              <span className="text-amber-300">DUE TODAY</span>
                            ) : (
                              <span className="text-sky-300">UPCOMING</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {c.status !== 'PAID' ? (
                              <button
                                type="button"
                                onClick={() => openCyclePay(c.id, c.periodKey, c.remainingAmount)}
                                className="px-2.5 py-1 rounded-lg eb-btn-primary text-[11px] font-semibold cursor-pointer"
                              >
                                Record Payment
                              </button>
                            ) : (
                              <span className="font-mono text-[11px] text-blue-200/70">
                                {c.paidAt || 'Paid'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="font-display font-bold text-sm text-white">
                  Complete Payment History ({data.payments.length})
                </h4>
                {data.payments.length === 0 ? (
                  <div className="rounded-xl border border-blue-500/20 p-4 text-blue-200/75 bg-[#040917]/40">
                    No Test Dues payments recorded for this student yet.
                  </div>
                ) : (
                  <div className="rounded-xl border border-blue-500/25 overflow-x-auto bg-[#040917]/55">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-blue-950/55 border-b border-blue-500/25 text-blue-200 font-semibold">
                          <th className="py-2.5 px-3">Receipt No</th>
                          <th className="py-2.5 px-3">Billing Period</th>
                          <th className="py-2.5 px-3">Payment Date</th>
                          <th className="py-2.5 px-3">Method</th>
                          <th className="py-2.5 px-3 text-right">Amount Paid</th>
                          <th className="py-2.5 px-3">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-blue-500/15">
                        {data.payments.map((p) => (
                          <tr key={p.id} className="hover:bg-blue-950/30">
                            <td className="py-2.5 px-3 font-mono font-semibold text-sky-300">
                              {p.receiptNo}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-white">{p.periodKey}</td>
                            <td className="py-2.5 px-3 font-mono text-blue-100">{p.paymentDate}</td>
                            <td className="py-2.5 px-3 text-blue-200">{p.paymentMethod}</td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-emerald-300">
                              {formatCurrencyPKR(p.amount)}
                            </td>
                            <td className="py-2.5 px-3 text-blue-200/75">{p.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
