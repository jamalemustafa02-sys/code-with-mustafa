import React, { useState } from 'react';
import { AlertCircle, KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { apiFetch, setTestDuesToken } from '../lib/api';

interface TestDuesLockGateProps {
  sectionName?: string;
  onUnlocked: () => void;
}

export const TestDuesLockGate: React.FC<TestDuesLockGateProps> = ({
  sectionName = 'Test Dues Section',
  onUnlocked,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; testDuesToken: string }>(
        '/api/auth/test-dues/unlock',
        {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim() || undefined,
            password,
          }),
        }
      );
      setTestDuesToken(res.testDuesToken);
      setPassword('');
      onUnlocked();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invalid administrator authorization password.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto my-10 eb-modal rounded-2xl overflow-hidden">
      <div className="bg-gradient-to-r from-[#5B21B6] via-[#1D4ED8] to-[#0891B2] text-white p-6 border-b border-indigo-300/25">
        <div className="inline-flex items-center gap-2 bg-black/30 border border-blue-300/35 px-3 py-1 rounded-lg text-xs font-semibold mb-3 text-blue-100">
          <Lock className="w-3.5 h-3.5 text-sky-300" />
          Protected Administrator Section
        </div>
        <h2 className="font-display text-2xl font-bold tracking-tight">{sectionName}</h2>
        <p className="text-xs text-blue-100/85 mt-1.5 leading-relaxed">
          Administrator authorization is required to inspect protected Test Dues sheets, Pending
          Test Dues, Dues Received records, or record status updates.
        </p>
      </div>

      <form onSubmit={handleUnlock} className="p-6 space-y-4">
        {error && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 flex items-start gap-2 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-blue-200 mb-1.5">
            Administrator Gmail <span className="text-blue-300/60 font-normal">(optional)</span>
          </label>
          <div className="relative">
            <Mail className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Authorized admin Gmail (or leave blank)"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-blue-200 mb-1.5">
            Administrator Password
          </label>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter administrator password"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>
        </div>

        <div className="rounded-xl bg-blue-950/50 border border-blue-500/25 px-3.5 py-2.5 flex items-center gap-2.5 text-[11px] text-blue-200/85">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>
            Verified strictly on the server with scoped session authorization. Does not lock other
            school sections.
          </span>
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full py-2.5 px-4 rounded-xl eb-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Verifying...' : `Unlock ${sectionName}`}
        </button>
      </form>
    </div>
  );
};
