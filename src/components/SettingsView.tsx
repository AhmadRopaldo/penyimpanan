import React, { useState } from 'react';
import {
  Bell,
  Check,
  Globe,
  HardDrive,
  History,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { auth, updatePassword, updateProfile } from '../firebase';
import { getT } from '../i18n';
import {
  changeVaultPin,
  confirmVaultTotp,
  disableVaultTotp,
  setupVaultTotp,
} from '../services/api';
import type {
  LanguageCode,
  SecurityLogItem,
  ThemeMode,
  UserProfile,
  UserSessionItem,
  VaultStatus,
} from '../types';
import { formatBytes, formatDateTime, isSafeHttpOrAssetUrl } from '../utils/format';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  lang: LanguageCode;
  profile: UserProfile;
  vaultStatus: VaultStatus;
  vaultUnlocked: boolean;
  securityLogs: SecurityLogItem[];
  sessions: UserSessionItem[];
  currentSessionId: string;
  onUpdateProfileDoc: (patch: Partial<UserProfile>) => Promise<void>;
  onRevokeSession: (sessionId: string) => Promise<void>;
  onRequireVault: () => void;
  onRefreshVaultStatus: () => Promise<void>;
  onLogout: () => Promise<void>;
  onToast: (title: string, variant?: 'success' | 'error' | 'info' | 'warning', description?: string) => void;
  onSecurityLog: (event: string, outcome: 'success' | 'blocked' | 'warning', details: string) => void;
}

const QUOTA_PRESETS = [
  { label: '15 GB', bytes: 15 * 1024 * 1024 * 1024 },
  { label: '100 GB', bytes: 100 * 1024 * 1024 * 1024 },
  { label: '500 GB', bytes: 500 * 1024 * 1024 * 1024 },
  { label: '1 TB', bytes: 1099511627776 },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  profile,
  vaultStatus,
  vaultUnlocked,
  securityLogs,
  sessions,
  currentSessionId,
  onUpdateProfileDoc,
  onRevokeSession,
  onRequireVault,
  onRefreshVaultStatus,
  onLogout,
  onToast,
  onSecurityLog,
}) => {
  const t = getT(lang);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [photoURL, setPhotoURL] = useState(profile.photoURL);
  const [savingProfile, setSavingProfile] = useState(false);

  const [newAccountPass, setNewAccountPass] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [newRecoveryCode, setNewRecoveryCode] = useState('');

  const [totpQr, setTotpQr] = useState('');
  const [totpSecret, setTotpSecret] = useState('');
  const [totpCode, setTotpCode] = useState('');

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSavingProfile(true);
    try {
      const cleanUrl = photoURL.trim();
      if (cleanUrl && !isSafeHttpOrAssetUrl(cleanUrl)) {
        onToast('URL foto tidak valid', 'error');
        return;
      }
      if (auth.currentUser) {
        await updateProfile(auth.currentUser, {
          displayName: displayName.trim(),
          photoURL: cleanUrl || undefined,
        });
      }
      await onUpdateProfileDoc({
        displayName: displayName.trim(),
        photoURL: cleanUrl,
      });
      onToast(lang === 'id' ? 'Profil diperbarui' : 'Profile updated', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser || newAccountPass.length < 8) {
      onToast(lang === 'id' ? 'Kata sandi minimal 8 karakter' : 'Minimum 8 characters', 'error');
      return;
    }
    try {
      await updatePassword(auth.currentUser, newAccountPass);
      setNewAccountPass('');
      onSecurityLog('account_password_changed', 'success', 'Updated account password');
      onToast(lang === 'id' ? 'Kata sandi akun diperbarui' : 'Password updated', 'success');
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Re-login required to change password',
        'warning'
      );
    }
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(currentPin) || !/^\d{6}$/.test(newPin)) {
      onToast(lang === 'id' ? 'PIN harus 6 digit angka' : 'PIN must be 6 digits', 'error');
      return;
    }
    try {
      const res = await changeVaultPin(currentPin, newPin);
      setCurrentPin('');
      setNewPin('');
      setNewRecoveryCode(res.recoveryCode);
      onSecurityLog('vault_pin_changed', 'success', 'Changed Private Vault 6-digit PIN');
      onToast(lang === 'id' ? 'PIN Brankas berhasil diperbarui' : 'Vault PIN updated', 'success');
      await onRefreshVaultStatus();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PIN change failed', 'error');
    }
  };

  const handleStartTotp = async () => {
    if (!vaultUnlocked) {
      onRequireVault();
      return;
    }
    try {
      const res = await setupVaultTotp();
      setTotpQr(res.qrDataUrl);
      setTotpSecret(res.secretBase32);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'TOTP setup failed', 'error');
    }
  };

  const handleConfirmTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await confirmVaultTotp(totpCode);
      setTotpQr('');
      setTotpSecret('');
      setTotpCode('');
      onSecurityLog('vault_totp_enabled', 'success', 'Enabled TOTP Authenticator for Private Vault');
      await onRefreshVaultStatus();
      onToast(lang === 'id' ? 'Authenticator TOTP aktif' : 'Authenticator TOTP enabled', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid TOTP code', 'error');
    }
  };

  const handleDisableTotp = async () => {
    if (!vaultUnlocked) {
      onRequireVault();
      return;
    }
    try {
      await disableVaultTotp();
      onSecurityLog('vault_totp_disabled', 'warning', 'Disabled TOTP Authenticator');
      await onRefreshVaultStatus();
      onToast(lang === 'id' ? 'Authenticator dinonaktifkan' : 'Authenticator disabled', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to disable TOTP', 'error');
    }
  };

  const avatarPreview = isSafeHttpOrAssetUrl(photoURL)
    ? photoURL
    : '/src/assets/images/default_profile_avatar_1796129600330.jpg';

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
          {t.settings.title}
        </h1>
        <div className="flex items-center gap-2">
          <PWAInstallButton lang={lang} compact />
          <button
            type="button"
            onClick={() => void onLogout()}
            className="inline-flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-2 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 min-h-[44px]"
          >
            <LogOut className="h-4 w-4" />
            {t.auth.logout}
          </button>
        </div>
      </div>

      {/* Profile Editor */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center gap-2.5 mb-5">
          <UserIcon className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {t.settings.profileSection}
          </h2>
        </div>

        <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
          <div className="flex items-center gap-4">
            <img
              src={avatarPreview}
              alt={displayName}
              referrerPolicy="no-referrer"
              className="h-16 w-16 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.settings.displayName}
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  {t.settings.avatarUrl}
                </label>
                <input
                  type="text"
                  value={photoURL}
                  onChange={(e) => setPhotoURL(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 min-h-[42px]"
            >
              <Check className="h-4 w-4" />
              {t.files.save}
            </button>
          </div>
        </form>
      </section>

      {/* Preferences: Language, Theme, Notifications */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Globe className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {t.settings.preferencesSection}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{t.settings.language}</p>
              <p className="text-xs text-slate-500">Indonesia / English</p>
            </div>
            <div className="flex rounded-xl border border-slate-200 dark:border-slate-700 p-1">
              {(['id', 'en'] as LanguageCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => void onUpdateProfileDoc({ language: code })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    profile.language === code
                      ? 'bg-[#2563EB] text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">{t.settings.theme}</p>
              <p className="text-xs text-slate-500">
                {profile.theme === 'dark' ? t.settings.darkMode : t.settings.lightMode}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void onUpdateProfileDoc({
                  theme: (profile.theme === 'dark' ? 'light' : 'dark') as ThemeMode,
                })
              }
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold min-h-[40px]"
            >
              {profile.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {profile.theme === 'dark' ? t.settings.lightMode : t.settings.darkMode}
            </button>
          </div>
        </div>

        <label className="flex items-center justify-between rounded-2xl border border-slate-200 dark:border-slate-800 p-4 cursor-pointer">
          <div className="flex items-center gap-3">
            <Bell className="h-4 w-4 text-[#2563EB]" />
            <span className="text-sm font-medium">{t.settings.notificationsPref}</span>
          </div>
          <input
            type="checkbox"
            checked={profile.notificationsEnabled}
            onChange={(e) => void onUpdateProfileDoc({ notificationsEnabled: e.target.checked })}
            className="h-4 w-4 accent-[#2563EB]"
          />
        </label>
      </section>

      {/* Storage Quota & Trash Retention */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {t.settings.storageSection}
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {t.settings.quotaSelect}
            </label>
            <select
              value={profile.quotaBytes}
              onChange={(e) => void onUpdateProfileDoc({ quotaBytes: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              {QUOTA_PRESETS.map((q) => (
                <option key={q.bytes} value={q.bytes}>
                  {q.label} ({formatBytes(q.bytes)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              {t.settings.trashRetention}
            </label>
            <select
              value={profile.trashRetentionDays}
              onChange={(e) => void onUpdateProfileDoc({ trashRetentionDays: Number(e.target.value) })}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              {[7, 30, 60, 90].map((d) => (
                <option key={d} value={d}>
                  {d} {t.files.days}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Security Layer 1 & Layer 2 */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {t.settings.securitySection}
          </h2>
        </div>

        {/* Auto-lock duration */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center gap-3">
            <Lock className="h-4 w-4 text-[#2563EB]" />
            <span className="text-sm font-medium">{t.settings.autoLock}</span>
          </div>
          <select
            value={profile.autoLockMinutes}
            onChange={(e) => void onUpdateProfileDoc({ autoLockMinutes: Number(e.target.value) })}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-medium min-h-[40px]"
          >
            {[1, 5, 15, 30].map((m) => (
              <option key={m} value={m}>
                {m} {t.common.minutes}
              </option>
            ))}
          </select>
        </div>

        {/* Change Vault PIN */}
        {vaultStatus.configured ? (
          <form onSubmit={(e) => void handleChangePin(e)} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <KeyRound className="h-4 w-4 text-[#2563EB]" />
              <span>{t.settings.changePin}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={lang === 'id' ? 'PIN Saat Ini' : 'Current PIN'}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono min-h-[42px]"
              />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={lang === 'id' ? 'PIN Baru (6 digit)' : 'New PIN (6 digits)'}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono min-h-[42px]"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-700 min-h-[42px]"
              >
                {t.files.save}
              </button>
            </div>
            {newRecoveryCode && (
              <p className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                Recovery Code: {newRecoveryCode}
              </p>
            )}
          </form>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between">
            <span className="text-sm text-slate-600 dark:text-slate-400">{t.vault.setupDesc}</span>
            <button
              type="button"
              onClick={onRequireVault}
              className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white min-h-[40px]"
            >
              {t.vault.setupTitle}
            </button>
          </div>
        )}

        {/* TOTP Authenticator */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Smartphone className="h-4 w-4 text-[#6366F1]" />
              <div>
                <p className="text-sm font-semibold">{t.settings.totpSection}</p>
                <p className="text-xs text-slate-500">
                  {vaultStatus.totpEnabled
                    ? lang === 'id'
                      ? 'Aktif untuk verifikasi Brankas Pribadi'
                      : 'Active for Private Vault verification'
                    : lang === 'id'
                    ? 'Tambahkan lapisan verifikasi Google Authenticator / Authy'
                    : 'Add Google Authenticator / Authy verification'}
                </p>
              </div>
            </div>

            {vaultStatus.totpEnabled ? (
              <button
                type="button"
                onClick={() => void handleDisableTotp()}
                className="rounded-xl border border-red-200 dark:border-red-900 px-3.5 py-2 text-xs font-semibold text-red-600 min-h-[40px]"
              >
                {t.settings.disableTotp}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleStartTotp()}
                className="rounded-xl bg-[#6366F1] px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-600 min-h-[40px]"
              >
                {t.settings.enableTotp}
              </button>
            )}
          </div>

          {totpQr && (
            <form onSubmit={(e) => void handleConfirmTotp(e)} className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row items-center gap-5">
              <img src={totpQr} alt="TOTP QR Code" className="h-36 w-36 rounded-xl bg-white p-2 border border-slate-200" />
              <div className="flex-1 space-y-2.5">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Pindai QR dengan aplikasi Authenticator Anda, lalu masukkan kode 6 digit:'
                    : 'Scan the QR code with your Authenticator app, then enter the 6-digit code:'}
                </p>
                <p className="text-xs font-mono text-slate-700 dark:text-slate-300 break-all">
                  {totpSecret}
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-36 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm font-mono min-h-[42px]"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white min-h-[42px]"
                  >
                    {t.common.confirm}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>

        {/* Change Account Password (for email/password users) */}
        <form onSubmit={(e) => void handleChangeAccountPassword(e)} className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <p className="text-sm font-semibold">{t.settings.changePassword}</p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="password"
              value={newAccountPass}
              onChange={(e) => setNewAccountPass(e.target.value)}
              placeholder={lang === 'id' ? 'Kata sandi baru (min. 8 karakter)' : 'New password (min 8 chars)'}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm min-h-[42px]"
            />
            <button
              type="submit"
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[42px]"
            >
              {t.files.save}
            </button>
          </div>
        </form>
      </section>

      {/* Active Device Sessions */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <Laptop className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {t.settings.sessionsSection}
          </h2>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {sessions.map((s) => (
            <div key={s.id} className="py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {s.deviceName} {s.id === currentSessionId ? (lang === 'id' ? '(Perangkat ini)' : '(This device)') : ''}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {s.platform} · {formatDateTime(s.lastActiveAt, lang)}
                  {s.isRevoked ? ' · Revoked' : ''}
                </p>
              </div>
              {!s.isRevoked && s.id !== currentSessionId && (
                <button
                  type="button"
                  onClick={() => void onRevokeSession(s.id)}
                  className="px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-xs font-semibold text-red-600"
                >
                  {t.settings.revokeSession}
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Security Activity Logs */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <History className="h-5 w-5 text-[#2563EB]" />
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {t.settings.activitySection}
          </h2>
        </div>

        {securityLogs.length === 0 ? (
          <p className="text-xs text-slate-500">—</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {securityLogs.slice(0, 20).map((log) => (
              <div key={log.id} className="py-3 flex items-start justify-between gap-4 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {log.event} ·{' '}
                    <span
                      className={
                        log.outcome === 'blocked'
                          ? 'text-red-600'
                          : log.outcome === 'warning'
                          ? 'text-amber-600'
                          : 'text-emerald-600'
                      }
                    >
                      {log.outcome}
                    </span>
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">{log.details}</p>
                </div>
                <span className="font-mono tabular-nums text-slate-400 shrink-0">
                  {formatDateTime(log.createdAt, lang)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
