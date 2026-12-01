import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileUp,
  FolderUp,
  Image as ImageIcon,
  Pause,
  Play,
  RefreshCw,
  Shield,
  UploadCloud,
  X,
  AlertCircle,
} from 'lucide-react';
import { getT } from '../i18n';
import type { FolderItem, LanguageCode, UploadQueueItem } from '../types';
import { formatBytes } from '../utils/format';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  lang: LanguageCode;
  folders: FolderItem[];
  currentFolderId: string;
  queue: UploadQueueItem[];
  onEnqueueFiles: (files: File[], folderId: string, protectInVault: boolean) => void;
  onCancelItem: (localId: string) => void;
  onRetryItem: (localId: string) => void;
  onPauseResumeItem: (localId: string) => void;
  onConfirmDuplicate: (localId: string, uploadAnyway: boolean) => void;
  onClearCompleted: () => void;
}

export const UploadModal: React.FC<UploadModalProps> = ({
  open,
  onClose,
  lang,
  folders,
  currentFolderId,
  queue,
  onEnqueueFiles,
  onCancelItem,
  onRetryItem,
  onPauseResumeItem,
  onConfirmDuplicate,
  onClearCompleted,
}) => {
  const t = getT(lang);
  const [dragging, setDragging] = useState(false);
  const [targetFolderId, setTargetFolderId] = useState(currentFolderId);
  const [protectInVault, setProtectInVault] = useState(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onEnqueueFiles(Array.from(fileList), targetFolderId, protectInVault);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB]">
              <UploadCloud className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t.upload.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label={t.common.close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Drag and Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleSelected(e.dataTransfer.files);
            }}
            className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors ${
              dragging
                ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40'
            }`}
          >
            <UploadCloud className="mx-auto h-10 w-10 text-[#2563EB]" />
            <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
              {t.upload.dropzone}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors min-h-[44px]"
              >
                <FileUp className="h-4 w-4" />
                {t.upload.pickFiles}
              </button>
              <button
                type="button"
                onClick={() => mediaInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors min-h-[44px]"
              >
                <ImageIcon className="h-4 w-4" />
                {t.upload.pickMedia}
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors min-h-[44px]"
              >
                <FolderUp className="h-4 w-4" />
                {t.upload.pickFolder}
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                handleSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={mediaInputRef}
              type="file"
              multiple
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                handleSelected(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              webkitdirectory=""
              className="hidden"
              onChange={(e) => {
                handleSelected(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* Destination Folder & Vault Protection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                {lang === 'id' ? 'Folder Tujuan' : 'Destination Folder'}
              </label>
              <select
                value={targetFolderId}
                onChange={(e) => setTargetFolderId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-sm text-slate-800 dark:text-slate-100 min-h-[44px]"
              >
                <option value="">{t.files.allRoot}</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <label className="w-full flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={protectInVault}
                  onChange={(e) => setProtectInVault(e.target.checked)}
                  className="h-4 w-4 rounded text-[#2563EB]"
                />
                <Shield className="h-4 w-4 text-[#2563EB] shrink-0" />
                <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  {t.upload.protectToggle}
                </span>
              </label>
            </div>
          </div>

          {/* Upload Queue */}
          {queue.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t.upload.queueTitle} ({queue.length})
                </h3>
                <button
                  type="button"
                  onClick={onClearCompleted}
                  className="text-xs font-medium text-[#2563EB] hover:underline"
                >
                  {t.upload.clearDone}
                </button>
              </div>

              <div className="space-y-2.5">
                {queue.map((item) => (
                  <div
                    key={item.localId}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.file.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBytes(item.uploadedBytes)} / {formatBytes(item.totalBytes)} · {item.progress}%
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {item.status === 'completed' && (
                          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                        )}
                        {(item.status === 'uploading' || item.status === 'paused') && (
                          <button
                            type="button"
                            onClick={() => onPauseResumeItem(item.localId)}
                            className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                            aria-label="Pause or resume"
                          >
                            {item.status === 'paused' ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                          </button>
                        )}
                        {item.status === 'error' && (
                          <button
                            type="button"
                            onClick={() => onRetryItem(item.localId)}
                            className="p-2 rounded-lg text-[#2563EB] hover:bg-blue-50 dark:hover:bg-blue-950/40"
                            aria-label={t.upload.retry}
                          >
                            <RefreshCw className="h-4 w-4" />
                          </button>
                        )}
                        {item.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => onCancelItem(item.localId)}
                            className="p-2 rounded-lg text-slate-400 hover:text-red-600"
                            aria-label={t.upload.cancelUpload}
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-150 ${
                          item.status === 'error'
                            ? 'bg-red-500'
                            : item.status === 'completed'
                            ? 'bg-emerald-500'
                            : 'bg-gradient-to-r from-[#2563EB] to-[#6366F1]'
                        }`}
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>

                    {item.status === 'duplicate' && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 p-2.5 text-xs text-amber-800 dark:text-amber-200">
                        <span className="flex items-center gap-1.5">
                          <AlertCircle className="h-4 w-4 shrink-0" />
                          {t.upload.duplicateFound}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onConfirmDuplicate(item.localId, false)}
                            className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 font-medium"
                          >
                            {t.upload.skipDuplicate}
                          </button>
                          <button
                            type="button"
                            onClick={() => onConfirmDuplicate(item.localId, true)}
                            className="px-2.5 py-1 rounded-lg bg-[#2563EB] text-white font-medium"
                          >
                            {t.upload.uploadAnyway}
                          </button>
                        </div>
                      </div>
                    )}

                    {item.status === 'error' && item.errorMessage && (
                      <p className="mt-2 text-xs text-red-600 dark:text-red-400">{item.errorMessage}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
