import React, { useState } from 'react';
import { AlertCircle, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { apiFetch, setFinancialToken } from '../lib/api';

interface FinancialLockGateProps {
  title: string;
  description: string;
  onUnlocked: () => void;
}

export const FinancialLockGate: React.FC<FinancialLockGateProps> = ({
  title,
  description,
  onUnlocked,
}) => {
  const [lockKey, setLockKey] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setUnlockBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; financialToken: string }>(
        '/api/auth/financial/unlock',
        {
          method: 'POST',
          body: JSON.stringify({ lockKey }),
        }
      );
      setFinancialToken(res.financialToken);
      setLockKey('');
      onUnlocked();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Invalid administrator Lock Key.');
    } finally {
      setUnlockBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto my-10 eb-modal rounded-2xl overflow-hidden">
      <div className="bg-gradient-to-r from-[#5B21B6]/70 via-[#1D4ED8]/75 to-[#0891B2]/70 text-white p-6 border-b border-cyan-300/30">
        <div className="inline-flex items-center gap-2 bg-black/30 border border-cyan-300/35 px-3 py-1 rounded-lg text-xs font-semibold mb-3 text-cyan-100">
          <Lock className="w-3.5 h-3.5 text-cyan-300" />
          Protected Financial Access
        </div>
        <h2 className="font-display text-2xl font-bold tracking-tight">{title}</h2>
        <p className="text-xs text-blue-100/85 mt-1.5 leading-relaxed">{description}</p>
      </div>

      <form onSubmit={handleUnlock} className="p-6 space-y-4">
        {authError && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/40 p-3 flex items-start gap-2 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
            <span>{authError}</span>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-blue-200 mb-1.5">
            Administrator Lock Key
          </label>
          <div className="relative">
            <KeyRound className="w-4 h-4 text-blue-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              required
              autoFocus
              value={lockKey}
              onChange={(e) => setLockKey(e.target.value)}
              placeholder="Enter Administrator Lock Key"
              className="w-full pl-9 pr-3 py-2.5 rounded-xl eb-input text-sm"
            />
          </div>
        </div>

        <div className="rounded-xl bg-blue-950/50 border border-blue-500/25 px-3.5 py-2.5 flex items-center gap-2.5 text-[11px] text-blue-200/85">
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" />
          <span>
            Verified server-side with HMAC session scoping &amp; automatic 5-minute inactivity lock.
          </span>
        </div>

        <button
          type="submit"
          disabled={unlockBusy}
          className="w-full py-2.5 px-4 rounded-xl eb-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-50"
        >
          {unlockBusy ? 'Verifying Lock Key...' : `Unlock ${title}`}
        </button>
      </form>
    </div>
  );
};
