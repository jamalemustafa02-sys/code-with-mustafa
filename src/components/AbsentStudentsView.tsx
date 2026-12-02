import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  UserX,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatDisplayDate, getKarachiToday } from '../lib/timezone';
import type { AbsentStudentRow } from '../types';

const DEFAULT_ABSENT_MESSAGE =
  'Dear Parent, your child was marked absent today at Talent Academy. Kindly let us know the reason for absence. Thank you.';

export const AbsentStudentsView: React.FC = () => {
  const [date, setDate] = useState(getKarachiToday());
  const [absentStudents, setAbsentStudents] = useState<AbsentStudentRow[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [message, setMessage] = useState(DEFAULT_ABSENT_MESSAGE);
  const [whatsappStatus, setWhatsappStatus] = useState<{
    configured: boolean;
    apiVersion: string;
    usingTemplate: boolean;
    templateName: string | null;
  } | null>(null);

  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendResults, setSendResults] = useState<
    Array<{ studentId: number; studentName: string; status: string; reason?: string }> | null
  >(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [wa, abs] = await Promise.all([
        apiFetch<{
          configured: boolean;
          apiVersion: string;
          usingTemplate: boolean;
          templateName: string | null;
        }>('/api/whatsapp/status'),
        apiFetch<{ date: string; absentStudents: AbsentStudentRow[] }>(
          `/api/absent-students?date=${encodeURIComponent(date)}`
        ),
      ]);
      setWhatsappStatus(wa);
      setAbsentStudents(abs.absentStudents);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load absent students.');
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleSelect = (studentId: number) => {
    setSelectedIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === absentStudents.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(absentStudents.map((s) => s.student_id));
    }
  };

  const handleSendWhatsApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setError(null);
    setSendResults(null);
    setSending(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        results: Array<{ studentId: number; studentName: string; status: string; reason?: string }>;
      }>('/api/whatsapp/send', {
        method: 'POST',
        body: JSON.stringify({
          studentIds: selectedIds,
          date,
          message,
        }),
      });
      setSendResults(res.results);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send WhatsApp notifications.');
    } finally {
      setSending(false);
    }
  };

  const handleRetry = async (logId: number) => {
    setError(null);
    try {
      await apiFetch(`/api/whatsapp/retry/${logId}`, { method: 'POST' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="eb-panel rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/35 text-rose-300 flex items-center justify-center">
            <UserX className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Absent Students &amp; WhatsApp Notifications
            </h2>
            <p className="text-xs text-blue-200/80">
              {formatDisplayDate(date)} · {absentStudents.length} absent student(s)
            </p>
          </div>
        </div>

        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="px-3.5 py-2 rounded-xl eb-input text-sm font-mono"
        />
      </div>

      {/* Honest Meta WhatsApp Business Cloud API Setup Banner when unconfigured */}
      {whatsappStatus && !whatsappStatus.configured && (
        <div className="rounded-2xl eb-card p-5 space-y-3 border-amber-400/35">
          <div className="flex items-start gap-3">
            <Settings className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display font-bold text-base text-amber-200">
                Meta WhatsApp Business Cloud API Setup Required
              </h3>
              <p className="text-xs text-blue-200/80 mt-1 leading-relaxed">
                Official WhatsApp Cloud API credentials are not configured yet on the backend, so
                messages cannot be dispatched. Talent Academy never simulates or fakes message-sent
                confirmations.
              </p>
            </div>
          </div>
          <div className="eb-card-soft rounded-xl p-3.5 text-xs text-blue-100 space-y-1.5">
            <div className="font-semibold text-sky-300">Required Server Environment Secrets:</div>
            <ul className="list-disc pl-5 space-y-1 font-mono text-[11px] text-blue-200/85">
              <li>WHATSAPP_ACCESS_TOKEN — Meta Cloud API permanent/system-user token</li>
              <li>WHATSAPP_PHONE_NUMBER_ID — WhatsApp Business Phone Number ID</li>
              <li>WHATSAPP_TEMPLATE_NAME — (Optional) Approved Meta template for 24h+ outreach</li>
            </ul>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-4 flex items-start gap-2.5 text-sm text-rose-200">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {sendResults && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-4 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            WhatsApp Dispatch Report
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {sendResults.map((r) => (
              <div
                key={r.studentId}
                className="eb-card-soft rounded-lg px-3 py-2 flex items-center justify-between"
              >
                <span className="font-medium text-white">{r.studentName}</span>
                <span
                  className={`font-mono font-semibold ${
                    r.status === 'SENT'
                      ? 'text-emerald-300'
                      : r.status === 'FAILED'
                      ? 'text-rose-300'
                      : 'text-amber-300'
                  }`}
                >
                  {r.status}
                  {r.reason ? ` (${r.reason})` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Absent Students Selection List */}
        <div className="lg:col-span-7 eb-panel rounded-2xl overflow-hidden">
          <div className="px-4 py-3.5 bg-blue-950/55 border-b border-blue-500/25 flex items-center justify-between">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={absentStudents.length > 0 && selectedIds.length === absentStudents.length}
                onChange={toggleSelectAll}
                disabled={absentStudents.length === 0}
                className="w-4 h-4 rounded accent-blue-500"
              />
              Select All Absent Students
            </label>
            <span className="text-xs font-mono font-semibold text-sky-300">
              {selectedIds.length} selected
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-blue-200/80">
              Loading absent students...
            </div>
          ) : absentStudents.length === 0 ? (
            <div className="p-8 text-center text-sm text-blue-200/80">
              No students are marked absent on {date}.
            </div>
          ) : (
            <div className="divide-y divide-blue-500/15">
              {absentStudents.map((st) => {
                const checked = selectedIds.includes(st.student_id);
                return (
                  <div
                    key={st.student_id}
                    className="p-4 flex items-start justify-between gap-3 hover:bg-blue-950/35"
                  >
                    <label className="flex items-start gap-3 cursor-pointer flex-1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(st.student_id)}
                        className="mt-1 w-4 h-4 rounded accent-blue-500"
                      />
                      <div>
                        <div className="text-sm font-bold text-white">
                          {st.student_name}{' '}
                          <span className="text-xs font-mono font-normal text-sky-300">
                            ({st.student_code})
                          </span>
                        </div>
                        <div className="text-xs text-blue-200/80 mt-0.5">
                          {st.class_name} · Parent: {st.parent_name} · WhatsApp:{' '}
                          <span className="font-mono text-sky-200">{st.parent_phone}</span>
                        </div>
                        <div className="text-[11px] text-blue-200/60 mt-0.5">
                          Date: <span className="font-mono">{st.attendance_date}</span> · Status: A
                          (ABSENT) {!st.whatsapp_consent && '· Consent Disabled'}
                        </div>
                      </div>
                    </label>

                    <div className="text-right shrink-0">
                      {st.whatsapp_status ? (
                        <div className="space-y-1">
                          <span
                            className={`inline-block text-[11px] font-mono font-bold px-2 py-0.5 rounded border ${
                              st.whatsapp_status === 'SENT' || st.whatsapp_status === 'DELIVERED'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                                : 'bg-rose-500/15 text-rose-300 border-rose-400/35'
                            }`}
                          >
                            {st.whatsapp_status}
                          </span>
                          {st.whatsapp_status === 'FAILED' && st.last_log_id && (
                            <button
                              type="button"
                              onClick={() => handleRetry(st.last_log_id!)}
                              className="block ml-auto text-[11px] font-semibold text-sky-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Retry
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-blue-200/60">Not sent</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Message Composer */}
        <form onSubmit={handleSendWhatsApp} className="lg:col-span-5 eb-panel rounded-2xl p-5 space-y-4 h-fit">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <MessageSquare className="w-4 h-4 text-sky-400" />
            Individual Parent WhatsApp Message
          </div>

          <div>
            <label className="block text-xs font-semibold text-blue-200 mb-1.5">
              English Message (sent individually to each selected parent)
            </label>
            <textarea
              rows={5}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>

          <div className="text-xs text-blue-200/80 eb-card-soft rounded-xl p-3">
            Selected parents: <strong className="font-mono text-white">{selectedIds.length}</strong>. Messages
            are dispatched individually via Meta WhatsApp Business Cloud API with duplicate-send
            protection.
          </div>

          <button
            type="submit"
            disabled={sending || selectedIds.length === 0 || !whatsappStatus?.configured}
            className="w-full py-3 px-4 rounded-xl eb-btn-primary text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {sending
              ? 'Dispatching Messages...'
              : whatsappStatus?.configured
              ? `Send Individual WhatsApp (${selectedIds.length})`
              : 'Configure Meta WhatsApp API to Send'}
          </button>
        </form>
      </div>
    </div>
  );
};
