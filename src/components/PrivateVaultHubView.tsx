import React from 'react';
import { Film, Image as ImageIcon, Lock, ShieldCheck, FileText, Download, Trash2 } from 'lucide-react';
import { getT } from '../i18n';
import type { CloudFileItem, LanguageCode, NavSection } from '../types';
import { formatBytes, formatDateShort } from '../utils/format';

interface PrivateVaultHubViewProps {
  lang: LanguageCode;
  files: CloudFileItem[];
  autoLockMinutes: number;
  expiresAtMs: number;
  onLockVault: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenMedia: (file: CloudFileItem) => void;
  onDownloadFile: (file: CloudFileItem) => Promise<void>;
  onTrashFiles: (fileIds: string[]) => Promise<void>;
}

export const PrivateVaultHubView: React.FC<PrivateVaultHubViewProps> = ({
  lang,
  files,
  autoLockMinutes,
  expiresAtMs,
  onLockVault,
  onNavigate,
  onOpenMedia,
  onDownloadFile,
  onTrashFiles,
}) => {
  const t = getT(lang);
  const protectedFiles = files.filter((f) => !f.isTrashed && (f.isProtected || f.category === 'photo' || f.category === 'video'));
  const photos = protectedFiles.filter((f) => f.category === 'photo');
  const videos = protectedFiles.filter((f) => f.category === 'video');
  const docs = protectedFiles.filter((f) => f.category === 'document' || f.category === 'other');

  const remainingMin = Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 60000));

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {t.nav.vault}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {t.dashboard.vaultUnlocked} · {t.vault.autoLockNote} ({autoLockMinutes}m · ~{remainingMin}m)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onLockVault}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-4 py-2.5 text-xs font-semibold hover:opacity-90 transition-opacity min-h-[44px]"
        >
          <Lock className="h-4 w-4" />
          {t.vault.manualLock}
        </button>
      </div>

      {/* Quick Vault Sections */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('photos')}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-left hover:border-[#2563EB]/50 transition-colors"
        >
          <ImageIcon className="h-6 w-6 text-[#2563EB]" />
          <p className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">{t.nav.photos}</p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            {photos.length} · {formatBytes(photos.reduce((s, p) => s + p.sizeBytes, 0))}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('videos')}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 text-left hover:border-[#6366F1]/50 transition-colors"
        >
          <Film className="h-6 w-6 text-[#6366F1]" />
          <p className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">{t.nav.videos}</p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            {videos.length} · {formatBytes(videos.reduce((s, v) => s + v.sizeBytes, 0))}
          </p>
        </button>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <FileText className="h-6 w-6 text-emerald-600" />
          <p className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">{t.nav.documents}</p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            {docs.length} · {formatBytes(docs.reduce((s, d) => s + d.sizeBytes, 0))}
          </p>
        </div>
      </div>

      {/* Protected Items List */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {lang === 'id' ? 'Semua Item Terlindungi' : 'All Protected Items'} ({protectedFiles.length})
          </h2>
        </div>

        {protectedFiles.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {lang === 'id'
              ? 'Belum ada file terlindungi di Brankas Pribadi.'
              : 'No protected items inside Private Vault yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {protectedFiles.map((file) => (
              <div
                key={file.id}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
              >
                <button
                  type="button"
                  onClick={() => onOpenMedia(file)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    {file.category === 'photo' ? (
                      <ImageIcon className="h-4 w-4 text-[#2563EB]" />
                    ) : file.category === 'video' ? (
                      <Film className="h-4 w-4 text-[#6366F1]" />
                    ) : (
                      <FileText className="h-4 w-4 text-emerald-600" />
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
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onDownloadFile(file)}
                    className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    aria-label={t.files.download}
                  >
                    <Download className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onTrashFiles([file.id])}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600"
                    aria-label={t.files.delete}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
