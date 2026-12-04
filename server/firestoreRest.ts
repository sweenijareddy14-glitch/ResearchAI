import { firebaseConfig } from './config.js';

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

function getDocumentsRoot(): string {
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  return `projects/${firebaseConfig.projectId}/databases/${dbId}/documents`;
}

function getBaseApiUrl(): string {
  return `https://firestore.googleapis.com/v1/${getDocumentsRoot()}`;
}

export function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        fields[k] = toFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function fromFirestoreValue(val: FirestoreValue): unknown {
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return val.doubleValue;
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((item) => fromFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeDocument<T = Record<string, unknown>>(
  doc: FirestoreDocument
): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out as T;
}

function encodeFields(
  data: Record<string, unknown>
): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

async function parseFirestoreError(res: Response): Promise<Error> {
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } };
    return new Error(
      parsed.error?.message || `Firestore error (${res.status})`
    );
  } catch {
    return new Error(text || `Firestore error (${res.status})`);
  }
}

export async function getFirestoreDoc<T = Record<string, unknown>>(
  docPath: string,
  idToken: string
): Promise<T | null> {
  const url = `${getBaseApiUrl()}/${docPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw await parseFirestoreError(res);
  const doc = (await res.json()) as FirestoreDocument;
  return decodeDocument<T>(doc);
}

export async function createFirestoreDoc(
  docPath: string,
  data: Record<string, unknown>,
  idToken: string,
  timestampFields: Array<'createdAt' | 'updatedAt'> = ['createdAt', 'updatedAt']
): Promise<void> {
  const commitUrl = `${getBaseApiUrl()}:commit`;
  const fullName = `${getDocumentsRoot()}/${docPath}`;
  const cleanData = { ...data };
  for (const tf of timestampFields) {
    delete cleanData[tf];
  }

  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: fullName,
            fields: encodeFields(cleanData),
          },
          updateTransforms: timestampFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: 'REQUEST_TIME',
          })),
          currentDocument: { exists: false },
        },
      ],
    }),
  });

  if (!res.ok) throw await parseFirestoreError(res);
}

export interface QueryOwnerOptions {
  limit?: number;
  orderBy?: {
    field: string;
    direction?: 'ASCENDING' | 'DESCENDING';
  };
  extraFilters?: Array<{
    field: string;
    value: string;
  }>;
  fallbackLimit?: number;
}

export function isMissingIndexError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    msg.includes('FAILED_PRECONDITION') ||
    msg.includes('requires an index') ||
    msg.includes('no matching index found')
  );
}

export function buildOwnerStructuredQuery(
  collectionId: string,
  ownerUid: string,
  options: QueryOwnerOptions = {}
): Record<string, unknown> {
  const ownerFilter = {
    fieldFilter: {
      field: { fieldPath: 'ownerId' },
      op: 'EQUAL',
      value: { stringValue: ownerUid },
    },
  };

  const extraFilters = (options.extraFilters || []).filter(
    (f) => Boolean(f.field) && f.value !== undefined
  );

  const where =
    extraFilters.length > 0
      ? {
          compositeFilter: {
            op: 'AND',
            filters: [
              ownerFilter,
              ...extraFilters.map((f) => ({
                fieldFilter: {
                  field: { fieldPath: f.field },
                  op: 'EQUAL',
                  value: { stringValue: f.value },
                },
              })),
            ],
          },
        }
      : ownerFilter;

  const query: Record<string, unknown> = {
    from: [{ collectionId }],
    where,
    limit: options.limit ?? 200,
  };

  if (options.orderBy?.field) {
    query.orderBy = [
      {
        field: { fieldPath: options.orderBy.field },
        direction: options.orderBy.direction || 'DESCENDING',
      },
    ];
  }

  return query;
}

export function sortAndFilterOwnerRecords<T extends Record<string, unknown>>(
  records: T[],
  options: QueryOwnerOptions
): T[] {
  let out = [...records];
  if (options.extraFilters && options.extraFilters.length > 0) {
    for (const f of options.extraFilters) {
      out = out.filter((item) => String(item[f.field] ?? '') === f.value);
    }
  }
  if (options.orderBy?.field) {
    const field = options.orderBy.field;
    const desc = (options.orderBy.direction || 'DESCENDING') === 'DESCENDING';
    out.sort((a, b) => {
      const av = String(a[field] ?? '');
      const bv = String(b[field] ?? '');
      return desc ? bv.localeCompare(av) : av.localeCompare(bv);
    });
  }
  if (typeof options.limit === 'number' && options.limit > 0) {
    out = out.slice(0, options.limit);
  }
  return out;
}

export async function patchFirestoreDoc(
  docPath: string,
  data: Record<string, unknown>,
  idToken: string,
  includeUpdatedAt = true
): Promise<void> {
  const commitUrl = `${getBaseApiUrl()}:commit`;
  const fullName = `${getDocumentsRoot()}/${docPath}`;
  const cleanData = { ...data };
  delete cleanData.updatedAt;
  delete cleanData.createdAt;

  const fieldPaths = Object.keys(cleanData);
  const updateTransforms = includeUpdatedAt
    ? [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }]
    : [];

  const writeOp: Record<string, unknown> = {
    update: {
      name: fullName,
      fields: encodeFields(cleanData),
    },
    updateMask: { fieldPaths },
    currentDocument: { exists: true },
  };
  if (updateTransforms.length > 0) {
    writeOp.updateTransforms = updateTransforms;
  }

  const res = await fetch(commitUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      writes: [writeOp],
    }),
  });

  if (!res.ok) throw await parseFirestoreError(res);
}

export async function deleteFirestoreDoc(
  docPath: string,
  idToken: string
): Promise<void> {
  const url = `${getBaseApiUrl()}/${docPath}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404) return;
  if (!res.ok) throw await parseFirestoreError(res);
}

async function runSingleOwnerQuery<T = Record<string, unknown>>(
  collectionId: string,
  ownerUid: string,
  idToken: string,
  parentPath: string | undefined,
  options: QueryOwnerOptions
): Promise<T[]> {
  const parentUrl = parentPath
    ? `${getBaseApiUrl()}/${parentPath}:runQuery`
    : `${getBaseApiUrl()}:runQuery`;

  const res = await fetch(parentUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      structuredQuery: buildOwnerStructuredQuery(
        collectionId,
        ownerUid,
        options
      ),
    }),
  });

  if (!res.ok) throw await parseFirestoreError(res);

  const rows = (await res.json()) as Array<{ document?: FirestoreDocument }>;
  return rows
    .filter((row) => Boolean(row.document))
    .map((row) => decodeDocument<T>(row.document!));
}

export async function queryOwnerCollection<T = Record<string, unknown>>(
  collectionId: string,
  ownerUid: string,
  idToken: string,
  parentPath?: string,
  limitOrOptions: number | QueryOwnerOptions = 200
): Promise<T[]> {
  const options: QueryOwnerOptions =
    typeof limitOrOptions === 'number'
      ? { limit: limitOrOptions }
      : limitOrOptions;

  try {
    return await runSingleOwnerQuery<T>(
      collectionId,
      ownerUid,
      idToken,
      parentPath,
      options
    );
  } catch (err) {
    const usedAdvancedQuery = Boolean(
      options.orderBy || (options.extraFilters && options.extraFilters.length > 0)
    );
    if (!usedAdvancedQuery || !isMissingIndexError(err)) {
      throw err;
    }

    const fallbackRows = await runSingleOwnerQuery<Record<string, unknown>>(
      collectionId,
      ownerUid,
      idToken,
      parentPath,
      {
        limit: options.fallbackLimit ?? Math.max(options.limit ?? 200, 500),
      }
    );
    return sortAndFilterOwnerRecords(fallbackRows, options) as unknown as T[];
  }
}
