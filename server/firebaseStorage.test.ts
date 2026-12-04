import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStorageObjectPath,
  classifyStorageBucketProbe,
  sanitizeStorageFileName,
} from './firebaseStorage.js';

test('sanitizeStorageFileName strips path traversal and unsafe characters', () => {
  assert.equal(sanitizeStorageFileName('../../secret/paper (v2).pdf'), 'paper__v2_.pdf');
  assert.equal(sanitizeStorageFileName('paper-2026.pdf'), 'paper-2026.pdf');
});

test('buildStorageObjectPath scopes path under users/{uid}/documents/{docId}/', () => {
  const path = buildStorageObjectPath('user_123', 'doc_abc', 'study.pdf');
  assert.equal(path, 'users/user_123/documents/doc_abc/study.pdf');
});

test('classifyStorageBucketProbe treats 404 as unprovisioned and 200/401/403 as active', () => {
  const missing = classifyStorageBucketProbe('my-bucket.firebasestorage.app', 404);
  assert.equal(missing.provisioned, false);
  assert.match(missing.note, /404/);

  assert.equal(classifyStorageBucketProbe('my-bucket.firebasestorage.app', 200).provisioned, true);
  assert.equal(classifyStorageBucketProbe('my-bucket.firebasestorage.app', 403).provisioned, true);
});
