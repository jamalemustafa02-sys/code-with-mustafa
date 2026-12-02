import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  Search,
  User,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../lib/api';
import { formatCurrencyPKR, getKarachiToday } from '../lib/timezone';
import type { ClassSummaryCard, StudentFeeLedgerResponse, StudentRecord } from '../types';

interface StudentsViewProps {
  classes: ClassSummaryCard[];
  onStudentUpdated: () => Promise<void>;
}

interface FullStudentProfile extends StudentFeeLedgerResponse {
  attendanceHistory: Array<{
    id: number;
    attendance_date: string;
    status: 'P' | 'A';
    marked_by: string;
    marked_at: string;
  }>;
}

export const StudentsView: React.FC<StudentsViewProps> = ({ classes, onStudentUpdated }) => {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [classId, setClassId] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Profile & Edit Modal
  const [profile, setProfile] = useState<FullStudentProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    fatherName: '',
    motherName: '',
    parentPhone: '',
    classId: '',
    rollNumber: '',
    monthlyFee: '',
    feeDueDay: '30',
    status: 'ACTIVE',
  });
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ classId, search, status: 'ALL' });
      const res = await apiFetch<{ students: StudentRecord[] }>(`/api/students?${qs.toString()}`);
      setStudents(res.students);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load students.');
    } finally {
      setLoading(false);
    }
  }, [classId, search]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const openProfile = async (id: number) => {
    setLoadingProfile(true);
    setEditing(false);
    setSaveMsg(null);
    setError(null);
    try {
      const res = await apiFetch<FullStudentProfile>(`/api/students/${id}`);
      setProfile(res);
      setEditForm({
        fullName: res.student.full_name,
        fatherName: res.student.father_name,
        motherName: res.student.mother_name || '',
        parentPhone: res.student.parent_phone,
        classId: res.student.class_id,
        rollNumber: res.student.roll_number || '',
        monthlyFee: String(res.student.monthly_fee),
        feeDueDay: String(res.student.fee_due_day || 30),
        status: res.student.status,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load student profile.');
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    if (!/^\d{11}$/.test(editForm.parentPhone)) {
      setError(
        'Contact Number must be exactly 11 numeric digits (e.g. 03001234567) with no letters, spaces, or special characters.'
      );
      return;
    }
    setSaveBusy(true);
    setError(null);
    setSaveMsg(null);
    try {
      await apiFetch(`/api/students/${profile.student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editForm.fullName,
          fatherName: editForm.fatherName,
          motherName: editForm.motherName,
          parentPhone: editForm.parentPhone,
          classId: editForm.classId,
          rollNumber: editForm.rollNumber.trim() || undefined,
          monthlyFee: Number(editForm.monthlyFee),
          feeDueDay: Number(editForm.feeDueDay),
          status: editForm.status,
        }),
      });
      setSaveMsg('Student profile updated and synchronized.');
      setEditing(false);
      await openProfile(profile.student.id);
      await loadStudents();
      await onStudentUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update student.');
    } finally {
      setSaveBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="eb-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_16px_rgba(37,99,235,0.4)]">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">Student Management</h2>
            <p className="text-xs text-blue-200/80">
              All student profiles, parent contact details, attendance history, and ledgers
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/exports/students?format=xlsx',
                `talent-academy-students-${getKarachiToday()}.xlsx`
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedFile(
                '/api/exports/students?format=csv',
                `talent-academy-students-${getKarachiToday()}.csv`
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="eb-panel rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Search Students
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, Roll No, Student ID, Father’s Name, or Phone"
              className="w-full pl-9 pr-3 py-2 rounded-xl eb-input text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-blue-200 mb-1">
            Filter by Class
          </label>
          <select
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            className="w-full px-3 py-2 rounded-xl eb-input text-sm"
          >
            <option value="ALL">All 16 Classes</option>
            {classes.map((c) => (
              <option key={c.classId} value={c.classId}>
                {c.className}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-center gap-2 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* Directory Table */}
      <div className="eb-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-blue-200/80">Loading students...</div>
        ) : students.length === 0 ? (
          <div className="p-10 text-center text-sm text-blue-200/80">
            No students found in the database for the current filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-blue-950/55 border-b border-blue-500/25 font-semibold text-blue-200">
                  <th className="py-3 px-4">Roll / ID</th>
                  <th className="py-3 px-4">Full Name</th>
                  <th className="py-3 px-4">Father’s Name</th>
                  <th className="py-3 px-4">Class</th>
                  <th className="py-3 px-4">Parent Contact</th>
                  <th className="py-3 px-4">Admission Date</th>
                  <th className="py-3 px-4 text-right">Monthly Fee</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Profile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-500/15">
                {students.map((st) => (
                  <tr key={st.id} className="hover:bg-blue-950/35 transition-colors">
                    <td className="py-3 px-4 font-mono">
                      <div className="font-bold text-sky-300">
                        {st.roll_number || st.student_code}
                      </div>
                      <div className="text-[10px] text-blue-200/65">{st.student_code}</div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-white">{st.full_name}</td>
                    <td className="py-3 px-4 text-blue-200/80">{st.father_name}</td>
                    <td className="py-3 px-4 text-slate-300">{st.class_name}</td>
                    <td className="py-3 px-4 font-mono text-blue-200/80">{st.parent_phone}</td>
                    <td className="py-3 px-4 font-mono text-blue-200/80">{st.admission_date}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-100">
                      {formatCurrencyPKR(st.monthly_fee)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-mono font-bold px-2 py-0.5 rounded border ${
                          st.status === 'ACTIVE'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                            : 'bg-slate-500/15 text-slate-300 border-slate-500/35'
                        }`}
                      >
                        {st.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openProfile(st.id)}
                        className="px-3 py-1.5 rounded-lg eb-btn-secondary font-semibold cursor-pointer"
                      >
                        Open Profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Student Profile Modal */}
      {(profile || loadingProfile) && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Student Profile"
        >
          <div className="w-full max-w-4xl max-h-[90vh] eb-modal rounded-2xl flex flex-col overflow-hidden">
            <div className="bg-gradient-to-r from-[#1D4ED8] via-[#1E40AF] to-[#0284C7] text-white px-5 py-4 flex items-center justify-between border-b border-blue-400/25">
              <div className="flex items-center gap-3">
                <User className="w-5 h-5 text-sky-200" />
                <div>
                  <h3 className="font-display font-bold text-lg">
                    {profile ? profile.student.full_name : 'Loading Profile...'}
                  </h3>
                  {profile && (
                    <p className="text-xs text-blue-100/85">
                      {profile.student.student_code} · {profile.student.class_name} · Admitted{' '}
                      {profile.student.admission_date}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfile(null)}
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {loadingProfile && !profile ? (
                <div className="py-8 text-center text-sm text-blue-200/80">
                  Loading complete student profile...
                </div>
              ) : profile ? (
                <>
                  {saveMsg && (
                    <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3 flex items-center gap-2 text-xs text-emerald-200">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      <span>{saveMsg}</span>
                    </div>
                  )}

                  {/* Student Information / Edit Toggle */}
                  <div className="rounded-2xl eb-card-soft p-4">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-display font-bold text-sm text-white">
                        Profile &amp; Parent Contact Details
                      </h4>
                      <button
                        type="button"
                        onClick={() => setEditing((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg eb-btn-secondary text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        {editing ? 'Cancel Edit' : 'Edit Student'}
                      </button>
                    </div>

                    {editing ? (
                      <form onSubmit={handleSaveEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label className="block font-semibold text-blue-200 mb-1">Full Name</label>
                          <input
                            type="text"
                            required
                            value={editForm.fullName}
                            onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg eb-input"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-blue-200 mb-1">Father’s Name</label>
                          <input
                            type="text"
                            required
                            value={editForm.fatherName}
                            onChange={(e) => setEditForm({ ...editForm, fatherName: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg eb-input"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-blue-200 mb-1">Mother’s Name</label>
                          <input
                            type="text"
                            value={editForm.motherName}
                            onChange={(e) => setEditForm({ ...editForm, motherName: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg eb-input"
                          />
                        </div>
                        <div>
                          <label className="block font-semibold text-blue-200 mb-1">
                            Parent Contact (11 Digits)
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            required
                            value={editForm.parentPhone}
                            onChange={(e) => setEditForm({ ...editForm, parentPhone: e.target.value })}
                            placeholder="03001234567"
                            className={`w-full px-3 py-2 rounded-lg eb-input font-mono ${
                              editForm.parentPhone && !/^\d{11}$/.test(editForm.parentPhone)
                                ? 'border-rose-400/70'
                                : ''
                            }`}
                          />
                          {editForm.parentPhone && !/^\d{11}$/.test(editForm.parentPhone) && (
                            <p className="text-[10px] text-rose-300 mt-0.5">
                              Must be exactly 11 numeric digits ({editForm.parentPhone.length} entered).
                            </p>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block font-semibold text-blue-200 mb-1">
                              Class (Transfer keeps history)
                            </label>
                            <select
                              value={editForm.classId}
                              onChange={(e) => setEditForm({ ...editForm, classId: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg eb-input"
                            >
                              {classes.map((c) => (
                                <option key={c.classId} value={c.classId}>
                                  {c.className}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold text-blue-200 mb-1">
                              Roll Number
                            </label>
                            <input
                              type="text"
                              value={editForm.rollNumber}
                              onChange={(e) =>
                                setEditForm({ ...editForm, rollNumber: e.target.value })
                              }
                              placeholder="Auto on transfer"
                              className="w-full px-3 py-2 rounded-lg eb-input font-mono"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block font-semibold text-blue-200 mb-1">Monthly Fee</label>
                            <input
                              type="number"
                              min="0"
                              value={editForm.monthlyFee}
                              onChange={(e) =>
                                setEditForm({ ...editForm, monthlyFee: e.target.value })
                              }
                              className="w-full px-2.5 py-2 rounded-lg eb-input font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-blue-200 mb-1">Due Day</label>
                            <input
                              type="number"
                              min="1"
                              max="31"
                              value={editForm.feeDueDay}
                              onChange={(e) =>
                                setEditForm({ ...editForm, feeDueDay: e.target.value })
                              }
                              className="w-full px-2.5 py-2 rounded-lg eb-input font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold text-blue-200 mb-1">Status</label>
                            <select
                              value={editForm.status}
                              onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                              className="w-full px-2 py-2 rounded-lg eb-input"
                            >
                              <option value="ACTIVE">ACTIVE</option>
                              <option value="INACTIVE">INACTIVE</option>
                            </select>
                          </div>
                        </div>

                        <div className="sm:col-span-2 flex justify-end pt-2">
                          <button
                            type="submit"
                            disabled={saveBusy}
                            className="px-4 py-2 rounded-xl eb-btn-primary font-semibold cursor-pointer"
                          >
                            {saveBusy ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        <div>
                          <span className="text-blue-200/70">Father’s Name</span>
                          <div className="font-semibold text-white">
                            {profile.student.father_name}
                          </div>
                        </div>
                        <div>
                          <span className="text-blue-200/70">Mother’s Name</span>
                          <div className="font-semibold text-white">
                            {profile.student.mother_name || '—'}
                          </div>
                        </div>
                        <div>
                          <span className="text-blue-200/70">Parent Contact</span>
                          <div className="font-mono font-semibold text-sky-300">
                            {profile.student.parent_phone}
                          </div>
                        </div>
                        <div>
                          <span className="text-blue-200/70">Monthly Fee / Due Day</span>
                          <div className="font-mono font-semibold text-white">
                            {formatCurrencyPKR(profile.student.monthly_fee)} · Day{' '}
                            {profile.student.fee_due_day}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Attendance & Fee Histories */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-blue-500/25 overflow-hidden bg-[#040918]/80">
                      <div className="px-3.5 py-2.5 bg-blue-950/55 border-b border-blue-500/25 font-display font-bold text-xs text-white">
                        Recent Attendance History ({profile.attendanceHistory.length})
                      </div>
                      <div className="max-h-60 overflow-y-auto divide-y divide-blue-500/15 text-xs">
                        {profile.attendanceHistory.length === 0 ? (
                          <div className="p-4 text-center text-blue-200/75">
                            No attendance records yet.
                          </div>
                        ) : (
                          profile.attendanceHistory.map((a) => (
                            <div
                              key={a.id}
                              className="px-3.5 py-2 flex items-center justify-between"
                            >
                              <span className="font-mono text-slate-200">{a.attendance_date}</span>
                              <span
                                className={`font-mono font-bold px-2 py-0.5 rounded border ${
                                  a.status === 'P'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                                    : 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                                }`}
                              >
                                {a.status === 'P' ? 'P · PRESENT' : 'A · ABSENT'}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="rounded-xl border border-blue-500/25 overflow-hidden bg-[#040918]/80">
                      <div className="px-3.5 py-2.5 bg-blue-950/55 border-b border-blue-500/25 font-display font-bold text-xs text-white">
                        Fee Payment History ({profile.payments.length})
                      </div>
                      <div className="max-h-60 overflow-y-auto divide-y divide-blue-500/15 text-xs">
                        {profile.payments.length === 0 ? (
                          <div className="p-4 text-center text-blue-200/75">
                            No payments recorded yet.
                          </div>
                        ) : (
                          profile.payments.map((p) => (
                            <div
                              key={p.id}
                              className="px-3.5 py-2 flex items-center justify-between"
                            >
                              <div>
                                <div className="font-mono text-sky-300">{p.receipt_no}</div>
                                <div className="text-[11px] text-blue-200/70">
                                  {p.payment_date} · {p.payment_type}{' '}
                                  {p.fee_month ? `(${p.fee_month})` : ''}
                                </div>
                              </div>
                              <span className="font-mono font-bold text-emerald-300">
                                {formatCurrencyPKR(p.amount)}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
