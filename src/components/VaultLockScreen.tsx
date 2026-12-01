import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  Check,
  Copy,
  Delete,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { getT } from '../i18n';
import {
  recoverVaultPin,
  setupVaultPin,
  verifyVaultCode,
} from '../services/api';
import type { LanguageCode, VaultStatus } from '../types';

interface VaultLockScreenProps {
  lang: LanguageCode;
  status: VaultStatus;
  autoLockMinutes: number;
  onUnlocked: (eventLabel: string) => void;
  onSecurityLog: (event: string, outcome: 'success' | 'blocked' | 'warning', details: string) => void;
}

export const VaultLockScreen: React.FC<VaultLockScreenProps> = ({
  lang,
  status,
  autoLockMinutes,
  onUnlocked,
  onSecurityLog,
}) => {
  const t = getT(lang);
  const [digits, setDigits] = useState('');
  const [setupStep, setSetupStep] = useState<'create' | 'confirm' | 'recovery'>('create');
  const [firstPin, setFirstPin] = useState('');
  const [recoveryCodeShown, setRecoveryCodeShown] = useState('');
  const [copiedRecovery, setCopiedRecovery] = useState(false);

  const [verifyMode, setVerifyMode] = useState<'pin' | 'totp' | 'recover'>('pin');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [newRecoveryPin, setNewRecoveryPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [unlockAnim, setUnlockAnim] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [localLockedUntilMs, setLocalLockedUntilMs] = useState(status.lockedUntilMs);
  const [localFailures, setLocalFailures] = useState(status.failedAttempts);

  useEffect(() => {
    setLocalLockedUntilMs(status.lockedUntilMs);
    setLocalFailures(status.failedAttempts);
  }, [status.lockedUntilMs, status.failedAttempts]);

  const isLockedOut = localLockedUntilMs > nowMs;
  const remainingSec = Math.max(0, Math.ceil((localLockedUntilMs - nowMs) / 1000));

  useEffect(() => {
    if (!isLockedOut) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isLockedOut]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (verifyMode === 'recover' || setupStep === 'recovery') return;
      if (e.key >= '0' && e.key <= '9') {
        handleDigitPress(e.key);
      } else if (e.key === 'Backspace') {
        setDigits((d) => d.slice(0, -1));
        setErrorMsg('');
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  const triggerUnlockSuccess = (label: string) => {
    setUnlockAnim(true);
    setTimeout(() => {
      onUnlocked(label);
    }, 380);
  };

  const handleDigitPress = (num: string) => {
    if (submitting || isLockedOut) return;
    if (digits.length >= 6) return;
    const next = digits + num;
    setDigits(next);
    setErrorMsg('');

    if (next.length === 6) {
      if (!status.configured) {
        if (setupStep === 'create') {
          setFirstPin(next);
          setDigits('');
          setSetupStep('confirm');
        } else if (setupStep === 'confirm') {
          if (next !== firstPin) {
            setErrorMsg(lang === 'id' ? 'PIN konfirmasi tidak cocok.' : 'Confirmation PIN does not match.');
            setDigits('');
            setSetupStep('create');
            setFirstPin('');
            return;
          }
          void submitPinSetup(next);
        }
      } else if (verifyMode === 'pin' || verifyMode === 'totp') {
        void submitVerify(verifyMode, next);
      }
    }
  };

  const submitPinSetup = async (pin: string) => {
    setSubmitting(true);
    try {
      const res = await setupVaultPin(pin, autoLockMinutes);
      setRecoveryCodeShown(res.recoveryCode);
      setSetupStep('recovery');
      onSecurityLog('vault_pin_configured', 'success', 'Configured 6-digit Private Vault PIN');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to configure PIN');
      setDigits('');
    } finally {
      setSubmitting(false);
    }
  };

  const submitVerify = async (mode: 'pin' | 'totp', code: string) => {
    setSubmitting(true);
    try {
      await verifyVaultCode(mode, code, autoLockMinutes);
      onSecurityLog(
        mode === 'totp' ? 'vault_totp_unlock' : 'vault_pin_unlock',
        'success',
        `Unlocked Private Vault via ${mode.toUpperCase()}`
      );
      triggerUnlockSuccess(t.vault.unlockSuccess);
    } catch (err: unknown) {
      const typed = err as Error & { payload?: { failedAttempts?: number; lockedUntilMs?: number } };
      const fails = typed.payload?.failedAttempts ?? localFailures + 1;
      const lockUntil = typed.payload?.lockedUntilMs ?? 0;
      setLocalFailures(fails);
      if (lockUntil > Date.now()) {
        setLocalLockedUntilMs(lockUntil);
        setNowMs(Date.now());
        onSecurityLog('vault_lockout', 'blocked', `Temporary vault lockout after ${fails} failed attempts`);
      } else {
        onSecurityLog('vault_verify_failed', 'warning', `Failed ${mode.toUpperCase()} attempt (${fails}/5)`);
      }
      setErrorMsg(
        lockUntil > Date.now()
          ? `${t.vault.lockedOutMsg} ${Math.ceil((lockUntil - Date.now()) / 1000)}s`
          : lang === 'id'
          ? `Kode verifikasi salah (${fails}/5).`
          : `Incorrect verification code (${fails}/5).`
      );
      setDigits('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(newRecoveryPin)) {
      setErrorMsg(lang === 'id' ? 'PIN baru harus 6 digit angka.' : 'New PIN must be 6 digits.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await recoverVaultPin(recoveryInput, newRecoveryPin);
      setRecoveryCodeShown(res.recoveryCode);
      setSetupStep('recovery');
      onSecurityLog('vault_pin_recovered', 'success', 'Recovered and rotated Private Vault PIN');
    } catch {
      onSecurityLog('vault_recovery_failed', 'blocked', 'Invalid recovery code attempt');
      setErrorMsg(lang === 'id' ? 'Kode pemulihan tidak valid.' : 'Invalid recovery code.');
    } finally {
      setSubmitting(false);
    }
  };

  if (setupStep === 'recovery' && recoveryCodeShown) {
    return (
      <div className="min-h-[65vh] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 text-center"
        >
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
            <KeyRound className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {t.vault.saveRecoveryTitle}
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {t.vault.saveRecoveryDesc}
          </p>

          <div className="mt-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 p-4 flex items-center justify-between gap-3">
            <span className="font-mono text-base font-semibold tracking-wider text-slate-900 dark:text-slate-100">
              {recoveryCodeShown}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(recoveryCodeShown);
                setCopiedRecovery(true);
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Copy recovery code"
            >
              {copiedRecovery ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>

          <button
            type="button"
            onClick={() => triggerUnlockSuccess(t.vault.unlockSuccess)}
            className="mt-6 w-full rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-blue-700 transition-colors min-h-[48px]"
          >
            {t.vault.savedRecoveryBtn}
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-[68vh] flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8"
      >
        <div className="text-center">
          <motion.div
            animate={unlockAnim ? { scale: [1, 1.12, 0.96], opacity: [1, 1, 0.6] } : {}}
            transition={{ duration: 0.35 }}
            className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl ${
              unlockAnim
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600'
                : isLockedOut
                ? 'bg-red-50 dark:bg-red-950/40 text-red-600'
                : 'bg-blue-50 dark:bg-blue-950/40 text-[#2563EB]'
            }`}
          >
            {unlockAnim ? (
              <ShieldCheck className="h-8 w-8" />
            ) : verifyMode === 'totp' ? (
              <Smartphone className="h-8 w-8" />
            ) : !status.configured ? (
              <Shield className="h-8 w-8" />
            ) : (
              <Lock className="h-8 w-8" />
            )}
          </motion.div>

          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {!status.configured
              ? t.vault.setupTitle
              : verifyMode === 'recover'
              ? t.vault.recoverTitle
              : t.vault.unlockTitle}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {!status.configured
              ? setupStep === 'confirm'
                ? t.vault.confirmPin
                : t.vault.setupDesc
              : verifyMode === 'recover'
              ? t.vault.recoverDesc
              : verifyMode === 'totp'
              ? t.vault.enterTotp
              : t.vault.unlockDesc}
          </p>
        </div>

        {verifyMode === 'recover' ? (
          <form onSubmit={(e) => void handleRecoverySubmit(e)} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.vault.recoveryCodeLabel}
              </label>
              <input
                type="text"
                required
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="XXXX-XXXX-XXXX"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 font-mono text-sm uppercase text-slate-900 dark:text-slate-100 min-h-[44px]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.vault.newPinLabel}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                required
                value={newRecoveryPin}
                onChange={(e) => setNewRecoveryPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 font-mono text-sm text-slate-900 dark:text-slate-100 min-h-[44px]"
              />
            </div>

            {errorMsg && (
              <p className="text-xs text-red-600 dark:text-red-400 text-center">{errorMsg}</p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-blue-700 transition-colors min-h-[48px]"
            >
              {submitting ? t.common.loading : t.vault.recoverBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                setVerifyMode('pin');
                setErrorMsg('');
              }}
              className="w-full py-2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 min-h-[40px]"
            >
              {t.vault.usePin}
            </button>
          </form>
        ) : (
          <>
            {/* Masked 6-digit PIN dots */}
            <div className="mt-6 flex items-center justify-center gap-3">
              {[0, 1, 2, 3, 4, 5].map((idx) => {
                const filled = idx < digits.length;
                return (
                  <div
                    key={idx}
                    className={`h-4 w-4 rounded-full border-2 transition-all duration-150 ${
                      filled
                        ? 'border-[#2563EB] bg-[#2563EB] scale-110'
                        : 'border-slate-300 dark:border-slate-700 bg-transparent'
                    }`}
                  />
                );
              })}
            </div>

            {isLockedOut && (
              <div className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300 tabular-nums">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {t.vault.lockedOutMsg} {remainingSec}s
                </span>
              </div>
            )}

            {!isLockedOut && errorMsg && (
              <p className="mt-4 text-center text-xs font-medium text-red-600 dark:text-red-400">
                {errorMsg}
              </p>
            )}

            {/* Interactive Numeric Keypad */}
            <div className="mt-6 grid grid-cols-3 gap-3 max-w-[270px] mx-auto">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={submitting || isLockedOut}
                  onClick={() => handleDigitPress(n)}
                  className="h-14 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 transition-all disabled:opacity-40"
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                disabled={submitting || isLockedOut}
                onClick={() => {
                  setDigits('');
                  setErrorMsg('');
                }}
                className="h-14 rounded-2xl text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                {lang === 'id' ? 'Hapus' : 'Clear'}
              </button>
              <button
                type="button"
                disabled={submitting || isLockedOut}
                onClick={() => handleDigitPress('0')}
                className="h-14 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-lg font-semibold font-mono text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 active:scale-95 transition-all disabled:opacity-40"
              >
                0
              </button>
              <button
                type="button"
                disabled={submitting || isLockedOut}
                onClick={() => {
                  setDigits((d) => d.slice(0, -1));
                  setErrorMsg('');
                }}
                className="h-14 rounded-2xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Backspace"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            {status.configured && (
              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                {status.totpEnabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyMode((m) => (m === 'pin' ? 'totp' : 'pin'));
                      setDigits('');
                      setErrorMsg('');
                    }}
                    className="font-medium text-[#2563EB] hover:underline min-h-[36px]"
                  >
                    {verifyMode === 'pin' ? t.vault.useTotp : t.vault.usePin}
                  </button>
                ) : (
                  <span className="text-slate-400">
                    {t.vault.autoLockNote}: {autoLockMinutes}m
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setVerifyMode('recover');
                    setErrorMsg('');
                  }}
                  className="font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 min-h-[36px]"
                >
                  {t.vault.forgotPin}
                </button>
              </div>
            )}
          </>
        )}
      </motion.div>
    </div>
  );
};
