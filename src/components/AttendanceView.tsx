import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileText,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../lib/api';
import {
  formatDisplayDate,
  formatMonthYearLabel,
  formatShortWeekday,
  getClassTheme,
  getKarachiCurrentMonth,
  getKarachiToday,
  MONTH_OPTIONS,
  shiftMonthString,
} from '../lib/timezone';
import type {
  AttendanceClassOverviewResponse,
  ClassSummaryCard,
  MonthlyAttendanceRegisterResponse,
} from '../types';

interface AttendanceViewProps {
  classes: ClassSummaryCard[];
  initialClassId?: string;
  onAttendanceUpdated: () => Promise<void>;
}

type CellMarkMode = 'TOGGLE' | 'P' | 'A' | 'CLEAR';

export const AttendanceView: React.FC<AttendanceViewProps> = ({
  classes,
  initialClassId,
  onAttendanceUpdated,
}) => {
  const [selectedClassId, setSelectedClassId] = useState<string | null>(initialClassId || null);
  const [selectedMonth, setSelectedMonth] = useState<string>(getKarachiCurrentMonth());
  const [liveCurrentMonth, setLiveCurrentMonth] = useState<string>(getKarachiCurrentMonth());
  const [search, setSearch] = useState('');
  const [markMode, setMarkMode] = useState<CellMarkMode>('TOGGLE');

  const [overview, setOverview] = useState<AttendanceClassOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [register, setRegister] = useState<MonthlyAttendanceRegisterResponse | null>(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lastTrackedLiveMonthRef = useRef<string>(liveCurrentMonth);

  useEffect(() => {
    setSelectedClassId(initialClassId || null);
  }, [initialClassId]);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await apiFetch<AttendanceClassOverviewResponse>('/api/attendance/overview');
      setOverview(res);
      setLiveCurrentMonth(res.currentMonth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load attendance overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadRegister = useCallback(async () => {
    if (!selectedClassId) return;
    setRegisterLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        classId: selectedClassId,
        month: selectedMonth,
        search: search.trim(),
      });
      const res = await apiFetch<MonthlyAttendanceRegisterResponse>(
        `/api/attendance/monthly-register?${qs.toString()}`
      );
      setRegister(res);
      setLiveCurrentMonth(res.currentMonth);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load class monthly register.');
    } finally {
      setRegisterLoading(false);
    }
  }, [selectedClassId, selectedMonth, search]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (selectedClassId) {
      loadRegister();
    }
  }, [selectedClassId, loadRegister]);

  // Automatic Monthly Rollover watcher (Asia/Karachi)
  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextKarachiMonth = getKarachiCurrentMonth();
      if (nextKarachiMonth !== lastTrackedLiveMonthRef.current) {
        const previousLive = lastTrackedLiveMonthRef.current;
        lastTrackedLiveMonthRef.current = nextKarachiMonth;
        setLiveCurrentMonth(nextKarachiMonth);
        setSelectedMonth((curr) => (curr === previousLive ? nextKarachiMonth : curr));
        loadOverview();
      }
    }, 30000);
    return () => window.clearInterval(timer);
  }, [loadOverview]);

  const resolveNextStatus = (current: 'P' | 'A' | undefined): 'P' | 'A' | 'CLEAR' => {
    if (markMode === 'P') return 'P';
    if (markMode === 'A') return 'A';
    if (markMode === 'CLEAR') return 'CLEAR';
    if (!current) return 'P';
    if (current === 'P') return 'A';
    return 'CLEAR';
  };

  const handleMarkCell = async (
    studentId: number,
    dateStr: string,
    explicitStatus?: 'P' | 'A' | 'CLEAR'
  ) => {
    if (!register) return;
    const student = register.students.find((s) => s.id === studentId);
    if (!student) return;

    const current = student.attendanceByDate[dateStr];
    const nextStatus = explicitStatus || resolveNextStatus(current);
    const cellKey = `${studentId}:${dateStr}`;
    setSavingCellKey(cellKey);
    setError(null);
    setSaveNotice(null);

    try {
      const saved = await apiFetch<{
        ok: boolean;
        studentId: number;
        date: string;
        status: 'P' | 'A' | 'NOT_MARKED';
        markedBy: string;
        updatedAt: string;
        wasCorrection: boolean;
      }>('/api/attendance/mark', {
        method: 'POST',
        body: JSON.stringify({ studentId, status: nextStatus, date: dateStr }),
      });

      if (!saved.ok) {
        throw new Error('Server did not confirm attendance save.');
      }

      const statusText =
        saved.status === 'P'
          ? 'Present (P)'
          : saved.status === 'A'
          ? 'Absent (A)'
          : 'Cleared (Blank)';
      setSaveNotice(
        `${saved.wasCorrection ? 'Updated' : 'Saved'}: ${student.fullName} marked ${statusText} on ${
          saved.date
        } by ${saved.markedBy} (${saved.updatedAt.slice(0, 19).replace('T', ' ')})`
      );

      await Promise.all([loadRegister(), loadOverview(), onAttendanceUpdated()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save attendance.');
    } finally {
      setSavingCellKey(null);
    }
  };

  const [selectedYearPart, selectedMonthPart] = useMemo(() => {
    const [y, m] = selectedMonth.split('-');
    return [y || liveCurrentMonth.slice(0, 4), m || liveCurrentMonth.slice(5, 7)];
  }, [selectedMonth, liveCurrentMonth]);

  const yearOptions = useMemo(() => {
    const currentYear = Number(liveCurrentMonth.slice(0, 4));
    const selYear = Number(selectedYearPart);
    const minY = Math.min(currentYear - 4, selYear - 1);
    const maxY = Math.max(currentYear + 2, selYear + 1);
    const years: string[] = [];
    for (let y = minY; y <= maxY; y += 1) {
      years.push(String(y));
    }
    return years;
  }, [liveCurrentMonth, selectedYearPart]);

  const classCards = overview?.classes || classes.map((c) => ({
    classId: c.classId,
    className: c.className,
    sortOrder: c.sortOrder,
    totalStudents: c.totalStudents,
    eligibleStudents: c.totalStudents,
    presentToday: c.presentToday,
    absentToday: c.absentToday,
    notMarkedToday: c.notMarkedToday,
    attendancePercentage:
      c.presentToday + c.absentToday > 0
        ? Math.round((c.presentToday / (c.presentToday + c.absentToday)) * 100)
        : 0,
  }));

  const todayKarachi = overview?.todayDate || getKarachiToday();

  // ──────────────────────────────────────────────────────────────────────────
  // VIEW 1: CLASS-WISE CLICKABLE BOXES
  // ──────────────────────────────────────────────────────────────────────────
  if (!selectedClassId) {
    const totals = overview?.totals;
    return (
      <div className="space-y-6">
        <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_18px_rgba(37,99,235,0.45)]">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Class-Wise Attendance Register
              </h2>
              <p className="text-xs text-blue-200/80">
                Select any class below to open its full Monthly Attendance Register ·{' '}
                {formatDisplayDate(todayKarachi)}
              </p>
            </div>
          </div>

          <div className="text-xs font-mono text-sky-200 bg-blue-950/60 border border-blue-400/30 rounded-xl px-3.5 py-2 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-sky-400" />
            <span>Active Month: {formatMonthYearLabel(liveCurrentMonth)}</span>
          </div>
        </div>

        {/* Today's Overall Summary Strip */}
        {totals && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-xl eb-card-bright p-3.5">
              <div className="text-[11px] text-sky-300 font-medium">Total Students</div>
              <div className="font-display text-2xl font-bold text-white tabular-nums mt-0.5">
                {totals.totalStudents}
              </div>
            </div>
            <div className="rounded-xl eb-card p-3.5">
              <div className="text-[11px] text-emerald-300 font-medium">Present Today</div>
              <div className="font-display text-2xl font-bold text-emerald-300 tabular-nums mt-0.5">
                {totals.presentToday}
              </div>
            </div>
            <div className="rounded-xl eb-card p-3.5">
              <div className="text-[11px] text-rose-300 font-medium">Absent Today</div>
              <div className="font-display text-2xl font-bold text-rose-300 tabular-nums mt-0.5">
                {totals.absentToday}
              </div>
            </div>
            <div className="rounded-xl eb-card p-3.5">
              <div className="text-[11px] text-amber-300 font-medium">Not Marked</div>
              <div className="font-display text-2xl font-bold text-amber-300 tabular-nums mt-0.5">
                {totals.notMarkedToday}
              </div>
            </div>
            <div className="rounded-xl eb-card p-3.5 col-span-2 sm:col-span-1">
              <div className="text-[11px] text-blue-200 font-medium">Attendance Rate</div>
              <div className="font-display text-2xl font-bold text-sky-300 tabular-nums mt-0.5">
                {totals.attendancePercentage}%
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2.5 text-sm text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Clickable Class Boxes (Strictly from DB classes table) */}
        <div className="eb-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                School Classes ({classCards.length})
              </h3>
              <p className="text-xs text-blue-200/75">
                Automatically synchronized with Student Admissions &amp; Class Transfers
              </p>
            </div>
          </div>

          {overviewLoading && classCards.length === 0 ? (
            <div className="py-10 text-center text-sm text-blue-200/80">
              Loading class boxes from database...
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {classCards.map((cls, idx) => {
                const theme = getClassTheme(idx);
                return (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => setSelectedClassId(cls.classId)}
                    className={`text-left rounded-2xl p-4 border transition-all cursor-pointer group ${theme.bg} ${theme.border} ${theme.hoverBorder}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display text-lg font-bold text-white group-hover:text-sky-200 transition-colors">
                          {cls.className}
                        </div>
                        <div className="text-[11px] text-blue-200/75 mt-0.5 flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5 text-sky-400" />
                          <span className="tabular-nums font-semibold text-white">
                            {cls.totalStudents}
                          </span>
                          <span>Total Students</span>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md ${theme.chipBg} ${theme.accentText}`}
                      >
                        {cls.attendancePercentage}%
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mt-4 pt-3 border-t border-blue-400/20 text-xs">
                      <div>
                        <div className="text-[10px] text-emerald-300/85">Present Today</div>
                        <div className="font-mono text-base font-bold text-emerald-300 tabular-nums">
                          {cls.presentToday}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-rose-300/85">Absent Today</div>
                        <div className="font-mono text-base font-bold text-rose-300 tabular-nums">
                          {cls.absentToday}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-amber-300/85">Not Marked</div>
                        <div className="font-mono text-base font-bold text-amber-300 tabular-nums">
                          {cls.notMarkedToday}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 text-[11px] font-semibold text-sky-300 group-hover:text-white flex items-center justify-between">
                      <span>Open Monthly Register</span>
                      <ChevronRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // VIEW 2: CLASS MONTHLY ATTENDANCE REGISTER SHEET
  // ──────────────────────────────────────────────────────────────────────────
  const activeClassName =
    register?.className ||
    classCards.find((c) => c.classId === selectedClassId)?.className ||
    selectedClassId;

  const dates = register?.dates || [];
  const todayStats = register?.todaySummary;

  return (
    <div className="space-y-5">
      {/* Top Bar: Back + Class Switcher + Exports */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedClassId(null);
              setSearch('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            All Classes
          </button>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold text-white">
                {activeClassName} — Monthly Attendance Register
              </h2>
              <span className="text-xs font-mono text-sky-300 bg-blue-500/15 border border-blue-400/35 px-2 py-0.5 rounded-md">
                {formatMonthYearLabel(selectedMonth)}
              </span>
            </div>
            <p className="text-xs text-blue-200/80 mt-0.5">
              Click any date cell (1–{register?.daysInMonth || 30}) or Today’s P/A button to save
              immediately to the central database
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            aria-label="Switch Class"
            className="px-3 py-2 rounded-xl eb-input text-xs font-semibold"
          >
            {classCards.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.className} ({c.totalStudents})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/attendance-monthly-pdf?classId=${encodeURIComponent(
                  selectedClassId
                )}&month=${encodeURIComponent(selectedMonth)}`,
                `talent-academy-${selectedClassId}-attendance-${selectedMonth}.pdf`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF Sheet
          </button>

          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/attendance-monthly?classId=${encodeURIComponent(
                  selectedClassId
                )}&month=${encodeURIComponent(selectedMonth)}&format=xlsx`,
                `talent-academy-${selectedClassId}-attendance-${selectedMonth}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Excel
          </button>

          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                `/api/exports/attendance-monthly?classId=${encodeURIComponent(
                  selectedClassId
                )}&month=${encodeURIComponent(selectedMonth)}&format=csv`,
                `talent-academy-${selectedClassId}-attendance-${selectedMonth}.csv`
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Month Navigator, Search & Click Mode Controls */}
      <div className="eb-panel rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedMonth((m) => shiftMonthString(m, -1))}
            aria-label="Previous Month"
            className="p-2 rounded-xl eb-btn-secondary cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <select
            value={selectedMonthPart}
            onChange={(e) => setSelectedMonth(`${selectedYearPart}-${e.target.value}`)}
            aria-label="Select Month"
            className="px-3 py-2 rounded-xl eb-input text-xs font-semibold"
          >
            {MONTH_OPTIONS.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <select
            value={selectedYearPart}
            onChange={(e) => setSelectedMonth(`${e.target.value}-${selectedMonthPart}`)}
            aria-label="Select Year"
            className="px-3 py-2 rounded-xl eb-input text-xs font-mono font-semibold"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setSelectedMonth((m) => shiftMonthString(m, 1))}
            aria-label="Next Month"
            className="p-2 rounded-xl eb-btn-secondary cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {selectedMonth !== liveCurrentMonth && (
            <button
              type="button"
              onClick={() => setSelectedMonth(liveCurrentMonth)}
              className="px-3 py-2 rounded-xl bg-blue-500/20 border border-blue-400/40 text-xs font-semibold text-sky-200 hover:bg-blue-500/30 cursor-pointer"
            >
              Current Month ({formatMonthYearLabel(liveCurrentMonth)})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Name, Roll No, or ID"
              className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-xs"
            />
          </div>

          <div className="inline-flex items-center rounded-xl border border-blue-500/30 bg-[#040918]/90 p-1 gap-1 text-[11px] font-semibold">
            {(
              [
                { id: 'TOGGLE', label: 'Cycle P/A/Blank' },
                { id: 'P', label: 'Stamp P' },
                { id: 'A', label: 'Stamp A' },
                { id: 'CLEAR', label: 'Clear' },
              ] as Array<{ id: CellMarkMode; label: string }>
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setMarkMode(mode.id)}
                className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                  markMode === mode.id
                    ? mode.id === 'P'
                      ? 'bg-emerald-600 text-white'
                      : mode.id === 'A'
                      ? 'bg-rose-600 text-white'
                      : mode.id === 'CLEAR'
                      ? 'bg-amber-600 text-white'
                      : 'bg-blue-600 text-white'
                    : 'text-blue-200/80 hover:text-white'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Today's Class Summary Bar */}
      {todayStats && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="rounded-xl eb-card-bright p-3.5">
            <div className="text-[11px] text-sky-300 font-medium">Today’s Date</div>
            <div className="font-mono text-sm font-bold text-white mt-1">
              {formatDisplayDate(todayStats.date)}
            </div>
          </div>
          <div className="rounded-xl eb-card p-3.5">
            <div className="text-[11px] text-emerald-300 font-medium">Present Students</div>
            <div className="font-display text-2xl font-bold text-emerald-300 tabular-nums mt-0.5">
              {todayStats.present}
            </div>
          </div>
          <div className="rounded-xl eb-card p-3.5">
            <div className="text-[11px] text-rose-300 font-medium">Absent Students</div>
            <div className="font-display text-2xl font-bold text-rose-300 tabular-nums mt-0.5">
              {todayStats.absent}
            </div>
          </div>
          <div className="rounded-xl eb-card p-3.5">
            <div className="text-[11px] text-amber-300 font-medium">Not Marked Students</div>
            <div className="font-display text-2xl font-bold text-amber-300 tabular-nums mt-0.5">
              {todayStats.notMarked}
            </div>
          </div>
          <div className="rounded-xl eb-card p-3.5 col-span-2 sm:col-span-1">
            <div className="text-[11px] text-blue-200 font-medium">Today’s Percentage</div>
            <div className="font-display text-2xl font-bold text-sky-300 tabular-nums mt-0.5">
              {todayStats.attendancePercentage}%
            </div>
          </div>
        </div>
      )}

      {/* Legend & Auto-Rollover Notice */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-blue-200/80 px-1">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-mono font-bold text-[11px]">
              P
            </span>
            <span>= Present</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-rose-500/20 border border-rose-400/50 text-rose-300 font-mono font-bold text-[11px]">
              A
            </span>
            <span>= Absent</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-slate-900/80 border border-dashed border-blue-500/35 text-slate-400 font-mono text-[11px]">
              &nbsp;
            </span>
            <span>Blank = Not Marked</span>
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5 text-[11px] text-sky-300">
          <Sparkles className="w-3.5 h-3.5" />
          <span>
            Automatic monthly rollover active · {register?.students.length ?? 0} active students
            shown
          </span>
        </div>
      </div>

      {saveNotice && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 flex items-center justify-between gap-2 text-xs text-emerald-200">
          <span className="flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{saveNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setSaveNotice(null)}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2.5 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Horizontal Monthly Register Grid */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        {registerLoading && !register ? (
          <div className="p-10 text-center text-sm text-blue-200/80">
            Loading {activeClassName} monthly register...
          </div>
        ) : !register || register.students.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-white">
              No active students found in {activeClassName} for {formatMonthYearLabel(selectedMonth)}.
            </p>
            <p className="text-xs text-blue-200/75">
              Admit a student to {activeClassName} in New Admission (or clear search filters) and
              they will appear automatically here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-950/70 border-b border-blue-500/30 font-semibold text-blue-200">
                  <th className="py-3 px-3 sticky left-0 z-20 bg-[#081330] border-r border-blue-500/20 min-w-[92px]">
                    Roll No
                  </th>
                  <th className="py-3 px-3 sticky left-[92px] z-20 bg-[#081330] border-r border-blue-500/20 min-w-[160px]">
                    Student Name
                  </th>
                  <th className="py-3 px-3 min-w-[140px]">Father Name</th>
                  <th className="py-3 px-3 min-w-[125px]">Contact Number</th>
                  <th className="py-3 px-3 min-w-[110px] text-center border-r border-blue-500/25">
                    Today ({todayKarachi.slice(8)})
                  </th>
                  {dates.map((d) => {
                    const dayNum = Number(d.slice(8, 10));
                    const isToday = d === todayKarachi;
                    const wd = formatShortWeekday(d).slice(0, 2);
                    return (
                      <th
                        key={d}
                        title={`${d} (${formatShortWeekday(d)})`}
                        className={`py-2 px-1 text-center min-w-[34px] font-mono ${
                          isToday
                            ? 'bg-blue-600/35 text-sky-100 border-x border-sky-400/50'
                            : 'text-blue-200/90'
                        }`}
                      >
                        <div className="text-[11px] font-bold">{dayNum}</div>
                        <div className="text-[9px] text-blue-300/70 font-sans">{wd}</div>
                      </th>
                    );
                  })}
                  <th className="py-3 px-3 text-right min-w-[78px] border-l border-blue-500/25">
                    Month %
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-500/15">
                {register.students.map((stu) => {
                  const todayDisabled = stu.admissionDate > todayKarachi;
                  const todayKey = `${stu.id}:${todayKarachi}`;
                  const todayBusy = savingCellKey === todayKey;

                  return (
                    <tr key={stu.id} className="hover:bg-blue-950/35 transition-colors">
                      <td className="py-2.5 px-3 sticky left-0 z-10 bg-[#050c1f] border-r border-blue-500/20 font-mono">
                        <div className="font-bold text-sky-300">{stu.rollNumber}</div>
                        <div className="text-[10px] text-blue-200/65">{stu.studentCode}</div>
                      </td>

                      <td className="py-2.5 px-3 sticky left-[92px] z-10 bg-[#050c1f] border-r border-blue-500/20">
                        <div className="font-semibold text-white whitespace-nowrap">
                          {stu.fullName}
                        </div>
                        <div className="text-[10px] text-blue-200/65">
                          Adm: {stu.admissionDate}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-blue-100/85 whitespace-nowrap">
                        {stu.fatherName}
                      </td>

                      <td className="py-2.5 px-3 font-mono text-sky-200/90 whitespace-nowrap">
                        {stu.parentPhone}
                      </td>

                      <td className="py-2.5 px-2.5 border-r border-blue-500/25">
                        {todayDisabled ? (
                          <div className="text-center text-[10px] text-slate-500 font-mono">—</div>
                        ) : (
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              disabled={todayBusy}
                              onClick={() => handleMarkCell(stu.id, todayKarachi, 'P')}
                              className={`inline-flex items-center gap-0.5 px-2 py-1 rounded text-[11px] font-bold transition-all cursor-pointer ${
                                stu.todayStatus === 'P'
                                  ? 'bg-emerald-600 text-white shadow-[0_0_10px_rgba(16,185,129,0.5)]'
                                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35 hover:bg-emerald-500/25'
                              }`}
                            >
                              <Check className="w-3 h-3" />P
                            </button>
                            <button
                              type="button"
                              disabled={todayBusy}
                              onClick={() => handleMarkCell(stu.id, todayKarachi, 'A')}
                              className={`inline-flex items-center gap-0.5 px-2 py-1 rounded text-[11px] font-bold transition-all cursor-pointer ${
                                stu.todayStatus === 'A'
                                  ? 'bg-rose-600 text-white shadow-[0_0_10px_rgba(244,63,94,0.5)]'
                                  : 'bg-rose-500/15 text-rose-300 border border-rose-400/35 hover:bg-rose-500/25'
                              }`}
                            >
                              <X className="w-3 h-3" />A
                            </button>
                          </div>
                        )}
                      </td>

                      {dates.map((d) => {
                        const status = stu.attendanceByDate[d];
                        const detail = stu.attendanceDetailsByDate?.[d];
                        const isBeforeAdm = d < stu.admissionDate;
                        const isToday = d === todayKarachi;
                        const cellKey = `${stu.id}:${d}`;
                        const busy = savingCellKey === cellKey;

                        if (isBeforeAdm) {
                          return (
                            <td
                              key={d}
                              title={`Before admission (${stu.admissionDate})`}
                              className={`p-1 text-center text-slate-600 font-mono ${
                                isToday ? 'bg-blue-950/30 border-x border-sky-400/30' : ''
                              }`}
                            >
                              —
                            </td>
                          );
                        }

                        const auditHint = detail
                          ? ` · Updated by ${detail.markedBy} at ${detail.updatedAt
                              .slice(0, 19)
                              .replace('T', ' ')}`
                          : '';

                        return (
                          <td
                            key={d}
                            className={`p-1 text-center ${
                              isToday ? 'bg-blue-950/30 border-x border-sky-400/30' : ''
                            }`}
                          >
                            <button
                              type="button"
                              disabled={busy}
                              title={`${stu.fullName} · ${d} (${
                                status === 'P' ? 'Present' : status === 'A' ? 'Absent' : 'Not Marked'
                              })${auditHint}`}
                              onClick={() => handleMarkCell(stu.id, d)}
                              className={`w-7 h-7 rounded-md font-mono font-bold text-[11px] transition-all cursor-pointer disabled:opacity-50 ${
                                status === 'P'
                                  ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/50 hover:bg-emerald-500/40'
                                  : status === 'A'
                                  ? 'bg-rose-500/25 text-rose-200 border border-rose-400/50 hover:bg-rose-500/40'
                                  : 'bg-[#040917]/90 text-transparent border border-dashed border-blue-500/25 hover:border-sky-400/60'
                              }`}
                            >
                              {busy ? '…' : status || '\u00A0'}
                            </button>
                          </td>
                        );
                      })}

                      <td className="py-2.5 px-3 text-right font-mono border-l border-blue-500/25">
                        <div className="font-bold text-sky-200 tabular-nums">
                          {stu.monthSummary.attendancePercentage}%
                        </div>
                        <div className="text-[10px] text-blue-200/70 tabular-nums">
                          {stu.monthSummary.presentCount}P · {stu.monthSummary.absentCount}A
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
