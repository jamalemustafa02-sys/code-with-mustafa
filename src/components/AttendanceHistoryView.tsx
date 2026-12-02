import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRightLeft,
  Calendar,
  CalendarCheck2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileText,
  History,
  Phone,
  Search,
  User,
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
  getMonthFirstWeekdayOffset,
  MONTH_OPTIONS,
  shiftMonthString,
} from '../lib/timezone';
import type {
  AttendanceClassOverviewResponse,
  AttendanceHistoryClassStudentsResponse,
  ClassSummaryCard,
  StudentFullAttendanceHistoryResponse,
} from '../types';

interface AttendanceHistoryViewProps {
  classes: ClassSummaryCard[];
}

type LifetimeFilterTab = 'ALL' | 'PRESENT' | 'ABSENT';

export const AttendanceHistoryView: React.FC<AttendanceHistoryViewProps> = ({ classes }) => {
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [overview, setOverview] = useState<AttendanceClassOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const [classStudentsData, setClassStudentsData] =
    useState<AttendanceHistoryClassStudentsResponse | null>(null);
  const [studentsLoading, setStudentsLoading] = useState(false);

  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [studentMonth, setStudentMonth] = useState<string>(getKarachiCurrentMonth());
  const [studentHistory, setStudentHistory] = useState<StudentFullAttendanceHistoryResponse | null>(
    null
  );
  const [studentLoading, setStudentLoading] = useState(false);

  const [fullMonthExpanded, setFullMonthExpanded] = useState(false);
  const [lifetimeTab, setLifetimeTab] = useState<LifetimeFilterTab>('ALL');
  const [showEmptyClasses, setShowEmptyClasses] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await apiFetch<AttendanceClassOverviewResponse>('/api/attendance/overview');
      setOverview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load classes.');
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  const loadClassStudents = useCallback(async () => {
    if (!selectedClassId) return;
    setStudentsLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        classId: selectedClassId,
        search: search.trim(),
      });
      const res = await apiFetch<AttendanceHistoryClassStudentsResponse>(
        `/api/attendance/history/class-students?${qs.toString()}`
      );
      setClassStudentsData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load class student list.');
    } finally {
      setStudentsLoading(false);
    }
  }, [selectedClassId, search]);

  const loadStudentHistory = useCallback(async () => {
    if (!selectedStudentId) return;
    setStudentLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ month: studentMonth });
      const res = await apiFetch<StudentFullAttendanceHistoryResponse>(
        `/api/attendance/history/student/${selectedStudentId}?${qs.toString()}`
      );
      setStudentHistory(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student attendance history.');
    } finally {
      setStudentLoading(false);
    }
  }, [selectedStudentId, studentMonth]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (selectedClassId) {
      loadClassStudents();
    }
  }, [selectedClassId, loadClassStudents]);

  useEffect(() => {
    if (selectedStudentId) {
      loadStudentHistory();
    }
  }, [selectedStudentId, loadStudentHistory]);

  const handleOpenStudentPanel = (studentId: number) => {
    setSelectedStudentId(studentId);
    setFullMonthExpanded(false);
    setLifetimeTab('ALL');
  };

  const liveCurrentMonth = overview?.currentMonth || getKarachiCurrentMonth();
  const todayKarachi = overview?.todayDate || getKarachiToday();

  const [selYear, selMonthPart] = useMemo(() => {
    const [y, m] = studentMonth.split('-');
    return [y || liveCurrentMonth.slice(0, 4), m || liveCurrentMonth.slice(5, 7)];
  }, [studentMonth, liveCurrentMonth]);

  const yearOptions = useMemo(() => {
    const admYear = studentHistory
      ? Number(studentHistory.student.admissionDate.slice(0, 4))
      : Number(liveCurrentMonth.slice(0, 4)) - 2;
    const curYear = Number(liveCurrentMonth.slice(0, 4));
    const sYear = Number(selYear);
    const minY = Math.min(admYear, curYear - 3, sYear);
    const maxY = Math.max(curYear + 2, sYear + 1);
    const list: string[] = [];
    for (let y = minY; y <= maxY; y += 1) {
      list.push(String(y));
    }
    return list;
  }, [studentHistory, liveCurrentMonth, selYear]);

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

  // ──────────────────────────────────────────────────────────────────────────
  // VIEW 1: CLASS-WISE CLICKABLE BOXES
  // ──────────────────────────────────────────────────────────────────────────
  if (!selectedClassId) {
    const enrolledClasses = classCards.filter((c) => c.totalStudents > 0);
    const visibleClassCards = showEmptyClasses ? classCards : enrolledClasses;

    return (
      <div className="space-y-6">
        <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_18px_rgba(37,99,235,0.45)]">
              <CalendarCheck2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Attendance History — Class Directory
              </h2>
              <p className="text-xs text-blue-200/80">
                Select any class below to inspect individual student calendars, full monthly
                records, and complete lifetime attendance history
              </p>
            </div>
          </div>

          <div className="text-xs font-mono text-sky-200 bg-blue-950/60 border border-blue-400/30 rounded-xl px-3.5 py-2 flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400" />
            <span>Permanent Database Archive · {formatDisplayDate(todayKarachi)}</span>
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2.5 text-sm text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div className="eb-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-white">
                {showEmptyClasses
                  ? `All School Classes (${visibleClassCards.length})`
                  : `Classes With Enrolled Students (${visibleClassCards.length})`}
              </h3>
              <p className="text-xs text-blue-200/75">
                Synchronized directly from the central student database · includes class transfers
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowEmptyClasses((v) => !v)}
              className="px-3 py-1.5 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer self-start sm:self-auto"
            >
              {showEmptyClasses
                ? `Show Enrolled Only (${enrolledClasses.length})`
                : `Show All Classes (${classCards.length})`}
            </button>
          </div>

          {overviewLoading && classCards.length === 0 ? (
            <div className="py-10 text-center text-sm text-blue-200/80">
              Loading classes from database...
            </div>
          ) : visibleClassCards.length === 0 ? (
            <div className="py-10 text-center space-y-2 rounded-2xl border border-blue-500/20 bg-[#040917]/60">
              <p className="text-sm font-semibold text-white">
                No students are enrolled in any class yet.
              </p>
              <p className="text-xs text-blue-200/75">
                Admit a student from New Admission and their class box will appear here
                automatically with their exact student count.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {visibleClassCards.map((cls, idx) => {
                const theme = getClassTheme(idx);
                return (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => {
                      setSelectedClassId(cls.classId);
                      setSelectedStudentId(null);
                      setStudentHistory(null);
                      setSearch('');
                    }}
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
                          <span>
                            {cls.totalStudents === 1 ? 'Student Enrolled' : 'Students Enrolled'}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-md ${theme.chipBg} ${theme.accentText}`}
                      >
                        Today {cls.attendancePercentage}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 mt-4 pt-3 border-t border-blue-400/20 text-xs">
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
                    </div>

                    <div className="mt-3 text-[11px] font-semibold text-sky-300 group-hover:text-white flex items-center justify-between">
                      <span>Open Student List</span>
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
  // VIEW 2: CLASS STUDENT DIRECTORY + SIDE STUDENT HISTORY PANEL
  // ──────────────────────────────────────────────────────────────────────────
  const activeClassName =
    classStudentsData?.className ||
    classCards.find((c) => c.classId === selectedClassId)?.className ||
    selectedClassId;

  const weekdayOffset = studentHistory
    ? getMonthFirstWeekdayOffset(studentHistory.selectedMonthData.month)
    : 0;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setSelectedClassId(null);
              setSelectedStudentId(null);
              setStudentHistory(null);
              setSearch('');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            All Classes
          </button>

          <div>
            <h2 className="font-display text-xl font-bold text-white">
              {activeClassName} — Student Attendance History
            </h2>
            <p className="text-xs text-blue-200/80">
              Search or double-click any student to open their complete Monthly &amp; Lifetime
              Attendance History panel
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedClassId}
            onChange={(e) => {
              setSelectedClassId(e.target.value);
              setSelectedStudentId(null);
              setStudentHistory(null);
            }}
            aria-label="Switch Class"
            className="px-3 py-2 rounded-xl eb-input text-xs font-semibold"
          >
            {classCards.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.className} ({c.totalStudents})
              </option>
            ))}
          </select>

          <div className="relative min-w-[220px]">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Name, Roll No, or ID"
              className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-xs"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2.5 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Split Layout: Student Table Left + Side Student History Panel Right */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Class Students Directory */}
        <div
          className={`eb-panel rounded-2xl overflow-hidden ${
            selectedStudentId ? 'xl:col-span-5' : 'xl:col-span-12'
          }`}
        >
          <div className="px-4 py-3 bg-blue-950/55 border-b border-blue-500/25 flex items-center justify-between gap-2">
            <div className="text-xs font-bold text-white">
              {activeClassName} Students ({classStudentsData?.students.length ?? 0})
            </div>
            <div className="text-[11px] text-blue-200/75">
              Click or double-click a student to inspect history
            </div>
          </div>

          {studentsLoading && !classStudentsData ? (
            <div className="p-8 text-center text-sm text-blue-200/80">
              Loading students in {activeClassName}...
            </div>
          ) : !classStudentsData || classStudentsData.students.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-white">
                No active students match in {activeClassName}.
              </p>
              <p className="text-xs text-blue-200/75">
                Admit students to {activeClassName} or clear your search term.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[75vh] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-blue-950/45 border-b border-blue-500/20 text-blue-200 font-semibold sticky top-0 z-10">
                    <th className="py-2.5 px-3">Roll No</th>
                    <th className="py-2.5 px-3">Student Name</th>
                    <th className="py-2.5 px-3">Father Name</th>
                    {!selectedStudentId && <th className="py-2.5 px-3">Contact Number</th>}
                    <th className="py-2.5 px-3 text-right">Lifetime Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-blue-500/15">
                  {classStudentsData.students.map((stu) => {
                    const isSelected = selectedStudentId === stu.id;
                    return (
                      <tr
                        key={stu.id}
                        onClick={() => handleOpenStudentPanel(stu.id)}
                        onDoubleClick={() => handleOpenStudentPanel(stu.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-600/25 border-blue-400/40'
                            : 'hover:bg-blue-950/45'
                        }`}
                      >
                        <td className="py-3 px-3 font-mono">
                          <div className="font-bold text-sky-300">{stu.rollNumber}</div>
                          <div className="text-[10px] text-blue-200/65">{stu.studentCode}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-white">{stu.fullName}</div>
                          {selectedStudentId && (
                            <div className="text-[10px] font-mono text-sky-200/80 mt-0.5">
                              {stu.parentPhone}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-blue-100/85">{stu.fatherName}</td>
                        {!selectedStudentId && (
                          <td className="py-3 px-3 font-mono text-sky-200/90">
                            {stu.parentPhone}
                          </td>
                        )}
                        <td className="py-3 px-3 text-right font-mono">
                          <div className="font-bold text-sky-200 tabular-nums">
                            {stu.attendancePercentage}%
                          </div>
                          <div className="text-[10px] text-blue-200/70 tabular-nums">
                            {stu.presentDays}P · {stu.absentDays}A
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

        {/* Right: Side Student Attendance History Panel */}
        {selectedStudentId && (
          <div className="xl:col-span-7 eb-panel rounded-2xl overflow-hidden">
            {studentLoading && !studentHistory ? (
              <div className="p-10 text-center text-sm text-blue-200/80">
                Loading student lifetime &amp; monthly attendance history...
              </div>
            ) : studentHistory ? (
              <div className="divide-y divide-blue-500/20">
                {/* Panel Header */}
                <div className="p-5 bg-gradient-to-r from-[#162D6E]/70 via-[#0B1738]/90 to-[#050B1D] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-blue-500/20 border border-blue-400/40 text-sky-300 flex items-center justify-center shrink-0">
                      <User className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-bold text-white">
                        {studentHistory.student.fullName}
                      </h3>
                      <div className="text-xs text-blue-200/85 mt-0.5 space-y-0.5">
                        <div>
                          Father: <span className="text-white font-medium">{studentHistory.student.fatherName}</span>
                          {' · '}
                          Class: <span className="text-sky-300 font-semibold">{studentHistory.student.className}</span>
                        </div>
                        <div className="font-mono text-[11px] text-blue-200/80 flex flex-wrap items-center gap-x-2">
                          <span>Roll No: {studentHistory.student.rollNumber}</span>
                          <span>·</span>
                          <span>ID: {studentHistory.student.studentCode}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-sky-200">
                            <Phone className="w-3 h-3" />
                            {studentHistory.student.parentPhone}
                          </span>
                        </div>
                        <div className="text-[11px] text-blue-200/70">
                          Admission Date:{' '}
                          <span className="font-mono text-white">
                            {studentHistory.student.admissionDate}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        downloadProtectedFile(
                          `/api/exports/student-attendance-pdf?studentId=${encodeURIComponent(
                            String(studentHistory.student.id)
                          )}&month=${encodeURIComponent(studentHistory.selectedMonth)}`,
                          `student-${studentHistory.student.studentCode}-attendance-${studentHistory.selectedMonth}.pdf`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Export PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudentId(null);
                        setStudentHistory(null);
                      }}
                      aria-label="Close student history panel"
                      className="p-1.5 rounded-xl eb-btn-secondary cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Class Transfer Audit Trail (if transferred) */}
                {studentHistory.classTransfers.length > 0 && (
                  <div className="px-5 py-3 bg-blue-950/40 flex flex-wrap items-center gap-2 text-xs">
                    <ArrowRightLeft className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="font-semibold text-sky-200">Class Transfer Trail:</span>
                    {studentHistory.classTransfers.map((tr) => (
                      <span
                        key={tr.id}
                        className="font-mono text-[11px] text-blue-100 bg-blue-500/15 border border-blue-400/30 px-2 py-0.5 rounded"
                      >
                        {tr.fromClassName} → {tr.toClassName} ({tr.transferredAt.slice(0, 10)})
                      </span>
                    ))}
                  </div>
                )}

                {/* Lifetime Attendance Summary Stats */}
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="font-display text-sm font-bold text-white">
                      Lifetime Attendance Overview ({studentHistory.lifetimeStats.admissionDate} →{' '}
                      {studentHistory.lifetimeStats.todayDate})
                    </h4>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    <div className="rounded-xl eb-card-soft p-3">
                      <div className="text-[10px] text-blue-200/80">Days Recorded</div>
                      <div className="font-display text-xl font-bold text-white tabular-nums mt-0.5">
                        {studentHistory.lifetimeStats.totalSchoolDaysRecorded}
                      </div>
                    </div>
                    <div className="rounded-xl eb-card-soft p-3">
                      <div className="text-[10px] text-emerald-300">Total Present</div>
                      <div className="font-display text-xl font-bold text-emerald-300 tabular-nums mt-0.5">
                        {studentHistory.lifetimeStats.totalPresentDays}
                      </div>
                    </div>
                    <div className="rounded-xl eb-card-soft p-3">
                      <div className="text-[10px] text-rose-300">Total Absent</div>
                      <div className="font-display text-xl font-bold text-rose-300 tabular-nums mt-0.5">
                        {studentHistory.lifetimeStats.totalAbsentDays}
                      </div>
                    </div>
                    <div className="rounded-xl eb-card-soft p-3">
                      <div className="text-[10px] text-amber-300">Not Marked</div>
                      <div className="font-display text-xl font-bold text-amber-300 tabular-nums mt-0.5">
                        {studentHistory.lifetimeStats.totalNotMarkedDays}
                      </div>
                    </div>
                    <div className="rounded-xl eb-card-bright p-3 col-span-2 sm:col-span-1 space-y-1.5">
                      <div className="text-[10px] text-cyan-200">Attendance %</div>
                      <div className="font-display text-xl font-bold bg-gradient-to-r from-cyan-200 to-blue-200 bg-clip-text text-transparent tabular-nums">
                        {studentHistory.lifetimeStats.attendancePercentage}%
                      </div>
                      <svg viewBox="0 0 100 4" className="w-full h-1 rounded-full overflow-hidden">
                        <defs>
                          <linearGradient id="histLifeAttGrad" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#22D3EE" />
                            <stop offset="55%" stopColor="#3B82F6" />
                            <stop offset="100%" stopColor="#A855F7" />
                          </linearGradient>
                        </defs>
                        <rect x="0" y="0" width="100" height="4" rx="2" fill="rgba(15, 32, 74, 0.55)" />
                        <rect
                          x="0"
                          y="0"
                          width={Math.min(100, Math.max(0, studentHistory.lifetimeStats.attendancePercentage))}
                          height="4"
                          rx="2"
                          fill="url(#histLifeAttGrad)"
                        />
                      </svg>
                    </div>
                  </div>
                </div>

                {/* Month & Year Selector + Monthly Calendar */}
                <div className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-sky-400" />
                      <h4 className="font-display text-sm font-bold text-white">
                        Monthly Attendance Calendar —{' '}
                        {formatMonthYearLabel(studentHistory.selectedMonthData.month)}
                      </h4>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setStudentMonth((m) => shiftMonthString(m, -1))}
                        aria-label="Previous Month"
                        className="p-1.5 rounded-lg eb-btn-secondary cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>

                      <select
                        value={selMonthPart}
                        onChange={(e) => setStudentMonth(`${selYear}-${e.target.value}`)}
                        aria-label="Student Month Selector"
                        className="px-2.5 py-1.5 rounded-lg eb-input text-xs font-semibold"
                      >
                        {MONTH_OPTIONS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>

                      <select
                        value={selYear}
                        onChange={(e) => setStudentMonth(`${e.target.value}-${selMonthPart}`)}
                        aria-label="Student Year Selector"
                        className="px-2.5 py-1.5 rounded-lg eb-input text-xs font-mono font-semibold"
                      >
                        {yearOptions.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setStudentMonth((m) => shiftMonthString(m, 1))}
                        aria-label="Next Month"
                        className="p-1.5 rounded-lg eb-btn-secondary cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>

                      {studentMonth !== liveCurrentMonth && (
                        <button
                          type="button"
                          onClick={() => setStudentMonth(liveCurrentMonth)}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-500/20 border border-blue-400/40 text-[11px] font-semibold text-sky-200 cursor-pointer"
                        >
                          Current
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Calendar Weekday Headers */}
                  <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-blue-300/75">
                    {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
                      <div key={wd} className="py-1">
                        {wd}
                      </div>
                    ))}
                  </div>

                  {/* Calendar Day Cells */}
                  <div className="grid grid-cols-7 gap-1.5">
                    {Array.from({ length: weekdayOffset }).map((_, i) => (
                      <div key={`pad-${i}`} className="h-12 rounded-lg bg-transparent" />
                    ))}

                    {studentHistory.selectedMonthData.calendarDays.map((day) => {
                      const isToday = day.date === studentHistory.todayDate;
                      const badge =
                        day.status === 'P'
                          ? 'P'
                          : day.status === 'A'
                          ? 'A'
                          : day.status === 'NOT_MARKED'
                          ? '·'
                          : '—';

                      const toneClass =
                        day.status === 'P'
                          ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                          : day.status === 'A'
                          ? 'bg-rose-500/20 border-rose-400/45 text-rose-200'
                          : day.status === 'NOT_MARKED'
                          ? 'bg-amber-500/10 border-amber-400/25 text-amber-200/80'
                          : 'bg-[#040917]/60 border-blue-500/10 text-slate-600';

                      return (
                        <div
                          key={day.date}
                          title={`${day.date} · ${day.status}${
                            day.className ? ` (${day.className})` : ''
                          }`}
                          className={`h-12 rounded-lg border px-1.5 py-1 flex flex-col justify-between ${toneClass} ${
                            isToday ? 'ring-2 ring-sky-400/80' : ''
                          }`}
                        >
                          <div className="text-[10px] font-mono opacity-80">{day.dayNumber}</div>
                          <div className="text-center font-mono font-bold text-xs leading-none">
                            {badge}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Clickable Expandable Section: FULL MONTH ATTENDANCE */}
                  <div className="rounded-xl border border-cyan-300/28 bg-[#050d24]/55 backdrop-blur-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setFullMonthExpanded((v) => !v)}
                      aria-expanded={fullMonthExpanded}
                      className="w-full px-4 py-3 flex items-center justify-between gap-2 bg-gradient-to-r from-[#312e81]/42 via-[#1e3a8a]/48 to-[#083344]/45 hover:from-[#4338ca]/50 transition-colors cursor-pointer text-left"
                    >
                      <div>
                        <div className="font-display text-xs sm:text-sm font-bold text-white uppercase tracking-wide">
                          FULL MONTH ATTENDANCE —{' '}
                          {formatMonthYearLabel(studentHistory.selectedMonthData.month)}
                        </div>
                        <div className="text-[11px] font-mono text-blue-200/80 mt-0.5">
                          Present: {studentHistory.selectedMonthData.presentDays} · Absent:{' '}
                          {studentHistory.selectedMonthData.absentDays} · Not Marked:{' '}
                          {studentHistory.selectedMonthData.notMarkedDays} · Rate:{' '}
                          {studentHistory.selectedMonthData.attendancePercentage}%
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-sky-300 shrink-0">
                        <span>{fullMonthExpanded ? 'Hide Details' : 'View Full Month'}</span>
                        {fullMonthExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </span>
                    </button>

                    {fullMonthExpanded && (
                      <div className="p-4 space-y-4 border-t border-blue-500/25">
                        {/* Monthly Summary Strip */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                          <div className="rounded-lg bg-emerald-500/10 border border-emerald-400/30 p-2.5">
                            <div className="text-[10px] text-emerald-300">Total Present</div>
                            <div className="font-mono text-lg font-bold text-emerald-200">
                              {studentHistory.selectedMonthData.presentDays}
                            </div>
                          </div>
                          <div className="rounded-lg bg-rose-500/10 border border-rose-400/30 p-2.5">
                            <div className="text-[10px] text-rose-300">Total Absent</div>
                            <div className="font-mono text-lg font-bold text-rose-200">
                              {studentHistory.selectedMonthData.absentDays}
                            </div>
                          </div>
                          <div className="rounded-lg bg-amber-500/10 border border-amber-400/30 p-2.5">
                            <div className="text-[10px] text-amber-300">Total Not Marked</div>
                            <div className="font-mono text-lg font-bold text-amber-200">
                              {studentHistory.selectedMonthData.notMarkedDays}
                            </div>
                          </div>
                          <div className="rounded-lg bg-gradient-to-br from-cyan-500/18 via-blue-500/16 to-violet-500/16 border border-cyan-300/35 p-2.5 space-y-1">
                            <div className="text-[10px] text-cyan-200">Monthly Percentage</div>
                            <div className="font-mono text-lg font-bold text-cyan-200 tabular-nums">
                              {studentHistory.selectedMonthData.attendancePercentage}%
                            </div>
                            <svg viewBox="0 0 100 4" className="w-full h-1 rounded-full overflow-hidden">
                              <defs>
                                <linearGradient id="histMonthAttGrad" x1="0" y1="0" x2="1" y2="0">
                                  <stop offset="0%" stopColor="#22D3EE" />
                                  <stop offset="100%" stopColor="#8B5CF6" />
                                </linearGradient>
                              </defs>
                              <rect x="0" y="0" width="100" height="4" rx="2" fill="rgba(15, 32, 74, 0.55)" />
                              <rect
                                x="0"
                                y="0"
                                width={Math.min(100, Math.max(0, studentHistory.selectedMonthData.attendancePercentage))}
                                height="4"
                                rx="2"
                                fill="url(#histMonthAttGrad)"
                              />
                            </svg>
                          </div>
                        </div>

                        {/* Present & Absent Dates Lists */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div className="rounded-lg border border-emerald-400/25 bg-[#040c1f]/55 backdrop-blur-md p-3">
                            <div className="font-semibold text-emerald-300 mb-1.5">
                              Dates Present ({studentHistory.selectedMonthData.presentDates.length})
                            </div>
                            {studentHistory.selectedMonthData.presentDates.length === 0 ? (
                              <div className="text-blue-200/60">No present dates in this month.</div>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                                {studentHistory.selectedMonthData.presentDates.map((d) => (
                                  <span
                                    key={d.date}
                                    className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-200 border border-emerald-400/30"
                                  >
                                    {d.date}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="rounded-lg border border-rose-400/25 bg-[#040c1f]/55 backdrop-blur-md p-3">
                            <div className="font-semibold text-rose-300 mb-1.5">
                              Dates Absent ({studentHistory.selectedMonthData.absentDates.length})
                            </div>
                            {studentHistory.selectedMonthData.absentDates.length === 0 ? (
                              <div className="text-blue-200/60">No absent dates in this month.</div>
                            ) : (
                              <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                                {studentHistory.selectedMonthData.absentDates.map((d) => (
                                  <span
                                    key={d.date}
                                    className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-200 border border-rose-400/30"
                                  >
                                    {d.date}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Every Date-by-Date Record for the Month */}
                        <div className="max-h-64 overflow-y-auto rounded-lg border border-blue-500/20">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-blue-950/60 text-blue-200 font-semibold sticky top-0">
                                <th className="py-2 px-3">Date</th>
                                <th className="py-2 px-3">Day</th>
                                <th className="py-2 px-3">Status</th>
                                <th className="py-2 px-3">Class</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-blue-500/15">
                              {studentHistory.selectedMonthData.calendarDays
                                .filter((d) => d.status !== 'BEFORE_ADMISSION' && d.status !== 'FUTURE')
                                .map((d) => (
                                  <tr key={d.date} className="hover:bg-blue-950/30">
                                    <td className="py-1.5 px-3 font-mono text-slate-200">
                                      {d.date}
                                    </td>
                                    <td className="py-1.5 px-3 text-blue-200/80">
                                      {formatShortWeekday(d.date)}
                                    </td>
                                    <td className="py-1.5 px-3">
                                      <span
                                        className={`font-mono font-bold px-2 py-0.5 rounded border text-[11px] ${
                                          d.status === 'P'
                                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                                            : d.status === 'A'
                                            ? 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                                            : 'bg-amber-500/10 text-amber-300 border-amber-400/30'
                                        }`}
                                      >
                                        {d.status === 'P'
                                          ? 'PRESENT (P)'
                                          : d.status === 'A'
                                          ? 'ABSENT (A)'
                                          : 'NOT MARKED'}
                                      </span>
                                    </td>
                                    <td className="py-1.5 px-3 text-blue-200/80">
                                      {d.className || studentHistory.student.className}
                                    </td>
                                  </tr>
                                ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Complete Lifetime History: Month-by-Month + All Date-Wise Entries */}
                <div className="p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm font-bold text-white">
                        Complete Lifetime Attendance History
                      </h4>
                      <p className="text-[11px] text-blue-200/75">
                        Every month &amp; recorded attendance date from Admission Date (
                        {studentHistory.student.admissionDate}) up to Today
                      </p>
                    </div>
                  </div>

                  {/* Month-by-Month Summary Table */}
                  <div className="rounded-xl border border-blue-500/20 overflow-hidden">
                    <div className="px-3.5 py-2 bg-blue-950/50 border-b border-blue-500/20 text-[11px] font-bold text-blue-200">
                      Month-by-Month Summary (Click any month to open its calendar above)
                    </div>
                    <div className="max-h-48 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-[#050C1F] border-b border-blue-500/15 text-[11px] text-blue-300/80">
                            <th className="py-2 px-3">Month</th>
                            <th className="py-2 px-3 text-right">Present</th>
                            <th className="py-2 px-3 text-right">Absent</th>
                            <th className="py-2 px-3 text-right">Not Marked</th>
                            <th className="py-2 px-3 text-right">Rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-blue-500/15">
                          {studentHistory.monthlySummaries.map((ms) => (
                            <tr
                              key={ms.month}
                              onClick={() => setStudentMonth(ms.month)}
                              className={`cursor-pointer transition-colors ${
                                ms.month === studentHistory.selectedMonth
                                  ? 'bg-blue-600/20'
                                  : 'hover:bg-blue-950/35'
                              }`}
                            >
                              <td className="py-2 px-3 font-semibold text-white">
                                {formatMonthYearLabel(ms.month)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-emerald-300 tabular-nums">
                                {ms.presentDays}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-rose-300 tabular-nums">
                                {ms.absentDays}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-amber-300 tabular-nums">
                                {ms.notMarkedDays}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-sky-200 tabular-nums">
                                {ms.attendancePercentage}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Date-Wise Lifetime Record Filter */}
                  <div className="rounded-xl border border-blue-500/20 overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-blue-950/50 border-b border-blue-500/20 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-blue-200">
                        All Recorded Date-Wise History ({studentHistory.allRecordedEntries.length}{' '}
                        days)
                      </span>
                      <div className="inline-flex rounded-lg border border-blue-500/30 bg-[#040917] p-0.5 text-[11px] font-semibold">
                        {(
                          [
                            {
                              id: 'ALL',
                              label: `All (${studentHistory.allRecordedEntries.length})`,
                            },
                            {
                              id: 'PRESENT',
                              label: `Present (${studentHistory.presentHistoryDates.length})`,
                            },
                            {
                              id: 'ABSENT',
                              label: `Absent (${studentHistory.absentHistoryDates.length})`,
                            },
                          ] as Array<{ id: LifetimeFilterTab; label: string }>
                        ).map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setLifetimeTab(t.id)}
                            className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                              lifetimeTab === t.id
                                ? 'bg-blue-600 text-white'
                                : 'text-blue-200/80 hover:text-white'
                            }`}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="max-h-60 overflow-y-auto divide-y divide-blue-500/15 text-xs">
                      {(() => {
                        const rows =
                          lifetimeTab === 'PRESENT'
                            ? studentHistory.presentHistoryDates.map((r) => ({
                                ...r,
                                status: 'P' as const,
                              }))
                            : lifetimeTab === 'ABSENT'
                            ? studentHistory.absentHistoryDates.map((r) => ({
                                ...r,
                                status: 'A' as const,
                              }))
                            : studentHistory.allRecordedEntries;

                        if (rows.length === 0) {
                          return (
                            <div className="p-5 text-center text-blue-200/70">
                              No recorded attendance entries in this view yet.
                            </div>
                          );
                        }

                        return rows.map((entry) => (
                          <div
                            key={`${entry.attendanceId}-${entry.date}`}
                            className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-blue-950/30"
                          >
                            <div>
                              <span className="font-mono font-semibold text-white">
                                {entry.date}
                              </span>
                              <span className="text-[11px] text-blue-200/70 ml-2">
                                {formatShortWeekday(entry.date)} · Class: {entry.className}
                              </span>
                            </div>
                            <span
                              className={`font-mono font-bold px-2 py-0.5 rounded border text-[11px] ${
                                entry.status === 'P'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                                  : 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                              }`}
                            >
                              {entry.status === 'P' ? 'P · PRESENT' : 'A · ABSENT'}
                            </span>
                          </div>
                        ));
                      })()}
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};
