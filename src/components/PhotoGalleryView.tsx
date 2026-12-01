import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FolderPlus,
  Image as ImageIcon,
  Lock,
  Square,
  Star,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getT } from '../i18n';
import { fetchProtectedBlobUrl } from '../services/api';
import type { AlbumItem, CloudFileItem, LanguageCode } from '../types';
import { formatBytes, formatMonthYear, timestampToMs } from '../utils/format';

interface PhotoGalleryViewProps {
  lang: LanguageCode;
  photos: CloudFileItem[];
  albums: AlbumItem[];
  searchQuery: string;
  onCreateAlbum: (name: string, mediaType: 'photo' | 'video') => Promise<void>;
  onAssignAlbum: (fileIds: string[], albumId: string) => Promise<void>;
  onToggleFavorite: (file: CloudFileItem) => Promise<void>;
  onRenameFile: (file: CloudFileItem, newName: string) => Promise<void>;
  onTrashFiles: (fileIds: string[]) => Promise<void>;
  onDownloadFile: (file: CloudFileItem) => Promise<void>;
  onLockVault: () => void;
  onOpenUpload: () => void;
  initialOpenFileId?: string | null;
}

const LazyVaultImage: React.FC<{
  file: CloudFileItem;
  className?: string;
}> = ({ file, className = '' }) => {
  const [src, setSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = '';
    void fetchProtectedBlobUrl(file.id, true)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setSrc(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-400 ${className}`}>
        <ImageIcon className="h-6 w-6" />
      </div>
    );
  }

  if (!src) {
    return <div className={`animate-pulse bg-slate-200 dark:bg-slate-800 ${className}`} />;
  }

  return (
    <img
      src={src}
      alt={file.name}
      loading="lazy"
      referrerPolicy="no-referrer"
      className={className}
    />
  );
};

export const PhotoGalleryView: React.FC<PhotoGalleryViewProps> = ({
  lang,
  photos,
  albums,
  searchQuery,
  onCreateAlbum,
  onAssignAlbum,
  onToggleFavorite,
  onRenameFile,
  onTrashFiles,
  onDownloadFile,
  onLockVault,
  onOpenUpload,
  initialOpenFileId,
}) => {
  const t = getT(lang);
  const [activeAlbumId, setActiveAlbumId] = useState<string>('');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size'>('date');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showNewAlbum, setShowNewAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [renameFile, setRenameFile] = useState<{ file: CloudFileItem; value: string } | null>(null);

  // Fullscreen Viewer
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [fullImageSrc, setFullImageSrc] = useState<string>('');
  const [zoom, setZoom] = useState(1);
  const touchStartX = useRef<number | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = photos.filter((p) => !p.isTrashed);
    if (activeAlbumId) list = list.filter((p) => p.albumId === activeAlbumId);
    if (q) list = list.filter((p) => p.name.toLowerCase().includes(q));

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      return timestampToMs(b.createdAt) - timestampToMs(a.createdAt);
    });
  }, [photos, activeAlbumId, searchQuery, sortBy]);

  useEffect(() => {
    if (initialOpenFileId) {
      const idx = filtered.findIndex((p) => p.id === initialOpenFileId);
      if (idx >= 0) setViewerIndex(idx);
    }
  }, [initialOpenFileId, filtered]);

  const activePhoto = viewerIndex !== null ? filtered[viewerIndex] : null;

  useEffect(() => {
    if (!activePhoto) {
      setFullImageSrc('');
      setZoom(1);
      return;
    }
    let active = true;
    let urlToRevoke = '';
    setFullImageSrc('');
    setZoom(1);
    void fetchProtectedBlobUrl(activePhoto.id, false).then((url) => {
      if (!active) {
        URL.revokeObjectURL(url);
        return;
      }
      urlToRevoke = url;
      setFullImageSrc(url);
    });
    return () => {
      active = false;
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [activePhoto]);

  useEffect(() => {
    if (viewerIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewerIndex(null);
      if (e.key === 'ArrowRight') setViewerIndex((i) => (i !== null && i < filtered.length - 1 ? i + 1 : i));
      if (e.key === 'ArrowLeft') setViewerIndex((i) => (i !== null && i > 0 ? i - 1 : i));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerIndex, filtered.length]);

  const groupedByMonth = useMemo(() => {
    const groups = new Map<string, CloudFileItem[]>();
    for (const item of filtered) {
      const key = formatMonthYear(item.createdAt, lang);
      const arr = groups.get(key) || [];
      arr.push(item);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [filtered, lang]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            {t.gallery.photoTitle}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {filtered.length} {t.nav.photos.toLowerCase()} · {formatBytes(filtered.reduce((s, p) => s + p.sizeBytes, 0))}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onLockVault}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 min-h-[40px]"
          >
            <Lock className="h-4 w-4 text-[#2563EB]" />
            {t.vault.manualLock}
          </button>

          <button
            type="button"
            onClick={() => setShowNewAlbum(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 min-h-[40px]"
          >
            <FolderPlus className="h-4 w-4" />
            {t.gallery.createAlbum}
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'name' | 'size')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium min-h-[40px]"
          >
            <option value="date">{t.files.sortByDate}</option>
            <option value="name">{t.files.sortByName}</option>
            <option value="size">{t.files.sortBySize}</option>
          </select>

          <button
            type="button"
            onClick={onOpenUpload}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 min-h-[40px]"
          >
            <UploadCloud className="h-4 w-4" />
            {t.nav.upload}
          </button>
        </div>
      </div>

      {/* Album Filter Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setActiveAlbumId('')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px] ${
            activeAlbumId === ''
              ? 'bg-[#2563EB] text-white'
              : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
          }`}
        >
          {t.gallery.allMedia}
        </button>
        {albums
          .filter((a) => a.mediaType === 'photo')
          .map((alb) => (
            <button
              key={alb.id}
              type="button"
              onClick={() => setActiveAlbumId(alb.id)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px] ${
                activeAlbumId === alb.id
                  ? 'bg-[#2563EB] text-white'
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              {alb.name}
            </button>
          ))}
      </div>

      {/* Multi-Select Toolbar */}
      {selectedIds.length > 0 && (
        <div className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs font-semibold">
            <span>
              {selectedIds.length} {t.files.selectedCount}
            </span>
            <button type="button" onClick={() => setSelectedIds([])} className="text-[#2563EB] hover:underline">
              {t.files.cancel}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {albums.filter((a) => a.mediaType === 'photo').length > 0 && (
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    void onAssignAlbum(selectedIds, e.target.value);
                    setSelectedIds([]);
                  }
                }}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
              >
                <option value="" disabled>
                  + {t.gallery.albums}
                </option>
                {albums
                  .filter((a) => a.mediaType === 'photo')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            )}
            <button
              type="button"
              onClick={async () => {
                for (const id of selectedIds) {
                  const target = filtered.find((p) => p.id === id);
                  if (target) await onDownloadFile(target);
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              {t.files.download}
            </button>
            <button
              type="button"
              onClick={() => {
                void onTrashFiles(selectedIds);
                setSelectedIds([]);
              }}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
            >
              {t.files.delete}
            </button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <ImageIcon className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
          <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t.gallery.noPhotos}</p>
        </div>
      ) : (
        <div className="space-y-8">
          {groupedByMonth.map(([monthLabel, items]) => (
            <section key={monthLabel}>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 mb-3">
                {monthLabel}
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                {items.map((photo) => {
                  const globalIdx = filtered.findIndex((p) => p.id === photo.id);
                  const selected = selectedIds.includes(photo.id);
                  return (
                    <div
                      key={photo.id}
                      className="group relative aspect-square rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800"
                    >
                      <button
                        type="button"
                        onClick={() => setViewerIndex(globalIdx)}
                        className="w-full h-full block"
                      >
                        <LazyVaultImage file={photo} className="w-full h-full object-cover" />
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleSelect(photo.id)}
                        className="absolute top-2 left-2 p-1.5 rounded-lg bg-black/45 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                        aria-label="Select photo"
                      >
                        {selected ? <CheckSquare className="h-4 w-4 text-blue-400" /> : <Square className="h-4 w-4" />}
                      </button>

                      <button
                        type="button"
                        onClick={() => void onToggleFavorite(photo)}
                        className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/45 text-white"
                        aria-label={t.files.favorite}
                      >
                        <Star className={`h-4 w-4 ${photo.isFavorite ? 'text-amber-400 fill-amber-400' : ''}`} />
                      </button>

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2.5">
                        <p className="text-xs font-medium text-white truncate">{photo.name}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Fullscreen Image Viewer */}
      {activePhoto && viewerIndex !== null && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col"
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null) return;
            const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
            const delta = endX - touchStartX.current;
            if (delta > 60 && viewerIndex > 0) setViewerIndex(viewerIndex - 1);
            if (delta < -60 && viewerIndex < filtered.length - 1) setViewerIndex(viewerIndex + 1);
            touchStartX.current = null;
          }}
        >
          <div className="px-4 py-3 flex items-center justify-between gap-4 text-white border-b border-white/10">
            <div className="min-w-0">
              <p className="text-sm font-semibold truncate">{activePhoto.name}</p>
              <p className="text-xs text-slate-400 tabular-nums">
                {viewerIndex + 1} / {filtered.length} · {formatBytes(activePhoto.sizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                className="p-2.5 rounded-xl hover:bg-white/10"
                aria-label="Zoom out"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3.5, Number((z + 0.5).toFixed(1))))}
                className="p-2.5 rounded-xl hover:bg-white/10"
                aria-label="Zoom in"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setRenameFile({ file: activePhoto, value: activePhoto.name })}
                className="p-2.5 rounded-xl hover:bg-white/10"
                aria-label={t.files.rename}
              >
                <Edit3 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void onDownloadFile(activePhoto)}
                className="p-2.5 rounded-xl hover:bg-white/10"
                aria-label={t.files.download}
              >
                <Download className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewerIndex(null)}
                className="p-2.5 rounded-xl hover:bg-white/10"
                aria-label={t.common.close}
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 flex items-center justify-center overflow-auto p-4">
            {viewerIndex > 0 && (
              <button
                type="button"
                onClick={() => setViewerIndex(viewerIndex - 1)}
                className="absolute left-3 z-10 p-3 rounded-full bg-black/50 text-white hover:bg-black/75"
                aria-label="Previous"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            )}

            {fullImageSrc ? (
              <img
                src={fullImageSrc}
                alt={activePhoto.name}
                style={{ transform: `scale(${zoom})`, transition: 'transform 150ms ease' }}
                className="max-h-full max-w-full object-contain select-none"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="text-sm text-slate-400">{t.common.loading}</div>
            )}

            {viewerIndex < filtered.length - 1 && (
              <button
                type="button"
                onClick={() => setViewerIndex(viewerIndex + 1)}
                className="absolute right-3 z-10 p-3 rounded-full bg-black/50 text-white hover:bg-black/75"
                aria-label="Next"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* New Album Modal */}
      {showNewAlbum && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold">{t.gallery.createAlbum}</h3>
            <input
              type="text"
              autoFocus
              value={newAlbumName}
              onChange={(e) => setNewAlbumName(e.target.value)}
              placeholder={t.gallery.albumName}
              className="mt-4 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewAlbum(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!newAlbumName.trim()) return;
                  await onCreateAlbum(newAlbumName.trim(), 'photo');
                  setNewAlbumName('');
                  setShowNewAlbum(false);
                }}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-xs font-semibold text-white"
              >
                {t.files.create}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameFile && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold">{t.files.rename}</h3>
            <input
              type="text"
              autoFocus
              value={renameFile.value}
              onChange={(e) => setRenameFile({ ...renameFile, value: e.target.value })}
              className="mt-4 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setRenameFile(null)} className="px-4 py-2 text-xs">
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!renameFile.value.trim()) return;
                  await onRenameFile(renameFile.file, renameFile.value.trim());
                  setRenameFile(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-xs font-semibold text-white"
              >
                {t.files.save}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
