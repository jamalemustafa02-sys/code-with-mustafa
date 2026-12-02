import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Download,
  FileBarChart2,
  History,
  Lock,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  apiFetch,
  downloadProtectedFile,
  getDailySummaryToken,
  setDailySummaryToken,
} from '../lib/api';
import {
  formatCurrencyPKR,
  formatDisplayDate,
  getClassTheme,
  getKarachiToday,
} from '../lib/timezone';
import type { ClassHistoryResponse, DailySummaryResponse } from '../types';
import { StudentFeeHistoryModal } from './StudentFeeHistoryModal';

export const DailySummaryView: React.FC = () => {
  const [unlocked, setUnlocked] = useState(Boolean(getDailySummaryToken()));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Daily Summary Data State
  const [selectedDate, setSelectedDate] = useState(getKarachiToday());
  const [data, setData] = useState<DailySummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Class Historical Investigation Modal
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [historyMonth, setHistoryMonth] = useState(getKarachiToday().slice(0, 7));
  const [classHistory, setClassHistory] = useState<ClassHistoryResponse | null>(null);
  const [loadingClassHistory, setLoadingClassHistory] = useState(false);
  const [feeModalStudentId, setFeeModalStudentId] = useState<number | null>(null);

  const loadSummary = useCallback(async () => {
    if (!unlocked) return;
    setLoading(true);
    setDataError(null);
    try {
      const res = await apiFetch<DailySummaryResponse>(
        `/api/daily-summary?date=${encodeURIComponent(selectedDate)}`
      );
      setData(res);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'DAILY_SUMMARY_LOCKED') {
        setDailySummaryToken(null);
        setUnlocked(false);
      } else {
        setDataError(err instanceof Error ? err.message : 'Unable to load Daily Summary.');
      }
    } finally {
      setLoading(false);
    }
  }, [unlocked, selectedDate]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const loadClassHistory = useCallback(async () => {
    if (!unlocked || !selectedClassId) return;
    setLoadingClassHistory(true);
    try {
      const res = await apiFetch<ClassHistoryResponse>(
        `/api/daily-summary/class-history?classId=${encodeURIComponent(
          selectedClassId
        )}&date=${encodeURIComponent(selectedDate)}&month=${encodeURIComponent(historyMonth)}`
      );
      setClassHistory(res);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to load class history.');
    } finally {
      setLoadingClassHistory(false);
    }
  }, [unlocked, selectedClassId, selectedDate, historyMonth]);

  useEffect(() => {
    loadClassHistory();
  }, [loadClassHistory]);

  const handleUnlockSummary = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; dailySummaryToken: string }>(
        '/api/auth/daily-summary/unlock',
        {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        }
      );
      setDailySummaryToken(res.dailySummaryToken);
      setUnlocked(true);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Credential verification failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLock = async () => {
    await apiFetch('/api/auth/daily-summary/lock', { method: 'POST' }).catch(() => {});
    setDailySummaryToken(null);
    setUnlocked(false);
    setData(null);
  };

  if (!unlocked) {
    return (
      <div className="max-w-lg mx-auto my-8 eb-modal rounded-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-[#5B21B6]/70 via-[#1D4ED8]/75 to-[#0891B2]/70 border-b border-cyan-300/30 text-white p-6">
          <div className="inline-flex items-center gap-2 bg-black/30 border border-cyan-300/35 px-3 py-1 rounded-lg text-xs font-semibold text-cyan-100 mb-3">
            <ShieldCheck className="w-4 h-4 text-cyan-300" />
            Protected Section
          </div>
          <h2 className="font-display text-2xl font-bold text-white">Daily Summary Verification</h2>
          <p className="text-xs text-blue-100/85 mt-1">
            Daily Academy Summary &amp; financial collections remain locked by default. Enter your
            configured Gmail address and administrator lock password to unlock.
          </p>
        </div>

        <div className="p-6">
          {authError && (
            <div className="mb-4 rounded-xl bg-rose-500/15 border border-rose-400/35 p-3.5 flex items-start gap-2 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-300" />
              <span>{authError}</span>
            </div>
          )}

          <form onSubmit={handleUnlockSummary} className="space-y-4">
            <div>
              <label
                htmlFor="daily-summary-email"
                className="block text-xs font-semibold text-blue-200 mb-1.5"
              >
                Configured Gmail Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-blue-300/75 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="daily-summary-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Enter configured Gmail address"
                  className="eb-input w-full min-h-[42px] pl-9 pr-3 py-2.5 rounded-xl text-sm"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="daily-summary-password"
                className="block text-xs font-semibold text-blue-200 mb-1.5"
              >
                Administrator Lock Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-blue-300/75 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="daily-summary-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter administrator lock password"
                  className="eb-input w-full min-h-[42px] pl-9 pr-3 py-2.5 rounded-xl text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="eb-btn-primary w-full min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {authBusy ? 'Verifying...' : 'Unlock Daily Summary'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Daily Summary Top Header + Date Picker + Export */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-600/35 to-sky-500/20 border border-blue-400/40 text-sky-300 flex items-center justify-center shadow-[0_0_18px_rgba(59,130,246,0.28)]">
            <FileBarChart2 className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-semibold text-sky-300">
              TALENT ACADEMY · {formatDisplayDate(selectedDate)}
            </div>
            <h2 className="font-display text-2xl font-bold text-white">Daily Summary</h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="eb-input flex items-center gap-2 rounded-xl px-3 py-1.5">
            <Calendar className="w-4 h-4 text-sky-300" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              aria-label="Daily Summary Date Picker"
              className="bg-transparent text-sm font-mono font-semibold text-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/daily-summary?date=${encodeURIComponent(selectedDate)}&format=xlsx`,
                `talent-academy-daily-summary-${selectedDate}.xlsx`
              )
            }
            className="eb-btn-primary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Daily Report
          </button>

          <button
            type="button"
            onClick={handleLock}
            className="eb-btn-secondary inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold hover:border-rose-400/50 hover:text-rose-200 cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock
          </button>
        </div>
      </div>

      {dataError && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-4 text-sm text-rose-200">
          {dataError}
        </div>
      )}

      {loading && !data ? (
        <div className="eb-panel rounded-2xl p-8 text-center text-sm text-blue-200/80">
          Loading Daily Summary for {selectedDate}...
        </div>
      ) : data ? (
        <>
          {/* 7 Illuminated Electric Blue Summary Boxes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="eb-card-bright rounded-2xl p-4">
              <div className="text-xs font-semibold text-sky-300">
                Admissions on {data.selectedDate}
              </div>
              <div className="font-display text-3xl font-bold text-white tabular-nums mt-2">
                {data.summaryBoxes.admissionsOnSelectedDate}
              </div>
            </div>

            <div className="eb-card rounded-2xl p-4 border-emerald-400/30">
              <div className="text-xs font-semibold text-emerald-300">Total Present</div>
              <div className="font-display text-3xl font-bold text-emerald-300 tabular-nums mt-2">
                {data.summaryBoxes.totalPresent}
              </div>
            </div>

            <div className="eb-card rounded-2xl p-4 border-rose-400/30">
              <div className="text-xs font-semibold text-rose-300">Total Absent</div>
              <div className="font-display text-3xl font-bold text-rose-300 tabular-nums mt-2">
                {data.summaryBoxes.totalAbsent}
              </div>
            </div>

            <div className="eb-card rounded-2xl p-4 border-amber-400/30">
              <div className="text-xs font-semibold text-amber-300">Not Marked Yet</div>
              <div className="font-display text-3xl font-bold text-amber-300 tabular-nums mt-2">
                {data.summaryBoxes.notMarkedYet}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="eb-card rounded-2xl p-4">
              <div className="text-xs font-semibold text-blue-200">
                Admission Amount Collected ({data.selectedDate})
              </div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
                {formatCurrencyPKR(data.summaryBoxes.totalAdmissionAmountCollected)}
              </div>
            </div>

            <div className="eb-card rounded-2xl p-4">
              <div className="text-xs font-semibold text-sky-300">
                Fees Collected ({data.selectedDate})
              </div>
              <div className="font-mono text-2xl font-bold text-white tabular-nums mt-2">
                {formatCurrencyPKR(data.summaryBoxes.totalFeesCollected)}
              </div>
            </div>

            <div className="eb-card-bright rounded-2xl p-4 border-emerald-400/35">
              <div className="text-xs font-semibold text-emerald-300">
                Total Amount Received on Selected Date
              </div>
              <div className="font-mono text-2xl font-bold text-emerald-300 tabular-nums mt-2">
                {formatCurrencyPKR(data.summaryBoxes.totalAmountReceived)}
              </div>
            </div>
          </div>

          {/* Class-wise Attendance Overview (16 Clickable Class Cards) */}
          <div>
            <div className="mb-3">
              <h3 className="font-display text-lg font-bold text-white">
                Class-Wise Attendance Overview ({data.selectedDate})
              </h3>
              <p className="text-xs text-blue-200/75">
                Click any class card to inspect student-level historical attendance &amp; fee records
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {data.classBreakdown.map((cls, idx) => {
                const theme = getClassTheme(idx);
                return (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => {
                      setSelectedClassId(cls.classId);
                      setHistoryMonth(selectedDate.slice(0, 7));
                    }}
                    className={`text-left rounded-2xl border p-4 transition-all shadow-[0_10px_28px_rgba(2,6,23,0.75)] hover:shadow-[0_0_26px_rgba(59,130,246,0.28)] ${theme.bg} ${theme.border} ${theme.hoverBorder} cursor-pointer`}
                  >
                    <div className="flex items-center justify-between mb-2.5">
                      <span className={`font-display text-base font-bold ${theme.accentText}`}>
                        {cls.className}
                      </span>
                      <span
                        className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded ${theme.chipBg} ${theme.accentText}`}
                      >
                        {cls.totalStudents} Total
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1 text-center pt-2 border-t border-blue-500/20">
                      <div>
                        <div className="text-[10px] text-blue-200/70">P</div>
                        <div className="font-mono text-xs font-bold text-emerald-300">
                          {cls.present}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-blue-200/70">A</div>
                        <div className="font-mono text-xs font-bold text-rose-300">
                          {cls.absent}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-blue-200/70">Unmk</div>
                        <div className="font-mono text-xs font-bold text-amber-300">
                          {cls.notMarked}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-blue-200/70">Adm</div>
                        <div className="font-mono text-xs font-bold text-sky-300">
                          {cls.admissionsOnDate}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Daily Admission & Collection History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="eb-panel rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-blue-950/60 border-b border-blue-500/25">
                <h3 className="font-display font-bold text-sm text-white">
                  Admissions on {data.selectedDate} ({data.admissionsOnSelectedDate.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-blue-950/45 border-b border-blue-500/20 text-blue-200">
                      <th className="py-2.5 px-3.5">Student Name</th>
                      <th className="py-2.5 px-3.5">Class</th>
                      <th className="py-2.5 px-3.5 text-right">Received</th>
                      <th className="py-2.5 px-3.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-500/15 text-blue-100">
                    {data.admissionsOnSelectedDate.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-3.5 text-center text-blue-200/70">
                          No admissions recorded on {data.selectedDate}.
                        </td>
                      </tr>
                    ) : (
                      data.admissionsOnSelectedDate.map((adm) => (
                        <tr key={adm.studentId} className="hover:bg-blue-950/35 transition-colors">
                          <td className="py-2.5 px-3.5 font-semibold text-white">
                            {adm.studentName}
                            <div className="text-[11px] font-mono font-normal text-sky-300/80">
                              {adm.studentCode}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-blue-100">{adm.className}</td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-white">
                            {formatCurrencyPKR(adm.admissionAmountReceived)}
                          </td>
                          <td className="py-2.5 px-3.5">
                            <span
                              className={`font-mono font-bold px-2 py-0.5 rounded ${
                                adm.paymentStatus === 'PAID'
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                                  : adm.paymentStatus === 'PARTIAL'
                                  ? 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                                  : 'bg-rose-500/15 text-rose-300 border border-rose-400/35'
                              }`}
                            >
                              {adm.paymentStatus}
                            </span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="eb-panel rounded-2xl overflow-hidden">
              <div className="px-4 py-3 bg-blue-950/60 border-b border-blue-500/25">
                <h3 className="font-display font-bold text-sm text-white">
                  Collections on {data.selectedDate} ({data.paymentsOnSelectedDate.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-blue-950/45 border-b border-blue-500/20 text-blue-200">
                      <th className="py-2.5 px-3.5">Receipt</th>
                      <th className="py-2.5 px-3.5">Student</th>
                      <th className="py-2.5 px-3.5">Category</th>
                      <th className="py-2.5 px-3.5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-500/15 text-blue-100">
                    {data.paymentsOnSelectedDate.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 px-3.5 text-center text-blue-200/70">
                          No money collected on {data.selectedDate}.
                        </td>
                      </tr>
                    ) : (
                      data.paymentsOnSelectedDate.map((p) => (
                        <tr key={p.id} className="hover:bg-blue-950/35 transition-colors">
                          <td className="py-2.5 px-3.5 font-mono text-sky-300">{p.receipt_no}</td>
                          <td className="py-2.5 px-3.5 font-semibold text-white">
                            {p.student_name}
                            <div className="text-[11px] font-normal text-blue-200/70">
                              {p.class_name}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-blue-100">
                            {p.payment_type === 'ADMISSION'
                              ? 'Admission'
                              : `Monthly (${p.fee_month})`}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono font-bold text-emerald-300 tabular-nums">
                            {formatCurrencyPKR(p.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* Clickable Class Historical Investigation Modal */}
      {selectedClassId && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Class Historical Investigation"
        >
          <div className="eb-modal w-full max-w-4xl max-h-[90vh] rounded-2xl flex flex-col overflow-hidden">
            <div className="bg-gradient-to-r from-[#071535] via-[#13388A] to-[#0A225A] border-b border-blue-400/30 text-white px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-lg text-white">
                  {classHistory?.className || selectedClassId} — Historical Attendance &amp; Fees
                </h3>
                <p className="text-xs text-blue-100/80">
                  Selected Date: {selectedDate} · Inspecting Monthly History: {historyMonth}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="month"
                  value={historyMonth}
                  onChange={(e) => setHistoryMonth(e.target.value)}
                  className="eb-input px-2.5 py-1.5 rounded-lg text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedClassId(null);
                    setClassHistory(null);
                  }}
                  className="p-1.5 rounded-lg text-blue-100 hover:bg-blue-500/25 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto">
              {loadingClassHistory ? (
                <div className="py-8 text-center text-sm text-blue-200/80">
                  Loading historical class records...
                </div>
              ) : classHistory && classHistory.students.length === 0 ? (
                <div className="py-8 text-center text-sm text-blue-200/80">
                  No active students enrolled in {classHistory.className}.
                </div>
              ) : classHistory ? (
                <div className="overflow-x-auto rounded-xl border border-blue-500/25">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-blue-950/60 border-b border-blue-500/25 text-blue-200">
                        <th className="py-2.5 px-3">Student ID</th>
                        <th className="py-2.5 px-3">Student Full Name</th>
                        <th className="py-2.5 px-3">Father’s Name</th>
                        <th className="py-2.5 px-3">Admission Date</th>
                        <th className="py-2.5 px-3">Status on {selectedDate}</th>
                        <th className="py-2.5 px-3">History ({historyMonth})</th>
                        <th className="py-2.5 px-3 text-right">Fee History</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-500/15 text-blue-100">
                      {classHistory.students.map((st) => (
                        <tr key={st.id} className="hover:bg-blue-950/35 transition-colors">
                          <td className="py-2.5 px-3 font-mono text-sky-300 font-semibold">
                            {st.studentCode}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-white">{st.fullName}</td>
                          <td className="py-2.5 px-3 text-blue-200/80">{st.fatherName}</td>
                          <td className="py-2.5 px-3 font-mono text-blue-100">
                            {st.admissionDate}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-mono font-bold px-2 py-0.5 rounded ${
                                st.statusOnSelectedDate === 'P'
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                                  : st.statusOnSelectedDate === 'A'
                                  ? 'bg-rose-500/15 text-rose-300 border border-rose-400/35'
                                  : 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                              }`}
                            >
                              {st.statusOnSelectedDate}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            {st.monthAttendance.length === 0 ? (
                              <span className="text-blue-300/65">No records in {historyMonth}</span>
                            ) : (
                              <div className="flex flex-wrap gap-1 max-w-xs">
                                {st.monthAttendance.map((h) => (
                                  <span
                                    key={h.date}
                                    title={`${h.date}: ${h.status}`}
                                    className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                                      h.status === 'P'
                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                                        : 'bg-rose-500/15 text-rose-300 border border-rose-400/30'
                                    }`}
                                  >
                                    {h.date.slice(8)}:{h.status}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => setFeeModalStudentId(st.id)}
                              className="inline-flex items-center gap-1 text-sky-300 font-semibold hover:text-sky-200 hover:underline cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5" />
                              {formatCurrencyPKR(st.totalAdmissionPaid + st.totalMonthlyPaid)}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      <StudentFeeHistoryModal
        studentId={feeModalStudentId}
        onClose={() => setFeeModalStudentId(null)}
      />
    </div>
  );
};
