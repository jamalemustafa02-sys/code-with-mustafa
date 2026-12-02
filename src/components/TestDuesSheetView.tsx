import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Edit3,
  History,
  Layers,
  Lock,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiFetch,
  getDailySummaryToken,
  getTestDuesToken,
  setTestDuesToken,
} from '../lib/api';
import {
  formatCurrencyPKR,
  formatMonthYearLabel,
  getClassTheme,
  getKarachiToday,
} from '../lib/timezone';
import type {
  ClassSummaryCard,
  DuesReceivedClassDetailResponse,
  DuesReceivedOverviewResponse,
  NavTab,
  TestDuesClassSheetResponse,
  TestDuesClassSheetRow,
  TestDuesFrequency,
  TestDuesSheetOverviewResponse,
} from '../types';
import { TestDuesLockGate } from './TestDuesLockGate';
import { TestUserHistoryModal, type TestDuesTargetRef } from './TestUserHistoryModal';

interface TestDuesSheetViewProps {
  classes: ClassSummaryCard[];
  onNavigate: (tab: NavTab) => void;
  onAuthStateChange?: () => void;
}

type SheetMode = 'SHEET' | 'RECEIVED';

export const TestDuesSheetView: React.FC<TestDuesSheetViewProps> = ({
  onNavigate,
  onAuthStateChange,
}) => {
  const [unlocked, setUnlocked] = useState(
    Boolean(getTestDuesToken() || getDailySummaryToken())
  );
  const [sheetMode, setSheetMode] = useState<SheetMode>('SHEET');

  const [overview, setOverview] = useState<TestDuesSheetOverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<TestDuesClassSheetResponse | null>(null);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [search, setSearch] = useState('');

  // Dues Received state
  const [receivedOverview, setReceivedOverview] = useState<DuesReceivedOverviewResponse | null>(
    null
  );
  const [receivedLoading, setReceivedLoading] = useState(false);
  const [receivedClassId, setReceivedClassId] = useState<string | null>(null);
  const [receivedClassDetail, setReceivedClassDetail] =
    useState<DuesReceivedClassDetailResponse | null>(null);
  const [receivedClassLoading, setReceivedClassLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Payment modal state
  const [payingRow, setPayingRow] = useState<TestDuesClassSheetRow | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getKarachiToday());
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [payBusy, setPayBusy] = useState(false);

  // Edit fee & schedule modal state
  const [editingRow, setEditingRow] = useState<TestDuesClassSheetRow | null>(null);
  const [editFeeAmount, setEditFeeAmount] = useState('');
  const [editFrequency, setEditFrequency] = useState<TestDuesFrequency>('MONTHLY');
  const [editCustomDays, setEditCustomDays] = useState('30');
  const [editDueDate, setEditDueDate] = useState(getKarachiToday());
  const [editBusy, setEditBusy] = useState(false);

  // History modal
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

  const loadOverview = useCallback(async () => {
    if (!unlocked) return;
    setOverviewLoading(true);
    setError(null);
    try {
      const res = await apiFetch<TestDuesSheetOverviewResponse>('/api/test-dues/sheet/overview');
      setOverview(res);
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to load Test Dues class overview.');
    } finally {
      setOverviewLoading(false);
    }
  }, [unlocked, handleLockedError]);

  const loadClassSheet = useCallback(async () => {
    if (!unlocked || !selectedClassId) return;
    setSheetLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ search: search.trim() });
      const res = await apiFetch<TestDuesClassSheetResponse>(
        `/api/test-dues/sheet/class/${encodeURIComponent(selectedClassId)}?${qs.toString()}`
      );
      setSheet(res);
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to load class Test Dues sheet.');
    } finally {
      setSheetLoading(false);
    }
  }, [unlocked, selectedClassId, search, handleLockedError]);

  const loadReceivedOverview = useCallback(async () => {
    if (!unlocked) return;
    setReceivedLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DuesReceivedOverviewResponse>('/api/test-dues/received/overview');
      setReceivedOverview(res);
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to load Dues Received overview.');
    } finally {
      setReceivedLoading(false);
    }
  }, [unlocked, handleLockedError]);

  const loadReceivedClassDetail = useCallback(async () => {
    if (!unlocked || !receivedClassId) return;
    setReceivedClassLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ search: search.trim() });
      const res = await apiFetch<DuesReceivedClassDetailResponse>(
        `/api/test-dues/received/class/${encodeURIComponent(receivedClassId)}?${qs.toString()}`
      );
      setReceivedClassDetail(res);
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to load class Dues Received ledger.');
    } finally {
      setReceivedClassLoading(false);
    }
  }, [unlocked, receivedClassId, search, handleLockedError]);

  useEffect(() => {
    if (!unlocked) return;
    if (sheetMode === 'SHEET') {
      loadOverview();
      if (selectedClassId) loadClassSheet();
    } else {
      loadReceivedOverview();
      if (receivedClassId) loadReceivedClassDetail();
    }
  }, [
    unlocked,
    sheetMode,
    selectedClassId,
    receivedClassId,
    loadOverview,
    loadClassSheet,
    loadReceivedOverview,
    loadReceivedClassDetail,
  ]);

  const handleLock = async () => {
    await apiFetch('/api/auth/test-dues/lock', { method: 'POST' }).catch(() => {});
    setTestDuesToken(null);
    setUnlocked(false);
    setOverview(null);
    setSheet(null);
    setReceivedOverview(null);
    setReceivedClassDetail(null);
    onAuthStateChange?.();
  };

  if (!unlocked) {
    return (
      <TestDuesLockGate
        sectionName="Test Dues Sheet"
        onUnlocked={() => {
          setUnlocked(true);
          onAuthStateChange?.();
        }}
      />
    );
  }

  const refreshAll = async () => {
    if (sheetMode === 'SHEET') {
      await loadOverview();
      if (selectedClassId) await loadClassSheet();
    } else {
      await loadReceivedOverview();
      if (receivedClassId) await loadReceivedClassDetail();
    }
  };

  const openPaymentModal = (row: TestDuesClassSheetRow) => {
    setPayingRow(row);
    setPayAmount(
      String(row.activeCycleRemaining > 0 ? row.activeCycleRemaining : row.testDuesAmount)
    );
    setPayDate(getKarachiToday());
    setPayMethod('Cash');
    setPayNotes('');
    setError(null);
    setSuccessMsg(null);
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingRow || !payingRow.activeCycleId) return;
    setPayBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const idempotencyKey = `td-sheet-${payingRow.entityType}-${payingRow.entityId}-${payingRow.activeCycleId}-${payAmount}-${Date.now()}`;
      const res = await apiFetch<{
        receipt: { receiptNo: string; studentName: string; periodKey: string };
        cycleCompleted: boolean;
        nextDueDate: string | null;
      }>('/api/test-dues/payments', {
        method: 'POST',
        body: JSON.stringify({
          entityType: payingRow.entityType,
          entityId: payingRow.entityId,
          testUserId: payingRow.testUserId,
          cycleId: payingRow.activeCycleId,
          amount: Number(payAmount),
          paymentDate: payDate,
          paymentMethod: payMethod,
          notes: payNotes,
          idempotencyKey,
        }),
      });
      setSuccessMsg(
        `Receipt ${res.receipt.receiptNo} saved for ${res.receipt.studentName} (${
          res.receipt.periodKey
        }).${
          res.cycleCompleted && res.nextDueDate ? ` Next due generated: ${res.nextDueDate}.` : ''
        }`
      );
      setPayingRow(null);
      await refreshAll();
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to save Test Dues payment.');
    } finally {
      setPayBusy(false);
    }
  };

  const handleMarkNotReceived = async (row: TestDuesClassSheetRow) => {
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/test-dues/status', {
        method: 'POST',
        body: JSON.stringify({
          entityType: row.entityType,
          entityId: row.entityId,
          cycleId: row.activeCycleId || undefined,
          action: 'NOT_RECEIVED',
        }),
      });
      setSuccessMsg(res.message);
      await refreshAll();
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to update period status.');
    }
  };

  const openEditConfigModal = (row: TestDuesClassSheetRow) => {
    setEditingRow(row);
    setEditFeeAmount(String(row.testDuesAmount > 0 ? row.testDuesAmount : 1500));
    setEditFrequency(row.duesFrequency || 'MONTHLY');
    setEditCustomDays(String(row.customIntervalDays || 30));
    setEditDueDate(row.dueDate || getKarachiToday());
    setError(null);
    setSuccessMsg(null);
  };

  const handleEditConfigSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow) return;
    setEditBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      await apiFetch('/api/test-users/config', {
        method: 'PUT',
        body: JSON.stringify({
          entityType: editingRow.entityType,
          entityId: editingRow.entityId,
          feeAmount: Number(editFeeAmount),
          duesFrequency: editFrequency,
          customIntervalDays: editFrequency === 'CUSTOM' ? Number(editCustomDays) : null,
          dueDate: editDueDate,
        }),
      });
      setSuccessMsg(
        `Updated Test Dues configuration for ${editingRow.studentName} (${formatCurrencyPKR(
          Number(editFeeAmount)
        )}).`
      );
      setEditingRow(null);
      await refreshAll();
    } catch (err) {
      if (handleLockedError(err)) return;
      setError(err instanceof Error ? err.message : 'Unable to save fee configuration.');
    } finally {
      setEditBusy(false);
    }
  };

  const formatFreqBadge = (freq: TestDuesFrequency, days?: number | null) => {
    if (freq === 'YEARLY') return 'Yearly';
    if (freq === 'CUSTOM') return `Every ${days || 30}d`;
    return 'Monthly';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#7C3AED] via-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_16px_rgba(79,70,229,0.45)] shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              {sheetMode === 'SHEET' ? 'Test Dues Sheet' : 'Dues Received'}
            </h2>
            <p className="text-xs text-blue-200/80">
              {sheetMode === 'SHEET'
                ? selectedClassId && sheet
                  ? `${sheet.className} · ${formatMonthYearLabel(sheet.currentMonth)} · Asia/Karachi: ${sheet.todayDate}`
                  : 'Select any school class card to inspect active students, assign Test Dues schedules, record payments, and open ledgers.'
                : receivedClassId && receivedClassDetail
                ? `${receivedClassDetail.className} · Current period & historical payment receipts`
                : 'Select any school class box to inspect students who paid Test Dues and full payment receipts.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {((sheetMode === 'SHEET' && selectedClassId) ||
            (sheetMode === 'RECEIVED' && receivedClassId)) && (
            <button
              type="button"
              onClick={() => {
                setSelectedClassId(null);
                setReceivedClassId(null);
                setSheet(null);
                setReceivedClassDetail(null);
                setSearch('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Classes
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('test-user')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Configure / Admit Student
          </button>
          <button
            type="button"
            onClick={handleLock}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5 text-amber-300" />
            Lock
          </button>
        </div>
      </div>

      {/* Mode Switcher: Test Dues Sheet vs Dues Received */}
      <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl eb-panel max-w-md">
        <button
          type="button"
          onClick={() => {
            setSheetMode('SHEET');
            setSearch('');
          }}
          className={`py-2 px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
            sheetMode === 'SHEET'
              ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white shadow-[0_0_16px_rgba(79,70,229,0.4)]'
              : 'text-blue-200/80 hover:text-white'
          }`}
        >
          Test Dues Sheet
        </button>
        <button
          type="button"
          onClick={() => {
            setSheetMode('RECEIVED');
            setSearch('');
          }}
          className={`py-2 px-4 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
            sheetMode === 'RECEIVED'
              ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white shadow-[0_0_16px_rgba(79,70,229,0.4)]'
              : 'text-blue-200/80 hover:text-white'
          }`}
        >
          Dues Received
        </button>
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

      {/* ==================== TEST DUES SHEET MODE ==================== */}
      {sheetMode === 'SHEET' ? (
        !selectedClassId ? (
          <div className="space-y-5">
            {overview && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="eb-card rounded-2xl p-4">
                  <div className="text-[11px] font-semibold text-blue-200/80">Total Students</div>
                  <div className="mt-1.5 font-display text-2xl font-bold text-white tabular-nums">
                    {overview.totals.totalTestUsers}
                  </div>
                </div>
                <div className="eb-card rounded-2xl p-4">
                  <div className="text-[11px] font-semibold text-emerald-300">
                    Paid / Came (This Period)
                  </div>
                  <div className="mt-1.5 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                    {overview.totals.totalCame}
                  </div>
                </div>
                <div className="eb-card rounded-2xl p-4">
                  <div className="text-[11px] font-semibold text-amber-300">
                    Not Received / Not Came
                  </div>
                  <div className="mt-1.5 font-display text-2xl font-bold text-amber-300 tabular-nums">
                    {overview.totals.totalNotCame}
                  </div>
                </div>
              </div>
            )}

            {overviewLoading && !overview ? (
              <div className="eb-panel rounded-2xl p-8 text-center text-sm text-blue-200/80">
                Loading class-wise Test Dues summary...
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(overview?.classes || []).map((cls) => {
                  const theme = getClassTheme(cls.sortOrder);
                  return (
                    <button
                      key={cls.classId}
                      type="button"
                      onClick={() => setSelectedClassId(cls.classId)}
                      className={`text-left rounded-2xl p-4 border ${theme.bg} ${theme.border} ${theme.hoverBorder} cursor-pointer`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-base text-white">
                          {cls.className}
                        </span>
                        <span className="text-xs font-mono font-semibold text-sky-200 tabular-nums">
                          {cls.totalTestUsers}{' '}
                          {cls.totalTestUsers === 1 ? 'Student' : 'Students'}
                        </span>
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between text-xs text-blue-100/85">
                        <span>
                          Came: <strong className="text-emerald-300 tabular-nums">{cls.cameCount}</strong>
                        </span>
                        <span>
                          Not Came:{' '}
                          <strong className="text-amber-300 tabular-nums">{cls.notCameCount}</strong>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {sheet && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div className="eb-card rounded-2xl p-4">
                  <div className="text-[11px] font-semibold text-blue-200/80">
                    {sheet.className} Students
                  </div>
                  <div className="mt-1.5 font-display text-2xl font-bold text-white tabular-nums">
                    {sheet.summary.totalStudents}
                  </div>
                </div>
                <div className="eb-card rounded-2xl p-4">
                  <div className="text-[11px] font-semibold text-emerald-300">
                    Paid / Came This Period
                  </div>
                  <div className="mt-1.5 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                    {sheet.summary.cameCount}
                  </div>
                </div>
                <div className="eb-card rounded-2xl p-4">
                  <div className="text-[11px] font-semibold text-amber-300">
                    Not Received / Not Came
                  </div>
                  <div className="mt-1.5 font-display text-2xl font-bold text-amber-300 tabular-nums">
                    {sheet.summary.notCameCount}
                  </div>
                </div>
              </div>
            )}

            {/* Filter Search Bar */}
            <div className="eb-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by student name, father name, ID, or contact number"
                  className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-sm"
                />
              </div>
              <div className="text-xs text-blue-200/80">
                Click Edit next to amount to configure fee, frequency (Monthly / Yearly / Custom
                days), and due date.
              </div>
            </div>

            <div className="eb-panel rounded-2xl overflow-hidden">
              {sheetLoading ? (
                <div className="p-8 text-center text-sm text-blue-200/80">
                  Loading {selectedClassId} Test Dues Sheet...
                </div>
              ) : !sheet || sheet.rows.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-blue-100">
                    No active students enrolled in {sheet?.className || selectedClassId} yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('admission')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Go to New Admission
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-blue-950/55 border-b border-blue-500/25 font-semibold text-blue-200">
                        <th className="py-3 px-3.5">Student Name</th>
                        <th className="py-3 px-3.5">Father Name</th>
                        <th className="py-3 px-3.5">Contact Number</th>
                        <th className="py-3 px-3.5">Student ID</th>
                        <th className="py-3 px-3.5 text-right">Test Dues Amount</th>
                        <th className="py-3 px-3.5">Due Date</th>
                        <th className="py-3 px-3.5">Test Dues Status</th>
                        <th className="py-3 px-3.5 text-right">Payment Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-500/15">
                      {sheet.rows.map((row) => (
                        <tr
                          key={`${row.entityType}-${row.entityId}`}
                          className="hover:bg-blue-950/35 transition-colors"
                        >
                          <td className="py-3 px-3.5">
                            <button
                              type="button"
                              onClick={() =>
                                setHistoryTarget({
                                  entityType: row.entityType,
                                  entityId: row.entityId,
                                })
                              }
                              className="text-left font-semibold text-white hover:text-sky-300 transition-colors cursor-pointer"
                            >
                              {row.studentName}
                            </button>
                            <div className="text-[11px] text-blue-200/70">
                              {formatFreqBadge(row.duesFrequency, row.customIntervalDays)}
                            </div>
                          </td>
                          <td className="py-3 px-3.5 text-blue-100">{row.fatherName}</td>
                          <td className="py-3 px-3.5 font-mono text-blue-200/85">
                            {row.contactNumber}
                          </td>
                          <td className="py-3 px-3.5 font-mono font-semibold text-sky-300">
                            {row.studentCode}
                          </td>
                          <td className="py-3 px-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span className="font-mono font-semibold tabular-nums text-white">
                                {row.testDuesAmount > 0
                                  ? formatCurrencyPKR(row.testDuesAmount)
                                  : 'Not Set'}
                              </span>
                              <button
                                type="button"
                                onClick={() => openEditConfigModal(row)}
                                title="Edit Test Dues Amount & Schedule"
                                className="p-1 rounded-md hover:bg-blue-500/20 text-sky-300 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-3 px-3.5 font-mono text-blue-100">{row.dueDate}</td>
                          <td className="py-3 px-3.5">
                            <div
                              className={`font-semibold ${
                                row.paymentStatus === 'PAID'
                                  ? 'text-emerald-300'
                                  : row.paymentStatus === 'PENDING'
                                  ? 'text-rose-300'
                                  : row.paymentStatus === 'PARTIALLY PAID'
                                  ? 'text-amber-300'
                                  : 'text-sky-300'
                              }`}
                            >
                              {row.testDuesAmount <= 0 ? 'NOT CONFIGURED' : row.paymentStatus}
                            </div>
                            <div className="text-[11px] text-blue-200/70">
                              Period: {row.thisMonthStatus}
                              {row.pendingAmount > 0
                                ? ` · Overdue ${formatCurrencyPKR(row.pendingAmount)}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {row.testDuesAmount > 0 && row.activeCycleId && !row.currentPeriodPaid && (
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(row)}
                                  className="px-2.5 py-1.5 rounded-lg eb-btn-primary font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  Dues Received
                                </button>
                              )}
                              {row.testDuesAmount > 0 && row.currentPeriodPaid && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkNotReceived(row)}
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-200 hover:bg-amber-500/25 font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  Not Received
                                </button>
                              )}
                              {row.testDuesAmount <= 0 && (
                                <button
                                  type="button"
                                  onClick={() => openEditConfigModal(row)}
                                  className="px-2.5 py-1.5 rounded-lg eb-btn-secondary font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  Set Dues
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setHistoryTarget({
                                    entityType: row.entityType,
                                    entityId: row.entityId,
                                  })
                                }
                                title="View Complete Dues & Payment History"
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
          </div>
        )
      ) : /* ==================== DUES RECEIVED MODE ==================== */
      !receivedClassId ? (
        <div className="space-y-5">
          {receivedOverview && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="eb-card rounded-2xl p-4">
                <div className="text-[11px] font-semibold text-blue-200/80">Total Students</div>
                <div className="mt-1.5 font-display text-2xl font-bold text-white tabular-nums">
                  {receivedOverview.totals.totalStudents}
                </div>
              </div>
              <div className="eb-card rounded-2xl p-4">
                <div className="text-[11px] font-semibold text-emerald-300">
                  Dues Received (Current Period)
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                  {receivedOverview.totals.totalReceivedCount}
                </div>
              </div>
              <div className="eb-card-bright rounded-2xl p-4">
                <div className="text-[11px] font-semibold text-sky-300">
                  Total Collected (Current Period)
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold text-white font-mono tabular-nums">
                  {formatCurrencyPKR(receivedOverview.totals.totalAmountReceived)}
                </div>
              </div>
            </div>
          )}

          {receivedLoading && !receivedOverview ? (
            <div className="eb-panel rounded-2xl p-8 text-center text-sm text-blue-200/80">
              Loading class-wise Dues Received overview...
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {(receivedOverview?.classes || []).map((cls) => {
                const theme = getClassTheme(cls.sortOrder);
                return (
                  <button
                    key={cls.classId}
                    type="button"
                    onClick={() => setReceivedClassId(cls.classId)}
                    className={`text-left rounded-2xl p-4 border ${theme.bg} ${theme.border} ${theme.hoverBorder} cursor-pointer`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-base text-white">
                        {cls.className}
                      </span>
                      <span className="text-xs font-mono font-semibold text-sky-200 tabular-nums">
                        {cls.totalStudents} {cls.totalStudents === 1 ? 'Student' : 'Students'}
                      </span>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between text-xs">
                      <span className="text-blue-100/80">
                        Received:{' '}
                        <strong className="text-emerald-300 tabular-nums">{cls.receivedCount}</strong>
                      </span>
                      <span className="font-mono font-semibold text-white tabular-nums">
                        {formatCurrencyPKR(cls.totalAmountReceived)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {receivedClassDetail && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="eb-card rounded-2xl p-4">
                <div className="text-[11px] font-semibold text-blue-200/80">
                  {receivedClassDetail.className} Students
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold text-white tabular-nums">
                  {receivedClassDetail.totalStudentsInClass}
                </div>
              </div>
              <div className="eb-card rounded-2xl p-4">
                <div className="text-[11px] font-semibold text-emerald-300">
                  Current Period Paid
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                  {receivedClassDetail.currentPeriodReceived.length}
                </div>
              </div>
              <div className="eb-card-bright rounded-2xl p-4">
                <div className="text-[11px] font-semibold text-sky-300">
                  Total Received ({receivedClassDetail.className})
                </div>
                <div className="mt-1.5 font-display text-2xl font-bold text-white font-mono tabular-nums">
                  {formatCurrencyPKR(receivedClassDetail.totalReceivedAmount)}
                </div>
              </div>
            </div>
          )}

          {/* Filter Search */}
          <div className="eb-panel rounded-2xl p-4">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter receipts by student name, father name, or student ID"
                className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-sm"
              />
            </div>
          </div>

          {receivedClassLoading ? (
            <div className="eb-panel rounded-2xl p-8 text-center text-sm text-blue-200/80">
              Loading class Dues Received records...
            </div>
          ) : receivedClassDetail ? (
            <div className="space-y-5">
              {/* Current Period Received */}
              <div className="eb-panel rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-blue-500/25 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <CreditCard className="w-4 h-4 text-emerald-300" />
                    Current Period Received ({receivedClassDetail.currentPeriodReceived.length})
                  </div>
                </div>
                {receivedClassDetail.currentPeriodReceived.length === 0 ? (
                  <div className="p-6 text-center text-xs text-blue-200/75">
                    No Test Dues payments received for the current billing period yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-blue-950/55 border-b border-blue-500/25 font-semibold text-blue-200">
                          <th className="py-3 px-3.5">Student ID</th>
                          <th className="py-3 px-3.5">Student Name</th>
                          <th className="py-3 px-3.5">Father Name</th>
                          <th className="py-3 px-3.5">Billing Period</th>
                          <th className="py-3 px-3.5">Payment Date</th>
                          <th className="py-3 px-3.5 text-right">Amount Received</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-blue-500/15">
                        {receivedClassDetail.currentPeriodReceived.map((item) => (
                          <tr
                            key={`${item.entityType}-${item.entityId}-${item.billingPeriod}`}
                            className="hover:bg-blue-950/35"
                          >
                            <td className="py-2.5 px-3.5 font-mono text-sky-300">
                              {item.studentCode}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold text-white">
                              {item.studentName}
                            </td>
                            <td className="py-2.5 px-3.5 text-blue-100">{item.fatherName}</td>
                            <td className="py-2.5 px-3.5 font-mono text-blue-200">
                              {item.billingPeriod}
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-blue-200">
                              {item.paymentDate}
                            </td>
                            <td className="py-2.5 px-3.5 text-right font-mono font-bold text-emerald-300 tabular-nums">
                              {formatCurrencyPKR(item.amountReceived)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Historical Payments Ledger */}
              <div className="eb-panel rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-blue-500/25 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <History className="w-4 h-4 text-sky-300" />
                    Historical Test Dues Receipts ({receivedClassDetail.historicalPayments.length})
                  </div>
                </div>
                {receivedClassDetail.historicalPayments.length === 0 ? (
                  <div className="p-6 text-center text-xs text-blue-200/75">
                    No historical Test Dues payment receipts recorded for this class yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-blue-950/55 border-b border-blue-500/25 font-semibold text-blue-200">
                          <th className="py-3 px-3.5">Receipt No</th>
                          <th className="py-3 px-3.5">Student Name</th>
                          <th className="py-3 px-3.5">Billing Period</th>
                          <th className="py-3 px-3.5">Payment Date</th>
                          <th className="py-3 px-3.5">Method</th>
                          <th className="py-3 px-3.5 text-right">Amount Paid</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-blue-500/15">
                        {receivedClassDetail.historicalPayments.map((pay) => (
                          <tr key={pay.receiptNo} className="hover:bg-blue-950/35">
                            <td className="py-2.5 px-3.5 font-mono font-semibold text-sky-300">
                              {pay.receiptNo}
                            </td>
                            <td className="py-2.5 px-3.5 font-semibold text-white">
                              {pay.studentName}{' '}
                              <span className="font-mono text-[11px] text-blue-300/70">
                                ({pay.studentCode})
                              </span>
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-blue-200">
                              {pay.billingPeriod}
                            </td>
                            <td className="py-2.5 px-3.5 font-mono text-blue-200">
                              {pay.paymentDate}
                            </td>
                            <td className="py-2.5 px-3.5 text-blue-200">{pay.paymentMethod}</td>
                            <td className="py-2.5 px-3.5 text-right font-mono font-bold text-emerald-300 tabular-nums">
                              {formatCurrencyPKR(pay.amountReceived)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Payment Modal from Class Sheet */}
      {payingRow && (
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
                  {payingRow.studentName} ({payingRow.className}) · Period{' '}
                  {payingRow.activePeriodKey}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingRow(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="p-5 space-y-4">
              <div className="rounded-xl eb-card-soft p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Cycle Dues Amount:</span>
                  <span className="font-mono font-semibold text-white">
                    {formatCurrencyPKR(payingRow.testDuesAmount)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-200/75">Already Paid (this cycle):</span>
                  <span className="font-mono text-emerald-300">
                    {formatCurrencyPKR(payingRow.activeCyclePaid)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 border-t border-blue-500/25">
                  <span className="font-semibold text-white">Remaining Balance:</span>
                  <span className="font-mono font-bold text-rose-300">
                    {formatCurrencyPKR(payingRow.activeCycleRemaining)}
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
                  max={payingRow.activeCycleRemaining}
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
                  onClick={() => setPayingRow(null)}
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

      {/* Edit Fee & Schedule Modal */}
      {editingRow && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit Student Test Dues Schedule"
        >
          <div className="w-full max-w-md eb-modal rounded-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-[#5B21B6] via-[#1D4ED8] to-[#0891B2] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div>
                <h3 className="font-display font-bold text-base">Configure Test Dues</h3>
                <p className="text-xs text-blue-100/85">
                  {editingRow.studentName} ({editingRow.studentCode}) · {editingRow.className}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditConfigSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Test Dues Amount (PKR) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={editFeeAmount}
                  onChange={(e) => setEditFeeAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl eb-input font-mono text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                  Dues Schedule Frequency *
                </label>
                <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#040917]/75 border border-blue-500/25">
                  {(['MONTHLY', 'YEARLY', 'CUSTOM'] as const).map((freq) => (
                    <button
                      key={freq}
                      type="button"
                      onClick={() => setEditFrequency(freq)}
                      className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        editFrequency === freq
                          ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white'
                          : 'text-blue-200/80 hover:text-white'
                      }`}
                    >
                      {freq === 'MONTHLY' ? 'Monthly' : freq === 'YEARLY' ? 'Yearly' : 'Custom'}
                    </button>
                  ))}
                </div>
              </div>

              {editFrequency === 'CUSTOM' && (
                <div>
                  <label className="block text-xs font-semibold text-cyan-300 mb-1">
                    Custom Repeat Interval (Days) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="3650"
                    required
                    value={editCustomDays}
                    onChange={(e) => setEditCustomDays(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl eb-input font-mono text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-blue-200 mb-1">
                  Due Date *
                </label>
                <input
                  type="date"
                  required
                  value={editDueDate}
                  onChange={(e) => setEditDueDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl eb-input font-mono text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="px-4 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="px-4 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {editBusy ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TestUserHistoryModal
        target={historyTarget}
        onClose={() => setHistoryTarget(null)}
        onPaymentRecorded={refreshAll}
      />
    </div>
  );
};
