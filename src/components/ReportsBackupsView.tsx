import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  History,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../lib/api';
import { getKarachiToday } from '../lib/timezone';
import type { BackupRecord } from '../types';

interface AuditLogRow {
  id: number;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string;
  details: string;
  created_at: string;
}

interface ReportsBackupsViewProps {
  onDatabaseRestored: () => Promise<void>;
}

export const ReportsBackupsView: React.FC<ReportsBackupsViewProps> = ({
  onDatabaseRestored,
}) => {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [offsiteLabel, setOffsiteLabel] = useState('offsite_backups');
  const [encryptionAlgorithm, setEncryptionAlgorithm] = useState('AES-256-GCM');
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [attendanceDate, setAttendanceDate] = useState(getKarachiToday());
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [confirmRestoreBackup, setConfirmRestoreBackup] = useState<BackupRecord | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [bkRes, logRes] = await Promise.all([
        apiFetch<{
          backups: BackupRecord[];
          offsiteLocationLabel?: string;
          encryptionAlgorithm?: string;
        }>('/api/backups'),
        apiFetch<{ logs: AuditLogRow[] }>('/api/audit-logs'),
      ]);
      setBackups(bkRes.backups);
      if (bkRes.offsiteLocationLabel) setOffsiteLabel(bkRes.offsiteLocationLabel);
      if (bkRes.encryptionAlgorithm) setEncryptionAlgorithm(bkRes.encryptionAlgorithm);
      setAuditLogs(logRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load backup and audit records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateBackup = async () => {
    setBusyAction(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch<{ backup: BackupRecord }>('/api/backups/create', {
        method: 'POST',
      });
      setStatusMessage(
        `Encrypted & verified backup created: ${res.backup.filename} (${res.backup.studentCount} students, ${
          res.backup.staffCount ?? 0
        } staff, ${res.backup.paymentCount} payments) · Off-site synced: ${
          res.backup.offsiteSynced ? 'Yes' : 'No'
        }.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create backup.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleVerifyBackup = async (id: string) => {
    setBusyAction(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch<{
        valid: boolean;
        filename: string;
        studentCount: number;
        staffCount?: number;
        attendanceCount: number;
        paymentCount: number;
        encrypted?: boolean;
        offsiteSynced?: boolean;
        error?: string;
      }>(`/api/backups/${encodeURIComponent(id)}/verify`, { method: 'POST' });

      if (res.valid) {
        setStatusMessage(
          `Integrity verified for ${res.filename}: ${
            res.encrypted ? 'AES-256-GCM decrypted OK, ' : ''
          }PRAGMA integrity_check OK, SHA-256 matched, Off-site mirror ${
            res.offsiteSynced ? 'SYNCED' : 'MISSING'
          } (${res.studentCount} students, ${res.staffCount ?? 0} staff, ${
            res.attendanceCount
          } attendance, ${res.paymentCount} payments).`
        );
      } else {
        setError(`Verification failed: ${res.error}`);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification error.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRestoreConfirmed = async () => {
    if (!confirmRestoreBackup) return;
    setBusyAction(true);
    setError(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        restored: BackupRecord;
        preRestoreBackup: BackupRecord;
      }>(`/api/backups/${encodeURIComponent(confirmRestoreBackup.id)}/restore`, {
        method: 'POST',
        body: JSON.stringify({ confirmRestore: true }),
      });
      setStatusMessage(
        `Database safely restored from ${res.restored.filename}. Pre-restore safety snapshot saved as ${res.preRestoreBackup.filename}.`
      );
      setConfirmRestoreBackup(null);
      await loadData();
      await onDatabaseRestored();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Database restoration failed.');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="eb-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600/35 to-sky-500/20 border border-blue-400/40 text-sky-300 flex items-center justify-center shadow-[0_0_18px_rgba(59,130,246,0.28)]">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Reports, Exports &amp; Database Backups
            </h2>
            <p className="text-xs text-blue-200/75">
              Excel/CSV reporting, automated daily &amp; weekly backups, integrity checks, and safe
              restoration
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={busyAction}
          onClick={handleCreateBackup}
          className="eb-btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          <HardDriveDownload className="w-4 h-4" />
          Create Verified Backup Now
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/35 p-4 flex items-center gap-2 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 p-4 flex items-center gap-2 text-sm text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-300" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Exports Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="eb-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileSpreadsheet className="w-4 h-4 text-emerald-300" />
            Student List Export
          </div>
          <p className="text-xs text-blue-200/75">All student profiles and class assignments.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  '/api/exports/students?format=xlsx',
                  `talent-academy-students-${getKarachiToday()}.xlsx`
                )
              }
              className="flex-1 py-2 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 text-xs font-semibold hover:bg-emerald-500/25 cursor-pointer"
            >
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  '/api/exports/students?format=csv',
                  `talent-academy-students-${getKarachiToday()}.csv`
                )
              }
              className="eb-btn-secondary px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              CSV
            </button>
          </div>
        </div>

        <div className="eb-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileSpreadsheet className="w-4 h-4 text-sky-300" />
            Daily Attendance Export
          </div>
          <input
            type="date"
            value={attendanceDate}
            onChange={(e) => setAttendanceDate(e.target.value)}
            className="eb-input w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  `/api/exports/attendance?date=${encodeURIComponent(attendanceDate)}&format=xlsx`,
                  `talent-academy-attendance-${attendanceDate}.xlsx`
                )
              }
              className="flex-1 py-2 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-300 text-xs font-semibold hover:bg-sky-500/25 cursor-pointer"
            >
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  `/api/exports/attendance?date=${encodeURIComponent(attendanceDate)}&format=csv`,
                  `talent-academy-attendance-${attendanceDate}.csv`
                )
              }
              className="eb-btn-secondary px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              CSV
            </button>
          </div>
        </div>

        <div className="eb-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileSpreadsheet className="w-4 h-4 text-blue-300" />
            Fee Records Export
          </div>
          <p className="text-xs text-blue-200/75">Complete payment receipts from central DB.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  '/api/exports/fees?format=xlsx',
                  `talent-academy-fee-records-${getKarachiToday()}.xlsx`
                )
              }
              className="flex-1 py-2 rounded-lg bg-blue-500/20 border border-blue-400/35 text-blue-200 text-xs font-semibold hover:bg-blue-500/30 cursor-pointer"
            >
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  '/api/exports/fees?format=csv',
                  `talent-academy-fee-records-${getKarachiToday()}.csv`
                )
              }
              className="eb-btn-secondary px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              CSV
            </button>
          </div>
        </div>

        <div className="eb-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <FileSpreadsheet className="w-4 h-4 text-amber-300" />
            Pending Fees Export
          </div>
          <p className="text-xs text-blue-200/75">All currently overdue monthly fee balances.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  '/api/exports/pending-fees?format=xlsx',
                  `talent-academy-pending-fees-${getKarachiToday()}.xlsx`
                )
              }
              className="flex-1 py-2 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-300 text-xs font-semibold hover:bg-amber-500/25 cursor-pointer"
            >
              Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={() =>
                downloadProtectedFile(
                  '/api/exports/pending-fees?format=csv',
                  `talent-academy-pending-fees-${getKarachiToday()}.csv`
                )
              }
              className="eb-btn-secondary px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer"
            >
              CSV
            </button>
          </div>
        </div>
      </div>

      {/* Database Backups Table */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 bg-blue-950/60 border-b border-blue-500/25 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm text-white">
              Encrypted Database Backups &amp; Recovery ({backups.length})
            </h3>
            <p className="text-[11px] text-blue-200/75">
              Automatic Daily &amp; Weekly {encryptionAlgorithm} encrypted snapshots stored in{' '}
              <code className="font-mono text-sky-300">data/backups/</code> and mirrored off-site to{' '}
              <code className="font-mono text-sky-300">{offsiteLabel}/</code>
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-semibold text-emerald-300 whitespace-nowrap self-start sm:self-auto">
            <ShieldCheck className="w-3.5 h-3.5" />
            {encryptionAlgorithm} + Off-Site Sync Active
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-blue-950/45 border-b border-blue-500/25 text-blue-200">
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Backup File &amp; Protection</th>
                <th className="py-2.5 px-4">Records Snapshot</th>
                <th className="py-2.5 px-4">Created (Karachi)</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-500/15 text-blue-100">
              {loading && backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-blue-200/70">
                    Loading backups...
                  </td>
                </tr>
              ) : backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-4 text-center text-blue-200/70">
                    No backups created yet.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id} className="hover:bg-blue-950/35 transition-colors">
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-mono font-bold px-2 py-0.5 rounded ${
                          b.backupType === 'DAILY'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/35'
                            : b.backupType === 'WEEKLY'
                            ? 'bg-sky-500/15 text-sky-300 border border-sky-400/35'
                            : b.backupType === 'PRE_RESTORE'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-400/35'
                            : 'bg-blue-500/20 text-blue-200 border border-blue-400/35'
                        }`}
                      >
                        {b.backupType}
                      </span>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-white">{b.filename}</div>
                      <div className="font-mono text-[10px] text-blue-200/70 flex flex-wrap items-center gap-2 mt-0.5">
                        <span>
                          SHA-256: {b.sha256.slice(0, 16)}… · {(b.sizeBytes / 1024).toFixed(1)} KB
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            b.encrypted
                              ? 'bg-blue-500/20 text-sky-300 border border-blue-400/30'
                              : 'bg-slate-700/60 text-slate-300'
                          }`}
                        >
                          {b.encrypted ? 'AES-256-GCM' : 'LEGACY'}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            b.offsiteSynced
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                              : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                          }`}
                        >
                          {b.offsiteSynced ? 'OFF-SITE SYNCED' : 'LOCAL ONLY'}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-blue-200/80">
                      {b.studentCount} students · {b.staffCount ?? 0} staff · {b.attendanceCount} att ·{' '}
                      {b.paymentCount} pay
                    </td>
                    <td className="py-2.5 px-4 font-mono text-blue-200/80">{b.createdAt}</td>
                    <td className="py-2.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleVerifyBackup(b.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-semibold hover:bg-emerald-500/25 cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadProtectedFile(
                              `/api/backups/${encodeURIComponent(b.id)}/download`,
                              b.filename
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/35 text-sky-300 font-semibold hover:bg-sky-500/25 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </button>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => setConfirmRestoreBackup(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-400/35 text-rose-300 font-semibold hover:bg-rose-500/25 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Security & Operation Audit Logs */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 bg-blue-950/60 border-b border-blue-500/25 flex items-center gap-2">
          <History className="w-4 h-4 text-sky-300" />
          <h3 className="font-display font-bold text-sm text-white">
            Recent Security &amp; Data Audit Log
          </h3>
        </div>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-blue-950/45 border-b border-blue-500/20 text-blue-200">
                <th className="py-2 px-4">Timestamp</th>
                <th className="py-2 px-4">Actor</th>
                <th className="py-2 px-4">Action</th>
                <th className="py-2 px-4">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-500/15 text-blue-100">
              {auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-blue-950/35 transition-colors">
                  <td className="py-2 px-4 font-mono text-[11px] text-blue-200/75">
                    {log.created_at}
                  </td>
                  <td className="py-2 px-4 font-mono text-[11px] text-blue-100">
                    {log.actor_email}
                  </td>
                  <td className="py-2 px-4 font-mono font-semibold text-sky-300">{log.action}</td>
                  <td className="py-2 px-4 text-blue-200/80">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explicit Restore Confirmation Modal */}
      {confirmRestoreBackup && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Database Restoration"
        >
          <div className="eb-modal w-full max-w-md rounded-2xl border-rose-400/40 p-6 space-y-4">
            <h3 className="font-display font-bold text-lg text-rose-300">
              Confirm Safe Database Restoration
            </h3>
            <p className="text-xs text-blue-100/85 leading-relaxed">
              You are about to restore the central database from{' '}
              <strong className="font-mono text-white">{confirmRestoreBackup.filename}</strong> (
              {confirmRestoreBackup.studentCount} students, {confirmRestoreBackup.paymentCount}{' '}
              payments).
            </p>
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 p-3 text-xs text-amber-200">
              Before restoring, Talent Academy will automatically create and verify a{' '}
              <strong>PRE_RESTORE</strong> safety backup of your current live database so no
              records are permanently lost.
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRestoreBackup(null)}
                className="eb-btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={handleRestoreConfirmed}
                className="px-4 py-2 rounded-xl bg-rose-600 border border-rose-400/40 text-white text-xs font-semibold hover:bg-rose-500 cursor-pointer disabled:opacity-50"
              >
                {busyAction ? 'Restoring Safely...' : 'Confirm & Restore'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
