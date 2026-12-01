import React, { useState } from 'react';
import {
  ArrowRight,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  auth,
  createUserWithEmailAndPassword,
  googleProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from '../firebase';
import { getT } from '../i18n';
import type { LanguageCode, ThemeMode } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthScreenProps {
  lang: LanguageCode;
  onChangeLang: (l: LanguageCode) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  unverifiedUserEmail?: string | null;
  onRefreshVerification?: () => Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  unverifiedUserEmail,
  onRefreshVerification,
}) => {
  const t = getT(lang);
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError(lang === 'id' ? 'Login dibatalkan.' : 'Sign-in was cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Google Sign-In failed');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setLoading(true);
    try {
      if (mode === 'signin') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else if (mode === 'signup') {
        if (password.length < 8) {
          throw new Error(
            lang === 'id'
              ? 'Kata sandi minimal 8 karakter.'
              : 'Password must be at least 8 characters.'
          );
        }
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim() });
        }
        await sendEmailVerification(cred.user);
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setInfoMsg(t.auth.resetSent);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          lang === 'id'
            ? 'Penyedia Email/Kata Sandi belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password). Silakan aktifkan di Firebase Console atau gunakan tombol Lanjutkan dengan Google.'
            : 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method → Email/Password). Enable it there or use Continue with Google.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setError(lang === 'id' ? 'Email atau kata sandi salah.' : 'Invalid email or password.');
      } else if (code === 'auth/email-already-in-use') {
        setError(lang === 'id' ? 'Email sudah terdaftar.' : 'Email is already registered.');
      } else {
        setError(err instanceof Error ? err.message : 'Authentication error');
      }
    } finally {
      setLoading(false);
    }
  };

  if (unverifiedUserEmail) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0F172A] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB]">
            <Mail className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-bold text-center text-slate-900 dark:text-slate-100">
            {t.auth.verifyEmailTitle}
          </h1>
          <p className="mt-2 text-sm text-center text-slate-600 dark:text-slate-400">
            {t.auth.verifyEmailDesc}
          </p>
          <p className="mt-3 text-center text-sm font-mono text-slate-900 dark:text-slate-200">
            {unverifiedUserEmail}
          </p>
          {infoMsg && (
            <p className="mt-4 text-xs text-center text-emerald-600 dark:text-emerald-400">
              {infoMsg}
            </p>
          )}
          <div className="mt-6 flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void onRefreshVerification?.()}
              className="w-full rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-blue-700 transition-colors min-h-[44px]"
            >
              {t.auth.checkVerify}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (auth.currentUser) {
                  await sendEmailVerification(auth.currentUser);
                  setInfoMsg(
                    lang === 'id' ? 'Email verifikasi dikirim ulang.' : 'Verification email resent.'
                  );
                }
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-3 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[44px]"
            >
              {t.auth.resendVerify}
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="w-full py-2 text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 min-h-[44px]"
            >
              {t.auth.logout}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] flex flex-col">
      <header className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#6366F1] text-white">
            <Cloud className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Simpan-Ku
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
            <button
              type="button"
              onClick={() => onChangeLang('id')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors min-h-[34px] ${
                lang === 'id'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              ID
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors min-h-[34px] ${
                lang === 'en'
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              EN
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <div className="hidden sm:block">
            <PWAInstallButton lang={lang} compact />
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-6 lg:py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between"
        >
          <div className="p-6 sm:p-10">
            <p className="text-xs font-medium text-[#2563EB] dark:text-blue-400">
              {t.appName} · {t.appTagline}
            </p>
            <h1 className="mt-3 text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              {lang === 'id'
                ? 'Penyimpanan Cloud Pribadi dengan Perlindungan Brankas Dua Lapis'
                : 'Personal Cloud Storage with Two-Layer Private Vault Protection'}
            </h1>
            <p className="mt-4 text-base text-slate-600 dark:text-slate-400 max-w-xl leading-relaxed">
              {t.auth.subtitle}
            </p>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-slate-100 dark:border-slate-800">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {lang === 'id' ? 'Autentikasi Berlapis' : 'Two-Layer Auth'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Akun Firebase terverifikasi + PIN 6 digit & TOTP.'
                    : 'Verified Firebase account + 6-digit PIN & TOTP.'}
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {lang === 'id' ? 'Media Terisolasi' : 'Isolated Media'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Foto & video tidak dapat diakses lewat URL langsung.'
                    : 'Photos & videos cannot be bypassed via direct URLs.'}
                </p>
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {lang === 'id' ? 'Kuota Hingga 1 TB' : 'Up to 1 TB Quota'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Unggahan chunked resumable & deteksi duplikat.'
                    : 'Resumable chunked uploads & SHA-256 deduplication.'}
                </p>
              </div>
            </div>
          </div>

          <div className="relative h-56 sm:h-72 lg:h-80 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <img
              src="/src/assets/images/auth_vault_backdrop_1796129600294.jpg"
              alt="Simpan-Ku glass vault architecture"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-slate-950/10 to-transparent flex items-end p-6">
              <div className="flex items-center gap-2 text-xs text-white/90">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  {lang === 'id'
                    ? 'Otorisasi brankas sisi server · Token sesi berumur pendek'
                    : 'Server-side vault verification · Short-lived session tokens'}
                </span>
              </div>
            </div>
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.05 }}
          className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-10 flex flex-col justify-center"
        >
          <h2 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {mode === 'signin'
              ? t.auth.signInTitle
              : mode === 'signup'
              ? t.auth.signUpTitle
              : t.auth.resetTitle}
          </h2>
          <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
            {lang === 'id'
              ? 'Masuk untuk mengelola file, galeri, dan brankas Anda.'
              : 'Sign in to manage your files, media gallery, and private vault.'}
          </p>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleSignIn()}
            className="mt-6 w-full flex items-center justify-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition-colors min-h-[48px] disabled:opacity-50"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>{t.auth.googleBtn}</span>
          </button>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span className="text-xs text-slate-400">{t.auth.orDivider}</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  {t.auth.fullName}
                </label>
                <div className="relative">
                  <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Ahmad Ropaldo"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#2563EB] focus:outline-none min-h-[44px]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                {t.auth.email}
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 pl-10 pr-4 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#2563EB] focus:outline-none min-h-[44px]"
                />
              </div>
            </div>

            {mode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t.auth.password}
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="text-xs font-medium text-[#2563EB] hover:underline"
                    >
                      {t.auth.forgotPassword}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 pl-10 pr-11 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:border-[#2563EB] focus:outline-none min-h-[44px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 p-3 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {infoMsg && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                {infoMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-blue-700 transition-colors min-h-[48px] disabled:opacity-50"
            >
              <span>
                {loading
                  ? t.common.loading
                  : mode === 'signin'
                  ? t.auth.signInBtn
                  : mode === 'signup'
                  ? t.auth.signUpBtn
                  : t.auth.resetBtn}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {mode === 'signin' ? (
              <>
                {t.auth.noAccount}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setError('');
                  }}
                  className="font-semibold text-[#2563EB] hover:underline"
                >
                  {t.auth.signUpBtn}
                </button>
              </>
            ) : (
              <>
                {t.auth.hasAccount}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                  }}
                  className="font-semibold text-[#2563EB] hover:underline"
                >
                  {t.auth.backToSignIn}
                </button>
              </>
            )}
          </div>
        </motion.section>
      </main>
    </div>
  );
};
