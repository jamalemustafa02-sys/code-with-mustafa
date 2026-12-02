import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ClipboardList, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrencyPKR, getKarachiToday } from '../lib/timezone';
import type {
  ClassSummaryCard,
  ExistingStudentTestDuesConfig,
  NavTab,
  TestDuesFrequency,
  TestUserCreateResponse,
} from '../types';

interface TestUserAdmissionViewProps {
  classes: ClassSummaryCard[];
  onNavigate: (tab: NavTab) => void;
}

type AdmissionMode = 'NEW_TEST_USER' | 'EXISTING_STUDENT';

export const TestUserAdmissionView: React.FC<TestUserAdmissionViewProps> = ({
  classes,
  onNavigate,
}) => {
  const [mode, setMode] = useState<AdmissionMode>('NEW_TEST_USER');
  const [existingStudents, setExistingStudents] = useState<ExistingStudentTestDuesConfig[]>([]);
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [loadingExisting, setLoadingExisting] = useState(false);

  const [fallbackClasses, setFallbackClasses] = useState<
    Array<{ classId: string; className: string }>
  >([]);

  const effectiveClasses =
    classes.length > 0
      ? classes.map((c) => ({ classId: c.classId, className: c.className }))
      : fallbackClasses;

  const loadExistingStudents = useCallback(async () => {
    setLoadingExisting(true);
    try {
      const res = await apiFetch<{ students: ExistingStudentTestDuesConfig[] }>(
        '/api/test-users/existing-students'
      );
      setExistingStudents(res.students || []);
      if (res.students.length > 0 && !selectedExistingId) {
        setSelectedExistingId(String(res.students[0].studentId));
      }
    } catch {
      // Ignore silent failure
    } finally {
      setLoadingExisting(false);
    }
  }, [selectedExistingId]);

  useEffect(() => {
    if (classes.length === 0) {
      apiFetch<{ classes: Array<{ id: string; name: string }> }>('/api/classes')
        .then((res) => {
          setFallbackClasses(res.classes.map((c) => ({ classId: c.id, className: c.name })));
        })
        .catch(() => {});
    }
  }, [classes.length]);

  useEffect(() => {
    if (mode === 'EXISTING_STUDENT' && existingStudents.length === 0) {
      loadExistingStudents();
    }
  }, [mode, existingStudents.length, loadExistingStudents]);

  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [classId, setClassId] = useState(effectiveClasses[0]?.classId || 'pg');
  const [admissionDate, setAdmissionDate] = useState(getKarachiToday());
  const [feeAmount, setFeeAmount] = useState('1500');
  const [duesFrequency, setDuesFrequency] = useState<TestDuesFrequency>('MONTHLY');
  const [customIntervalDays, setCustomIntervalDays] = useState('45');
  const [dueDate, setDueDate] = useState(getKarachiToday());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<TestUserCreateResponse | null>(null);

  useEffect(() => {
    if (effectiveClasses.length > 0 && !effectiveClasses.some((c) => c.classId === classId)) {
      setClassId(effectiveClasses[0].classId);
    }
  }, [effectiveClasses, classId]);

  useEffect(() => {
    if (mode === 'EXISTING_STUDENT' && selectedExistingId) {
      const match = existingStudents.find((s) => String(s.studentId) === selectedExistingId);
      if (match) {
        setFeeAmount(String(match.feeAmount > 0 ? match.feeAmount : 1500));
        setDuesFrequency(match.duesFrequency || 'MONTHLY');
        if (match.customIntervalDays) {
          setCustomIntervalDays(String(match.customIntervalDays));
        }
        if (match.dueDate) {
          setDueDate(match.dueDate);
        }
      }
    }
  }, [mode, selectedExistingId, existingStudents]);

  const getContactError = (val: string): string | null => {
    if (!val) return null;
    if (/[^0-9]/.test(val)) {
      return 'Contact Number must contain only numeric digits (letters, spaces, and special characters are not allowed).';
    }
    if (val.length < 11) {
      return `Contact Number must be exactly 11 digits (${val.length}/11 entered).`;
    }
    if (val.length > 11) {
      return `Contact Number must be exactly 11 digits (${val.length} entered — remove extra digits).`;
    }
    return null;
  };

  const contactValidationError = getContactError(contactNumber);
  const isContactValid = /^\d{11}$/.test(contactNumber);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatedInfo(null);

    const parsedFee = Number(feeAmount);
    if (!Number.isFinite(parsedFee) || parsedFee <= 0) {
      setError('Test Dues Fee must be a positive amount greater than zero.');
      return;
    }

    const parsedCustomDays = Number(customIntervalDays);
    if (
      duesFrequency === 'CUSTOM' &&
      (!Number.isInteger(parsedCustomDays) || parsedCustomDays < 1 || parsedCustomDays > 3650)
    ) {
      setError('Custom interval must be between 1 and 3650 days.');
      return;
    }

    if (mode === 'EXISTING_STUDENT') {
      if (!selectedExistingId) {
        setError('Please select an active student from the central database.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiFetch<TestUserCreateResponse>('/api/test-users', {
          method: 'POST',
          body: JSON.stringify({
            existingStudentId: Number(selectedExistingId),
            feeAmount: parsedFee,
            duesFrequency,
            customIntervalDays: duesFrequency === 'CUSTOM' ? parsedCustomDays : null,
            dueDate,
          }),
        });
        setCreatedInfo(res);
        await loadExistingStudents();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to configure student Test Dues.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!isContactValid) {
      setError(
        contactValidationError ||
          'Contact Number must be exactly 11 numeric digits (e.g. 03001234567).'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<TestUserCreateResponse>('/api/test-users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: fullName.trim(),
          fatherName: fatherName.trim(),
          contactNumber,
          classId,
          admissionDate,
          feeAmount: parsedFee,
          duesFrequency,
          customIntervalDays: duesFrequency === 'CUSTOM' ? parsedCustomDays : null,
          dueDate,
        }),
      });
      setCreatedInfo(res);
      setFullName('');
      setFatherName('');
      setContactNumber('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Test Dues student record.');
    } finally {
      setSubmitting(false);
    }
  };

  const formatFreqBadge = (freq: TestDuesFrequency, days?: number | null) => {
    if (freq === 'YEARLY') return 'Yearly';
    if (freq === 'CUSTOM') return `Custom (Every ${days || 30} days)`;
    return 'Monthly';
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="eb-panel rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#7C3AED] via-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_18px_rgba(79,70,229,0.45)] shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-white">Test Dues Enrollment</h2>
            <p className="text-xs text-blue-200/80 mt-0.5">
              Admit Test Dues students or configure schedules (Monthly, Yearly, or Custom days)
              on existing students from the central school database.
            </p>
          </div>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl eb-panel">
        <button
          type="button"
          onClick={() => {
            setMode('NEW_TEST_USER');
            setError(null);
            setCreatedInfo(null);
          }}
          className={`py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            mode === 'NEW_TEST_USER'
              ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white shadow-[0_0_18px_rgba(79,70,229,0.4)]'
              : 'text-blue-200/80 hover:text-white'
          }`}
        >
          <ClipboardList className="w-4 h-4" />
          New Test User Admission
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('EXISTING_STUDENT');
            setError(null);
            setCreatedInfo(null);
          }}
          className={`py-2.5 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer ${
            mode === 'EXISTING_STUDENT'
              ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white shadow-[0_0_18px_rgba(79,70,229,0.4)]'
              : 'text-blue-200/80 hover:text-white'
          }`}
        >
          <Users className="w-4 h-4" />
          Configure Existing Student
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-start gap-2.5 text-sm text-rose-200">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {createdInfo && (
        <div className="rounded-2xl eb-card-bright p-5 space-y-3 border-emerald-400/40">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display font-bold text-base text-white">
                {createdInfo.linkedExistingStudent
                  ? 'Student Test Dues Schedule Updated'
                  : 'Test Dues Student Saved Permanently'}
              </h3>
              <p className="text-sm text-blue-100 mt-0.5">
                <strong>{createdInfo.testUser.full_name}</strong> assigned to{' '}
                <strong>{createdInfo.testUser.class_name}</strong> · Student ID{' '}
                <span className="font-mono font-bold text-sky-200">
                  {createdInfo.testUser.test_user_code}
                </span>
              </p>
              <p className="text-xs text-blue-200/80 mt-1">
                Fee:{' '}
                <span className="font-mono font-semibold text-white">
                  {formatCurrencyPKR(createdInfo.testUser.fee_amount)}
                </span>{' '}
                · Frequency:{' '}
                <span className="font-semibold text-sky-300">
                  {formatFreqBadge(
                    createdInfo.testUser.dues_frequency,
                    createdInfo.testUser.custom_interval_days
                  )}
                </span>{' '}
                · Next Due Date:{' '}
                <span className="font-mono text-white">
                  {createdInfo.initialCycle?.due_date || createdInfo.testUser.due_date}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('test-dues-sheet')}
              className="px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
            >
              Open Test Dues Sheet
            </button>
            <button
              type="button"
              onClick={() => onNavigate('test-dues-pending')}
              className="px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
            >
              Open Test Dues Pending
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="eb-panel rounded-2xl p-6 space-y-5">
        {mode === 'EXISTING_STUDENT' ? (
          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Select Active School Student *
            </label>
            {loadingExisting ? (
              <div className="text-xs text-blue-200/75 py-2">
                Loading active students from central database...
              </div>
            ) : existingStudents.length === 0 ? (
              <div className="text-xs text-amber-300 py-2">
                No active students found in the central school database yet.
              </div>
            ) : (
              <select
                value={selectedExistingId}
                onChange={(e) => setSelectedExistingId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
              >
                {existingStudents.map((st) => (
                  <option key={st.studentId} value={st.studentId}>
                    {st.studentCode} · {st.fullName} (Father: {st.fatherName}) · {st.className}
                    {st.feeAmount > 0 ? ` — Current: PKR ${st.feeAmount}` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Student Full Name *
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Hamza Tariq"
                className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Father Name *
              </label>
              <input
                type="text"
                required
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
                placeholder="e.g. Tariq Mahmood"
                className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Contact Number (11 Digits) *
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={contactNumber}
                onChange={(e) => setContactNumber(e.target.value)}
                placeholder="e.g. 03001234567"
                aria-invalid={Boolean(contactValidationError)}
                className={`w-full px-3.5 py-2.5 rounded-xl eb-input text-sm font-mono ${
                  contactValidationError
                    ? 'border-rose-400/70 focus:border-rose-400'
                    : isContactValid
                    ? 'border-emerald-400/60'
                    : ''
                }`}
              />
              {contactValidationError ? (
                <p className="text-[11px] text-rose-300 mt-1 font-medium">
                  {contactValidationError}
                </p>
              ) : isContactValid ? (
                <p className="text-[11px] text-emerald-300 mt-1 font-medium">
                  11/11 numeric digits valid.
                </p>
              ) : (
                <p className="text-[11px] text-blue-200/70 mt-1">
                  Enter exactly 11 numeric digits (e.g. 03001234567).
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Class Selection *
              </label>
              <select
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
              >
                {effectiveClasses.map((cls) => (
                  <option key={cls.classId} value={cls.classId}>
                    {cls.className}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Date of Admission *
              </label>
              <input
                type="date"
                required
                value={admissionDate}
                onChange={(e) => setAdmissionDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm font-mono"
              />
            </div>
          </div>
        )}

        {/* Fee & Frequency Configuration */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-blue-500/20">
          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Test Dues Fee (PKR) *
            </label>
            <input
              type="number"
              min="1"
              step="1"
              required
              value={feeAmount}
              onChange={(e) => setFeeAmount(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm font-mono tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Due Date *
            </label>
            <input
              type="date"
              required
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm font-mono"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Test Dues Frequency *
            </label>
            <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#040917]/75 border border-blue-500/25">
              {(['MONTHLY', 'YEARLY', 'CUSTOM'] as const).map((freqOption) => (
                <button
                  key={freqOption}
                  type="button"
                  onClick={() => setDuesFrequency(freqOption)}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    duesFrequency === freqOption
                      ? 'bg-gradient-to-r from-[#7C3AED] via-[#2563EB] to-[#0891B2] text-white shadow-[0_0_14px_rgba(79,70,229,0.4)]'
                      : 'text-blue-200/80 hover:text-white'
                  }`}
                >
                  {freqOption === 'MONTHLY'
                    ? 'Monthly'
                    : freqOption === 'YEARLY'
                    ? 'Yearly'
                    : 'Custom Days'}
                </button>
              ))}
            </div>

            {duesFrequency === 'CUSTOM' && (
              <div className="mt-3 flex items-center gap-3">
                <label className="text-xs font-semibold text-cyan-300 shrink-0">
                  Repeat Every (Days):
                </label>
                <input
                  type="number"
                  min="1"
                  max="3650"
                  required
                  value={customIntervalDays}
                  onChange={(e) => setCustomIntervalDays(e.target.value)}
                  className="w-32 px-3 py-2 rounded-xl eb-input text-sm font-mono tabular-nums"
                />
                <span className="text-[11px] text-blue-200/75">
                  Auto-generates next due date every {customIntervalDays || 'N'} day(s).
                </span>
              </div>
            )}

            <p className="text-[11px] text-blue-200/70 mt-1.5">
              {duesFrequency === 'MONTHLY'
                ? 'Dues repeat automatically every month on the selected due date.'
                : duesFrequency === 'YEARLY'
                ? 'Dues repeat automatically every year on the selected due date.'
                : 'Dues repeat automatically according to your custom day interval.'}
            </p>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 rounded-xl eb-btn-primary text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {submitting
              ? 'Saving...'
              : mode === 'EXISTING_STUDENT'
              ? 'Save Student Test Dues Schedule'
              : 'Submit Test Dues Student'}
          </button>
        </div>
      </form>
    </div>
  );
};
