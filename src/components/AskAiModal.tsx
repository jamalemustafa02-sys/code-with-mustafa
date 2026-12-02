import React, { useState } from 'react';
import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  CreditCard,
  Search,
  UserCheck,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrencyPKR } from '../lib/timezone';
import type { AskAiResponse } from '../types';

interface AskAiModalProps {
  open: boolean;
  onClose: () => void;
}

export const AskAiRobotAvatar: React.FC<{ sizeClass?: string }> = ({
  sizeClass = 'w-6 h-6',
}) => (
  <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={sizeClass}>
    {/* Antenna */}
    <line
      x1="16"
      y1="3.5"
      x2="16"
      y2="7.5"
      stroke="#7DD3FC"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    <circle cx="16" cy="3" r="1.6" fill="#38BDF8" />
    {/* Head frame */}
    <rect
      x="6"
      y="7.5"
      width="20"
      height="16.5"
      rx="5.5"
      fill="#071535"
      stroke="#818CF8"
      strokeWidth="1.6"
    />
    {/* Visor */}
    <rect
      x="8.8"
      y="10.8"
      width="14.4"
      height="7.8"
      rx="3"
      fill="#030816"
      stroke="#2563EB"
      strokeWidth="1"
    />
    {/* Blinking Eyes */}
    <rect
      x="11.3"
      y="13.2"
      width="2.8"
      height="3.2"
      rx="1.2"
      fill="#7DD3FC"
      className="robot-eye-blink"
    />
    <rect
      x="17.9"
      y="13.2"
      width="2.8"
      height="3.2"
      rx="1.2"
      fill="#7DD3FC"
      className="robot-eye-blink"
    />
    {/* Gentle mouth line */}
    <path
      d="M12.5 20.8C13.6 21.7 18.4 21.7 19.5 20.8"
      stroke="#60A5FA"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    {/* Side ears */}
    <rect x="3.5" y="13" width="2.2" height="5" rx="1.1" fill="#7C3AED" />
    <rect x="26.3" y="13" width="2.2" height="5" rx="1.1" fill="#06B6D4" />
  </svg>
);

export const AskAiModal: React.FC<AskAiModalProps> = ({ open, onClose }) => {
  const [studentName, setStudentName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AskAiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentName.trim()) {
      setError('Please enter Student Full Name or Student ID.');
      setResult(null);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<AskAiResponse>('/api/ask-ai', {
        method: 'POST',
        body: JSON.stringify({
          studentName: studentName.trim(),
          fatherName: fatherName.trim() || undefined,
        }),
      });
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the backend database to verify student records.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSelectCandidate = async (studentId: number) => {
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<AskAiResponse>('/api/ask-ai', {
        method: 'POST',
        body: JSON.stringify({ studentId }),
      });
      setResult(data);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to retrieve verified student record from the backend.'
      );
    } finally {
      setLoading(false);
    }
  };

  const formatScheduleLabel = (
    freq?: 'MONTHLY' | 'YEARLY' | 'CUSTOM' | null,
    days?: number | null
  ) => {
    if (freq === 'YEARLY') return 'Yearly';
    if (freq === 'CUSTOM') return `Every ${days || 30} days`;
    if (freq === 'MONTHLY') return 'Monthly';
    return 'Not Configured';
  };

  return (
    <aside
      className="fixed top-[4.25rem] right-3 sm:right-6 z-50 w-[calc(100vw-1.5rem)] sm:w-[400px] max-h-[calc(100vh-5.5rem)] eb-modal rounded-2xl overflow-hidden flex flex-col eb-view-enter"
      role="dialog"
      aria-modal="false"
      aria-label="Ask AI Floating School Assistant"
    >
      {/* Mini-Window Header */}
      <div className="bg-gradient-to-r from-[#2e1065]/90 via-[#1D4ED8]/90 to-[#0891B2]/90 border-b border-indigo-300/25 text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-black/30 border border-indigo-300/35 flex items-center justify-center shadow-[0_0_14px_rgba(56,189,248,0.28)] shrink-0">
            <AskAiRobotAvatar sizeClass="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-sm text-white leading-tight">ASK AI</h3>
            <p className="text-[11px] text-blue-100/80 truncate">
              Verified Student Attendance &amp; Dues Lookup
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Ask AI assistant"
          className="p-1.5 rounded-lg text-blue-100 hover:bg-white/15 transition-colors cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="p-4 space-y-3.5 overflow-y-auto">
        <form onSubmit={handleSearch} className="space-y-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-blue-200 mb-1">
              Student Name or Student ID *
            </label>
            <input
              type="text"
              required
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="e.g. Ahmed Sarfaraz or TA-1001"
              className="eb-input w-full px-3 py-2 rounded-xl text-xs"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-blue-200 mb-1">
              Father Name <span className="text-blue-300/60 font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={fatherName}
              onChange={(e) => setFatherName(e.target.value)}
              placeholder="Filter if multiple students share a name"
              className="eb-input w-full px-3 py-2 rounded-xl text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="eb-btn-primary w-full py-2 px-3.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            {loading ? 'Querying Database...' : 'Check Student Record'}
          </button>
        </form>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {result && (
          <div className="eb-card-soft rounded-xl p-3.5 space-y-3">
            <div className="flex items-center justify-between text-[11px] text-blue-200/75">
              <span>Verified DB Snapshot (Asia/Karachi)</span>
              <span className="font-mono font-semibold text-sky-300">{result.todayDate}</span>
            </div>

            {result.status === 'MULTIPLE_MATCHES' && result.candidates ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-white">{result.message}</p>
                <div className="divide-y divide-blue-500/20 bg-blue-950/45 rounded-xl border border-blue-500/25 overflow-hidden max-h-52 overflow-y-auto">
                  {result.candidates.map((cand) => (
                    <button
                      key={cand.id}
                      type="button"
                      onClick={() => handleSelectCandidate(cand.id)}
                      className="w-full text-left px-3 py-2 hover:bg-blue-600/25 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {cand.full_name}
                        </div>
                        <div className="text-[11px] text-blue-200/75 truncate">
                          Father: {cand.father_name} · {cand.class_name} ·{' '}
                          <span className="font-mono text-sky-300">{cand.student_code}</span>
                        </div>
                      </div>
                      <span className="text-[11px] font-semibold text-sky-300 shrink-0">
                        Select →
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : result.status === 'FOUND_SINGLE' && result.student ? (
              <div className="space-y-3 text-xs">
                {/* Identity */}
                <div className="grid grid-cols-2 gap-2 bg-[#040917]/65 rounded-xl p-2.5 border border-blue-500/20">
                  <div>
                    <div className="text-[10px] text-blue-200/70">Student Full Name</div>
                    <div className="font-semibold text-white">{result.student.full_name}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-blue-200/70">Father Name</div>
                    <div className="font-semibold text-white">{result.student.father_name}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-blue-200/70">Class</div>
                    <div className="font-semibold text-sky-300">{result.student.class_name}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-blue-200/70">Student ID / Roll</div>
                    <div className="font-mono font-bold text-sky-200">
                      {result.student.student_code} ({result.student.roll_number})
                    </div>
                  </div>
                </div>

                {/* Today's Attendance */}
                <div className="flex items-center justify-between bg-[#040917]/60 rounded-xl px-3 py-2 border border-blue-500/20">
                  <span className="text-[11px] text-blue-200/85 flex items-center gap-1.5">
                    {result.attendanceCode === 'P' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                    ) : result.attendanceCode === 'A' ? (
                      <XCircle className="w-4 h-4 text-rose-300" />
                    ) : (
                      <Clock className="w-4 h-4 text-amber-300" />
                    )}
                    <span>Today’s Attendance</span>
                  </span>
                  <span
                    className={`font-mono font-bold px-2.5 py-0.5 rounded-md text-[11px] ${
                      result.attendanceCode === 'P'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : result.attendanceCode === 'A'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                    }`}
                  >
                    {result.attendanceCode === 'P'
                      ? 'PRESENT'
                      : result.attendanceCode === 'A'
                      ? 'ABSENT'
                      : 'NOT MARKED'}
                  </span>
                </div>

                {/* Attendance History Summary */}
                {result.attendanceHistory && (
                  <div className="bg-[#040917]/60 rounded-xl p-2.5 border border-blue-500/20 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-cyan-300 flex items-center gap-1.5">
                        <CalendarCheck2 className="w-3.5 h-3.5" />
                        Attendance History
                      </span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {result.attendanceHistory.attendanceRatePercent}% Rate
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-blue-200/80 font-mono tabular-nums">
                      <span>Recorded: {result.attendanceHistory.totalRecordedDays}</span>
                      <span className="text-emerald-300">
                        P: {result.attendanceHistory.presentDays}
                      </span>
                      <span className="text-rose-300">
                        A: {result.attendanceHistory.absentDays}
                      </span>
                    </div>
                    {result.attendanceHistory.recentRecords.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {result.attendanceHistory.recentRecords.map((rec) => (
                          <span
                            key={rec.date}
                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                              rec.status === 'P'
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                                : 'bg-rose-500/15 border-rose-400/35 text-rose-300'
                            }`}
                          >
                            {rec.date.slice(5)}: {rec.status}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Pending Monthly Fees */}
                {result.monthlyFees && (
                  <div className="bg-[#040917]/60 rounded-xl p-2.5 border border-blue-500/20 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5" />
                        Pending Monthly Fees
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          result.monthlyFees.totalPendingAmount > 0
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {formatCurrencyPKR(result.monthlyFees.totalPendingAmount)}
                      </span>
                    </div>
                    {result.monthlyFees.overdueMonths.length === 0 ? (
                      <div className="text-[11px] text-emerald-300/85">
                        All monthly fees cleared (Monthly Fee:{' '}
                        {formatCurrencyPKR(result.monthlyFees.monthlyFee)}).
                      </div>
                    ) : (
                      <div className="space-y-0.5 text-[11px] text-rose-200/90 font-mono">
                        {result.monthlyFees.overdueMonths.slice(0, 3).map((m) => (
                          <div key={m.feeMonth} className="flex justify-between">
                            <span>
                              {m.feeMonth} (Due {m.dueDate})
                            </span>
                            <span>{formatCurrencyPKR(m.remainingAmount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Pending Test Dues */}
                {result.testDues && (
                  <div className="bg-[#040917]/60 rounded-xl p-2.5 border border-blue-500/20 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-violet-300 flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5" />
                        Pending Test Dues
                      </span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          result.testDues.totalPendingAmount > 0
                            ? 'text-rose-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        {formatCurrencyPKR(result.testDues.totalPendingAmount)}
                      </span>
                    </div>
                    {!result.testDues.hasConfig ? (
                      <div className="text-[11px] text-blue-200/75">
                        No Test Dues fee schedule assigned yet.
                      </div>
                    ) : result.testDues.overdueCount === 0 ? (
                      <div className="text-[11px] text-emerald-300/85">
                        No overdue Test Dues (
                        {formatScheduleLabel(
                          result.testDues.duesFrequency,
                          result.testDues.customIntervalDays
                        )}
                        {result.testDues.nextDueDate
                          ? ` · Next due ${result.testDues.nextDueDate}`
                          : ''}
                        ).
                      </div>
                    ) : (
                      <div className="space-y-0.5 text-[11px] text-rose-200/90 font-mono">
                        {result.testDues.overdueItems.slice(0, 3).map((item) => (
                          <div key={item.periodKey} className="flex justify-between">
                            <span>
                              {item.periodKey} (Due {item.dueDate})
                            </span>
                            <span>{formatCurrencyPKR(item.remainingAmount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>{result.message}</span>
                </div>
                {result.detail && (
                  <p className="text-[11px] text-blue-200/75">{result.detail}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
