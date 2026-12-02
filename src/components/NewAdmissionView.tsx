import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, UserPlus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatCurrencyPKR, getKarachiToday } from '../lib/timezone';
import type { ClassSummaryCard, NavTab, StudentRecord } from '../types';

interface NewAdmissionViewProps {
  classes: ClassSummaryCard[];
  onAdmitted: () => Promise<void>;
  onNavigate: (tab: NavTab, classId?: string) => void;
}

export const NewAdmissionView: React.FC<NewAdmissionViewProps> = ({
  classes,
  onAdmitted,
  onNavigate,
}) => {
  const defaultClass = classes[0];
  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [motherName, setMotherName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [classId, setClassId] = useState(defaultClass?.classId || 'pg');
  const [rollNumber, setRollNumber] = useState('');
  const [admissionDate, setAdmissionDate] = useState(getKarachiToday());
  const [monthlyFee, setMonthlyFee] = useState(String(defaultClass?.defaultMonthlyFee ?? 2500));
  const [feeDueDay, setFeeDueDay] = useState('30');
  const [admissionFeeReceived, setAdmissionFeeReceived] = useState('0');
  const [whatsappConsent, setWhatsappConsent] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdInfo, setCreatedInfo] = useState<{
    student: StudentRecord;
    receiptNo: string | null;
  } | null>(null);

  const handleClassChange = (nextClassId: string) => {
    setClassId(nextClassId);
    const found = classes.find((c) => c.classId === nextClassId);
    if (found) {
      setMonthlyFee(String(found.defaultMonthlyFee));
    }
  };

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

  const contactValidationError = getContactError(parentPhone);
  const isContactValid = /^\d{11}$/.test(parentPhone);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatedInfo(null);

    if (!isContactValid) {
      setError(
        contactValidationError ||
          'Contact Number must be exactly 11 numeric digits (e.g. 03001234567).'
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ student: StudentRecord; receiptNo: string | null }>(
        '/api/students',
        {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            fatherName: fatherName.trim(),
            motherName: motherName.trim(),
            parentPhone,
            classId,
            rollNumber: rollNumber.trim() || undefined,
            admissionDate,
            monthlyFee: Number(monthlyFee || 0),
            feeDueDay: Number(feeDueDay || 30),
            admissionFeeReceived: Number(admissionFeeReceived || 0),
            whatsappConsent,
          }),
        }
      );

      setCreatedInfo(res);
      setFullName('');
      setFatherName('');
      setMotherName('');
      setParentPhone('');
      setRollNumber('');
      setAdmissionFeeReceived('0');
      await onAdmitted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save new admission.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="eb-panel rounded-2xl p-6">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0EA5E9] text-white flex items-center justify-center shadow-[0_0_16px_rgba(37,99,235,0.4)]">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-white">New Student Admission</h2>
            <p className="text-xs text-blue-200/80 mt-0.5">
              Enrolls student in the central database, generates a unique Student ID, updates the
              class attendance register, and records actual admission funds received.
            </p>
          </div>
        </div>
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
                Admission Saved Successfully
              </h3>
              <p className="text-sm text-blue-100 mt-0.5">
                <strong>{createdInfo.student.full_name}</strong> enrolled in{' '}
                <strong>{createdInfo.student.class_name}</strong> · Roll No{' '}
                <span className="font-mono font-bold text-sky-200">
                  {createdInfo.student.roll_number || createdInfo.student.student_code}
                </span>{' '}
                · Student ID{' '}
                <span className="font-mono font-bold bg-blue-500/25 text-sky-200 px-2 py-0.5 rounded border border-blue-400/40">
                  {createdInfo.student.student_code}
                </span>
              </p>
              {createdInfo.receiptNo ? (
                <p className="text-xs text-blue-200/80 mt-1">
                  Admission receipt <span className="font-mono">{createdInfo.receiptNo}</span>{' '}
                  recorded for {formatCurrencyPKR(createdInfo.student.admission_fee_total)} on{' '}
                  {createdInfo.student.admission_date}.
                </p>
              ) : (
                <p className="text-xs text-blue-200/80 mt-1">
                  Initial admission amount received: PKR 0 (no unpaid amount counted as collected).
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('attendance', createdInfo.student.class_id)}
              className="px-3.5 py-2 rounded-xl eb-btn-primary text-xs font-semibold cursor-pointer"
            >
              Open {createdInfo.student.class_name} Attendance Register
            </button>
            <button
              type="button"
              onClick={() => onNavigate('attendance-history')}
              className="px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
            >
              Open Attendance History
            </button>
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="px-3.5 py-2 rounded-xl eb-btn-secondary text-xs font-semibold cursor-pointer"
            >
              View in Student Management
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="eb-panel rounded-2xl p-6 space-y-5">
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
              placeholder="e.g. Ahmed Sarfaraz"
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Father’s Name *
            </label>
            <input
              type="text"
              required
              value={fatherName}
              onChange={(e) => setFatherName(e.target.value)}
              placeholder="e.g. Sarfaraz Ali"
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Mother’s Name
            </label>
            <input
              type="text"
              value={motherName}
              onChange={(e) => setMotherName(e.target.value)}
              placeholder="Optional"
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Parent Contact / WhatsApp Number (11 Digits) *
            </label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={parentPhone}
              onChange={(e) => setParentPhone(e.target.value)}
              placeholder="e.g. 03001234567 (exactly 11 digits)"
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
                Enter exactly 11 numeric digits (e.g. 03001234567). No letters or symbols.
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Class Selection *
              </label>
              <select
                value={classId}
                onChange={(e) => handleClassChange(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl eb-input text-sm"
              >
                {classes.map((cls) => (
                  <option key={cls.classId} value={cls.classId}>
                    {cls.className}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Roll Number (Auto if blank)
              </label>
              <input
                type="text"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="Auto e.g. 01"
                className="w-full px-3 py-2.5 rounded-xl eb-input text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Admission Date (Asia/Karachi) *
            </label>
            <input
              type="date"
              required
              value={admissionDate}
              onChange={(e) => setAdmissionDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              Admission Fee / Initial Amount Received (PKR)
            </label>
            <input
              type="number"
              min="0"
              step="1"
              value={admissionFeeReceived}
              onChange={(e) => setAdmissionFeeReceived(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm font-mono"
            />
            <p className="text-[11px] text-blue-200/70 mt-1">
              Enter only the actual amount paid today. Enter 0 if unpaid.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Monthly Fee (PKR)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={monthlyFee}
                onChange={(e) => setMonthlyFee(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl eb-input text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                Due Day (1–31)
              </label>
              <input
                type="number"
                min="1"
                max="31"
                required
                value={feeDueDay}
                onChange={(e) => setFeeDueDay(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl eb-input text-sm font-mono"
              />
            </div>
          </div>
        </div>

        <label className="flex items-center gap-2.5 text-xs text-blue-100 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={whatsappConsent}
            onChange={(e) => setWhatsappConsent(e.target.checked)}
            className="w-4 h-4 rounded accent-blue-500"
          />
          Parent consents to receiving individual WhatsApp absence notifications from Talent Academy
        </label>

        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 rounded-xl eb-btn-primary text-sm font-semibold disabled:opacity-60 cursor-pointer"
          >
            {submitting ? 'Saving Admission...' : 'Save Student Admission'}
          </button>
        </div>
      </form>
    </div>
  );
};
