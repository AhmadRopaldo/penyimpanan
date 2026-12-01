import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import helmet from 'helmet';
import multer from 'multer';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';

dotenv.config();

const ROOT_DIR = process.cwd();
const CONFIG_PATH = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) as {
  projectId: string;
  storageBucket?: string;
};

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const PORT = Number(process.env.PORT || 3000);
const MAX_QUOTA_BYTES = Number(process.env.MAX_STORAGE_QUOTA_BYTES || 1099511627776); // 1 TB
const VAULT_TOKEN_SECRET =
  process.env.VAULT_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
const STORAGE_ENCRYPTION_KEY_HEX = process.env.STORAGE_ENCRYPTION_KEY || '';
const STORAGE_KEY: Buffer | null =
  /^[a-fA-F0-9]{64}$/.test(STORAGE_ENCRYPTION_KEY_HEX)
    ? Buffer.from(STORAGE_ENCRYPTION_KEY_HEX, 'hex')
    : null;

const SERVER_DATA_DIR = path.resolve(ROOT_DIR, 'server_data');
const STORAGE_VAULT_DIR = path.resolve(ROOT_DIR, 'storage_vault');
const TMP_UPLOAD_DIR = path.resolve(SERVER_DATA_DIR, 'tmp_uploads');
const SECURITY_STORE_PATH = path.resolve(SERVER_DATA_DIR, 'security_store.json');
const FILE_INDEX_PATH = path.resolve(SERVER_DATA_DIR, 'file_index.json');

fs.mkdirSync(SERVER_DATA_DIR, { recursive: true });
fs.mkdirSync(STORAGE_VAULT_DIR, { recursive: true });
fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true });

// --- Safe Path Confinement ---
function resolveSafePath(baseDir: string, ...segments: string[]): string {
  for (const seg of segments) {
    if (!seg || seg.includes('..') || seg.includes('/') || seg.includes('\\') || seg.includes('\0')) {
      throw new Error('INVALID_PATH_SEGMENT');
    }
  }
  const resolved = path.resolve(baseDir, ...segments);
  const normalizedBase = baseDir.endsWith(path.sep) ? baseDir : baseDir + path.sep;
  if (!resolved.startsWith(normalizedBase)) {
    throw new Error('PATH_TRAVERSAL_BLOCKED');
  }
  return resolved;
}

function isValidSafeId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

// --- Data Structures & Persistence ---
interface UserVaultSecurity {
  uid: string;
  pinHash: string;
  pinSalt: string;
  totpSecret: string;
  totpPendingSecret: string;
  totpEnabled: boolean;
  recoveryCodeHash: string;
  recoveryCodeSalt: string;
  failedAttempts: number;
  lockedUntilMs: number;
  autoLockMinutes: number;
  updatedAtMs: number;
}

interface StoredFileRecord {
  fileId: string;
  ownerId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: 'photo' | 'video' | 'document' | 'other';
  isProtected: boolean;
  sha256: string;
  hasThumbnail: boolean;
  encrypted: boolean;
  ivHex: string;
  createdAtMs: number;
}

interface ActiveVaultSession {
  sessionId: string;
  uid: string;
  expiresAtMs: number;
  revoked: boolean;
}

interface PendingUploadSession {
  uploadId: string;
  ownerId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: 'photo' | 'video' | 'document' | 'other';
  isProtected: boolean;
  chunkSize: number;
  receivedBytes: number;
  tempFilePath: string;
  createdAtMs: number;
}

const activeVaultSessions = new Map<string, ActiveVaultSession>();
const pendingUploads = new Map<string, PendingUploadSession>();

function readJsonStore<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonStore(filePath: string, data: unknown): Promise<void> {
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fsp.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  await fsp.rename(tmpPath, filePath);
}

let securityStore: Record<string, UserVaultSecurity> = readJsonStore(SECURITY_STORE_PATH, {});
let fileIndex: Record<string, StoredFileRecord> = readJsonStore(FILE_INDEX_PATH, {});

// --- Crypto Helpers ---
function hashSecret(secret: string, salt?: string): { hash: string; salt: string } {
  const usedSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, usedSalt, 64).toString('hex');
  return { hash: derived, salt: usedSalt };
}

function verifySecret(secret: string, storedHash: string, storedSalt: string): boolean {
  if (!storedHash || !storedSalt) return false;
  const candidate = crypto.scryptSync(secret, storedSalt, 64);
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function generateRecoveryCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const bytes = crypto.randomBytes(12);
  for (let i = 0; i < 12; i++) {
    code += chars[bytes[i] % chars.length];
    if (i === 3 || i === 7) code += '-';
  }
  return code;
}

function signHmacToken(payload: object): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', VAULT_TOKEN_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyHmacToken<T>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [data, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', VAULT_TOKEN_SECRET)
      .update(data)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    return JSON.parse(Buffer.from(data, 'base64url').toString('utf-8')) as T;
  } catch {
    return null;
  }
}

interface VaultTokenPayload {
  uid: string;
  sessionId: string;
  exp: number;
  kind: 'vault';
}

interface MediaTicketPayload {
  uid: string;
  fileId: string;
  sessionId: string;
  exp: number;
  kind: 'media_ticket';
}

function createVaultSession(uid: string, minutes: number): {
  vaultToken: string;
  sessionId: string;
  expiresAtMs: number;
} {
  const sessionId = crypto.randomUUID();
  const clampedMin = Math.max(1, Math.min(60, minutes || 5));
  const expiresAtMs = Date.now() + clampedMin * 60 * 1000;
  activeVaultSessions.set(sessionId, {
    sessionId,
    uid,
    expiresAtMs,
    revoked: false,
  });
  const vaultToken = signHmacToken({
    uid,
    sessionId,
    exp: expiresAtMs,
    kind: 'vault',
  } satisfies VaultTokenPayload);
  return { vaultToken, sessionId, expiresAtMs };
}

function validateVaultToken(token: string | undefined, expectedUid: string): ActiveVaultSession | null {
  if (!token) return null;
  const payload = verifyHmacToken<VaultTokenPayload>(token);
  if (!payload || payload.kind !== 'vault') return null;
  if (payload.uid !== expectedUid) return null;
  if (Date.now() > payload.exp) return null;
  const session = activeVaultSessions.get(payload.sessionId);
  if (!session || session.revoked || session.uid !== expectedUid || Date.now() > session.expiresAtMs) {
    return null;
  }
  return session;
}

// --- File Type Validation & Magic Byte Checks ---
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.sh', '.msi', '.vbs', '.js', '.mjs', '.cjs',
  '.php', '.py', '.rb', '.pl', '.html', '.htm', '.svg', '.scr', '.com', '.pif',
]);

function isAllowedUpload(fileName: string, mimeType: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) return false;
  if (mimeType === 'image/svg+xml' || mimeType === 'text/html') return false;
  return true;
}

function inferCategory(mimeType: string, fileName: string): 'photo' | 'video' | 'document' | 'other' {
  const ext = path.extname(fileName).toLowerCase();
  if (mimeType.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.heic', '.heif'].includes(ext)) {
    return 'photo';
  }
  if (mimeType.startsWith('video/') || ['.mp4', '.mov', '.webm', '.mkv'].includes(ext)) {
    return 'video';
  }
  if (
    mimeType === 'application/pdf' ||
    mimeType.startsWith('text/') ||
    mimeType.includes('document') ||
    mimeType.includes('sheet') ||
    mimeType.includes('presentation') ||
    ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.csv', '.md'].includes(ext)
  ) {
    return 'document';
  }
  return 'other';
}

function aesCtrTransformBuffer(buf: Buffer, iv: Buffer, offset = 0): Buffer {
  if (!STORAGE_KEY) return buf;
  // Advance 128-bit counter by floor(offset / 16) blocks for random-access Range streaming
  const blockIndex = Math.floor(offset / 16);
  const blockOffset = offset % 16;
  const counter = Buffer.from(iv);
  let carry = blockIndex;
  for (let i = 15; i >= 0 && carry > 0; i--) {
    const sum = counter[i] + (carry & 0xff);
    counter[i] = sum & 0xff;
    carry = Math.floor(carry / 256) + (sum >> 8);
  }
  const cipher = crypto.createCipheriv('aes-256-ctr', STORAGE_KEY, counter);
  if (blockOffset > 0) {
    cipher.update(Buffer.alloc(blockOffset));
  }
  return Buffer.concat([cipher.update(buf), cipher.final()]);
}

// --- Express App Setup ---
const app = express();
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    frameguard: false, // Required for AI Studio iframe preview
  })
);
app.use(express.json({ limit: '2mb' }));

const vaultAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'RATE_LIMIT_EXCEEDED', message: 'Too many verification attempts. Please try again later.' },
});

const uploadChunkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1200,
  standardHeaders: true,
  legacyHeaders: false,
});

const chunkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
});

interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing bearer token' });
      return;
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!isValidSafeId(decoded.uid)) {
      res.status(401).json({ error: 'INVALID_UID' });
      return;
    }
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'INVALID_TOKEN', message: 'Authentication token invalid or expired' });
  }
}

function requireVerifiedEmail(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user?.email_verified) {
    res.status(403).json({
      error: 'EMAIL_NOT_VERIFIED',
      message: 'Please verify your email address before accessing cloud vault operations.',
    });
    return;
  }
  next();
}

// --- Health Check ---
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    encryptedAtRest: Boolean(STORAGE_KEY),
    maxQuotaBytes: MAX_QUOTA_BYTES,
  });
});

// --- Layer-2 Private Vault Routes ---
app.get('/api/vault/status', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  const vaultTokenHeader = req.headers['x-vault-token'];
  const tokenStr = Array.isArray(vaultTokenHeader) ? vaultTokenHeader[0] : vaultTokenHeader;
  const activeSession = validateVaultToken(tokenStr, uid);

  res.json({
    configured: Boolean(record?.pinHash),
    totpEnabled: Boolean(record?.totpEnabled),
    failedAttempts: record?.failedAttempts || 0,
    maxAttempts: 5,
    lockedUntilMs: record?.lockedUntilMs || 0,
    autoLockMinutes: record?.autoLockMinutes || 5,
    unlocked: Boolean(activeSession),
    expiresAtMs: activeSession?.expiresAtMs || 0,
  });
});

app.post('/api/vault/setup', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const { pin, autoLockMinutes } = req.body as { pin?: string; autoLockMinutes?: number };
  if (typeof pin !== 'string' || !/^\d{6}$/.test(pin)) {
    res.status(400).json({ error: 'INVALID_PIN', message: 'PIN must be exactly 6 digits.' });
    return;
  }
  if (securityStore[uid]?.pinHash) {
    res.status(409).json({ error: 'ALREADY_CONFIGURED', message: 'Vault PIN already configured. Use change-pin or recover.' });
    return;
  }

  const { hash: pinHash, salt: pinSalt } = hashSecret(pin);
  const recoveryCode = generateRecoveryCode();
  const { hash: recoveryCodeHash, salt: recoveryCodeSalt } = hashSecret(recoveryCode);
  const lockMin = Math.max(1, Math.min(60, Number(autoLockMinutes) || 5));

  securityStore[uid] = {
    uid,
    pinHash,
    pinSalt,
    totpSecret: '',
    totpPendingSecret: '',
    totpEnabled: false,
    recoveryCodeHash,
    recoveryCodeSalt,
    failedAttempts: 0,
    lockedUntilMs: 0,
    autoLockMinutes: lockMin,
    updatedAtMs: Date.now(),
  };
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);

  const session = createVaultSession(uid, lockMin);
  res.json({
    configured: true,
    recoveryCode,
    ...session,
  });
});

app.post('/api/vault/verify', vaultAuthLimiter, requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  if (!record?.pinHash) {
    res.status(404).json({ error: 'VAULT_NOT_CONFIGURED' });
    return;
  }
  if (record.lockedUntilMs && Date.now() < record.lockedUntilMs) {
    res.status(423).json({
      error: 'VAULT_LOCKED_OUT',
      lockedUntilMs: record.lockedUntilMs,
      remainingSec: Math.ceil((record.lockedUntilMs - Date.now()) / 1000),
    });
    return;
  }

  const { mode, code, autoLockMinutes } = req.body as {
    mode?: 'pin' | 'totp';
    code?: string;
    autoLockMinutes?: number;
  };
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'INVALID_CODE_FORMAT' });
    return;
  }

  let verified = false;
  if (mode === 'totp') {
    if (!record.totpEnabled || !record.totpSecret) {
      res.status(400).json({ error: 'TOTP_NOT_ENABLED' });
      return;
    }
    const totp = new OTPAuth.TOTP({
      issuer: 'Simpan-Ku',
      label: req.user?.email || uid,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(record.totpSecret),
    });
    const delta = totp.validate({ token: code, window: 1 });
    verified = delta !== null;
  } else {
    verified = verifySecret(code, record.pinHash, record.pinSalt);
  }

  if (!verified) {
    record.failedAttempts = (record.failedAttempts || 0) + 1;
    if (record.failedAttempts >= 5) {
      record.lockedUntilMs = Date.now() + 5 * 60 * 1000;
    }
    record.updatedAtMs = Date.now();
    await writeJsonStore(SECURITY_STORE_PATH, securityStore);
    res.status(401).json({
      error: 'INVALID_VERIFICATION',
      failedAttempts: record.failedAttempts,
      maxAttempts: 5,
      lockedUntilMs: record.lockedUntilMs,
    });
    return;
  }

  record.failedAttempts = 0;
  record.lockedUntilMs = 0;
  if (typeof autoLockMinutes === 'number' && autoLockMinutes >= 1 && autoLockMinutes <= 60) {
    record.autoLockMinutes = autoLockMinutes;
  }
  record.updatedAtMs = Date.now();
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);

  const session = createVaultSession(uid, record.autoLockMinutes);
  res.json({
    unlocked: true,
    ...session,
  });
});

app.post('/api/vault/change-pin', vaultAuthLimiter, requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  if (!record?.pinHash) {
    res.status(404).json({ error: 'VAULT_NOT_CONFIGURED' });
    return;
  }
  const { currentPin, newPin } = req.body as { currentPin?: string; newPin?: string };
  if (typeof currentPin !== 'string' || typeof newPin !== 'string' || !/^\d{6}$/.test(newPin)) {
    res.status(400).json({ error: 'INVALID_PIN' });
    return;
  }
  if (!verifySecret(currentPin, record.pinHash, record.pinSalt)) {
    res.status(401).json({ error: 'INVALID_CURRENT_PIN' });
    return;
  }
  const { hash: pinHash, salt: pinSalt } = hashSecret(newPin);
  const recoveryCode = generateRecoveryCode();
  const { hash: recoveryCodeHash, salt: recoveryCodeSalt } = hashSecret(recoveryCode);

  record.pinHash = pinHash;
  record.pinSalt = pinSalt;
  record.recoveryCodeHash = recoveryCodeHash;
  record.recoveryCodeSalt = recoveryCodeSalt;
  record.failedAttempts = 0;
  record.lockedUntilMs = 0;
  record.updatedAtMs = Date.now();
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);

  const session = createVaultSession(uid, record.autoLockMinutes);
  res.json({ updated: true, recoveryCode, ...session });
});

app.post('/api/vault/recover', vaultAuthLimiter, requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  if (!record?.recoveryCodeHash) {
    res.status(404).json({ error: 'RECOVERY_NOT_AVAILABLE' });
    return;
  }
  const { recoveryCode, newPin } = req.body as { recoveryCode?: string; newPin?: string };
  if (typeof recoveryCode !== 'string' || typeof newPin !== 'string' || !/^\d{6}$/.test(newPin)) {
    res.status(400).json({ error: 'INVALID_INPUT' });
    return;
  }
  const normalizedCode = recoveryCode.trim().toUpperCase();
  if (!verifySecret(normalizedCode, record.recoveryCodeHash, record.recoveryCodeSalt)) {
    res.status(401).json({ error: 'INVALID_RECOVERY_CODE' });
    return;
  }

  const { hash: pinHash, salt: pinSalt } = hashSecret(newPin);
  const nextRecoveryCode = generateRecoveryCode();
  const { hash: nextHash, salt: nextSalt } = hashSecret(nextRecoveryCode);

  record.pinHash = pinHash;
  record.pinSalt = pinSalt;
  record.recoveryCodeHash = nextHash;
  record.recoveryCodeSalt = nextSalt;
  record.failedAttempts = 0;
  record.lockedUntilMs = 0;
  record.updatedAtMs = Date.now();
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);

  const session = createVaultSession(uid, record.autoLockMinutes);
  res.json({ recovered: true, recoveryCode: nextRecoveryCode, ...session });
});

app.post('/api/vault/totp/setup', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  if (!record?.pinHash) {
    res.status(400).json({ error: 'CONFIGURE_PIN_FIRST' });
    return;
  }
  const tokenHeader = req.headers['x-vault-token'];
  const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
  if (!validateVaultToken(tokenStr, uid)) {
    res.status(403).json({ error: 'VAULT_UNLOCK_REQUIRED' });
    return;
  }

  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: 'Simpan-Ku',
    label: req.user?.email || uid,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  record.totpPendingSecret = secret.base32;
  record.updatedAtMs = Date.now();
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);

  const otpauthUri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });
  res.json({
    secretBase32: secret.base32,
    otpauthUri,
    qrDataUrl,
  });
});

app.post('/api/vault/totp/confirm', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  if (!record?.totpPendingSecret) {
    res.status(400).json({ error: 'NO_PENDING_TOTP' });
    return;
  }
  const { code } = req.body as { code?: string };
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'INVALID_CODE' });
    return;
  }
  const totp = new OTPAuth.TOTP({
    issuer: 'Simpan-Ku',
    label: req.user?.email || uid,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(record.totpPendingSecret),
  });
  if (totp.validate({ token: code, window: 1 }) === null) {
    res.status(401).json({ error: 'INVALID_TOTP_CODE' });
    return;
  }
  record.totpSecret = record.totpPendingSecret;
  record.totpPendingSecret = '';
  record.totpEnabled = true;
  record.updatedAtMs = Date.now();
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);

  res.json({ totpEnabled: true });
});

app.post('/api/vault/totp/disable', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const record = securityStore[uid];
  if (!record) {
    res.status(404).json({ error: 'VAULT_NOT_CONFIGURED' });
    return;
  }
  const tokenHeader = req.headers['x-vault-token'];
  const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
  if (!validateVaultToken(tokenStr, uid)) {
    res.status(403).json({ error: 'VAULT_UNLOCK_REQUIRED' });
    return;
  }
  record.totpSecret = '';
  record.totpPendingSecret = '';
  record.totpEnabled = false;
  record.updatedAtMs = Date.now();
  await writeJsonStore(SECURITY_STORE_PATH, securityStore);
  res.json({ totpEnabled: false });
});

app.post('/api/vault/lock', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const tokenHeader = req.headers['x-vault-token'];
  const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
  const payload = tokenStr ? verifyHmacToken<VaultTokenPayload>(tokenStr) : null;
  if (payload && payload.uid === uid) {
    const sess = activeVaultSessions.get(payload.sessionId);
    if (sess) sess.revoked = true;
  }
  // Revoke all sessions belonging to uid for thorough manual lock
  for (const sess of activeVaultSessions.values()) {
    if (sess.uid === uid) {
      sess.revoked = true;
    }
  }
  res.json({ locked: true });
});

// --- Resumable Cloud Upload Routes ---
app.post('/api/upload/check-duplicate', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const { sha256 } = req.body as { sha256?: string };
  if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) {
    res.status(400).json({ error: 'INVALID_HASH' });
    return;
  }
  const match = Object.values(fileIndex).find((f) => f.ownerId === uid && f.sha256 === sha256);
  res.json({
    duplicate: Boolean(match),
    existingFile: match ? { fileId: match.fileId, name: match.name, sizeBytes: match.sizeBytes } : null,
  });
});

app.post('/api/upload/init', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const { name, mimeType, sizeBytes, quotaBytes, isProtected } = req.body as {
    name?: string;
    mimeType?: string;
    sizeBytes?: number;
    quotaBytes?: number;
    isProtected?: boolean;
  };

  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 255) {
    res.status(400).json({ error: 'INVALID_FILE_NAME' });
    return;
  }
  const safeName = path.basename(name.trim());
  const safeMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType.trim().slice(0, 128) : 'application/octet-stream';

  if (!isAllowedUpload(safeName, safeMime)) {
    res.status(400).json({
      error: 'BLOCKED_FILE_TYPE',
      message: 'Executable, script, and active HTML/SVG uploads are blocked for security.',
    });
    return;
  }
  if (typeof sizeBytes !== 'number' || !Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > 5 * 1024 * 1024 * 1024) {
    res.status(400).json({ error: 'INVALID_FILE_SIZE' });
    return;
  }

  const userUsedBytes = Object.values(fileIndex)
    .filter((f) => f.ownerId === uid)
    .reduce((sum, f) => sum + f.sizeBytes, 0);
  const effectiveQuota = Math.min(MAX_QUOTA_BYTES, Math.max(1048576, Number(quotaBytes) || 15 * 1024 * 1024 * 1024));
  if (userUsedBytes + sizeBytes > effectiveQuota) {
    res.status(413).json({
      error: 'QUOTA_EXCEEDED',
      usedBytes: userUsedBytes,
      quotaBytes: effectiveQuota,
    });
    return;
  }

  const uploadId = crypto.randomBytes(16).toString('hex');
  const tempFilePath = resolveSafePath(TMP_UPLOAD_DIR, `${uploadId}.part`);
  await fsp.writeFile(tempFilePath, Buffer.alloc(0));

  const category = inferCategory(safeMime, safeName);
  const protectMedia = isProtected !== undefined ? Boolean(isProtected) : (category === 'photo' || category === 'video');
  const chunkSize = 2 * 1024 * 1024; // 2 MB chunks

  pendingUploads.set(uploadId, {
    uploadId,
    ownerId: uid,
    name: safeName,
    mimeType: safeMime,
    sizeBytes,
    category,
    isProtected: protectMedia,
    chunkSize,
    receivedBytes: 0,
    tempFilePath,
    createdAtMs: Date.now(),
  });

  res.json({ uploadId, chunkSize, category, isProtected: protectMedia });
});

app.get('/api/upload/status/:uploadId', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const uploadId = String(req.params.uploadId || '');
  const session = pendingUploads.get(uploadId);
  if (!session || session.ownerId !== uid) {
    res.status(404).json({ error: 'UPLOAD_SESSION_NOT_FOUND' });
    return;
  }
  res.json({
    uploadId: session.uploadId,
    receivedBytes: session.receivedBytes,
    totalBytes: session.sizeBytes,
    chunkSize: session.chunkSize,
  });
});

app.put(
  '/api/upload/chunk/:uploadId',
  uploadChunkLimiter,
  requireAuth,
  requireVerifiedEmail,
  chunkUpload.single('chunk'),
  async (req: AuthenticatedRequest, res) => {
    const uid = req.user!.uid;
    const uploadId = String(req.params.uploadId || '');
    const session = pendingUploads.get(uploadId);
    if (!session || session.ownerId !== uid) {
      res.status(404).json({ error: 'UPLOAD_SESSION_NOT_FOUND' });
      return;
    }
    const offset = Number(req.query.offset);
    if (!Number.isInteger(offset) || offset < 0 || offset !== session.receivedBytes) {
      res.status(409).json({
        error: 'OFFSET_MISMATCH',
        expectedOffset: session.receivedBytes,
      });
      return;
    }
    const chunkBuf = req.file?.buffer;
    if (!chunkBuf || chunkBuf.length === 0) {
      res.status(400).json({ error: 'EMPTY_CHUNK' });
      return;
    }
    if (session.receivedBytes + chunkBuf.length > session.sizeBytes) {
      res.status(400).json({ error: 'CHUNK_OVERFLOW' });
      return;
    }

    await fsp.appendFile(session.tempFilePath, chunkBuf);
    session.receivedBytes += chunkBuf.length;

    res.json({
      uploadId,
      receivedBytes: session.receivedBytes,
      totalBytes: session.sizeBytes,
    });
  }
);

app.post(
  '/api/upload/complete/:uploadId',
  requireAuth,
  requireVerifiedEmail,
  chunkUpload.single('thumbnail'),
  async (req: AuthenticatedRequest, res) => {
    const uid = req.user!.uid;
    const uploadId = String(req.params.uploadId || '');
    const session = pendingUploads.get(uploadId);
    if (!session || session.ownerId !== uid) {
      res.status(404).json({ error: 'UPLOAD_SESSION_NOT_FOUND' });
      return;
    }
    if (session.receivedBytes !== session.sizeBytes) {
      res.status(400).json({
        error: 'INCOMPLETE_UPLOAD',
        receivedBytes: session.receivedBytes,
        totalBytes: session.sizeBytes,
      });
      return;
    }

    const fileId = crypto.randomBytes(16).toString('hex');
    const userDir = resolveSafePath(STORAGE_VAULT_DIR, uid);
    await fsp.mkdir(userDir, { recursive: true });
    const destPath = resolveSafePath(userDir, fileId);

    const fileBuffer = await fsp.readFile(session.tempFilePath);
    const sha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');

    // Basic magic-byte check to reject disguised PE/ELF executables
    if (fileBuffer.length >= 4) {
      const magic = fileBuffer.subarray(0, 4).toString('hex');
      if (magic.startsWith('4d5a') || magic === '7f454c46') {
        await fsp.rm(session.tempFilePath, { force: true });
        pendingUploads.delete(uploadId);
        res.status(400).json({ error: 'MALICIOUS_BINARY_SIGNATURE' });
        return;
      }
    }

    const iv = crypto.randomBytes(16);
    const encrypted = Boolean(STORAGE_KEY);
    const bytesToWrite = encrypted ? aesCtrTransformBuffer(fileBuffer, iv, 0) : fileBuffer;
    await fsp.writeFile(destPath, bytesToWrite);
    await fsp.rm(session.tempFilePath, { force: true });

    let hasThumbnail = false;
    if (req.file?.buffer && req.file.buffer.length > 0 && req.file.buffer.length <= 2 * 1024 * 1024) {
      const thumbPath = resolveSafePath(userDir, `${fileId}.thumb`);
      const thumbBytes = encrypted ? aesCtrTransformBuffer(req.file.buffer, iv, 0) : req.file.buffer;
      await fsp.writeFile(thumbPath, thumbBytes);
      hasThumbnail = true;
    }

    const record: StoredFileRecord = {
      fileId,
      ownerId: uid,
      name: session.name,
      mimeType: session.mimeType,
      sizeBytes: session.sizeBytes,
      category: session.category,
      isProtected: session.isProtected,
      sha256,
      hasThumbnail,
      encrypted,
      ivHex: iv.toString('hex'),
      createdAtMs: Date.now(),
    };
    fileIndex[fileId] = record;
    await writeJsonStore(FILE_INDEX_PATH, fileIndex);
    pendingUploads.delete(uploadId);

    res.json({
      fileId,
      sha256,
      sizeBytes: session.sizeBytes,
      mimeType: session.mimeType,
      category: session.category,
      isProtected: session.isProtected,
      hasThumbnail,
      encryptedAtRest: encrypted,
    });
  }
);

app.delete('/api/upload/:uploadId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const uploadId = String(req.params.uploadId || '');
  const session = pendingUploads.get(uploadId);
  if (session && session.ownerId === uid) {
    await fsp.rm(session.tempFilePath, { force: true });
    pendingUploads.delete(uploadId);
  }
  res.json({ aborted: true });
});

// --- Protected Media & Document Access Routes ---
function requiresVaultUnlock(record: StoredFileRecord): boolean {
  return record.isProtected || record.category === 'photo' || record.category === 'video';
}

app.get('/api/media/:fileId', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const fileId = String(req.params.fileId || '');
  if (!isValidSafeId(fileId)) {
    res.status(400).json({ error: 'INVALID_FILE_ID' });
    return;
  }
  const record = fileIndex[fileId];
  if (!record || record.ownerId !== uid) {
    res.status(404).json({ error: 'FILE_NOT_FOUND' });
    return;
  }

  if (requiresVaultUnlock(record)) {
    const tokenHeader = req.headers['x-vault-token'];
    const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
    if (!validateVaultToken(tokenStr, uid)) {
      res.status(403).json({ error: 'VAULT_LOCKED', message: 'Private Vault verification required.' });
      return;
    }
  }

  const filePath = resolveSafePath(STORAGE_VAULT_DIR, uid, fileId);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'STORAGE_OBJECT_MISSING' });
    return;
  }

  const raw = await fsp.readFile(filePath);
  const out = record.encrypted ? aesCtrTransformBuffer(raw, Buffer.from(record.ivHex, 'hex'), 0) : raw;

  const isDownload = req.query.download === '1';
  const safeInline = record.mimeType === 'application/pdf' || record.mimeType.startsWith('image/') || record.mimeType.startsWith('video/') || record.mimeType.startsWith('text/');
  const disposition = isDownload || !safeInline ? 'attachment' : 'inline';

  res.setHeader('Content-Type', record.mimeType);
  res.setHeader('Content-Length', String(out.length));
  res.setHeader('Content-Disposition', `${disposition}; filename*=UTF-8''${encodeURIComponent(record.name)}`);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(out);
});

app.get('/api/media/:fileId/thumbnail', requireAuth, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const fileId = String(req.params.fileId || '');
  if (!isValidSafeId(fileId)) {
    res.status(400).json({ error: 'INVALID_FILE_ID' });
    return;
  }
  const record = fileIndex[fileId];
  if (!record || record.ownerId !== uid) {
    res.status(404).json({ error: 'FILE_NOT_FOUND' });
    return;
  }
  if (requiresVaultUnlock(record)) {
    const tokenHeader = req.headers['x-vault-token'];
    const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
    if (!validateVaultToken(tokenStr, uid)) {
      res.status(403).json({ error: 'VAULT_LOCKED' });
      return;
    }
  }

  const thumbPath = resolveSafePath(STORAGE_VAULT_DIR, uid, `${fileId}.thumb`);
  const fallbackPath = resolveSafePath(STORAGE_VAULT_DIR, uid, fileId);
  const targetPath = fs.existsSync(thumbPath) ? thumbPath : (record.category === 'photo' && record.sizeBytes <= 8 * 1024 * 1024 ? fallbackPath : '');

  if (!targetPath || !fs.existsSync(targetPath)) {
    res.status(404).json({ error: 'THUMBNAIL_NOT_FOUND' });
    return;
  }

  const raw = await fsp.readFile(targetPath);
  const out = record.encrypted ? aesCtrTransformBuffer(raw, Buffer.from(record.ivHex, 'hex'), 0) : raw;

  res.setHeader('Content-Type', fs.existsSync(thumbPath) ? 'image/jpeg' : record.mimeType);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(out);
});

app.post('/api/media/:fileId/ticket', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const fileId = String(req.params.fileId || '');
  if (!isValidSafeId(fileId)) {
    res.status(400).json({ error: 'INVALID_FILE_ID' });
    return;
  }
  const record = fileIndex[fileId];
  if (!record || record.ownerId !== uid) {
    res.status(404).json({ error: 'FILE_NOT_FOUND' });
    return;
  }

  let sessionId = 'public_doc';
  if (requiresVaultUnlock(record)) {
    const tokenHeader = req.headers['x-vault-token'];
    const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
    const sess = validateVaultToken(tokenStr, uid);
    if (!sess) {
      res.status(403).json({ error: 'VAULT_LOCKED' });
      return;
    }
    sessionId = sess.sessionId;
  }

  const ticket = signHmacToken({
    uid,
    fileId,
    sessionId,
    exp: Date.now() + 5 * 60 * 1000,
    kind: 'media_ticket',
  } satisfies MediaTicketPayload);

  res.json({ ticket });
});

app.get('/api/media/:fileId/stream', async (req, res) => {
  const fileId = String(req.params.fileId || '');
  const ticketStr = typeof req.query.ticket === 'string' ? req.query.ticket : '';
  const payload = verifyHmacToken<MediaTicketPayload>(ticketStr);
  if (!payload || payload.kind !== 'media_ticket' || payload.fileId !== fileId || Date.now() > payload.exp) {
    res.status(403).json({ error: 'INVALID_OR_EXPIRED_TICKET' });
    return;
  }

  const record = fileIndex[fileId];
  if (!record || record.ownerId !== payload.uid) {
    res.status(404).json({ error: 'FILE_NOT_FOUND' });
    return;
  }

  if (requiresVaultUnlock(record)) {
    const sess = activeVaultSessions.get(payload.sessionId);
    if (!sess || sess.revoked || sess.uid !== payload.uid || Date.now() > sess.expiresAtMs) {
      res.status(403).json({ error: 'VAULT_LOCKED' });
      return;
    }
  }

  const filePath = resolveSafePath(STORAGE_VAULT_DIR, payload.uid, fileId);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: 'STORAGE_OBJECT_MISSING' });
    return;
  }

  const stat = await fsp.stat(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Accept-Ranges', 'bytes');

  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      res.status(416).end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : Math.min(start + 2 * 1024 * 1024 - 1, fileSize - 1);
    if (start >= fileSize || end < start) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkLen = end - start + 1;
    const fh = await fsp.open(filePath, 'r');
    try {
      const buf = Buffer.alloc(chunkLen);
      await fh.read(buf, 0, chunkLen, start);
      const out = record.encrypted ? aesCtrTransformBuffer(buf, Buffer.from(record.ivHex, 'hex'), start) : buf;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(out.length));
      res.setHeader('Content-Type', record.mimeType);
      res.send(out);
    } finally {
      await fh.close();
    }
  } else {
    const raw = await fsp.readFile(filePath);
    const out = record.encrypted ? aesCtrTransformBuffer(raw, Buffer.from(record.ivHex, 'hex'), 0) : raw;
    res.status(200);
    res.setHeader('Content-Length', String(out.length));
    res.setHeader('Content-Type', record.mimeType);
    res.send(out);
  }
});

app.post('/api/media/:fileId/protection', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const fileId = String(req.params.fileId || '');
  const record = fileIndex[fileId];
  if (!record || record.ownerId !== uid) {
    res.status(404).json({ error: 'FILE_NOT_FOUND' });
    return;
  }
  const { isProtected } = req.body as { isProtected?: boolean };
  if (record.isProtected && !isProtected) {
    const tokenHeader = req.headers['x-vault-token'];
    const tokenStr = Array.isArray(tokenHeader) ? tokenHeader[0] : tokenHeader;
    if (!validateVaultToken(tokenStr, uid)) {
      res.status(403).json({ error: 'VAULT_LOCKED' });
      return;
    }
  }
  record.isProtected = Boolean(isProtected);
  await writeJsonStore(FILE_INDEX_PATH, fileIndex);
  res.json({ fileId, isProtected: record.isProtected });
});

app.delete('/api/media/:fileId', requireAuth, requireVerifiedEmail, async (req: AuthenticatedRequest, res) => {
  const uid = req.user!.uid;
  const fileId = String(req.params.fileId || '');
  if (!isValidSafeId(fileId)) {
    res.status(400).json({ error: 'INVALID_FILE_ID' });
    return;
  }
  const record = fileIndex[fileId];
  if (record && record.ownerId !== uid) {
    res.status(403).json({ error: 'FORBIDDEN' });
    return;
  }

  try {
    const userDir = resolveSafePath(STORAGE_VAULT_DIR, uid);
    await fsp.rm(resolveSafePath(userDir, fileId), { force: true });
    await fsp.rm(resolveSafePath(userDir, `${fileId}.thumb`), { force: true });
  } catch {
    // Ignore missing object
  }
  if (record) {
    delete fileIndex[fileId];
    await writeJsonStore(FILE_INDEX_PATH, fileIndex);
  }
  res.json({ deleted: true });
});

// --- Vite Dev Middleware or Production Static Serving ---
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Simpan-Ku server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
