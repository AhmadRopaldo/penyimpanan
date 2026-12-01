import React from 'react';
import { motion } from 'motion/react';
import {
  FileText,
  Film,
  FolderArchive,
  HardDrive,
  Image as ImageIcon,
  Lock,
  ShieldCheck,
  Star,
  UploadCloud,
} from 'lucide-react';
import { getT } from '../i18n';
import type { CloudFileItem, LanguageCode, NavSection, UserProfile } from '../types';
import { formatBytes, formatDateShort, isSafeHttpOrAssetUrl, timestampToMs } from '../utils/format';

interface DashboardViewProps {
  lang: LanguageCode;
  profile: UserProfile;
  files: CloudFileItem[];
  vaultUnlocked: boolean;
  loading: boolean;
  onNavigate: (section: NavSection) => void;
  onOpenUpload: () => void;
  onLockVault: () => void;
  onOpenFile: (file: CloudFileItem) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  lang,
  profile,
  files,
  vaultUnlocked,
  loading,
  onNavigate,
  onOpenUpload,
  onLockVault,
  onOpenFile,
}) => {
  const t = getT(lang);
  const activeFiles = files.filter((f) => !f.isTrashed);
  const photos = activeFiles.filter((f) => f.category === 'photo');
  const videos = activeFiles.filter((f) => f.category === 'video');
  const docs = activeFiles.filter((f) => f.category === 'document');
  const others = activeFiles.filter((f) => f.category === 'other');

  const photoBytes = photos.reduce((s, f) => s + f.sizeBytes, 0);
  const videoBytes = videos.reduce((s, f) => s + f.sizeBytes, 0);
  const docBytes = docs.reduce((s, f) => s + f.sizeBytes, 0);
  const otherBytes = others.reduce((s, f) => s + f.sizeBytes, 0);
  const usedBytes = activeFiles.reduce((s, f) => s + f.sizeBytes, 0) +
    files.filter((f) => f.isTrashed).reduce((s, f) => s + f.sizeBytes, 0);

  const quotaBytes = Math.max(1, profile.quotaBytes);
  const availableBytes = Math.max(0, quotaBytes - usedBytes);
  const usedPercent = Math.min(100, (usedBytes / quotaBytes) * 100);

  const recentFiles = [...activeFiles]
    .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
    .slice(0, 6);
  const favoriteFiles = activeFiles.filter((f) => f.isFavorite).slice(0, 5);

  const avatarSrc = isSafeHttpOrAssetUrl(profile.photoURL)
    ? profile.photoURL
    : '/src/assets/images/default_profile_avatar_1796129600330.jpg';

  const breakdownSegments = [
    { label: t.nav.photos, bytes: photoBytes, color: 'bg-[#2563EB]', count: photos.length },
    { label: t.nav.videos, bytes: videoBytes, color: 'bg-[#6366F1]', count: videos.length },
    { label: t.nav.documents, bytes: docBytes, color: 'bg-emerald-500', count: docs.length },
    { label: t.dashboard.otherCount, bytes: otherBytes, color: 'bg-slate-400', count: others.length },
  ];

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-32 rounded-3xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="h-64 rounded-3xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Welcome & Quick Actions Banner */}
      <section className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <img
              src={avatarSrc}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src =
                  '/src/assets/images/default_profile_avatar_1796129600330.jpg';
              }}
              className="h-14 w-14 rounded-2xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {t.welcome}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 truncate">
                {profile.displayName}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {profile.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {vaultUnlocked ? (
              <button
                type="button"
                onClick={onLockVault}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-sm font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 transition-colors min-h-[44px] whitespace-nowrap"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{t.vault.manualLock}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('vault')}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors min-h-[44px] whitespace-nowrap"
              >
                <Lock className="h-4 w-4 text-[#2563EB]" />
                <span>{t.dashboard.openVault}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors min-h-[44px] whitespace-nowrap"
            >
              <UploadCloud className="h-4 w-4" />
              <span>{t.dashboard.quickUpload}</span>
            </button>
          </div>
        </div>

        {/* Storage Quota & Animated Category Breakdown Bar */}
        <div className="mt-7 pt-6 border-t border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-[#2563EB]" />
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t.dashboard.storageTitle}
              </span>
            </div>
            <p className="text-sm font-mono tabular-nums text-slate-700 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {formatBytes(usedBytes)}
              </span>{' '}
              <span className="text-slate-500 dark:text-slate-400">
                {t.dashboard.usedOf} {formatBytes(quotaBytes)}
              </span>
              <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
              <span className="text-emerald-600 dark:text-emerald-400">
                {t.dashboard.available} {formatBytes(availableBytes)}
              </span>
            </p>
          </div>

          <div className="mt-3 h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
            {breakdownSegments.map((seg) => {
              const pct = quotaBytes > 0 ? (seg.bytes / quotaBytes) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <motion.div
                  key={seg.label}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.45 }}
                  style={{ width: `${Math.max(1.5, pct)}%`, transformOrigin: 'left' }}
                  className={`${seg.color} h-full`}
                  title={`${seg.label}: ${formatBytes(seg.bytes)}`}
                />
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {breakdownSegments.map((seg) => (
                <div key={seg.label} className="flex items-center gap-2">
                  <span className={`h-2.5 w-2.5 rounded-sm ${seg.color}`} />
                  <span>{seg.label}</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatBytes(seg.bytes)}
                  </span>
                </div>
              ))}
            </div>
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
              {usedPercent.toFixed(1)}%
            </span>
          </div>
        </div>
      </section>

      {/* Category Summary Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: t.dashboard.photosCount,
            count: photos.length,
            bytes: photoBytes,
            icon: ImageIcon,
            target: 'photos' as NavSection,
            accent: 'text-[#2563EB] bg-blue-50 dark:bg-blue-950/40',
          },
          {
            label: t.dashboard.videosCount,
            count: videos.length,
            bytes: videoBytes,
            icon: Film,
            target: 'videos' as NavSection,
            accent: 'text-[#6366F1] bg-indigo-50 dark:bg-indigo-950/40',
          },
          {
            label: t.dashboard.docsCount,
            count: docs.length,
            bytes: docBytes,
            icon: FileText,
            target: 'documents' as NavSection,
            accent: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40',
          },
          {
            label: t.dashboard.otherCount,
            count: others.length,
            bytes: otherBytes,
            icon: FolderArchive,
            target: 'files' as NavSection,
            accent: 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => onNavigate(card.target)}
              className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
            >
              <div className="flex items-center justify-between">
                <div className={`h-10 w-10 rounded-xl flex items-center justify-center ${card.accent}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {card.count}
                </span>
              </div>
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                {card.label}
              </p>
              <p className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {formatBytes(card.bytes)}
              </p>
            </button>
          );
        })}
      </section>

      {/* Recently Uploaded & Favorite Files */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t.dashboard.recentFiles}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('files')}
              className="text-xs font-semibold text-[#2563EB] hover:underline min-h-[36px]"
            >
              {t.nav.files}
            </button>
          </div>

          {recentFiles.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {t.dashboard.noRecentFiles}
              </p>
              <button
                type="button"
                onClick={onOpenUpload}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 min-h-[40px]"
              >
                <UploadCloud className="h-4 w-4" />
                {t.dashboard.quickUpload}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentFiles.map((file) => {
                const Icon =
                  file.category === 'photo'
                    ? ImageIcon
                    : file.category === 'video'
                    ? Film
                    : FileText;
                return (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => onOpenFile(file)}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-xl px-2 transition-colors min-h-[56px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0">
                        {file.isProtected && !vaultUnlocked ? (
                          <Lock className="h-4 w-4 text-[#2563EB]" />
                        ) : (
                          <Icon className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBytes(file.sizeBytes)} · {formatDateShort(file.createdAt, lang)}
                        </p>
                      </div>
                    </div>
                    {file.isFavorite && (
                      <Star className="h-4 w-4 text-amber-500 fill-amber-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t.dashboard.favoriteFiles}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('favorites')}
              className="text-xs font-semibold text-[#2563EB] hover:underline min-h-[36px]"
            >
              {t.nav.favorites}
            </button>
          </div>

          {favoriteFiles.length === 0 ? (
            <div className="py-10 text-center">
              <Star className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-700" />
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                {t.dashboard.noFavorites}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {favoriteFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onOpenFile(file)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-xl px-2 transition-colors min-h-[56px]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {file.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatBytes(file.sizeBytes)} · {file.category}
                    </p>
                  </div>
                  {file.isProtected && !vaultUnlocked ? (
                    <Lock className="h-4 w-4 text-[#2563EB] shrink-0" />
                  ) : (
                    <Star className="h-4 w-4 text-amber-500 fill-amber-500 shrink-0" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
