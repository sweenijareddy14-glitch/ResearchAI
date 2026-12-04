import { firebaseConfig } from './config.js';

export type StorageStatusValue = 'firebase_storage' | 'extracted_text_only';

export interface StorageUploadResult {
  stored: boolean;
  bucket: string;
  objectPath: string;
  notProvisioned: boolean;
  note: string;
}

export interface StorageBucketStatus {
  bucket: string;
  provisioned: boolean;
  httpStatus: number;
  note: string;
}

export function sanitizeStorageFileName(fileName: string): string {
  const base = fileName.replace(/^.*[/\\]/, '').replace(/\.\.+/g, '.').trim();
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return safe || 'upload.bin';
}

export function buildStorageObjectPath(
  uid: string,
  docId: string,
  fileName: string
): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  const cleanDocId = docId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeName = sanitizeStorageFileName(fileName);
  return `users/${cleanUid}/documents/${cleanDocId}/${safeName}`;
}

export function classifyStorageBucketProbe(
  bucket: string,
  httpStatus: number
): StorageBucketStatus {
  if (!bucket) {
    return {
      bucket: '',
      provisioned: false,
      httpStatus: 0,
      note: 'No Firebase Storage bucket configured.',
    };
  }
  if (httpStatus === 404) {
    return {
      bucket,
      provisioned: false,
      httpStatus,
      note: `Firebase Storage bucket "${bucket}" is not initialized in Firebase Console (HTTP 404).`,
    };
  }
  if (httpStatus === 200 || httpStatus === 401 || httpStatus === 403) {
    return {
      bucket,
      provisioned: true,
      httpStatus,
      note: `Firebase Storage bucket "${bucket}" is active.`,
    };
  }
  return {
    bucket,
    provisioned: false,
    httpStatus,
    note: `Firebase Storage bucket probe returned HTTP ${httpStatus}.`,
  };
}

export async function probeStorageBucket(
  bucket = firebaseConfig.storageBucket,
  idToken?: string
): Promise<StorageBucketStatus> {
  if (!bucket) {
    return classifyStorageBucketProbe('', 0);
  }
  try {
    const headers: Record<string, string> = {};
    if (idToken) {
      headers['Authorization'] = `Firebase ${idToken}`;
    }
    const res = await fetch(
      `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?maxResults=1`,
      {
        headers,
        signal: AbortSignal.timeout(3500),
      }
    );
    return classifyStorageBucketProbe(bucket, res.status);
  } catch (err) {
    return {
      bucket,
      provisioned: false,
      httpStatus: 0,
      note:
        err instanceof Error
          ? `Unable to reach Firebase Storage: ${err.message}`
          : 'Unable to reach Firebase Storage.',
    };
  }
}

export async function uploadToFirebaseStorage(params: {
  bucket?: string;
  uid: string;
  docId: string;
  fileName: string;
  contentType: string;
  buffer: Buffer;
  idToken: string;
}): Promise<StorageUploadResult> {
  const bucket = params.bucket ?? firebaseConfig.storageBucket ?? '';
  if (!bucket) {
    return {
      stored: false,
      bucket: '',
      objectPath: '',
      notProvisioned: true,
      note: 'Firebase Storage bucket is not configured. Extracted text was indexed in Cloud Firestore.',
    };
  }

  const objectPath = buildStorageObjectPath(
    params.uid,
    params.docId,
    params.fileName
  );
  const uploadUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o?uploadType=media&name=${encodeURIComponent(objectPath)}`;

  try {
    const res = await fetch(uploadUrl, {
      method: 'POST',
      headers: {
        Authorization: `Firebase ${params.idToken}`,
        'Content-Type': params.contentType || 'application/octet-stream',
      },
      body: new Uint8Array(params.buffer),
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      return {
        stored: true,
        bucket,
        objectPath,
        notProvisioned: false,
        note: 'Original file preserved securely in Firebase Storage.',
      };
    }

    if (res.status === 404) {
      return {
        stored: false,
        bucket,
        objectPath: '',
        notProvisioned: true,
        note: `Firebase Storage bucket "${bucket}" is not initialized in Firebase Console (HTTP 404). Text was extracted to Cloud Firestore; enable Storage to archive original files.`,
      };
    }

    return {
      stored: false,
      bucket,
      objectPath: '',
      notProvisioned: false,
      note: `Firebase Storage upload returned HTTP ${res.status}. Text was extracted to Cloud Firestore.`,
    };
  } catch (err) {
    return {
      stored: false,
      bucket,
      objectPath: '',
      notProvisioned: false,
      note:
        err instanceof Error
          ? `Firebase Storage upload error (${err.message}). Text was extracted to Cloud Firestore.`
          : 'Firebase Storage upload unavailable. Text was extracted to Cloud Firestore.',
    };
  }
}

export async function downloadFromFirebaseStorage(params: {
  bucket: string;
  objectPath: string;
  idToken: string;
}): Promise<{ ok: true; buffer: Buffer; contentType: string } | { ok: false; status: number; error: string }> {
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(params.bucket)}/o/${encodeURIComponent(params.objectPath)}?alt=media`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Firebase ${params.idToken}`,
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status === 403 ? 403 : 404,
      error:
        res.status === 403
          ? 'You do not have permission to download this file.'
          : 'Stored file could not be retrieved from Firebase Storage.',
    };
  }

  const arrayBuffer = await res.arrayBuffer();
  return {
    ok: true,
    buffer: Buffer.from(arrayBuffer),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

export async function deleteFromFirebaseStorage(params: {
  bucket: string;
  objectPath: string;
  idToken: string;
}): Promise<void> {
  if (!params.bucket || !params.objectPath) return;
  const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(params.bucket)}/o/${encodeURIComponent(params.objectPath)}`;
  try {
    await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Firebase ${params.idToken}`,
      },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Non-fatal cleanup
  }
}
