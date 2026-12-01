import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  FileText,
  Film,
  Folder,
  FolderInput,
  FolderPlus,
  Grid,
  Image as ImageIcon,
  Info,
  List,
  Lock,
  MoreVertical,
  RotateCcw,
  Shield,
  ShieldOff,
  Square,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { getT } from '../i18n';
import { fetchProtectedBlobUrl } from '../services/api';
import type { CloudFileItem, FolderItem, LanguageCode } from '../types';
import { formatBytes, formatDateShort, formatDateTime, timestampToMs } from '../utils/format';

interface FileManagerViewProps {
  mode: 'files' | 'documents' | 'folders' | 'favorites' | 'trash';
  lang: LanguageCode;
  files: CloudFileItem[];
  folders: FolderItem[];
  searchQuery: string;
  vaultUnlocked: boolean;
  trashRetentionDays: number;
  currentFolderId: string;
  onChangeFolder: (folderId: string) => void;
  onCreateFolder: (name: string, parentId: string) => Promise<void>;
  onRenameFolder: (folder: FolderItem, newName: string) => Promise<void>;
  onDeleteFolder: (folder: FolderItem) => Promise<void>;
  onRenameFile: (file: CloudFileItem, newName: string) => Promise<void>;
  onMoveFiles: (fileIds: string[], targetFolderId: string) => Promise<void>;
  onCopyFile: (file: CloudFileItem, targetFolderId: string) => Promise<void>;
  onToggleFavorite: (file: CloudFileItem) => Promise<void>;
  onToggleProtect: (file: CloudFileItem) => Promise<void>;
  onTrashFiles: (fileIds: string[]) => Promise<void>;
  onRestoreFiles: (fileIds: string[]) => Promise<void>;
  onPermanentDeleteFiles: (fileIds: string[]) => Promise<void>;
  onEmptyTrash: () => Promise<void>;
  onDownloadFile: (file: CloudFileItem) => Promise<void>;
  onOpenMedia: (file: CloudFileItem) => void;
  onOpenUpload: () => void;
  onRequireVault: () => void;
}

export const FileManagerView: React.FC<FileManagerViewProps> = ({
  mode,
  lang,
  files,
  folders,
  searchQuery,
  vaultUnlocked,
  trashRetentionDays,
  currentFolderId,
  onChangeFolder,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onRenameFile,
  onMoveFiles,
  onCopyFile,
  onToggleFavorite,
  onToggleProtect,
  onTrashFiles,
  onRestoreFiles,
  onPermanentDeleteFiles,
  onEmptyTrash,
  onDownloadFile,
  onOpenMedia,
  onOpenUpload,
  onRequireVault,
}) => {
  const t = getT(lang);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size'>('date');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [menuFileId, setMenuFileId] = useState<string | null>(null);

  // Dialog states
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renameTarget, setRenameTarget] = useState<{ type: 'file' | 'folder'; item: CloudFileItem | FolderItem; value: string } | null>(null);
  const [moveTargetIds, setMoveTargetIds] = useState<string[] | null>(null);
  const [copyTargetFile, setCopyTargetFile] = useState<CloudFileItem | null>(null);
  const [destFolderId, setDestFolderId] = useState('');
  const [infoFile, setInfoFile] = useState<CloudFileItem | null>(null);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);

  // PDF / Document Preview Modal
  const [previewDoc, setPreviewDoc] = useState<{ file: CloudFileItem; blobUrl: string; textContent?: string } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const breadcrumbs = useMemo(() => {
    const chain: FolderItem[] = [];
    let cursor = currentFolderId;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      const found = folders.find((f) => f.id === cursor);
      if (!found) break;
      chain.unshift(found);
      cursor = found.parentId;
    }
    return chain;
  }, [currentFolderId, folders]);

  const visibleFolders = useMemo(() => {
    if (mode !== 'files' && mode !== 'folders') return [];
    const q = searchQuery.trim().toLowerCase();
    return folders
      .filter((f) => (q ? f.name.toLowerCase().includes(q) : f.parentId === currentFolderId))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [mode, folders, currentFolderId, searchQuery]);

  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = files.filter((f) => {
      if (mode === 'trash') return f.isTrashed;
      if (f.isTrashed) return false;
      if (mode === 'documents') return f.category === 'document';
      if (mode === 'favorites') return f.isFavorite;
      if (mode === 'files' || mode === 'folders') {
        return q ? true : f.folderId === currentFolderId;
      }
      return true;
    });

    if (q) {
      list = list.filter((f) => f.name.toLowerCase().includes(q));
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      return timestampToMs(b.createdAt) - timestampToMs(a.createdAt);
    });
  }, [files, mode, currentFolderId, searchQuery, sortBy]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleOpenPreview = async (file: CloudFileItem) => {
    if ((file.isProtected || file.category === 'photo' || file.category === 'video') && !vaultUnlocked) {
      onRequireVault();
      return;
    }
    if (file.category === 'photo' || file.category === 'video') {
      onOpenMedia(file);
      return;
    }
    if (file.mimeType === 'application/pdf' || file.mimeType.startsWith('text/')) {
      setPreviewLoading(true);
      try {
        const url = await fetchProtectedBlobUrl(file.id, false);
        let textContent: string | undefined;
        if (file.mimeType.startsWith('text/')) {
          const resp = await fetch(url);
          textContent = await resp.text();
        }
        setPreviewDoc({ file, blobUrl: url, textContent });
      } finally {
        setPreviewLoading(false);
      }
    } else {
      setInfoFile(file);
    }
  };

  const closeDocPreview = () => {
    if (previewDoc?.blobUrl) {
      URL.revokeObjectURL(previewDoc.blobUrl);
    }
    setPreviewDoc(null);
  };

  const renderIcon = (file: CloudFileItem) => {
    if (file.isProtected && !vaultUnlocked) {
      return <Lock className="h-5 w-5 text-[#2563EB]" />;
    }
    if (file.category === 'photo') return <ImageIcon className="h-5 w-5 text-[#2563EB]" />;
    if (file.category === 'video') return <Film className="h-5 w-5 text-[#6366F1]" />;
    return <FileText className="h-5 w-5 text-emerald-600" />;
  };

  const pageTitle =
    mode === 'documents'
      ? t.nav.documents
      : mode === 'folders'
      ? t.nav.folders
      : mode === 'favorites'
      ? t.nav.favorites
      : mode === 'trash'
      ? t.nav.trash
      : t.nav.files;

  return (
    <div className="space-y-5">
      {/* Header & Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100">
            {pageTitle}
          </h1>
          {(mode === 'files' || mode === 'folders') && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
              <button
                type="button"
                onClick={() => onChangeFolder('')}
                className="hover:text-[#2563EB] font-medium"
              >
                {t.files.allRoot}
              </button>
              {breadcrumbs.map((b) => (
                <React.Fragment key={b.id}>
                  <ChevronRight className="h-3.5 w-3.5" />
                  <button
                    type="button"
                    onClick={() => onChangeFolder(b.id)}
                    className="hover:text-[#2563EB] font-medium"
                  >
                    {b.name}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {mode === 'trash' ? (
            <>
              {visibleFiles.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => void onRestoreFiles(visibleFiles.map((f) => f.id))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 min-h-[40px]"
                  >
                    <RotateCcw className="h-4 w-4" />
                    {t.files.restoreAll}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEmptyTrash(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700 min-h-[40px]"
                  >
                    <Trash2 className="h-4 w-4" />
                    {t.files.emptyTrash}
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              {(mode === 'files' || mode === 'folders') && (
                <button
                  type="button"
                  onClick={() => setShowNewFolder(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px]"
                >
                  <FolderPlus className="h-4 w-4 text-[#2563EB]" />
                  {t.files.newFolder}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 min-h-[40px]"
              >
                <UploadCloud className="h-4 w-4" />
                {t.nav.upload}
              </button>
            </>
          )}

          {/* Sort & View Switch */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'name' | 'size')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 min-h-[40px]"
          >
            <option value="date">{t.files.sortByDate}</option>
            <option value="name">{t.files.sortByName}</option>
            <option value="size">{t.files.sortBySize}</option>
          </select>

          <div className="flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`p-2 rounded-lg ${
                viewMode === 'list'
                  ? 'bg-slate-100 dark:bg-slate-800 text-[#2563EB]'
                  : 'text-slate-500'
              }`}
              aria-label="List view"
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-2 rounded-lg ${
                viewMode === 'grid'
                  ? 'bg-slate-100 dark:bg-slate-800 text-[#2563EB]'
                  : 'text-slate-500'
              }`}
              aria-label="Grid view"
            >
              <Grid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Trash retention banner */}
      {mode === 'trash' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
          {t.files.trashRetentionNotice}{' '}
          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
            {trashRetentionDays} {t.files.days}
          </span>
          .
        </div>
      )}

      {/* Multi-select Bulk Toolbar */}
      {selectedIds.length > 0 && (
        <div className="rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
            <span>
              {selectedIds.length} {t.files.selectedCount}
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[#2563EB] hover:underline"
            >
              {t.files.cancel}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {mode === 'trash' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void onRestoreFiles(selectedIds);
                    setSelectedIds([]);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  {t.files.restore}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteIds(selectedIds)}
                  className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium"
                >
                  {t.files.permanentDelete}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMoveTargetIds(selectedIds);
                    setDestFolderId('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  {t.files.move}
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
              </>
            )}
          </div>
        </div>
      )}

      {/* Folders Grid/Row */}
      {visibleFolders.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {visibleFolders.map((folder) => (
            <div
              key={folder.id}
              className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-2 hover:border-[#2563EB]/50 transition-colors"
            >
              <button
                type="button"
                onClick={() => onChangeFolder(folder.id)}
                className="flex items-center gap-3 min-w-0 flex-1 text-left"
              >
                <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 flex items-center justify-center text-[#2563EB] shrink-0">
                  <Folder className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {folder.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatDateShort(folder.createdAt, lang)}
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setRenameTarget({ type: 'folder', item: folder, value: folder.name })}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  aria-label={t.files.rename}
                >
                  <Edit3 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteFolder(folder)}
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

      {/* Files Empty State */}
      {visibleFolders.length === 0 && visibleFiles.length === 0 && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <img
            src="/src/assets/images/empty_vault_illustration_1796129599650.jpg"
            alt="Empty directory"
            referrerPolicy="no-referrer"
            className="mx-auto h-36 w-48 object-cover rounded-2xl mb-4"
          />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {mode === 'trash' ? t.files.emptyTrashDesc : t.files.emptyFolder}
          </p>
          {mode !== 'trash' && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 min-h-[44px]"
            >
              <UploadCloud className="h-4 w-4" />
              {t.dashboard.quickUpload}
            </button>
          )}
        </div>
      )}

      {/* Files List or Grid */}
      {visibleFiles.length > 0 && viewMode === 'list' && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-visible">
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleFiles.map((file) => {
              const selected = selectedIds.includes(file.id);
              const menuOpen = menuFileId === file.id;
              return (
                <div
                  key={file.id}
                  className="relative px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => toggleSelect(file.id)}
                      className="p-1.5 text-slate-400 hover:text-[#2563EB] shrink-0"
                      aria-label="Select file"
                    >
                      {selected ? (
                        <CheckSquare className="h-5 w-5 text-[#2563EB]" />
                      ) : (
                        <Square className="h-5 w-5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleOpenPreview(file)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left"
                    >
                      <div className="h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        {renderIcon(file)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBytes(file.sizeBytes)} · {formatDateShort(file.createdAt, lang)}
                          {file.isProtected ? ` · ${t.nav.vault}` : ''}
                        </p>
                      </div>
                    </button>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {mode !== 'trash' && (
                      <button
                        type="button"
                        onClick={() => void onToggleFavorite(file)}
                        className="p-2 rounded-lg text-slate-400 hover:text-amber-500 min-h-[40px] min-w-[40px] flex items-center justify-center"
                        aria-label={t.files.favorite}
                      >
                        <Star
                          className={`h-4 w-4 ${file.isFavorite ? 'text-amber-500 fill-amber-500' : ''}`}
                        />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setMenuFileId(menuOpen ? null : file.id)}
                      className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] min-w-[40px] flex items-center justify-center"
                      aria-label="Actions"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </div>

                  {menuOpen && (
                    <div className="absolute right-4 top-12 z-30 w-52 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1.5 text-xs">
                      {mode === 'trash' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              void onRestoreFiles([file.id]);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <RotateCcw className="h-4 w-4" />
                            {t.files.restore}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              setConfirmDeleteIds([file.id]);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-4 w-4" />
                            {t.files.permanentDelete}
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              void handleOpenPreview(file);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-4 w-4" />
                            {t.files.preview}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              void onDownloadFile(file);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Download className="h-4 w-4" />
                            {t.files.download}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              setRenameTarget({ type: 'file', item: file, value: file.name });
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-4 w-4" />
                            {t.files.rename}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              setMoveTargetIds([file.id]);
                              setDestFolderId(file.folderId);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <FolderInput className="h-4 w-4" />
                            {t.files.move}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              setCopyTargetFile(file);
                              setDestFolderId(file.folderId);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Copy className="h-4 w-4" />
                            {t.files.copy}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              void onToggleProtect(file);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {file.isProtected ? <ShieldOff className="h-4 w-4" /> : <Shield className="h-4 w-4" />}
                            {file.isProtected ? t.files.unprotectFromVault : t.files.protectInVault}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              setInfoFile(file);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Info className="h-4 w-4" />
                            {t.files.info}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMenuFileId(null);
                              void onTrashFiles([file.id]);
                            }}
                            className="w-full px-4 py-2.5 text-left flex items-center gap-2.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-4 w-4" />
                            {t.files.delete}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {visibleFiles.length > 0 && viewMode === 'grid' && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {visibleFiles.map((file) => {
            const selected = selectedIds.includes(file.id);
            return (
              <div
                key={file.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => toggleSelect(file.id)}
                    className="text-slate-400 hover:text-[#2563EB]"
                    aria-label="Select"
                  >
                    {selected ? <CheckSquare className="h-5 w-5 text-[#2563EB]" /> : <Square className="h-5 w-5" />}
                  </button>
                  <div className="flex items-center gap-1">
                    {mode !== 'trash' && (
                      <button
                        type="button"
                        onClick={() => void onDownloadFile(file)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={t.files.download}
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        mode === 'trash' ? setConfirmDeleteIds([file.id]) : void onTrashFiles([file.id])
                      }
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                      aria-label={t.files.delete}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleOpenPreview(file)}
                  className="text-left"
                >
                  <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-3">
                    {renderIcon(file)}
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {file.name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatBytes(file.sizeBytes)} · {formatDateShort(file.createdAt, lang)}
                  </p>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* New Folder Modal */}
      {showNewFolder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t.files.newFolder}
            </h3>
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={t.files.folderName}
              className="mt-4 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowNewFolder(false);
                  setNewFolderName('');
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px]"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!newFolderName.trim()) return;
                  await onCreateFolder(newFolderName.trim(), currentFolderId);
                  setShowNewFolder(false);
                  setNewFolderName('');
                }}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-xs font-semibold text-white hover:bg-blue-700 min-h-[40px]"
              >
                {t.files.create}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t.files.rename}
            </h3>
            <input
              type="text"
              autoFocus
              value={renameTarget.value}
              onChange={(e) => setRenameTarget({ ...renameTarget, value: e.target.value })}
              className="mt-4 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 min-h-[40px]"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const val = renameTarget.value.trim();
                  if (!val) return;
                  if (renameTarget.type === 'file') {
                    await onRenameFile(renameTarget.item as CloudFileItem, val);
                  } else {
                    await onRenameFolder(renameTarget.item as FolderItem, val);
                  }
                  setRenameTarget(null);
                }}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-xs font-semibold text-white min-h-[40px]"
              >
                {t.files.save}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move / Copy Modal */}
      {(moveTargetIds || copyTargetFile) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {moveTargetIds ? t.files.move : t.files.copy}
            </h3>
            <select
              value={destFolderId}
              onChange={(e) => setDestFolderId(e.target.value)}
              className="mt-4 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm min-h-[44px]"
            >
              <option value="">{t.files.allRoot}</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setMoveTargetIds(null);
                  setCopyTargetFile(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 min-h-[40px]"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (moveTargetIds) {
                    await onMoveFiles(moveTargetIds, destFolderId);
                    setMoveTargetIds(null);
                    setSelectedIds([]);
                  } else if (copyTargetFile) {
                    await onCopyFile(copyTargetFile, destFolderId);
                    setCopyTargetFile(null);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-xs font-semibold text-white min-h-[40px]"
              >
                {t.common.confirm}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* File Info Modal */}
      {infoFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {t.files.info}
              </h3>
              <button type="button" onClick={() => setInfoFile(null)} className="p-2">
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Nama</dt>
                <dd className="font-medium text-right break-all">{infoFile.name}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">MIME</dt>
                <dd className="font-mono">{infoFile.mimeType}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">{t.files.sortBySize}</dt>
                <dd className="font-mono tabular-nums">{formatBytes(infoFile.sizeBytes)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">{t.files.sortByDate}</dt>
                <dd className="font-mono tabular-nums">{formatDateTime(infoFile.createdAt, lang)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">SHA-256</dt>
                <dd className="font-mono truncate max-w-[200px]" title={infoFile.sha256}>
                  {infoFile.sha256}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {/* Permanent Delete / Empty Trash Confirmations */}
      {(confirmDeleteIds || confirmEmptyTrash) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {t.files.confirmPermanentTitle}
            </h3>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              {confirmEmptyTrash ? t.files.confirmEmptyTrashDesc : t.files.confirmPermanentDesc}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteIds(null);
                  setConfirmEmptyTrash(false);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 min-h-[40px]"
              >
                {t.files.cancel}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (confirmEmptyTrash) {
                    await onEmptyTrash();
                  } else if (confirmDeleteIds) {
                    await onPermanentDeleteFiles(confirmDeleteIds);
                  }
                  setConfirmDeleteIds(null);
                  setConfirmEmptyTrash(false);
                  setSelectedIds([]);
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-xs font-semibold text-white hover:bg-red-700 min-h-[40px]"
              >
                {t.files.permanentDelete}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF / Text Preview Modal */}
      {(previewDoc || previewLoading) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-4xl h-[85vh] rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {previewDoc?.file.name || t.common.loading}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                {previewDoc && (
                  <button
                    type="button"
                    onClick={() => void onDownloadFile(previewDoc.file)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white min-h-[36px]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t.files.download}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeDocPreview}
                  className="p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-100 dark:bg-slate-950 overflow-auto">
              {previewLoading ? (
                <div className="h-full flex items-center justify-center text-sm text-slate-500">
                  {t.common.loading}
                </div>
              ) : previewDoc?.textContent !== undefined ? (
                <pre className="p-6 text-xs font-mono text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                  {previewDoc.textContent}
                </pre>
              ) : previewDoc ? (
                <iframe
                  src={previewDoc.blobUrl}
                  title={previewDoc.file.name}
                  className="w-full h-full border-0"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
