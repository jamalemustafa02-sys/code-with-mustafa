import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Briefcase,
  CalendarCheck2,
  ClipboardCheck,
  FileBarChart2,
  Lock,
  Plus,
  TrendingUp,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  formatCurrencyPKR,
  formatDisplayDate,
  formatMonthYearLabel,
  getClassTheme,
  getKarachiToday,
} from '../lib/timezone';
import type { DashboardData, NavTab, StaffRecord } from '../types';
import { AskAiModal, AskAiRobotAvatar } from './AskAiModal';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  error: string | null;
  onNavigate: (tab: NavTab, classId?: string) => void;
  onRefreshDashboard?: () => Promise<void>;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  loading,
  error,
  onNavigate,
  onRefreshDashboard,
}) => {
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  // Staff Directory Modal
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [staffList, setStaffList] = useState<StaffRecord[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState('Teacher');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffSalary, setStaffSalary] = useState('25000');
  const [staffJoinDate, setStaffJoinDate] = useState(getKarachiToday());
  const [savingStaff, setSavingStaff] = useState(false);

  const loadStaff = useCallback(async () => {
    setStaffLoading(true);
    setStaffError(null);
    try {
      const res = await apiFetch<{ staff: StaffRecord[] }>('/api/staff');
      setStaffList(res.staff);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Unable to load staff records.');
    } finally {
      setStaffLoading(false);
    }
  }, []);

  useEffect(() => {
    if (staffModalOpen) {
      loadStaff();
    }
  }, [staffModalOpen, loadStaff]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!staffName.trim() || !staffRole.trim()) return;
    setSavingStaff(true);
    setStaffError(null);
    try {
      await apiFetch<{ staff: StaffRecord }>('/api/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: staffName.trim(),
          role: staffRole.trim(),
          phone: staffPhone.trim(),
          monthlySalary: Number(staffSalary || 0),
          joiningDate: staffJoinDate,
        }),
      });
      setStaffName('');
      setStaffPhone('');
      await loadStaff();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Failed to save staff member.');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleToggleStaffStatus = async (member: StaffRecord) => {
    const nextStatus = member.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiFetch(`/api/staff/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadStaff();
      if (onRefreshDashboard) await onRefreshDashboard();
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Failed to update staff status.');
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-32 rounded-2xl eb-card animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-72 rounded-2xl eb-panel animate-pulse" />
          <div className="lg:col-span-5 h-72 rounded-2xl eb-panel animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl bg-rose-500/15 border border-rose-400/40 p-5 flex items-center gap-3 text-rose-200">
        <AlertCircle className="w-5 h-5 shrink-0 text-rose-400" />
        <span className="text-sm font-medium">{error}</span>
      </div>
    );
  }

  if (!data) return null;

  const monthlyStats = data.monthlyStats || [];
  const maxMonthlyCollection = Math.max(1, ...monthlyStats.map((m) => m.totalCollected));
  const activeBarItem =
    monthlyStats.find((m) => m.month === hoveredMonth) || monthlyStats[monthlyStats.length - 1];

  const totalMarkedToday = data.todayPresent + data.todayAbsent;
  const totalPoolToday = Math.max(1, data.totalStudents);
  const presentShare = Math.round((data.todayPresent / totalPoolToday) * 100);
  const absentShare = Math.round((data.todayAbsent / totalPoolToday) * 100);

  const perf = data.performanceAnalytics || {
    overallAttendanceRate: 0,
    overallFeeComplianceRate: 100,
    classPerformance: [],
  };

  // Compute smooth trend curve points for Monthly Statistics SVG (exact real database percentages)
  const chartPoints = monthlyStats.map((item, idx) => {
    const centerX = 62 + idx * 90;
    const maxBarHeight = 135;
    const attendanceHeight = Math.round((item.attendanceRate / 100) * maxBarHeight);
    return {
      x: centerX,
      y: 175 - attendanceHeight,
      rate: item.attendanceRate,
    };
  });

  const smoothLinePath = (() => {
    if (chartPoints.length === 0) return '';
    if (chartPoints.length === 1) return `M ${chartPoints[0].x} ${chartPoints[0].y}`;
    let d = `M ${chartPoints[0].x} ${chartPoints[0].y}`;
    for (let i = 0; i < chartPoints.length - 1; i += 1) {
      const p0 = chartPoints[i];
      const p1 = chartPoints[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  })();

  const smoothAreaPath =
    chartPoints.length > 0
      ? `${smoothLinePath} L ${chartPoints[chartPoints.length - 1].x} 175 L ${chartPoints[0].x} 175 Z`
      : '';

  return (
    <div className="space-y-7 relative">
      {/* Compact Fixed Top-Right Corner ASK AI Floating Button */}
      {!askAiOpen && (
        <button
          type="button"
          onClick={() => setAskAiOpen(true)}
          aria-label="Open Ask AI Attendance Assistant"
          className="fixed top-[4.25rem] right-3 sm:right-6 z-40 inline-flex items-center gap-2 px-3 py-2 rounded-2xl eb-btn-primary text-xs font-semibold shadow-[0_10px_28px_rgba(37,99,235,0.48),0_0_20px_rgba(56,189,248,0.22)] cursor-pointer"
        >
          <span className="w-6 h-6 rounded-lg bg-black/30 border border-blue-300/35 flex items-center justify-center shrink-0">
            <AskAiRobotAvatar sizeClass="w-5 h-5" />
          </span>
          <span>Ask AI</span>
        </button>
      )}

      {/* Top Action & Date Strip */}
      <div className="eb-panel rounded-2xl p-5 pr-28 sm:pr-36 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-sky-300">
            Talent Academy · {formatDisplayDate(data.todayDate)} (Asia/Karachi)
          </p>
          <h2 className="font-display text-2xl font-bold text-white mt-0.5">
            Smart School Dashboard
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('admission')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl eb-btn-primary text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            New Admission
          </button>
          <button
            type="button"
            onClick={() => onNavigate('attendance')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl eb-btn-secondary text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardCheck className="w-4 h-4 text-sky-300" />
            Mark Attendance
          </button>
        </div>
      </div>

      {/* Live Database KPI Grid (6 Core School Metrics — Fee Cards Removed from Main Dashboard) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Total Students */}
        <button
          type="button"
          onClick={() => onNavigate('students')}
          className="text-left rounded-2xl eb-card-bright p-5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-300">Total Students</span>
            <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/35 flex items-center justify-center text-sky-300">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-white tabular-nums">
            {data.totalStudents}
          </div>
          <p className="mt-1 text-xs text-blue-200/75">Active enrolled students</p>
        </button>

        {/* Total Staff */}
        <div className="rounded-2xl eb-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-blue-300">Total Staff</span>
              <div className="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300">
                <Briefcase className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3 font-display text-3xl font-bold text-white tabular-nums">
              {data.totalStaff ?? 0}
            </div>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-xs text-blue-200/75">Active faculty &amp; staff</span>
            <button
              type="button"
              onClick={() => setStaffModalOpen(true)}
              className="text-xs font-semibold text-sky-300 hover:text-sky-200 hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <UserCog className="w-3.5 h-3.5" />
              Manage
            </button>
          </div>
        </div>

        {/* Total Classes */}
        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          className="text-left rounded-2xl eb-card p-5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cyan-300">Total Classes</span>
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-white tabular-nums">
            {data.totalClasses}
          </div>
          <p className="mt-1 text-xs text-blue-200/75">PG through Second Year</p>
        </button>

        {/* Today's Attendance Rate */}
        <button
          type="button"
          onClick={() => onNavigate('attendance-history')}
          className="text-left rounded-2xl eb-card-bright p-5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-200">Today’s Attendance</span>
            <div className="w-9 h-9 rounded-xl bg-blue-500/25 border border-blue-400/40 flex items-center justify-center text-blue-200">
              <CalendarCheck2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold bg-gradient-to-r from-cyan-200 via-sky-200 to-blue-200 bg-clip-text text-transparent tabular-nums">
              {data.attendanceRatePercent}%
            </span>
            <span className="text-xs font-mono text-cyan-200/80 tabular-nums">
              ({totalMarkedToday}/{data.totalStudents} marked)
            </span>
          </div>
          <div className="mt-2.5">
            <svg viewBox="0 0 100 7" className="w-full h-2 rounded-full overflow-hidden">
              <defs>
                <linearGradient id="dashTodayAttGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#22D3EE" />
                  <stop offset="55%" stopColor="#3B82F6" />
                  <stop offset="100%" stopColor="#A855F7" />
                </linearGradient>
              </defs>
              <rect x="0" y="0.5" width="100" height="6" rx="3" fill="rgba(15, 32, 74, 0.6)" />
              <rect
                x="0"
                y="0.5"
                width={Math.min(100, Math.max(0, data.attendanceRatePercent))}
                height="6"
                rx="3"
                fill="url(#dashTodayAttGrad)"
              />
            </svg>
          </div>
        </button>

        {/* Present Students */}
        <div className="rounded-2xl eb-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-300">Present Students</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
              <UserCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-emerald-300 tabular-nums">
            {data.todayPresent}
          </div>
          <p className="mt-1 text-xs text-blue-200/75">Marked P for {data.todayDate}</p>
        </div>

        {/* Absent Students */}
        <button
          type="button"
          onClick={() => onNavigate('absent-students')}
          className="text-left rounded-2xl eb-card p-5 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-300">Absent Students</span>
            <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-400/35 flex items-center justify-center text-rose-300">
              <UserX className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-3 font-display text-3xl font-bold text-rose-300 tabular-nums">
            {data.todayAbsent}
          </div>
          <p className="mt-1 text-xs text-blue-200/75">Marked A for {data.todayDate}</p>
        </button>
      </div>

      {/* Monthly Statistics + Student Performance Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Monthly Statistics Chart */}
        <div className="lg:col-span-7 eb-panel rounded-2xl p-5 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-sky-400" />
                <h3 className="font-display text-base font-bold text-white">
                  Monthly Statistics (Activity &amp; Attendance)
                </h3>
              </div>
              <p className="text-xs text-blue-200/75 mt-0.5">
                Last 6 months from central SQLite database records
              </p>
            </div>
            {activeBarItem && (
              <div className="rounded-xl bg-blue-950/75 border border-blue-400/35 px-3 py-1.5 text-right shadow-[0_0_16px_rgba(37,99,235,0.2)]">
                <div className="text-[11px] font-semibold text-sky-300">
                  {formatMonthYearLabel(activeBarItem.month)}
                </div>
                <div className="font-mono text-xs font-bold text-white tabular-nums">
                  {activeBarItem.attendanceRate}% Attendance · {activeBarItem.admissionCollected > 0 ? 'Active Admissions' : 'Tracked'}
                </div>
              </div>
            )}
          </div>

          <div className="w-full">
            <svg
              viewBox="0 0 600 210"
              className="w-full h-52 select-none"
              role="img"
              aria-label="Monthly school statistics bar chart"
            >
              {/* Horizontal Guide Lines */}
              {[30, 80, 130, 175].map((yLine) => (
                <line
                  key={yLine}
                  x1="20"
                  y1={yLine}
                  x2="585"
                  y2={yLine}
                  stroke="rgba(59, 130, 246, 0.18)"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />
              ))}

              <defs>
                <linearGradient id="electricBarPrimary" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.88" />
                  <stop offset="52%" stopColor="#3B82F6" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.52" />
                </linearGradient>
                <linearGradient id="electricBarSecondary" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#67E8F9" stopOpacity="0.78" />
                  <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0.45" />
                </linearGradient>
                <linearGradient id="eduLineGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#22D3EE" />
                  <stop offset="50%" stopColor="#60A5FA" />
                  <stop offset="100%" stopColor="#A855F7" />
                </linearGradient>
                <linearGradient id="eduAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.24" />
                  <stop offset="65%" stopColor="#3B82F6" stopOpacity="0.09" />
                  <stop offset="100%" stopColor="#7C3AED" stopOpacity="0" />
                </linearGradient>
                <filter id="eduCyanGlow" x="-20%" y="-20%" width="140%" height="140%">
                  <feGaussianBlur stdDeviation="3" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {smoothAreaPath && (
                <path d={smoothAreaPath} fill="url(#eduAreaGrad)" />
              )}

              {monthlyStats.map((item, idx) => {
                const slotWidth = 90;
                const centerX = 62 + idx * slotWidth;
                const barWidth = 34;
                const maxBarHeight = 135;
                const attendanceHeight = Math.round((item.attendanceRate / 100) * maxBarHeight);
                const activityRatioHeight = Math.round(
                  (item.totalCollected / maxMonthlyCollection) * maxBarHeight
                );
                const primaryHeight = Math.max(attendanceHeight, activityRatioHeight);
                const yPrimary = 175 - primaryHeight;
                const ySecondary = 175 - activityRatioHeight;
                const isSelected = activeBarItem?.month === item.month;

                return (
                  <g
                    key={item.month}
                    onMouseEnter={() => setHoveredMonth(item.month)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={centerX - 38}
                      y={15}
                      width="76"
                      height="185"
                      rx="10"
                      fill={isSelected ? 'rgba(56, 189, 248, 0.12)' : 'transparent'}
                    />
                    {/* Frosted Baseline Track */}
                    <rect
                      x={centerX - barWidth / 2}
                      y={40}
                      width={barWidth}
                      height={maxBarHeight}
                      rx="7"
                      fill="rgba(12, 26, 62, 0.55)"
                      stroke="rgba(103, 232, 249, 0.14)"
                      strokeWidth="0.75"
                    />
                    {primaryHeight > 0 && (
                      <rect
                        x={centerX - barWidth / 2}
                        y={yPrimary}
                        width={barWidth}
                        height={Math.max(6, primaryHeight)}
                        rx="6"
                        fill="url(#electricBarPrimary)"
                      />
                    )}
                    {activityRatioHeight > 0 && (
                      <rect
                        x={centerX - barWidth / 2}
                        y={ySecondary}
                        width={barWidth}
                        height={Math.max(4, activityRatioHeight)}
                        rx="5"
                        fill="url(#electricBarSecondary)"
                      />
                    )}
                    <text
                      x={centerX}
                      y={27}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="600"
                      fill="#67E8F9"
                    >
                      {item.attendanceRate}%
                    </text>
                    <text
                      x={centerX}
                      y={195}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="#CBD5E1"
                    >
                      {item.label}
                    </text>
                  </g>
                );
              })}

              {smoothLinePath && (
                <path
                  d={smoothLinePath}
                  fill="none"
                  stroke="url(#eduLineGrad)"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  filter="url(#eduCyanGlow)"
                  pointerEvents="none"
                />
              )}

              {chartPoints.map((pt, idx) => (
                <circle
                  key={`pt-${idx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r="3.5"
                  fill="#ECFEFF"
                  stroke="#22D3EE"
                  strokeWidth="2"
                  pointerEvents="none"
                />
              ))}
            </svg>
          </div>

          <div className="pt-3 border-t border-blue-500/20 flex flex-wrap items-center justify-between gap-2 text-xs text-blue-200/80">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-400" /> Attendance Index
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" /> Monthly Activity Volume
              </span>
            </div>
            <div className="font-mono text-[11px] text-sky-300">
              Today split: {presentShare}% Present · {absentShare}% Absent · {data.todayNotMarked} Unmarked
            </div>
          </div>
        </div>

        {/* Student Performance Analytics */}
        <div className="lg:col-span-5 eb-panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-sky-400" />
              <h3 className="font-display text-base font-bold text-white">
                Student Performance Analytics
              </h3>
            </div>
            <p className="text-xs text-blue-200/75 mt-0.5">
              Live attendance consistency &amp; academic discipline across classes
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl eb-card-soft p-3 space-y-2">
              <div className="text-[11px] font-semibold text-cyan-300">Overall Attendance Rate</div>
              <div className="font-display text-2xl font-bold bg-gradient-to-r from-cyan-200 to-blue-200 bg-clip-text text-transparent tabular-nums">
                {perf.overallAttendanceRate}%
              </div>
              <svg viewBox="0 0 100 5" className="w-full h-1.5 rounded-full overflow-hidden">
                <defs>
                  <linearGradient id="perfOverviewAttGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#22D3EE" />
                    <stop offset="100%" stopColor="#3B82F6" />
                  </linearGradient>
                </defs>
                <rect x="0" y="0" width="100" height="5" rx="2.5" fill="rgba(15, 32, 74, 0.58)" />
                <rect
                  x="0"
                  y="0"
                  width={Math.min(100, Math.max(0, perf.overallAttendanceRate))}
                  height="5"
                  rx="2.5"
                  fill="url(#perfOverviewAttGrad)"
                />
              </svg>
            </div>
            <div className="rounded-xl eb-card-soft p-3 space-y-2">
              <div className="text-[11px] font-semibold text-blue-300">Compliance Index</div>
              <div className="font-display text-2xl font-bold bg-gradient-to-r from-sky-200 to-violet-200 bg-clip-text text-transparent tabular-nums">
                {perf.overallFeeComplianceRate}%
              </div>
              <svg viewBox="0 0 100 5" className="w-full h-1.5 rounded-full overflow-hidden">
                <defs>
                  <linearGradient id="perfOverviewCompGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#38BDF8" />
                    <stop offset="100%" stopColor="#8B5CF6" />
                  </linearGradient>
                </defs>
                <rect x="0" y="0" width="100" height="5" rx="2.5" fill="rgba(15, 32, 74, 0.58)" />
                <rect
                  x="0"
                  y="0"
                  width={Math.min(100, Math.max(0, perf.overallFeeComplianceRate))}
                  height="5"
                  rx="2.5"
                  fill="url(#perfOverviewCompGrad)"
                />
              </svg>
            </div>
          </div>

          <div className="space-y-2.5 max-h-48 overflow-y-auto pr-1">
            {perf.classPerformance.length === 0 ? (
              <div className="rounded-xl eb-card-soft p-4 text-center text-xs text-blue-200/75">
                Admit students and record attendance to populate class-level performance analytics.
              </div>
            ) : (
              perf.classPerformance.map((cls) => (
                <div
                  key={cls.classId}
                  className="rounded-xl eb-card-soft p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">
                      {cls.className}{' '}
                      <span className="text-blue-300/75 font-normal">({cls.studentCount})</span>
                    </span>
                    <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                      Att {cls.attendanceRate}% · Score {cls.feeComplianceRate}%
                    </span>
                  </div>
                  <svg viewBox="0 0 100 5" className="w-full h-1.5 rounded-full overflow-hidden">
                    <defs>
                      <linearGradient id={`perfClass-${cls.classId}`} x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#22D3EE" />
                        <stop offset="55%" stopColor="#3B82F6" />
                        <stop offset="100%" stopColor="#8B5CF6" />
                      </linearGradient>
                    </defs>
                    <rect x="0" y="0" width="100" height="5" rx="2.5" fill="rgba(15, 32, 74, 0.55)" />
                    <rect
                      x="0"
                      y="0"
                      width={Math.min(100, Math.max(0, cls.attendanceRate))}
                      height="5"
                      rx="2.5"
                      fill={`url(#perfClass-${cls.classId})`}
                    />
                  </svg>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Quick Navigation Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('fees')}
          className="text-left p-4 rounded-2xl eb-card cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-sky-300">
            <span className="inline-flex items-center gap-2">
              <Wallet className="w-4 h-4" />
              Fee Management
            </span>
            <Lock className="w-3.5 h-3.5 text-amber-300" />
          </div>
          <div className="text-xs text-blue-200/75 mt-1">Lock-key protected fee workspace</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('absent-students')}
          className="text-left p-4 rounded-2xl eb-card cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
            <UserX className="w-4 h-4" />
            Absent &amp; WhatsApp
          </div>
          <div className="text-xs text-blue-200/75 mt-1">Parent absence notifications</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('daily-summary')}
          className="text-left p-4 rounded-2xl eb-card cursor-pointer"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
            <FileBarChart2 className="w-4 h-4" />
            Daily Summary
          </div>
          <div className="text-xs text-blue-200/75 mt-1">Password-protected daily report</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('financial-summary')}
          className="text-left p-4 rounded-2xl eb-card cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-blue-300">
            <span className="inline-flex items-center gap-2">
              <Lock className="w-4 h-4" />
              Financial Summary
            </span>
            <Lock className="w-3.5 h-3.5 text-amber-300" />
          </div>
          <div className="text-xs text-blue-200/75 mt-1">Lock-key protected ledger</div>
        </button>
      </div>

      {/* Class-wise Summary Cards */}
      <div>
        <div className="flex items-center justify-between mb-3.5">
          <div>
            <h3 className="font-display text-lg font-bold text-white">
              Class-Wise Attendance &amp; Strength
            </h3>
            <p className="text-xs text-blue-200/75">
              Click any class card to open its student register and today’s attendance
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('attendance-history')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200 hover:underline cursor-pointer"
          >
            <CalendarCheck2 className="w-3.5 h-3.5" />
            Attendance History
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {data.classSummary.map((cls, idx) => {
            const theme = getClassTheme(idx);
            return (
              <button
                key={cls.classId}
                type="button"
                onClick={() => onNavigate('attendance', cls.classId)}
                className={`text-left rounded-2xl border p-4 transition-all shadow-[0_8px_24px_rgba(2,6,23,0.65)] ${theme.bg} ${theme.border} ${theme.hoverBorder} cursor-pointer`}
              >
                <div className="flex items-center justify-between mb-3">
                  <span className={`font-display text-base font-bold ${theme.accentText}`}>
                    {cls.className}
                  </span>
                  <span
                    className={`text-xs font-mono font-semibold px-2 py-0.5 rounded-md ${theme.chipBg} ${theme.accentText}`}
                  >
                    {cls.totalStudents} Students
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-blue-500/20 text-center">
                  <div>
                    <div className="text-[11px] text-blue-200/70">Present</div>
                    <div className="font-mono text-sm font-bold text-emerald-300 tabular-nums">
                      {cls.presentToday}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-blue-200/70">Absent</div>
                    <div className="font-mono text-sm font-bold text-rose-300 tabular-nums">
                      {cls.absentToday}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-blue-200/70">Unmarked</div>
                    <div className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                      {cls.notMarkedToday}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <AskAiModal open={askAiOpen} onClose={() => setAskAiOpen(false)} />

      {/* Staff Management Modal */}
      {staffModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Manage School Staff"
        >
          <div className="w-full max-w-2xl max-h-[88vh] eb-modal rounded-2xl flex flex-col overflow-hidden">
            <div className="bg-gradient-to-r from-[#5B21B6]/70 via-[#1D4ED8]/75 to-[#0891B2]/70 text-white px-5 py-4 flex items-center justify-between border-b border-cyan-300/30">
              <div className="flex items-center gap-2.5">
                <Briefcase className="w-5 h-5 text-sky-200" />
                <div>
                  <h3 className="font-display font-bold text-base">School Staff Directory</h3>
                  <p className="text-xs text-blue-100/80">
                    Real-time faculty and staff records persisted in SQLite
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStaffModalOpen(false)}
                aria-label="Close staff directory"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {staffError && (
                <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 text-xs text-rose-200">
                  {staffError}
                </div>
              )}

              <form
                onSubmit={handleAddStaff}
                className="rounded-xl eb-card-soft p-4 space-y-3"
              >
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Plus className="w-4 h-4 text-sky-400" />
                  Add Staff Member
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    required
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="Full Name"
                    className="px-3 py-2 rounded-xl eb-input text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value)}
                    placeholder="Role (e.g. Teacher, Coordinator)"
                    className="px-3 py-2 rounded-xl eb-input text-xs"
                  />
                  <input
                    type="text"
                    value={staffPhone}
                    onChange={(e) => setStaffPhone(e.target.value)}
                    placeholder="Phone Number"
                    className="px-3 py-2 rounded-xl eb-input text-xs font-mono"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min="0"
                      value={staffSalary}
                      onChange={(e) => setStaffSalary(e.target.value)}
                      placeholder="Salary (PKR)"
                      className="px-3 py-2 rounded-xl eb-input text-xs font-mono"
                    />
                    <input
                      type="date"
                      value={staffJoinDate}
                      onChange={(e) => setStaffJoinDate(e.target.value)}
                      className="px-2.5 py-2 rounded-xl eb-input text-xs font-mono"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingStaff ? 'Saving...' : 'Add Staff Member'}
                </button>
              </form>

              <div className="rounded-xl border border-cyan-300/22 overflow-x-auto bg-[#050d24]/55 backdrop-blur-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-blue-950/60 border-b border-blue-500/25 text-blue-200">
                      <th className="py-2.5 px-3">Code</th>
                      <th className="py-2.5 px-3">Name</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3 text-right">Salary (PKR)</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-500/15">
                    {staffLoading && staffList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-5 text-center text-blue-200/70">
                          Loading staff records...
                        </td>
                      </tr>
                    ) : staffList.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-5 text-center text-blue-200/70">
                          No staff records added yet.
                        </td>
                      </tr>
                    ) : (
                      staffList.map((m) => (
                        <tr key={m.id} className="hover:bg-blue-950/35">
                          <td className="py-2.5 px-3 font-mono text-sky-300">{m.staff_code}</td>
                          <td className="py-2.5 px-3 font-semibold text-white">{m.full_name}</td>
                          <td className="py-2.5 px-3 text-slate-300">{m.role}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-blue-100">
                            {formatCurrencyPKR(m.monthly_salary)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-mono font-bold px-2 py-0.5 rounded border ${
                                m.status === 'ACTIVE'
                                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                                  : 'bg-slate-500/15 text-slate-300 border-slate-500/35'
                              }`}
                            >
                              {m.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleStaffStatus(m)}
                              className="text-xs font-semibold text-sky-300 hover:underline cursor-pointer"
                            >
                              {m.status === 'ACTIVE' ? 'Set Inactive' : 'Activate'}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
