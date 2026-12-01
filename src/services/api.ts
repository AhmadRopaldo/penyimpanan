import { auth } from '../firebase';
import type { FileCategory, VaultStatus } from '../types';

// In-memory only Layer-2 Vault Authorization Token (never persisted to localStorage/sessionStorage)
let memoryVaultToken = '';
let memoryVaultExpiresAtMs = 0;

export function getMemoryVaultToken(): string {
  if (!memoryVaultToken || Date.now() > memoryVaultExpiresAtMs) {
    memoryVaultToken = '';
    memoryVaultExpiresAtMs = 0;
    return '';
  }
  return memoryVaultToken;
}

export function setMemoryVaultToken(token: string, expiresAtMs: number): void {
  memoryVaultToken = token;
  memoryVaultExpiresAtMs = expiresAtMs;
}

export function clearMemoryVaultToken(): void {
  memoryVaultToken = '';
  memoryVaultExpiresAtMs = 0;
}

async function getAuthHeaders(includeVault = false): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('NOT_AUTHENTICATED');
  const idToken = await user.getIdToken();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (includeVault) {
    const vt = getMemoryVaultToken();
    if (vt) headers['X-Vault-Token'] = vt;
  }
  return headers;
}

async function apiJson<T>(url: string, options: RequestInit = {}, includeVault = true): Promise<T> {
  const authHeaders = await getAuthHeaders(includeVault);
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { message?: string; error?: string }).message || (data as { error?: string }).error || `HTTP_${res.status}`) as Error & {
      code?: string;
      status?: number;
      payload?: Record<string, unknown>;
    };
    err.code = (data as { error?: string }).error;
    err.status = res.status;
    err.payload = data as Record<string, unknown>;
    throw err;
  }
  return data as T;
}

// --- Vault Security API ---
export async function fetchVaultStatus(): Promise<VaultStatus> {
  return apiJson<VaultStatus>('/api/vault/status', { method: 'GET' }, true);
}

export async function setupVaultPin(pin: string, autoLockMinutes: number): Promise<{
  recoveryCode: string;
  vaultToken: string;
  expiresAtMs: number;
}> {
  const res = await apiJson<{ recoveryCode: string; vaultToken: string; expiresAtMs: number }>(
    '/api/vault/setup',
    {
      method: 'POST',
      body: JSON.stringify({ pin, autoLockMinutes }),
    },
    false
  );
  setMemoryVaultToken(res.vaultToken, res.expiresAtMs);
  return res;
}

export async function verifyVaultCode(
  mode: 'pin' | 'totp',
  code: string,
  autoLockMinutes: number
): Promise<{ unlocked: boolean; vaultToken: string; expiresAtMs: number }> {
  const res = await apiJson<{ unlocked: boolean; vaultToken: string; expiresAtMs: number }>(
    '/api/vault/verify',
    {
      method: 'POST',
      body: JSON.stringify({ mode, code, autoLockMinutes }),
    },
    false
  );
  setMemoryVaultToken(res.vaultToken, res.expiresAtMs);
  return res;
}

export async function changeVaultPin(currentPin: string, newPin: string): Promise<{
  recoveryCode: string;
  vaultToken: string;
  expiresAtMs: number;
}> {
  const res = await apiJson<{ recoveryCode: string; vaultToken: string; expiresAtMs: number }>(
    '/api/vault/change-pin',
    {
      method: 'POST',
      body: JSON.stringify({ currentPin, newPin }),
    },
    true
  );
  setMemoryVaultToken(res.vaultToken, res.expiresAtMs);
  return res;
}

export async function recoverVaultPin(recoveryCode: string, newPin: string): Promise<{
  recoveryCode: string;
  vaultToken: string;
  expiresAtMs: number;
}> {
  const res = await apiJson<{ recoveryCode: string; vaultToken: string; expiresAtMs: number }>(
    '/api/vault/recover',
    {
      method: 'POST',
      body: JSON.stringify({ recoveryCode, newPin }),
    },
    false
  );
  setMemoryVaultToken(res.vaultToken, res.expiresAtMs);
  return res;
}

export async function setupVaultTotp(): Promise<{
  secretBase32: string;
  otpauthUri: string;
  qrDataUrl: string;
}> {
  return apiJson('/api/vault/totp/setup', { method: 'POST', body: '{}' }, true);
}

export async function confirmVaultTotp(code: string): Promise<{ totpEnabled: boolean }> {
  return apiJson('/api/vault/totp/confirm', { method: 'POST', body: JSON.stringify({ code }) }, true);
}

export async function disableVaultTotp(): Promise<{ totpEnabled: boolean }> {
  return apiJson('/api/vault/totp/disable', { method: 'POST', body: '{}' }, true);
}

export async function lockVaultServer(): Promise<void> {
  try {
    await apiJson('/api/vault/lock', { method: 'POST', body: '{}' }, true);
  } finally {
    clearMemoryVaultToken();
  }
}

// --- Client-Side Hashing & Thumbnail Generation ---
export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function checkDuplicateHash(sha256: string): Promise<{
  duplicate: boolean;
  existingFile: { fileId: string; name: string; sizeBytes: number } | null;
}> {
  return apiJson('/api/upload/check-duplicate', {
    method: 'POST',
    body: JSON.stringify({ sha256 }),
  });
}

export async function extractMediaMetaAndThumbnail(file: File): Promise<{
  thumbnailBlob: Blob | null;
  width: number;
  height: number;
  durationSec: number;
}> {
  if (file.type.startsWith('image/')) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const width = img.naturalWidth || 0;
        const height = img.naturalHeight || 0;
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(width || 1, height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => {
              URL.revokeObjectURL(url);
              resolve({ thumbnailBlob: blob, width, height, durationSec: 0 });
            },
            'image/jpeg',
            0.8
          );
        } else {
          URL.revokeObjectURL(url);
          resolve({ thumbnailBlob: null, width, height, durationSec: 0 });
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ thumbnailBlob: null, width: 0, height: 0, durationSec: 0 });
      };
      img.src = url;
    });
  }

  if (file.type.startsWith('video/')) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      let resolved = false;
      const done = (thumb: Blob | null, w: number, h: number, d: number) => {
        if (resolved) return;
        resolved = true;
        URL.revokeObjectURL(url);
        resolve({ thumbnailBlob: thumb, width: w, height: h, durationSec: d });
      };
      video.onloadeddata = () => {
        const targetSeek = Math.min(1.5, (video.duration || 0) * 0.25);
        video.currentTime = Number.isFinite(targetSeek) ? targetSeek : 0;
      };
      video.onseeked = () => {
        const width = video.videoWidth || 0;
        const height = video.videoHeight || 0;
        const durationSec = Number.isFinite(video.duration) ? Math.round(video.duration) : 0;
        const maxSide = 480;
        const scale = Math.min(1, maxSide / Math.max(width || 1, height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d');
        if (ctx && width > 0) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => done(blob, width, height, durationSec),
            'image/jpeg',
            0.8
          );
        } else {
          done(null, width, height, durationSec);
        }
      };
      video.onerror = () => done(null, 0, 0, 0);
      setTimeout(() => done(null, video.videoWidth || 0, video.videoHeight || 0, Math.round(video.duration || 0)), 4000);
      video.src = url;
    });
  }

  return { thumbnailBlob: null, width: 0, height: 0, durationSec: 0 };
}

// --- Real Resumable Chunked Upload ---
export interface ResumableUploadResult {
  fileId: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  category: FileCategory;
  isProtected: boolean;
  hasThumbnail: boolean;
}

export async function uploadFileResumable(params: {
  file: File;
  quotaBytes: number;
  isProtected: boolean;
  existingUploadId?: string;
  signal?: AbortSignal;
  onProgress: (uploadedBytes: number, totalBytes: number, uploadId: string) => void;
}): Promise<ResumableUploadResult> {
  const { file, quotaBytes, isProtected, existingUploadId, signal, onProgress } = params;
  let uploadId = existingUploadId || '';
  let chunkSize = 2 * 1024 * 1024;
  let offset = 0;

  if (uploadId) {
    try {
      const status = await apiJson<{ uploadId: string; receivedBytes: number; chunkSize: number }>(
        `/api/upload/status/${uploadId}`,
        { method: 'GET' },
        false
      );
      offset = status.receivedBytes;
      chunkSize = status.chunkSize;
    } catch {
      uploadId = '';
    }
  }

  if (!uploadId) {
    const init = await apiJson<{ uploadId: string; chunkSize: number }>(
      '/api/upload/init',
      {
        method: 'POST',
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          quotaBytes,
          isProtected,
        }),
      },
      false
    );
    uploadId = init.uploadId;
    chunkSize = init.chunkSize;
    offset = 0;
  }

  onProgress(offset, file.size, uploadId);

  while (offset < file.size) {
    if (signal?.aborted) {
      throw new DOMException('Upload aborted', 'AbortError');
    }
    const end = Math.min(offset + chunkSize, file.size);
    const slice = file.slice(offset, end);
    const headers = await getAuthHeaders(false);

    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const formData = new FormData();
      formData.append('chunk', slice, file.name);

      const abortHandler = () => xhr.abort();
      signal?.addEventListener('abort', abortHandler, { once: true });

      xhr.open('PUT', `/api/upload/chunk/${uploadId}?offset=${offset}`);
      xhr.setRequestHeader('Authorization', headers.Authorization);

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable) {
          onProgress(Math.min(file.size, offset + ev.loaded), file.size, uploadId);
        }
      };

      xhr.onload = () => {
        signal?.removeEventListener('abort', abortHandler);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Chunk upload failed (${xhr.status})`));
        }
      };
      xhr.onerror = () => {
        signal?.removeEventListener('abort', abortHandler);
        reject(new Error('Network error during chunk upload'));
      };
      xhr.onabort = () => {
        signal?.removeEventListener('abort', abortHandler);
        reject(new DOMException('Upload aborted', 'AbortError'));
      };
      xhr.send(formData);
    });

    offset = end;
    onProgress(offset, file.size, uploadId);
  }

  const { thumbnailBlob } = await extractMediaMetaAndThumbnail(file);
  const completeForm = new FormData();
  if (thumbnailBlob) {
    completeForm.append('thumbnail', thumbnailBlob, 'thumb.jpg');
  }
  const headers = await getAuthHeaders(false);
  const completeRes = await fetch(`/api/upload/complete/${uploadId}`, {
    method: 'POST',
    headers: { Authorization: headers.Authorization },
    body: completeForm,
    signal,
  });
  const completeData = await completeRes.json().catch(() => ({}));
  if (!completeRes.ok) {
    throw new Error((completeData as { error?: string }).error || 'Upload completion failed');
  }
  return completeData as ResumableUploadResult;
}

export async function abortServerUpload(uploadId: string): Promise<void> {
  try {
    await apiJson(`/api/upload/${uploadId}`, { method: 'DELETE' }, false);
  } catch {
    // Ignore cleanup errors
  }
}

// --- Protected Media Fetching & Streaming ---
export async function fetchProtectedBlobUrl(fileId: string, thumbnail = false): Promise<string> {
  const headers = await getAuthHeaders(true);
  const endpoint = thumbnail ? `/api/media/${fileId}/thumbnail` : `/api/media/${fileId}`;
  const res = await fetch(endpoint, { headers, cache: 'no-store' });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    const err = new Error((errBody as { error?: string }).error || `HTTP_${res.status}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function mintMediaStreamUrl(fileId: string): Promise<string> {
  const { ticket } = await apiJson<{ ticket: string }>(`/api/media/${fileId}/ticket`, {
    method: 'POST',
    body: '{}',
  });
  return `/api/media/${fileId}/stream?ticket=${encodeURIComponent(ticket)}`;
}

export async function downloadProtectedFile(fileId: string, fileName: string): Promise<void> {
  const headers = await getAuthHeaders(true);
  const res = await fetch(`/api/media/${fileId}?download=1`, { headers, cache: 'no-store' });
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error((errBody as { error?: string }).error || `HTTP_${res.status}`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function updateServerFileProtection(fileId: string, isProtected: boolean): Promise<void> {
  await apiJson(`/api/media/${fileId}/protection`, {
    method: 'POST',
    body: JSON.stringify({ isProtected }),
  });
}

export async function deleteServerMedia(fileId: string): Promise<void> {
  await apiJson(`/api/media/${fileId}`, { method: 'DELETE' }, false);
}
