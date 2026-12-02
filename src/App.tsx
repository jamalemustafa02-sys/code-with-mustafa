import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CreditCard,
  Database,
  FileBarChart2,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Lock,
  LockOpen,
  LogOut,
  Menu,
  ShieldCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { AbsentStudentsView } from './components/AbsentStudentsView';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { AttendanceHistoryView } from './components/AttendanceHistoryView';
import { AttendanceView } from './components/AttendanceView';
import { DailySummaryView } from './components/DailySummaryView';
import { DashboardView } from './components/DashboardView';
import { FeeManagementView } from './components/FeeManagementView';
import { FinancialSummaryView } from './components/FinancialSummaryView';
import { LoginScreen } from './components/LoginScreen';
import { NewAdmissionView } from './components/NewAdmissionView';
import { PendingFeesView } from './components/PendingFeesView';
import { ReportsBackupsView } from './components/ReportsBackupsView';
import { StudentsView } from './components/StudentsView';
import { TestDuesPendingView } from './components/TestDuesPendingView';
import { TestDuesSheetView } from './components/TestDuesSheetView';
import { TestUserAdmissionView } from './components/TestUserAdmissionView';
import {
  apiFetch,
  clearAllTokens,
  getDailySummaryToken,
  getFinancialToken,
  getMainToken,
  getTestDuesToken,
  setFinancialToken,
  setTestDuesToken,
} from './lib/api';
import type { DashboardData, NavTab } from './types';

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  showLock?: boolean;
  showTestDuesLock?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, accentClass: 'text-blue-400' },
  { id: 'admission', label: 'New Admission', icon: UserPlus, accentClass: 'text-sky-400' },
  { id: 'attendance', label: 'Attendance', icon: ClipboardCheck, accentClass: 'text-emerald-400' },
  {
    id: 'attendance-history',
    label: 'Attendance History',
    icon: CalendarCheck2,
    accentClass: 'text-cyan-400',
  },
  {
    id: 'absent-students',
    label: 'Absent & WhatsApp',
    icon: UserX,
    accentClass: 'text-rose-400',
  },
  {
    id: 'fees',
    label: 'Fee Management',
    icon: CreditCard,
    accentClass: 'text-amber-300',
    showLock: true,
  },
  {
    id: 'pending-fees',
    label: 'PENDING FEES',
    icon: AlertTriangle,
    accentClass: 'text-rose-400',
    showLock: true,
  },
  { id: 'daily-summary', label: 'Daily Summary', icon: FileBarChart2, accentClass: 'text-sky-400' },
  {
    id: 'financial-summary',
    label: 'Financial Summary',
    icon: ShieldCheck,
    accentClass: 'text-blue-300',
    showLock: true,
  },
  { id: 'students', label: 'Students', icon: Users, accentClass: 'text-indigo-300' },
  {
    id: 'reports-backups',
    label: 'Reports & Backups',
    icon: Database,
    accentClass: 'text-cyan-300',
  },
  { id: 'test-user', label: 'Test User', icon: ClipboardList, accentClass: 'text-sky-300' },
  {
    id: 'test-dues-pending',
    label: 'Test Dues Pending',
    icon: Clock,
    accentClass: 'text-rose-300',
    showTestDuesLock: true,
  },
  {
    id: 'test-dues-sheet',
    label: 'Test Dues Sheet',
    icon: Layers,
    accentClass: 'text-blue-300',
    showTestDuesLock: true,
  },
];

export default function App() {
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedClassForAttendance, setSelectedClassForAttendance] = useState<string | undefined>(
    undefined
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [financialUnlocked, setFinancialUnlocked] = useState(Boolean(getFinancialToken()));
  const [testDuesUnlocked, setTestDuesUnlocked] = useState(
    Boolean(getTestDuesToken() || getDailySummaryToken())
  );

  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const syncFinancialAuthState = useCallback(() => {
    setFinancialUnlocked(Boolean(getFinancialToken()));
    setTestDuesUnlocked(Boolean(getTestDuesToken() || getDailySummaryToken()));
  }, []);

  const fetchDashboard = useCallback(async () => {
    if (!getMainToken()) return;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setDashboardData(res);
    } catch (err) {
      if (err && typeof err === 'object' && 'status' in err && err.status === 401) {
        clearAllTokens();
        setFinancialUnlocked(false);
        setAdminEmail(null);
      } else {
        setDashboardError(err instanceof Error ? err.message : 'Unable to load dashboard.');
      }
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  useEffect(() => {
    if (adminEmail) {
      fetchDashboard();
    }
  }, [adminEmail, fetchDashboard]);

  const handleNavigate = (tab: NavTab, classId?: string) => {
    setSelectedClassForAttendance(classId);
    setActiveTab(tab);
    setMobileMenuOpen(false);
    syncFinancialAuthState();
    if (tab === 'dashboard') {
      fetchDashboard();
    }
  };

  const handleLockFinancial = async () => {
    await apiFetch('/api/auth/financial/lock', { method: 'POST' }).catch(() => {});
    setFinancialToken(null);
    setFinancialUnlocked(false);
  };

  const handleLockTestDues = async () => {
    await apiFetch('/api/auth/test-dues/lock', { method: 'POST' }).catch(() => {});
    setTestDuesToken(null);
    setTestDuesUnlocked(Boolean(getDailySummaryToken()));
    syncFinancialAuthState();
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearAllTokens();
    setFinancialUnlocked(false);
    setAdminEmail(null);
    setDashboardData(null);
    setActiveTab('dashboard');
  };

  if (!adminEmail) {
    return (
      <LoginScreen
        onAuthenticated={(email) => {
          setAdminEmail(email);
          setFinancialUnlocked(false);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const classes = dashboardData?.classSummary || [];
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Dashboard';

  const renderNavButtons = () =>
    NAV_ITEMS.map((item) => {
      const Icon = item.icon;
      const active = activeTab === item.id;
      const isFin = Boolean(item.showLock);
      const isTd = Boolean(item.showTestDuesLock);
      const unlocked = isFin ? financialUnlocked : testDuesUnlocked;
      const LockStatusIcon = unlocked ? LockOpen : Lock;

      return (
        <button
          key={item.id}
          type="button"
          onClick={() => handleNavigate(item.id)}
          className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            active
              ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white border border-indigo-300/50 shadow-[0_0_24px_rgba(79,70,229,0.45)]'
              : 'text-slate-300 border border-transparent hover:bg-indigo-950/45 hover:border-blue-400/25 hover:text-white'
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-100' : item.accentClass}`} />
            <span className="truncate">{item.label}</span>
          </span>

          {(isFin || isTd) && (
            <span
              title={
                unlocked
                  ? isFin
                    ? 'Financial section unlocked (active session)'
                    : 'Test Dues section unlocked (active session)'
                  : isFin
                  ? 'Locked — Administrator Lock Key required'
                  : 'Locked — Administrator password required'
              }
              className={`inline-flex items-center justify-center w-5 h-5 rounded-md border shrink-0 ${
                unlocked
                  ? active
                    ? 'bg-emerald-400/25 border-emerald-200/50 text-emerald-100'
                    : 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : active
                  ? 'bg-black/30 border-blue-200/40 text-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.3)]'
                  : 'bg-blue-950/75 border-blue-400/35 text-sky-300 shadow-[0_0_10px_rgba(59,130,246,0.28)]'
              }`}
            >
              <LockStatusIcon className="w-3 h-3" />
            </span>
          )}
        </button>
      );
    });

  return (
    <div className="min-h-screen premium-black-blue-canvas text-slate-100 flex relative overflow-x-hidden">
      <AmbientBackdrop />

      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#040a1a]/48 backdrop-blur-2xl border-r border-cyan-300/20 shadow-[10px_0_40px_rgba(0,0,0,0.55),inset_-1px_0_0_rgba(165,243,252,0.1)] z-30">
        <div className="px-5 py-5 border-b border-cyan-300/20 bg-gradient-to-r from-[#4c1d95]/32 via-[#1e3a8a]/42 to-[#083344]/35">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#7C3AED] via-[#2563EB] to-[#06B6D4] text-white flex items-center justify-center shadow-[0_0_22px_rgba(56,189,248,0.42),0_0_16px_rgba(139,92,246,0.35)] border border-cyan-200/45">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <div className="font-display font-bold text-sm tracking-wide text-white whitespace-nowrap">
                TALENT ACADEMY
              </div>
              <div className="text-[11px] text-blue-300/80">Management System</div>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">{renderNavButtons()}</nav>

        <div className="p-4 border-t border-cyan-300/20 bg-[#030816]/48 backdrop-blur-2xl space-y-2.5">
          {financialUnlocked && (
            <button
              type="button"
              onClick={handleLockFinancial}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock Financial Access
            </button>
          )}
          {testDuesUnlocked && (
            <button
              type="button"
              onClick={handleLockTestDues}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-indigo-500/15 border border-indigo-400/35 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Lock Test Dues
            </button>
          )}
          <div className="text-[11px] text-blue-200/75 truncate font-mono" title={adminEmail}>
            {adminEmail}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Secure Logout
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#050c20]/68 backdrop-blur-2xl border-r border-cyan-300/25 h-full flex flex-col shadow-2xl z-10">
            <div className="px-4 py-4 border-b border-cyan-300/20 flex items-center justify-between bg-gradient-to-r from-[#4c1d95]/36 via-[#1e3a8a]/46 to-[#083344]/40">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-sky-400" />
                <span className="font-display font-bold text-sm text-white">TALENT ACADEMY</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-lg text-blue-200 hover:bg-blue-900/50 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">{renderNavButtons()}</nav>

            <div className="p-4 border-t border-blue-500/20 space-y-2">
              {financialUnlocked && (
                <button
                  type="button"
                  onClick={handleLockFinancial}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-200 text-xs font-semibold cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Lock Financial Access
                </button>
              )}
              {testDuesUnlocked && (
                <button
                  type="button"
                  onClick={handleLockTestDues}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-indigo-500/15 border border-indigo-400/35 text-indigo-200 text-xs font-semibold cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" />
                  Lock Test Dues
                </button>
              )}
              <div className="text-[11px] font-mono text-blue-200/75 truncate">{adminEmail}</div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-400/35 text-rose-200 text-xs font-semibold cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Secure Logout
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 relative z-10">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 bg-[#040a1a]/44 backdrop-blur-2xl border-b border-cyan-300/20 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 shadow-[0_8px_30px_rgba(0,0,0,0.4),inset_0_-1px_0_rgba(165,243,252,0.1)]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl border border-blue-500/35 text-blue-200 hover:bg-blue-950/60 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="truncate">
              <div className="text-xs text-sky-300 font-semibold tracking-wide">
                TALENT ACADEMY · <span className="text-white">{activeNavLabel}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline text-xs font-mono text-blue-200/80">{adminEmail}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <div key={activeTab} className="eb-view-enter">
            {activeTab === 'dashboard' && (
              <DashboardView
                data={dashboardData}
                loading={dashboardLoading}
                error={dashboardError}
                onNavigate={handleNavigate}
                onRefreshDashboard={fetchDashboard}
              />
            )}

            {activeTab === 'admission' && (
              <NewAdmissionView
                classes={classes}
                onAdmitted={fetchDashboard}
                onNavigate={handleNavigate}
              />
            )}

            {activeTab === 'attendance' && (
              <AttendanceView
                classes={classes}
                initialClassId={selectedClassForAttendance}
                onAttendanceUpdated={fetchDashboard}
              />
            )}

            {activeTab === 'attendance-history' && <AttendanceHistoryView classes={classes} />}

            {activeTab === 'absent-students' && <AbsentStudentsView />}

            {activeTab === 'fees' && (
              <FeeManagementView
                classes={classes}
                onPaymentRecorded={fetchDashboard}
                onAuthStateChange={syncFinancialAuthState}
              />
            )}

            {activeTab === 'pending-fees' && (
              <PendingFeesView
                classes={classes}
                onPaymentRecorded={fetchDashboard}
                onAuthStateChange={syncFinancialAuthState}
              />
            )}

            {activeTab === 'daily-summary' && <DailySummaryView />}

            {activeTab === 'financial-summary' && (
              <FinancialSummaryView onAuthStateChange={syncFinancialAuthState} />
            )}

            {activeTab === 'students' && (
              <StudentsView classes={classes} onStudentUpdated={fetchDashboard} />
            )}

            {activeTab === 'reports-backups' && (
              <ReportsBackupsView onDatabaseRestored={fetchDashboard} />
            )}

            {activeTab === 'test-user' && (
              <TestUserAdmissionView classes={classes} onNavigate={handleNavigate} />
            )}

            {activeTab === 'test-dues-pending' && (
              <TestDuesPendingView
                classes={classes}
                onAuthStateChange={syncFinancialAuthState}
              />
            )}

            {activeTab === 'test-dues-sheet' && (
              <TestDuesSheetView
                classes={classes}
                onNavigate={handleNavigate}
                onAuthStateChange={syncFinancialAuthState}
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
