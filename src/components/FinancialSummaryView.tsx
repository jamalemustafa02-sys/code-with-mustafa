import React, { useCallback, useEffect, useState } from 'react';
import { Download, Lock, TrendingUp, Wallet } from 'lucide-react';
import {
  apiFetch,
  downloadProtectedFile,
  getFinancialToken,
  setFinancialToken,
} from '../lib/api';
import { formatCurrencyPKR, getKarachiToday } from '../lib/timezone';
import type { FinancialSummaryResponse } from '../types';
import { FinancialLockGate } from './FinancialLockGate';
import { StudentFeeHistoryModal } from './StudentFeeHistoryModal';

interface FinancialSummaryViewProps {
  onAuthStateChange?: () => void;
}

export const FinancialSummaryView: React.FC<FinancialSummaryViewProps> = ({
  onAuthStateChange,
}) => {
  const [unlocked, setUnlocked] = useState(Boolean(getFinancialToken()));
  const [data, setData] = useState<FinancialSummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [historyStudentId, setHistoryStudentId] = useState<number | null>(null);

  const loadFinancials = useCallback(async () => {
    if (!unlocked) return;
    setLoading(true);
    setDataError(null);
    try {
      const res = await apiFetch<FinancialSummaryResponse>('/api/financial-summary');
      setData(res);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'FINANCIAL_LOCKED') {
        setFinancialToken(null);
        setUnlocked(false);
        setData(null);
        onAuthStateChange?.();
      } else {
        setDataError(err instanceof Error ? err.message : 'Unable to load financial summary.');
      }
    } finally {
      setLoading(false);
    }
  }, [unlocked, onAuthStateChange]);

  useEffect(() => {
    loadFinancials();
  }, [loadFinancials]);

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
        title="Financial Summary"
        description="Lifetime sales, today’s collections, and financial reports are protected behind your administrator Lock Key with automatic inactivity locking."
        onUnlocked={() => {
          setUnlocked(true);
          onAuthStateChange?.();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_18px_rgba(37,99,235,0.4)]">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Financial Summary (Authorized)
            </h2>
            <p className="text-xs text-blue-200/80">
              Actual collected revenue only · Asia/Karachi Today:{' '}
              {data?.todayDate || getKarachiToday()}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/exports/monthly-financial?format=xlsx',
                `talent-academy-financial-report-${getKarachiToday()}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Monthly Report
          </button>
          <button
            type="button"
            onClick={handleManualLock}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-semibold hover:bg-rose-500/25 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Now
          </button>
        </div>
      </div>

      {dataError && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 text-sm text-rose-200">
          {dataError}
        </div>
      )}

      {loading && !data ? (
        <div className="p-8 text-center text-sm text-blue-200/80">Loading financial ledger...</div>
      ) : data ? (
        <>
          {/* Primary Financial Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="rounded-2xl eb-card-bright p-4">
              <div className="text-xs font-semibold text-sky-300">Lifetime Total Sales</div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
                {formatCurrencyPKR(data.lifetimeTotalSales)}
              </div>
            </div>

            <div className="rounded-2xl eb-card p-4">
              <div className="text-xs font-semibold text-emerald-300">Today’s Sales</div>
              <div className="font-mono text-2xl font-bold text-emerald-300 tabular-nums mt-2">
                {formatCurrencyPKR(data.todaySales.total)}
              </div>
              <div className="text-[11px] text-blue-200/75 mt-1 font-mono">
                Fees: {formatCurrencyPKR(data.todaySales.fees)} · Adm:{' '}
                {formatCurrencyPKR(data.todaySales.admissions)}
              </div>
            </div>

            <div className="rounded-2xl eb-card p-4">
              <div className="text-xs font-semibold text-blue-300">Total Fees Collected</div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
                {formatCurrencyPKR(data.totalFeesCollected)}
              </div>
            </div>

            <div className="rounded-2xl eb-card p-4">
              <div className="text-xs font-semibold text-cyan-300">Total Admissions Collected</div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
                {formatCurrencyPKR(data.totalAdmissionCollected)}
              </div>
            </div>

            <div className="rounded-2xl eb-card p-4">
              <div className="text-xs font-semibold text-rose-300">Pending Fees (Unpaid)</div>
              <div className="font-mono text-2xl font-bold text-rose-300 tabular-nums mt-2">
                {formatCurrencyPKR(data.pendingFeesTotal)}
              </div>
              <div className="text-[11px] text-blue-200/75 mt-1">
                {data.pendingStudentsCount} overdue student(s)
              </div>
            </div>
          </div>

          {/* Daily Sales History & Monthly Reports */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="eb-panel rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-blue-950/55 border-b border-blue-500/25">
                <h3 className="font-display font-bold text-sm text-white">Daily Sales History</h3>
              </div>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-blue-500/25 text-blue-200">
                      <th className="py-2.5 px-3.5">Date</th>
                      <th className="py-2.5 px-3.5 text-right">Admissions</th>
                      <th className="py-2.5 px-3.5 text-right">Monthly Fees</th>
                      <th className="py-2.5 px-3.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-500/15">
                    {data.dailySalesHistory.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-3.5 text-center text-blue-200/75">
                          No payments recorded yet.
                        </td>
                      </tr>
                    ) : (
                      data.dailySalesHistory.map((d) => (
                        <tr key={d.date} className="hover:bg-blue-950/35">
                          <td className="py-2.5 px-3.5 font-mono text-white">{d.date}</td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-100">
                            {formatCurrencyPKR(d.admissions_collected)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-100">
                            {formatCurrencyPKR(d.fees_collected)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-bold text-emerald-300 tabular-nums">
                            {formatCurrencyPKR(d.total_collected)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="eb-panel rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-blue-950/55 border-b border-blue-500/25">
                <h3 className="font-display font-bold text-sm text-white">Monthly Reports</h3>
              </div>
              <div className="overflow-x-auto max-h-80">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-blue-500/25 text-blue-200">
                      <th className="py-2.5 px-3.5">Month</th>
                      <th className="py-2.5 px-3.5 text-right">Admissions</th>
                      <th className="py-2.5 px-3.5 text-right">Monthly Fees</th>
                      <th className="py-2.5 px-3.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-500/15">
                    {data.monthlyReports.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-3.5 text-center text-blue-200/75">
                          No monthly collections yet.
                        </td>
                      </tr>
                    ) : (
                      data.monthlyReports.map((m) => (
                        <tr key={m.month} className="hover:bg-blue-950/35">
                          <td className="py-2.5 px-3.5 font-mono font-semibold text-white">
                            {m.month}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-100">
                            {formatCurrencyPKR(m.admissions_collected)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-100">
                            {formatCurrencyPKR(m.fees_collected)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-bold text-sky-300 tabular-nums">
                            {formatCurrencyPKR(m.total_collected)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Student-wise Fee History */}
          <div className="eb-panel rounded-2xl overflow-hidden">
            <div className="px-4 py-3 bg-blue-950/55 border-b border-blue-500/25 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="w-4 h-4 text-sky-400" />
                <h3 className="font-display font-bold text-sm text-white">
                  Student-Wise Fee History
                </h3>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-blue-500/25 text-blue-200">
                    <th className="py-2.5 px-3.5">Student ID</th>
                    <th className="py-2.5 px-3.5">Student Name</th>
                    <th className="py-2.5 px-3.5">Class</th>
                    <th className="py-2.5 px-3.5 text-right">Admission Paid</th>
                    <th className="py-2.5 px-3.5 text-right">Monthly Paid</th>
                    <th className="py-2.5 px-3.5 text-right">Total Paid</th>
                    <th className="py-2.5 px-3.5 text-right">Overdue Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-500/15">
                  {data.studentFeeHistory.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 px-3.5 text-center text-blue-200/75">
                        No student accounts found.
                      </td>
                    </tr>
                  ) : (
                    data.studentFeeHistory.map((st) => (
                      <tr key={st.id} className="hover:bg-blue-950/35">
                        <td className="py-2.5 px-3.5 font-mono text-sky-300">{st.student_code}</td>
                        <td className="py-2.5 px-3.5">
                          <button
                            type="button"
                            onClick={() => setHistoryStudentId(st.id)}
                            className="font-semibold text-white hover:text-sky-300 hover:underline cursor-pointer"
                          >
                            {st.full_name}
                          </button>
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-300">{st.class_name}</td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-100">
                          {formatCurrencyPKR(st.admission_paid)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-blue-100">
                          {formatCurrencyPKR(st.monthly_paid)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono font-bold text-emerald-300 tabular-nums">
                          {formatCurrencyPKR(st.total_paid)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono font-bold text-rose-300 tabular-nums">
                          {formatCurrencyPKR(st.outstandingAmount)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : null}

      <StudentFeeHistoryModal
        studentId={historyStudentId}
        onClose={() => setHistoryStudentId(null)}
      />
    </div>
  );
};
