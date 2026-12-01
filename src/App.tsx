import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Cloud,
  FileText,
  Film,
  Folder,
  FolderOpen,
  Home,
  Image as ImageIcon,
  LayoutDashboard,
  Lock,
  Plus,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Star,
  Trash2,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FileManagerView } from './components/FileManagerView';
import { PhotoGalleryView } from './components/PhotoGalleryView';
import { PrivateVaultHubView } from './components/PrivateVaultHubView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsView } from './components/SettingsView';
import { ToastContainer } from './components/ToastContainer';
import { UploadModal } from './components/UploadModal';
import { VaultLockScreen } from './components/VaultLockScreen';
import { VideoGalleryView } from './components/VideoGalleryView';
import { auth, db, handleFirestoreError, OperationType, signOut } from './firebase';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { getT } from './i18n';
import {
  abortServerUpload,
  checkDuplicateHash,
  clearMemoryVaultToken,
  computeFileSha256,
  deleteServerMedia,
  downloadProtectedFile,
  extractMediaMetaAndThumbnail,
  fetchVaultStatus,
  getMemoryVaultToken,
  lockVaultServer,
  updateServerFileProtection,
  uploadFileResumable,
} from './services/api';
import type {
  AlbumItem,
  CloudFileItem,
  FolderItem,
  LanguageCode,
  NavSection,
  NotificationItem,
  SecurityLogItem,
  ThemeMode,
  ToastMessage,
  UploadQueueItem,
  UserProfile,
  UserSessionItem,
  VaultStatus,
} from './types';
import { formatDateTime, isSafeHttpOrAssetUrl, timestampToMs } from './utils/format';

function makeClientId(): string {
  return crypto.randomUUID().replace(/-/g, '');
}

function getOrCreateSessionId(): string {
  const key = 'simpanku_device_session_id';
  let existing = sessionStorage.getItem(key);
  if (!existing || !/^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
    existing = makeClientId();
    sessionStorage.setItem(key, existing);
  }
  return existing;
}

function SimpanKuApp() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [guestLang, setGuestLang] = useState<LanguageCode>('id');
  const [guestTheme, setGuestTheme] = useState<ThemeMode>('light');

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [files, setFiles] = useState<CloudFileItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [albums, setAlbums] = useState<AlbumItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogItem[]>([]);
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [dataLoading, setDataLoading] = useState(true);

  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [currentFolderId, setCurrentFolderId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNotifMenu, setShowNotifMenu] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [initialMediaOpenId, setInitialMediaOpenId] = useState<string | null>(null);

  // Layer-2 Private Vault State
  const [vaultStatus, setVaultStatus] = useState<VaultStatus>({
    configured: false,
    totpEnabled: false,
    failedAttempts: 0,
    maxAttempts: 5,
    lockedUntilMs: 0,
    autoLockMinutes: 5,
    unlocked: false,
    expiresAtMs: 0,
  });
  const [vaultUnlocked, setVaultUnlocked] = useState(false);

  // Upload Queue
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const uploadControllers = useRef<Map<string, AbortController>>(new Map());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const lastActivityRef = useRef<number>(Date.now());
  const currentSessionId = useMemo(() => getOrCreateSessionId(), []);

  const lang: LanguageCode = profile?.language || guestLang;
  const theme: ThemeMode = profile?.theme || guestTheme;
  const t = getT(lang);

  const addToast = useCallback(
    (title: string, variant: ToastMessage['variant'] = 'info', description?: string) => {
      const id = makeClientId();
      setToasts((prev) => [...prev.slice(-3), { id, title, variant, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4500);
    },
    []
  );

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  // Listen to Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        clearMemoryVaultToken();
        setVaultUnlocked(false);
        setProfile(null);
        setFiles([]);
        setFolders([]);
        setAlbums([]);
        setNotifications([]);
        setSecurityLogs([]);
        setSessions([]);
      }
    });
    return () => unsub();
  }, []);

  const writeSecurityLog = useCallback(
    async (event: string, outcome: 'success' | 'blocked' | 'warning', details: string) => {
      if (!firebaseUser || !firebaseUser.emailVerified) return;
      const logId = makeClientId();
      const path = `securityLogs/${logId}`;
      try {
        await setDoc(doc(db, 'securityLogs', logId), {
          id: logId,
          ownerId: firebaseUser.uid,
          event: event.slice(0, 80),
          outcome,
          details: details.slice(0, 300),
          device: (navigator.userAgent || 'Browser').slice(0, 150),
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [firebaseUser]
  );

  const pushNotification = useCallback(
    async (title: string, message: string, kind: NotificationItem['kind']) => {
      if (!firebaseUser || !firebaseUser.emailVerified) return;
      if (profile && !profile.notificationsEnabled) return;
      const notifId = makeClientId();
      try {
        await setDoc(doc(db, 'notifications', notifId), {
          id: notifId,
          ownerId: firebaseUser.uid,
          title: title.slice(0, 120),
          message: message.slice(0, 500),
          kind,
          isRead: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking notification failure
      }
    },
    [firebaseUser, profile]
  );

  const refreshVaultStatus = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    try {
      const status = await fetchVaultStatus();
      setVaultStatus(status);
      const tokenValid = Boolean(getMemoryVaultToken()) && status.unlocked;
      setVaultUnlocked(tokenValid);
    } catch {
      // Ignore network issues
    }
  }, [firebaseUser]);

  // Bootstrap User Profile, Session & Real-Time Firestore Listeners
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified) {
      setDataLoading(false);
      return;
    }

    const uid = firebaseUser.uid;
    setDataLoading(true);

    // Ensure profile exists
    const userDocRef = doc(db, 'users', uid);
    const unsubProfile = onSnapshot(
      userDocRef,
      async (snap) => {
        if (!snap.exists()) {
          const initialProfile = {
            uid,
            displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Pengguna',
            email: firebaseUser.email || 'user@simpanku.app',
            photoURL: firebaseUser.photoURL || '',
            language: guestLang,
            theme: guestTheme,
            autoLockMinutes: 5,
            trashRetentionDays: 30,
            notificationsEnabled: true,
            quotaBytes: 15 * 1024 * 1024 * 1024, // 15 GB default, configurable up to 1 TB
            usedBytes: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          try {
            await setDoc(userDocRef, initialProfile);
          } catch (err) {
            handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
          }
        } else {
          setProfile(snap.data() as UserProfile);
          setDataLoading(false);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`)
    );

    // Register current browser session
    const sessRef = doc(db, 'sessions', currentSessionId);
    void setDoc(
      sessRef,
      {
        id: currentSessionId,
        ownerId: uid,
        deviceName: navigator.userAgent.includes('Mobile') ? 'Mobile Web App' : 'Desktop Web Browser',
        platform: navigator.platform || 'Web',
        isRevoked: false,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false }
    ).catch(() => {
      void updateDoc(sessRef, {
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    });

    const qFiles = query(collection(db, 'files'), where('ownerId', '==', uid));
    const unsubFiles = onSnapshot(
      qFiles,
      (snap) => setFiles(snap.docs.map((d) => d.data() as CloudFileItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'files')
    );

    const qFolders = query(collection(db, 'folders'), where('ownerId', '==', uid));
    const unsubFolders = onSnapshot(
      qFolders,
      (snap) => setFolders(snap.docs.map((d) => d.data() as FolderItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'folders')
    );

    const qAlbums = query(collection(db, 'albums'), where('ownerId', '==', uid));
    const unsubAlbums = onSnapshot(
      qAlbums,
      (snap) => setAlbums(snap.docs.map((d) => d.data() as AlbumItem)),
      (err) => handleFirestoreError(err, OperationType.LIST, 'albums')
    );

    const qNotifs = query(collection(db, 'notifications'), where('ownerId', '==', uid));
    const unsubNotifs = onSnapshot(
      qNotifs,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as NotificationItem)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const qLogs = query(collection(db, 'securityLogs'), where('ownerId', '==', uid));
    const unsubLogs = onSnapshot(
      qLogs,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as SecurityLogItem)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setSecurityLogs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'securityLogs')
    );

    const qSessions = query(collection(db, 'sessions'), where('ownerId', '==', uid));
    const unsubSessions = onSnapshot(
      qSessions,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as UserSessionItem)
          .sort((a, b) => timestampToMs(b.lastActiveAt) - timestampToMs(a.lastActiveAt));
        setSessions(list);
        const current = list.find((s) => s.id === currentSessionId);
        if (current?.isRevoked) {
          void signOut(auth);
        }
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'sessions')
    );

    void refreshVaultStatus();

    return () => {
      unsubProfile();
      unsubFiles();
      unsubFolders();
      unsubAlbums();
      unsubNotifs();
      unsubLogs();
      unsubSessions();
    };
  }, [authReady, firebaseUser, guestLang, guestTheme, currentSessionId, refreshVaultStatus]);

  // Automatic Trash Retention Purge
  useEffect(() => {
    if (!profile || files.length === 0) return;
    const cutoffMs = Date.now() - profile.trashRetentionDays * 24 * 60 * 60 * 1000;
    const expired = files.filter((f) => f.isTrashed && f.trashedAtMs > 0 && f.trashedAtMs < cutoffMs);
    if (expired.length === 0) return;

    void (async () => {
      for (const f of expired) {
        await deleteServerMedia(f.id).catch(() => {});
        await deleteDoc(doc(db, 'files', f.id)).catch(() => {});
      }
    })();
  }, [profile, files]);

  // Vault Inactivity Auto-Lock Watcher
  const handleManualLockVault = useCallback(async () => {
    await lockVaultServer();
    setVaultUnlocked(false);
    await refreshVaultStatus();
    void writeSecurityLog('vault_locked', 'success', 'Private Vault locked manually');
    addToast(t.dashboard.vaultLocked, 'info');
  }, [refreshVaultStatus, writeSecurityLog, addToast, t.dashboard.vaultLocked]);

  useEffect(() => {
    if (!vaultUnlocked) return;
    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    window.addEventListener('pointerdown', bump);
    window.addEventListener('keydown', bump);

    const autoMin = profile?.autoLockMinutes || 5;
    const interval = setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;
      const tokenExpired = !getMemoryVaultToken();
      if (idleMs > autoMin * 60 * 1000 || tokenExpired) {
        void lockVaultServer();
        setVaultUnlocked(false);
        void writeSecurityLog('vault_auto_locked', 'info' as 'success', `Auto-locked after ${autoMin}m inactivity`).catch(() => {});
        addToast(t.dashboard.vaultLocked, 'warning');
      }
    }, 10000);

    return () => {
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      clearInterval(interval);
    };
  }, [vaultUnlocked, profile?.autoLockMinutes, writeSecurityLog, addToast, t.dashboard.vaultLocked]);

  // Upload Processor
  const processUploadItem = useCallback(
    async (item: UploadQueueItem, skipDuplicateCheck = false) => {
      if (!firebaseUser || !profile) return;
      const controller = new AbortController();
      uploadControllers.current.set(item.localId, controller);

      const updateItem = (patch: Partial<UploadQueueItem>) => {
        setUploadQueue((prev) =>
          prev.map((q) => (q.localId === item.localId ? { ...q, ...patch } : q))
        );
      };

      try {
        // Quota validation
        const currentUsed = files.reduce((s, f) => s + f.sizeBytes, 0);
        if (currentUsed + item.file.size > profile.quotaBytes) {
          updateItem({ status: 'error', errorMessage: t.upload.quotaExceeded });
          return;
        }

        // Hash & Duplicate check
        let sha256 = item.sha256 || '';
        if (!sha256) {
          updateItem({ status: 'hashing' });
          sha256 = await computeFileSha256(item.file);
          updateItem({ sha256 });
        }

        if (!skipDuplicateCheck) {
          const dup = await checkDuplicateHash(sha256);
          if (dup.duplicate) {
            updateItem({ status: 'duplicate' });
            return;
          }
        }

        updateItem({ status: 'uploading' });
        const meta = await extractMediaMetaAndThumbnail(item.file);

        const result = await uploadFileResumable({
          file: item.file,
          quotaBytes: profile.quotaBytes,
          isProtected: item.isProtected,
          existingUploadId: item.uploadId,
          signal: controller.signal,
          onProgress: (uploadedBytes, totalBytes, uploadId) => {
            const pct = totalBytes > 0 ? Math.min(100, Math.round((uploadedBytes / totalBytes) * 100)) : 0;
            updateItem({ uploadedBytes, progress: pct, uploadId });
          },
        });

        await setDoc(doc(db, 'files', result.fileId), {
          id: result.fileId,
          ownerId: firebaseUser.uid,
          name: item.file.name.slice(0, 255),
          mimeType: result.mimeType,
          sizeBytes: result.sizeBytes,
          category: result.category,
          folderId: item.folderId,
          albumId: item.albumId,
          isFavorite: false,
          isProtected: result.isProtected,
          isTrashed: false,
          trashedAtMs: 0,
          sha256: result.sha256,
          durationSec: meta.durationSec,
          lastPlaybackSec: 0,
          width: meta.width,
          height: meta.height,
          hasThumbnail: result.hasThumbnail,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        updateItem({ status: 'completed', progress: 100, uploadedBytes: result.sizeBytes });
        addToast(
          lang === 'id' ? 'Unggahan selesai' : 'Upload completed',
          'success',
          item.file.name
        );
        void pushNotification(
          lang === 'id' ? 'Unggahan Selesai' : 'Upload Complete',
          item.file.name,
          'upload'
        );
      } catch (err: unknown) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return;
        }
        updateItem({
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Upload failed',
        });
      } finally {
        uploadControllers.current.delete(item.localId);
      }
    },
    [firebaseUser, profile, files, t.upload.quotaExceeded, addToast, lang, pushNotification]
  );

  const handleEnqueueFiles = useCallback(
    (newFiles: File[], folderId: string, protectInVault: boolean) => {
      const items: UploadQueueItem[] = newFiles.map((file) => ({
        localId: makeClientId(),
        file,
        folderId,
        albumId: '',
        isProtected: protectInVault || file.type.startsWith('image/') || file.type.startsWith('video/'),
        progress: 0,
        uploadedBytes: 0,
        totalBytes: file.size,
        status: 'queued',
      }));
      setUploadQueue((prev) => [...prev, ...items]);
      for (const item of items) {
        void processUploadItem(item);
      }
    },
    [processUploadItem]
  );

  // Firestore CRUD Handlers
  const handleUpdateProfileDoc = async (patch: Partial<UserProfile>) => {
    if (!firebaseUser) return;
    const path = `users/${firebaseUser.uid}`;
    try {
      await updateDoc(doc(db, 'users', firebaseUser.uid), {
        ...patch,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleCreateFolder = async (name: string, parentId: string) => {
    if (!firebaseUser) return;
    const id = makeClientId();
    try {
      await setDoc(doc(db, 'folders', id), {
        id,
        ownerId: firebaseUser.uid,
        name: name.slice(0, 120),
        parentId,
        isVault: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addToast(lang === 'id' ? 'Folder dibuat' : 'Folder created', 'success', name);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `folders/${id}`);
    }
  };

  const handleRenameFolder = async (folder: FolderItem, newName: string) => {
    try {
      await updateDoc(doc(db, 'folders', folder.id), {
        name: newName.slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `folders/${folder.id}`);
    }
  };

  const handleDeleteFolder = async (folder: FolderItem) => {
    try {
      const batch = writeBatch(db);
      for (const f of files.filter((x) => x.folderId === folder.id)) {
        batch.update(doc(db, 'files', f.id), {
          folderId: folder.parentId,
          albumId: f.albumId,
          isProtected: f.isProtected,
          updatedAt: serverTimestamp(),
        });
      }
      batch.delete(doc(db, 'folders', folder.id));
      await batch.commit();
      if (currentFolderId === folder.id) setCurrentFolderId(folder.parentId);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `folders/${folder.id}`);
    }
  };

  const handleRenameFile = async (file: CloudFileItem, newName: string) => {
    try {
      await updateDoc(doc(db, 'files', file.id), {
        name: newName.slice(0, 255),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `files/${file.id}`);
    }
  };

  const handleMoveFiles = async (fileIds: string[], targetFolderId: string) => {
    try {
      const batch = writeBatch(db);
      for (const id of fileIds) {
        const f = files.find((x) => x.id === id);
        if (!f) continue;
        batch.update(doc(db, 'files', id), {
          folderId: targetFolderId,
          albumId: f.albumId,
          isProtected: f.isProtected,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      addToast(lang === 'id' ? 'File dipindahkan' : 'Files moved', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'files');
    }
  };

  const handleCopyFile = async (file: CloudFileItem, targetFolderId: string) => {
    if (!firebaseUser) return;
    const newId = makeClientId();
    try {
      await setDoc(doc(db, 'files', newId), {
        ...file,
        id: newId,
        name: `${file.name} (Copy)`.slice(0, 255),
        folderId: targetFolderId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      addToast(lang === 'id' ? 'Salinan metadata dibuat' : 'File copied', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `files/${newId}`);
    }
  };

  const handleToggleFavorite = async (file: CloudFileItem) => {
    try {
      await updateDoc(doc(db, 'files', file.id), {
        isFavorite: !file.isFavorite,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `files/${file.id}`);
    }
  };

  const handleToggleProtect = async (file: CloudFileItem) => {
    const nextProtected = !file.isProtected;
    if (!nextProtected && !vaultUnlocked) {
      setActiveNav('vault');
      return;
    }
    try {
      await updateServerFileProtection(file.id, nextProtected);
      await updateDoc(doc(db, 'files', file.id), {
        folderId: file.folderId,
        albumId: file.albumId,
        isProtected: nextProtected,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to update protection', 'error');
    }
  };

  const handleTrashFiles = async (fileIds: string[]) => {
    try {
      const batch = writeBatch(db);
      const nowMs = Date.now();
      for (const id of fileIds) {
        batch.update(doc(db, 'files', id), {
          isTrashed: true,
          trashedAtMs: nowMs,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      addToast(lang === 'id' ? 'Dipindahkan ke Sampah' : 'Moved to Trash', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'files');
    }
  };

  const handleRestoreFiles = async (fileIds: string[]) => {
    try {
      const batch = writeBatch(db);
      for (const id of fileIds) {
        batch.update(doc(db, 'files', id), {
          isTrashed: false,
          trashedAtMs: 0,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      addToast(lang === 'id' ? 'File dipulihkan' : 'Files restored', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'files');
    }
  };

  const handlePermanentDeleteFiles = async (fileIds: string[]) => {
    try {
      for (const id of fileIds) {
        await deleteServerMedia(id).catch(() => {});
        await deleteDoc(doc(db, 'files', id));
      }
      addToast(lang === 'id' ? 'Dihapus permanen' : 'Permanently deleted', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'files');
    }
  };

  const handleEmptyTrash = async () => {
    const trashedIds = files.filter((f) => f.isTrashed).map((f) => f.id);
    await handlePermanentDeleteFiles(trashedIds);
  };

  const handleCreateAlbum = async (name: string, mediaType: 'photo' | 'video') => {
    if (!firebaseUser) return;
    const id = makeClientId();
    try {
      await setDoc(doc(db, 'albums', id), {
        id,
        ownerId: firebaseUser.uid,
        name: name.slice(0, 100),
        mediaType,
        coverFileId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `albums/${id}`);
    }
  };

  const handleAssignAlbum = async (fileIds: string[], albumId: string) => {
    try {
      const batch = writeBatch(db);
      for (const id of fileIds) {
        const f = files.find((x) => x.id === id);
        if (!f) continue;
        batch.update(doc(db, 'files', id), {
          folderId: f.folderId,
          albumId,
          isProtected: f.isProtected,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      addToast(lang === 'id' ? 'Ditambahkan ke album' : 'Added to album', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'files');
    }
  };

  const handleSavePlaybackPosition = async (file: CloudFileItem, seconds: number) => {
    try {
      await updateDoc(doc(db, 'files', file.id), {
        lastPlaybackSec: Math.max(0, seconds),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore transient playback save error
    }
  };

  const handleDownload = async (file: CloudFileItem) => {
    if ((file.isProtected || file.category === 'photo' || file.category === 'video') && !vaultUnlocked) {
      setActiveNav('vault');
      return;
    }
    try {
      await downloadProtectedFile(file.id, file.name);
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Download failed', 'error');
    }
  };

  const handleOpenMedia = (file: CloudFileItem) => {
    setInitialMediaOpenId(file.id);
    if (file.category === 'photo') {
      setActiveNav('photos');
    } else if (file.category === 'video') {
      setActiveNav('videos');
    } else {
      setActiveNav('files');
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0F172A]">
        <div className="h-10 w-10 rounded-full border-4 border-[#2563EB] border-t-transparent animate-spin" />
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <AuthScreen
        lang={guestLang}
        onChangeLang={setGuestLang}
        theme={guestTheme}
        onToggleTheme={() => setGuestTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
      />
    );
  }

  if (!firebaseUser.emailVerified) {
    return (
      <AuthScreen
        lang={guestLang}
        onChangeLang={setGuestLang}
        theme={guestTheme}
        onToggleTheme={() => setGuestTheme((th) => (th === 'dark' ? 'light' : 'dark'))}
        unverifiedUserEmail={firebaseUser.email}
        onRefreshVerification={async () => {
          await firebaseUser.reload();
          if (auth.currentUser?.emailVerified) {
            window.location.reload();
          }
        }}
      />
    );
  }

  const activeProfile: UserProfile = profile || {
    uid: firebaseUser.uid,
    displayName: firebaseUser.displayName || 'Pengguna',
    email: firebaseUser.email || '',
    photoURL: firebaseUser.photoURL || '',
    language: guestLang,
    theme: guestTheme,
    autoLockMinutes: 5,
    trashRetentionDays: 30,
    notificationsEnabled: true,
    quotaBytes: 15 * 1024 * 1024 * 1024,
    usedBytes: 0,
    createdAt: null,
    updatedAt: null,
  };

  const unreadNotifCount = notifications.filter((n) => !n.isRead).length;
  const requiresVaultGate =
    (activeNav === 'photos' || activeNav === 'videos' || activeNav === 'vault') && !vaultUnlocked;

  const sidebarItems: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'dashboard', label: t.nav.dashboard, icon: LayoutDashboard },
    { id: 'files', label: t.nav.files, icon: FolderOpen },
    { id: 'photos', label: t.nav.photos, icon: ImageIcon },
    { id: 'videos', label: t.nav.videos, icon: Film },
    { id: 'documents', label: t.nav.documents, icon: FileText },
    { id: 'folders', label: t.nav.folders, icon: Folder },
    { id: 'favorites', label: t.nav.favorites, icon: Star },
    { id: 'vault', label: t.nav.vault, icon: Shield },
    { id: 'trash', label: t.nav.trash, icon: Trash2 },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const avatarSrc = isSafeHttpOrAssetUrl(activeProfile.photoURL)
    ? activeProfile.photoURL
    : '/src/assets/images/default_profile_avatar_1796129600330.jpg';

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0F172A] text-slate-900 dark:text-slate-100 flex">
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((x) => x.id !== id))}
      />

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen transition-all duration-200 ${
          sidebarCollapsed ? 'w-[78px]' : 'w-[250px]'
        }`}
      >
        <div className="px-4 h-16 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#6366F1] text-white shrink-0">
              <Cloud className="h-5 w-5" />
            </div>
            {!sidebarCollapsed && (
              <span className="text-base font-bold tracking-tight whitespace-nowrap">Simpan-Ku</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Toggle sidebar"
          >
            {sidebarCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => setUploadModalOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-blue-700 transition-colors min-h-[44px]"
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>{t.nav.upload}</span>}
          </button>
        </div>

        <nav className="flex-1 px-3 py-1 space-y-1 overflow-y-auto">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            const isProtectedTab = item.id === 'photos' || item.id === 'videos' || item.id === 'vault';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setInitialMediaOpenId(null);
                  setActiveNav(item.id);
                }}
                className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors min-h-[42px] ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-blue-400'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && isProtectedTab && (
                  vaultUnlocked ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  )
                )}
              </button>
            );
          })}
        </nav>

        {!sidebarCollapsed && (
          <div className="p-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <PWAInstallButton lang={lang} />
          </div>
        )}
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-6">
        {/* Top Bar (Compact 56px on mobile, 64px on desktop) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 lg:hidden shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#2563EB] to-[#6366F1] text-white">
              <Cloud className="h-4 w-4" />
            </div>
            <span className="text-sm font-bold tracking-tight">Simpan-Ku</span>
          </div>

          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.dashboard.searchPlaceholder}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 pl-9 pr-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:border-[#2563EB] focus:outline-none min-h-[40px]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0 relative">
            {vaultUnlocked && (
              <button
                type="button"
                onClick={() => void handleManualLockVault()}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 min-h-[40px]"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{t.vault.manualLock}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowNotifMenu((s) => !s)}
              className="relative h-10 w-10 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label={t.dashboard.notifications}
            >
              <Bell className="h-4 w-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-[#2563EB] text-[10px] font-bold text-white flex items-center justify-center tabular-nums">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveNav('settings')}
              className="h-10 w-10 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700"
              aria-label={t.nav.profile}
            >
              <img
                src={avatarSrc}
                alt={activeProfile.displayName}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </button>

            {showNotifMenu && (
              <div className="absolute right-0 top-12 z-40 w-80 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold">{t.dashboard.notifications}</span>
                  {unreadNotifCount > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        const batch = writeBatch(db);
                        for (const n of notifications.filter((x) => !x.isRead)) {
                          batch.update(doc(db, 'notifications', n.id), {
                            isRead: true,
                            updatedAt: serverTimestamp(),
                          });
                        }
                        await batch.commit();
                      }}
                      className="text-xs text-[#2563EB] hover:underline"
                    >
                      {t.dashboard.markAllRead}
                    </button>
                  )}
                </div>

                {notifications.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">{t.dashboard.noNotifications}</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {notifications.slice(0, 10).map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl p-2.5 text-xs ${
                          n.isRead ? 'bg-slate-50 dark:bg-slate-800/40' : 'bg-blue-50 dark:bg-blue-950/30'
                        }`}
                      >
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                        <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                        <p className="text-[11px] text-slate-400 font-mono mt-1">
                          {formatDateTime(n.createdAt, lang)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {!isOnline && (
          <div className="mx-4 lg:mx-8 mt-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-4 py-2.5 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>{t.common.offlineBanner}</span>
          </div>
        )}

        <main className="flex-1 w-full max-w-7xl mx-auto px-4 lg:px-8 py-6">
          {requiresVaultGate ? (
            <VaultLockScreen
              lang={lang}
              status={vaultStatus}
              autoLockMinutes={activeProfile.autoLockMinutes}
              onSecurityLog={(ev, out, det) => void writeSecurityLog(ev, out, det)}
              onUnlocked={(msg) => {
                setVaultUnlocked(true);
                lastActivityRef.current = Date.now();
                void refreshVaultStatus();
                addToast(msg, 'success');
              }}
            />
          ) : activeNav === 'dashboard' ? (
            <DashboardView
              lang={lang}
              profile={activeProfile}
              files={files}
              vaultUnlocked={vaultUnlocked}
              loading={dataLoading}
              onNavigate={(sec) => {
                setInitialMediaOpenId(null);
                setActiveNav(sec);
              }}
              onOpenUpload={() => setUploadModalOpen(true)}
              onLockVault={() => void handleManualLockVault()}
              onOpenFile={handleOpenMedia}
            />
          ) : activeNav === 'photos' ? (
            <PhotoGalleryView
              lang={lang}
              photos={files.filter((f) => f.category === 'photo')}
              albums={albums}
              searchQuery={searchQuery}
              onCreateAlbum={handleCreateAlbum}
              onAssignAlbum={handleAssignAlbum}
              onToggleFavorite={handleToggleFavorite}
              onRenameFile={handleRenameFile}
              onTrashFiles={handleTrashFiles}
              onDownloadFile={handleDownload}
              onLockVault={() => void handleManualLockVault()}
              onOpenUpload={() => setUploadModalOpen(true)}
              initialOpenFileId={initialMediaOpenId}
            />
          ) : activeNav === 'videos' ? (
            <VideoGalleryView
              lang={lang}
              videos={files.filter((f) => f.category === 'video')}
              albums={albums}
              searchQuery={searchQuery}
              onCreateAlbum={handleCreateAlbum}
              onToggleFavorite={handleToggleFavorite}
              onTrashFiles={handleTrashFiles}
              onDownloadFile={handleDownload}
              onSavePlaybackPosition={handleSavePlaybackPosition}
              onLockVault={() => void handleManualLockVault()}
              onOpenUpload={() => setUploadModalOpen(true)}
              initialOpenFileId={initialMediaOpenId}
            />
          ) : activeNav === 'vault' ? (
            <PrivateVaultHubView
              lang={lang}
              files={files}
              autoLockMinutes={activeProfile.autoLockMinutes}
              expiresAtMs={vaultStatus.expiresAtMs}
              onLockVault={() => void handleManualLockVault()}
              onNavigate={(sec) => setActiveNav(sec)}
              onOpenMedia={handleOpenMedia}
              onDownloadFile={handleDownload}
              onTrashFiles={handleTrashFiles}
            />
          ) : activeNav === 'settings' ? (
            <SettingsView
              lang={lang}
              profile={activeProfile}
              vaultStatus={vaultStatus}
              vaultUnlocked={vaultUnlocked}
              securityLogs={securityLogs}
              sessions={sessions}
              currentSessionId={currentSessionId}
              onUpdateProfileDoc={handleUpdateProfileDoc}
              onRevokeSession={async (sessionId) => {
                await updateDoc(doc(db, 'sessions', sessionId), {
                  isRevoked: true,
                  updatedAt: serverTimestamp(),
                });
                void writeSecurityLog('session_revoked', 'warning', `Revoked session ${sessionId}`);
              }}
              onRequireVault={() => setActiveNav('vault')}
              onRefreshVaultStatus={refreshVaultStatus}
              onLogout={async () => {
                await lockVaultServer();
                await signOut(auth);
              }}
              onToast={addToast}
              onSecurityLog={(ev, out, det) => void writeSecurityLog(ev, out, det)}
            />
          ) : (
            <FileManagerView
              mode={
                activeNav === 'documents' ||
                activeNav === 'folders' ||
                activeNav === 'favorites' ||
                activeNav === 'trash'
                  ? activeNav
                  : 'files'
              }
              lang={lang}
              files={files}
              folders={folders}
              searchQuery={searchQuery}
              vaultUnlocked={vaultUnlocked}
              trashRetentionDays={activeProfile.trashRetentionDays}
              currentFolderId={currentFolderId}
              onChangeFolder={setCurrentFolderId}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolder={handleDeleteFolder}
              onRenameFile={handleRenameFile}
              onMoveFiles={handleMoveFiles}
              onCopyFile={handleCopyFile}
              onToggleFavorite={handleToggleFavorite}
              onToggleProtect={handleToggleProtect}
              onTrashFiles={handleTrashFiles}
              onRestoreFiles={handleRestoreFiles}
              onPermanentDeleteFiles={handlePermanentDeleteFiles}
              onEmptyTrash={handleEmptyTrash}
              onDownloadFile={handleDownload}
              onOpenMedia={handleOpenMedia}
              onOpenUpload={() => setUploadModalOpen(true)}
              onRequireVault={() => setActiveNav('vault')}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (5 Primary Items, <= 64px height) */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md grid grid-cols-5 items-center px-1">
        <button
          type="button"
          onClick={() => setActiveNav('dashboard')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeNav === 'dashboard' ? 'text-[#2563EB]' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Home className="h-5 w-5" />
          <span className="text-[10px] font-medium mt-0.5">{t.nav.home}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('files')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeNav === 'files' || activeNav === 'folders' || activeNav === 'documents'
              ? 'text-[#2563EB]'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <FolderOpen className="h-5 w-5" />
          <span className="text-[10px] font-medium mt-0.5">{t.nav.files}</span>
        </button>

        <button
          type="button"
          onClick={() => setUploadModalOpen(true)}
          className="flex items-center justify-center"
          aria-label={t.nav.upload}
        >
          <span className="h-11 w-11 rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#6366F1] text-white flex items-center justify-center shadow-md active:scale-95 transition-transform">
            <Plus className="h-5 w-5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('photos')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeNav === 'photos' || activeNav === 'videos' || activeNav === 'vault'
              ? 'text-[#2563EB]'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <ImageIcon className="h-5 w-5" />
          <span className="text-[10px] font-medium mt-0.5">{t.nav.gallery}</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveNav('settings')}
          className={`flex flex-col items-center justify-center min-h-[44px] ${
            activeNav === 'settings' ? 'text-[#2563EB]' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <UserIcon className="h-5 w-5" />
          <span className="text-[10px] font-medium mt-0.5">{t.nav.profile}</span>
        </button>
      </nav>

      {/* Interactive Upload Modal */}
      <UploadModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        lang={lang}
        folders={folders}
        currentFolderId={currentFolderId}
        queue={uploadQueue}
        onEnqueueFiles={handleEnqueueFiles}
        onCancelItem={(localId) => {
          const ctrl = uploadControllers.current.get(localId);
          ctrl?.abort();
          const target = uploadQueue.find((q) => q.localId === localId);
          if (target?.uploadId) void abortServerUpload(target.uploadId);
          setUploadQueue((prev) => prev.filter((q) => q.localId !== localId));
        }}
        onRetryItem={(localId) => {
          const target = uploadQueue.find((q) => q.localId === localId);
          if (target) void processUploadItem(target);
        }}
        onPauseResumeItem={(localId) => {
          const target = uploadQueue.find((q) => q.localId === localId);
          if (!target) return;
          if (target.status === 'uploading') {
            uploadControllers.current.get(localId)?.abort();
            setUploadQueue((prev) =>
              prev.map((q) => (q.localId === localId ? { ...q, status: 'paused' } : q))
            );
          } else if (target.status === 'paused') {
            void processUploadItem(target, true);
          }
        }}
        onConfirmDuplicate={(localId, uploadAnyway) => {
          const target = uploadQueue.find((q) => q.localId === localId);
          if (!target) return;
          if (!uploadAnyway) {
            setUploadQueue((prev) => prev.filter((q) => q.localId !== localId));
          } else {
            void processUploadItem(target, true);
          }
        }}
        onClearCompleted={() =>
          setUploadQueue((prev) => prev.filter((q) => q.status !== 'completed'))
        }
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SimpanKuApp />
    </ErrorBoundary>
  );
}
