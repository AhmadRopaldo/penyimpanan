/**
 * Security Rule Verification Suite specification for Simpan-Ku Firestore Rules.
 * Run against Firebase Rules Unit Testing / Emulator when available.
 */
import assert from 'node:assert/strict';

export interface SecurityTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOW';
  payload?: Record<string, unknown>;
}

export const dirtyDozenCases: SecurityTestCase[] = [
  { id: 'DD-01', name: 'Cross-account file read', collection: 'files', operation: 'get', expected: 'PERMISSION_DENIED' },
  { id: 'DD-02', name: 'Unfiltered list scrape on files', collection: 'files', operation: 'list', expected: 'PERMISSION_DENIED' },
  {
    id: 'DD-03',
    name: 'Owner spoofing on file create',
    collection: 'files',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'f1', ownerId: 'victim_uid', name: 'test.png', sizeBytes: 1024 },
  },
  {
    id: 'DD-04',
    name: 'Shadow field injection (isAdmin)',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attacker', isAdmin: true },
  },
  {
    id: 'DD-05',
    name: 'Immutable ownerId mutation',
    collection: 'files',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'other_uid' },
  },
  { id: 'DD-06', name: 'ID poisoning with invalid characters', collection: 'folders', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 'DD-07', name: 'Backdated createdAt timestamp forgery', collection: 'files', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 'DD-08', name: 'Orphaned folderId reference on create', collection: 'files', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 'DD-09', name: 'Quota overflow above 1 TB cap', collection: 'users', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 'DD-10', name: 'SecurityLog mutation attempt', collection: 'securityLogs', operation: 'update', expected: 'PERMISSION_DENIED' },
  { id: 'DD-11', name: 'Unverified email write attempt', collection: 'files', operation: 'create', expected: 'PERMISSION_DENIED' },
  { id: 'DD-12', name: 'Cross-account user PII read', collection: 'users', operation: 'get', expected: 'PERMISSION_DENIED' },
];

assert.equal(dirtyDozenCases.length, 12);
