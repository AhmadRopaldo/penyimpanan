export type LanguageCode = 'id' | 'en';
export type ThemeMode = 'light' | 'dark';
export type FileCategory = 'photo' | 'video' | 'document' | 'other';

export type NavSection =
  | 'dashboard'
  | 'files'
  | 'photos'
  | 'videos'
  | 'documents'
  | 'folders'
  | 'favorites'
  | 'vault'
  | 'trash'
  | 'settings';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  language: LanguageCode;
  theme: ThemeMode;
  autoLockMinutes: number;
  trashRetentionDays: number;
  notificationsEnabled: boolean;
  quotaBytes: number;
  usedBytes: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface FolderItem {
  id: string;
  ownerId: string;
  name: string;
  parentId: string;
  isVault: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CloudFileItem {
  id: string;
  ownerId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: FileCategory;
  folderId: string;
  albumId: string;
  isFavorite: boolean;
  isProtected: boolean;
  isTrashed: boolean;
  trashedAtMs: number;
  sha256: string;
  durationSec: number;
  lastPlaybackSec: number;
  width: number;
  height: number;
  hasThumbnail: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface AlbumItem {
  id: string;
  ownerId: string;
  name: string;
  mediaType: 'photo' | 'video';
  coverFileId: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NotificationItem {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  kind: 'upload' | 'security' | 'storage' | 'system';
  isRead: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface SecurityLogItem {
  id: string;
  ownerId: string;
  event: string;
  outcome: 'success' | 'blocked' | 'warning';
  details: string;
  device: string;
  createdAt: unknown;
}

export interface UserSessionItem {
  id: string;
  ownerId: string;
  deviceName: string;
  platform: string;
  isRevoked: boolean;
  lastActiveAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface VaultStatus {
  configured: boolean;
  totpEnabled: boolean;
  failedAttempts: number;
  maxAttempts: number;
  lockedUntilMs: number;
  autoLockMinutes: number;
  unlocked: boolean;
  expiresAtMs: number;
}

export interface UploadQueueItem {
  localId: string;
  file: File;
  folderId: string;
  albumId: string;
  isProtected: boolean;
  progress: number;
  uploadedBytes: number;
  totalBytes: number;
  status: 'queued' | 'hashing' | 'uploading' | 'paused' | 'completed' | 'error' | 'duplicate';
  errorMessage?: string;
  uploadId?: string;
  sha256?: string;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'error' | 'info' | 'warning';
}
