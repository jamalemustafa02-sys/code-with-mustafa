import React, { useEffect, useState } from 'react';
import { Receipt, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrencyPKR } from '../lib/timezone';
import type { StudentFeeLedgerResponse } from '../types';

interface StudentFeeHistoryModalProps {
  studentId: number | null;
  onClose: () => void;
}

export const StudentFeeHistoryModal: React.FC<StudentFeeHistoryModalProps> = ({
  studentId,
  onClose,
}) => {
  const [data, setData] = useState<StudentFeeLedgerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    apiFetch<StudentFeeLedgerResponse>(`/api/fees/student/${studentId}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load fee history.'))
      .finally(() => setLoading(false));
  }, [studentId]);

  if (!studentId) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Student Fee History"
    >
      <div className="eb-modal w-full max-w-3xl max-h-[88vh] rounded-2xl flex flex-col overflow-hidden">
        <div className="bg-gradient-to-r from-[#071535] via-[#13388A] to-[#0A225A] border-b border-blue-400/30 text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-sky-300" />
            <div>
              <h3 className="font-display font-bold text-base text-white">
                {data ? `${data.student.full_name} — Fee History` : 'Student Fee History'}
              </h3>
              {data && (
                <p className="text-xs text-blue-100/80">
                  {data.student.student_code} · {data.student.class_name} · Father:{' '}
                  {data.student.father_name}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close fee history"
            className="p-1.5 rounded-lg text-blue-100 hover:bg-blue-500/25 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {loading ? (
            <div className="py-8 text-center text-sm text-blue-200/80">Loading fee ledger...</div>
          ) : error ? (
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-4 text-sm text-rose-200">
              {error}
            </div>
          ) : data ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="eb-card rounded-xl p-3.5 border-emerald-400/30">
                  <div className="text-xs text-emerald-300">Admission Paid</div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-0.5">
                    {formatCurrencyPKR(data.totalAdmissionPaid)}
                  </div>
                </div>
                <div className="eb-card rounded-xl p-3.5">
                  <div className="text-xs text-sky-300">Monthly Fees Paid</div>
                  <div className="font-mono text-lg font-bold text-white tabular-nums mt-0.5">
                    {formatCurrencyPKR(data.totalMonthlyPaid)}
                  </div>
                </div>
                <div className="eb-card-bright rounded-xl p-3.5">
                  <div className="text-xs text-blue-200">Total Collected</div>
                  <div className="font-mono text-lg font-bold text-emerald-300 tabular-nums mt-0.5">
                    {formatCurrencyPKR(data.totalPaid)}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-display font-bold text-sm text-white mb-2">
                  Monthly Fee Ledger (Asia/Karachi Due Dates)
                </h4>
                <div className="rounded-xl border border-blue-500/25 overflow-x-auto bg-blue-950/25">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-blue-950/60 border-b border-blue-500/25 text-blue-200">
                        <th className="py-2.5 px-3">Fee Month</th>
                        <th className="py-2.5 px-3">Due Date</th>
                        <th className="py-2.5 px-3 text-right">Monthly Fee</th>
                        <th className="py-2.5 px-3 text-right">Paid</th>
                        <th className="py-2.5 px-3 text-right">Remaining</th>
                        <th className="py-2.5 px-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-500/15 text-blue-100">
                      {data.monthlyLedger.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-4 px-3 text-center text-blue-200/70">
                            No monthly fee cycles elapsed since admission ({data.student.admission_date}).
                          </td>
                        </tr>
                      ) : (
                        data.monthlyLedger.map((row) => (
                          <tr key={row.feeMonth} className="hover:bg-blue-950/35 transition-colors">
                            <td className="py-2.5 px-3 font-mono font-semibold text-white">
                              {row.feeMonth}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-blue-200/80">
                              {row.dueDate}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-white">
                              {formatCurrencyPKR(row.monthlyFeeAmount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-300">
                              {formatCurrencyPKR(row.amountPaid)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-300">
                              {formatCurrencyPKR(row.remainingAmount)}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`font-mono font-bold px-2 py-0.5 rounded ${
                                  row.status === 'PAID'
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                                    : row.status === 'PENDING'
                                    ? 'bg-rose-500/15 text-rose-300 border border-rose-400/35'
                                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                                }`}
                              >
                                {row.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="font-display font-bold text-sm text-white mb-2">
                  Permanent Payment Receipts ({data.payments.length})
                </h4>
                <div className="rounded-xl border border-blue-500/25 overflow-x-auto bg-blue-950/25">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-blue-950/60 border-b border-blue-500/25 text-blue-200">
                        <th className="py-2.5 px-3">Receipt No</th>
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Type</th>
                        <th className="py-2.5 px-3">Fee Month</th>
                        <th className="py-2.5 px-3">Method</th>
                        <th className="py-2.5 px-3 text-right">Amount</th>
                        <th className="py-2.5 px-3">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-500/15 text-blue-100">
                      {data.payments.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-4 px-3 text-center text-blue-200/70">
                            No payments recorded yet.
                          </td>
                        </tr>
                      ) : (
                        data.payments.map((p) => (
                          <tr key={p.id} className="hover:bg-blue-950/35 transition-colors">
                            <td className="py-2.5 px-3 font-mono text-sky-300">{p.receipt_no}</td>
                            <td className="py-2.5 px-3 font-mono text-blue-100">
                              {p.payment_date}
                            </td>
                            <td className="py-2.5 px-3 text-white">{p.payment_type}</td>
                            <td className="py-2.5 px-3 font-mono text-blue-200/80">
                              {p.fee_month || '—'}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-sky-200">
                              {p.payment_method || 'Cash'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-emerald-300">
                              {formatCurrencyPKR(p.amount)}
                            </td>
                            <td className="py-2.5 px-3 text-blue-200/75">{p.notes || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
