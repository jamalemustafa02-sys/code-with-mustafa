import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, setMainToken } from '../lib/api';
import type { AuthStatus } from '../types';
import { AmbientBackdrop } from './AmbientBackdrop';

interface LoginScreenProps {
  onAuthenticated: (email: string) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  // Setup state (only shown if bootstrapRequired)
  const [setupEmail, setSetupEmail] = useState('Jamalemustafa414@gmail.com');
  const [setupWebsitePassword, setSetupWebsitePassword] = useState('');
  const [setupFinancialKey, setSetupFinancialKey] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);

  // Direct Email & Password state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const loadAuthStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const data = await apiFetch<AuthStatus>('/api/auth/status');
      setStatus(data);
    } catch {
      setError('Unable to reach Talent Academy authentication server.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.removeItem('ta_login_otp_state');
    } catch {
      // Ignore storage access restrictions
    }
    void loadAuthStatus();
  }, [loadAuthStatus]);

  const handleBootstrapSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSetupBusy(true);
    try {
      await apiFetch('/api/auth/bootstrap-claim', {
        method: 'POST',
        body: JSON.stringify({
          email: setupEmail.trim(),
          websitePassword: setupWebsitePassword,
          financialLockKey: setupFinancialKey,
        }),
      });
      setInfoMessage('Administrator credentials saved securely. You may now sign in.');
      setEmail(setupEmail.trim());
      setSetupWebsitePassword('');
      setSetupFinancialKey('');
      await loadAuthStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to initialize credentials.');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        token: string;
        email: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });

      setMainToken(res.token);
      setPassword('');
      onAuthenticated(res.email);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen premium-black-blue-canvas relative overflow-hidden flex items-center justify-center p-4 sm:p-6">
      <AmbientBackdrop />

      <div className="relative z-10 w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 eb-modal rounded-3xl overflow-hidden">
        {/* Left Academy Identity Panel */}
        <div className="lg:col-span-5 relative overflow-hidden bg-gradient-to-br from-[#0F2A6B] via-[#0B1B45] to-[#040917] text-white p-8 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-blue-500/30">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full bg-blue-500/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-sky-500/20 blur-3xl"
          />

          <div className="relative z-10">
            <div className="inline-flex items-center gap-2.5 bg-blue-500/20 backdrop-blur-md px-3.5 py-2 rounded-xl border border-blue-400/35 mb-6 shadow-[0_0_20px_rgba(37,99,235,0.3)]">
              <GraduationCap className="w-6 h-6 text-sky-300" />
              <span className="font-display font-bold tracking-wide text-sm">TALENT ACADEMY</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold leading-tight mb-3 text-balance">
              Academy Administration Portal
            </h1>
            <p className="text-sm text-blue-100/80 leading-relaxed">
              Protected access for authorized administration only. Sign in with your configured
              administrator email address and password to open the management workspace.
            </p>
          </div>

          <div className="relative z-10 mt-8 space-y-3 text-xs text-blue-100/90">
            <div className="flex items-start gap-2.5 bg-blue-950/60 backdrop-blur-sm rounded-xl p-3.5 border border-blue-400/25">
              <ShieldCheck className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
              <span>Authorized administrator email and encrypted password verification.</span>
            </div>
            <div className="flex items-start gap-2.5 bg-blue-950/60 backdrop-blur-sm rounded-xl p-3.5 border border-blue-400/25">
              <Lock className="w-4 h-4 text-blue-300 shrink-0 mt-0.5" />
              <span>
                Fee Management, Pending Fees, Daily Summary &amp; Financial Summary stay locked behind administrator verification.
              </span>
            </div>
          </div>
        </div>

        {/* Right Interactive Auth Panel */}
        <div className="lg:col-span-7 p-6 sm:p-10 bg-[#050B1A]/90 flex flex-col justify-center">
          {loadingStatus ? (
            <div className="py-12 text-center text-sm text-blue-200/75">
              Checking security configuration...
            </div>
          ) : status?.bootstrapRequired ? (
            <div>
              <div className="mb-6">
                <p className="text-xs font-semibold tracking-wide text-sky-400 mb-1">
                  First-Run Security Setup
                </p>
                <h2 className="font-display text-2xl font-bold text-white">
                  Initialize Administrator Keys
                </h2>
                <p className="text-sm text-slate-300 mt-1">
                  Set your Website Login Password and separate Financial Lock Key once. They are
                  hashed securely on the server.
                </p>
              </div>

              {error && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 p-3.5 text-sm text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleBootstrapSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                    Authorized Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl eb-input text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                    Website Login Password (min. 8 characters)
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={setupWebsitePassword}
                      onChange={(e) => setSetupWebsitePassword(e.target.value)}
                      placeholder="Create strong website login password"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl eb-input text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-blue-200 mb-1.5">
                    Fee &amp; Financial Lock Key (min. 6 characters, distinct)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={setupFinancialKey}
                      onChange={(e) => setSetupFinancialKey(e.target.value)}
                      placeholder="Create separate lock key for financial records"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl eb-input text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={setupBusy}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl eb-btn-primary text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {setupBusy ? 'Saving Security Keys...' : 'Save Keys & Continue to Sign In'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          ) : (
            <div>
              <div className="mb-6">
                <p className="text-xs font-semibold tracking-wide text-sky-400 mb-1">
                  Administrator Sign In
                </p>
                <h2 className="font-display text-2xl font-bold text-white">
                  Sign in to Talent Academy
                </h2>
                <p className="text-sm text-slate-300 mt-1">
                  Enter your authorized email address and password to access the management system.
                </p>
              </div>

              {error && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-rose-500/15 border border-rose-400/40 p-3.5 text-sm text-rose-200">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                  <span>{error}</span>
                </div>
              )}

              {infoMessage && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 p-3.5 text-sm text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-400" />
                  <span>{infoMessage}</span>
                </div>
              )}

              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-blue-200 mb-1.5"
                  >
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter authorized email address"
                      className="w-full min-h-[44px] pl-10 pr-4 py-2.5 rounded-xl eb-input text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-blue-200 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter administrator password"
                      className="w-full min-h-[44px] pl-10 pr-11 py-2.5 rounded-xl eb-input text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-blue-300/80 hover:text-white p-1 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[44px] py-3 px-4 rounded-xl eb-btn-primary text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Signing In...' : 'Sign In'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
