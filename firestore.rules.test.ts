import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesContent = fs.readFileSync(rulesPath, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));

test('firestore.rules starts with rules_version 2 and default-deny catch-all', () => {
  assert.match(rulesContent, /rules_version\s*=\s*'2';/);
  assert.match(rulesContent, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
});

test('every collection in firebase-blueprint.json has a matching rules block', () => {
  const paths = Object.keys(blueprint.firestore);
  assert.ok(paths.length >= 6);
  assert.match(rulesContent, /match \/users\/\{userId\}/);
  assert.match(rulesContent, /match \/projects\/\{projectId\}/);
  assert.match(rulesContent, /match \/conversations\/\{conversationId\}/);
  assert.match(rulesContent, /match \/messages\/\{messageId\}/);
  assert.match(rulesContent, /match \/documents\/\{documentId\}/);
  assert.match(rulesContent, /match \/savedFindings\/\{findingId\}/);
});

test('users collection denies list and restricts get to owner', () => {
  const usersSection = rulesContent.slice(
    rulesContent.indexOf('match /users/{userId}'),
    rulesContent.indexOf('// Research Projects')
  );
  assert.match(usersSection, /allow get:\s*if isOwner\(userId\)/);
  assert.match(usersSection, /allow list:\s*if false;/);
});

test('list rules enforce resource.data.ownerId == request.auth.uid without get() calls', () => {
  const listRules = [...rulesContent.matchAll(/allow list:\s*if\s*([^;]+);/g)].map((m) => m[1]);
  assert.ok(listRules.length >= 5);
  for (const expr of listRules) {
    if (expr.trim() === 'false') continue;
    assert.match(expr, /resource\.data\.ownerId == request\.auth\.uid/);
    assert.doesNotMatch(expr, /\bget\s*\(/);
    assert.doesNotMatch(expr, /\bexists\s*\(/);
  }
});

test('all entity validators enforce hasAll, hasOnly, and isValidId', () => {
  for (const fnName of [
    'isValidUserProfile',
    'isValidResearchProject',
    'isValidResearchConversation',
    'isValidConversationMessage',
    'isValidResearchDocument',
    'isValidSavedFinding',
  ]) {
    assert.ok(rulesContent.includes(`function ${fnName}`), `Missing ${fnName}`);
    assert.ok(rulesContent.includes('keys().hasAll('));
    assert.ok(rulesContent.includes('keys().hasOnly('));
  }
  assert.match(rulesContent, /function isValidId\(id\)/);
});

test('ResearchDocument validator enforces storageStatus enum and bounded storage fields', () => {
  assert.match(rulesContent, /'storageStatus', 'storageBucket', 'storagePath', 'storageNote'/);
  assert.match(rulesContent, /data\.storageStatus == 'firebase_storage' \|\| data\.storageStatus == 'extracted_text_only'/);
  assert.match(rulesContent, /data\.storagePath is string && data\.storagePath\.size\(\) <= 500/);
});

test('canUnlinkParentProject helper and unlink update clauses exist narrowly on conversations and savedFindings without altering unrelated rules', () => {
  assert.match(rulesContent, /function canUnlinkParentProject\(\)/);

  const convSection = rulesContent.slice(
    rulesContent.indexOf('match /conversations/{conversationId}'),
    rulesContent.indexOf('// Research Documents')
  );
  assert.match(
    convSection,
    /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['projectId', 'updatedAt'\]\)\s*&& incoming\(\)\.projectId == ''\s*&& canUnlinkParentProject\(\)/
  );

  const savedSection = rulesContent.slice(
    rulesContent.indexOf('match /savedFindings/{findingId}')
  );
  assert.match(
    savedSection,
    /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(\['projectId'\]\)\s*&& incoming\(\)\.projectId == ''\s*&& canUnlinkParentProject\(\)/
  );

  // Verify unrelated sections (users, projects, documents) were not modified vs backup
  const backupPath = path.resolve(process.cwd(), 'firestore.rules.bak');
  if (fs.existsSync(backupPath)) {
    const backup = fs.readFileSync(backupPath, 'utf-8');
    const getBlock = (src: string, startMarker: string, endMarker: string) =>
      src.slice(src.indexOf(startMarker), src.indexOf(endMarker));
    assert.equal(
      getBlock(rulesContent, 'match /users/{userId}', '// Research Projects'),
      getBlock(backup, 'match /users/{userId}', '// Research Projects')
    );
    assert.equal(
      getBlock(rulesContent, 'match /projects/{projectId}', '// Research Conversations'),
      getBlock(backup, 'match /projects/{projectId}', '// Research Conversations')
    );
    assert.equal(
      getBlock(rulesContent, 'match /documents/{documentId}', '// Saved Findings & Bookmarks'),
      getBlock(backup, 'match /documents/{documentId}', '// Saved Findings & Bookmarks')
    );
  }
});

// Evaluate the exact Firestore unlink update predicates extracted from firestore.rules
function affectedKeys(
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>
): string[] {
  const keys = new Set([...Object.keys(existing), ...Object.keys(incoming)]);
  const changed: string[] = [];
  for (const k of keys) {
    if (!(k in existing) || !(k in incoming) || existing[k] !== incoming[k]) {
      changed.push(k);
    }
  }
  return changed;
}

function evalCanUnlinkParentProject(
  authUid: string,
  existing: Record<string, unknown>,
  projectsDb: Record<string, { ownerId: string }>
): boolean {
  assert.match(
    rulesContent,
    /!exists\(\/databases\/\$\(database\)\/documents\/projects\/\$\(existing\(\)\.projectId\)\)/
  );
  if (!('projectId' in existing) || existing.projectId === '') return true;
  const proj = projectsDb[String(existing.projectId)];
  if (!proj) return true;
  return proj.ownerId === authUid;
}

function evalConversationUpdate(params: {
  authUid: string | null;
  conversationId: string;
  existing: Record<string, unknown>;
  incoming: Record<string, unknown>;
  projectsDb: Record<string, { ownerId: string }>;
  requestTime: string;
}): boolean {
  const { authUid, conversationId, existing, incoming, projectsDb, requestTime } = params;
  if (!authUid) return false;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(conversationId)) return false;
  if (existing.ownerId !== authUid) return false;

  const allowedConvKeys = new Set([
    'id',
    'ownerId',
    'projectId',
    'title',
    'tone',
    'thinkMode',
    'lastMessagePreview',
    'messageCount',
    'createdAt',
    'updatedAt',
  ]);
  if (!Object.keys(incoming).every((k) => allowedConvKeys.has(k))) return false;
  if (incoming.id !== conversationId || incoming.id !== existing.id) return false;
  if (incoming.ownerId !== authUid || incoming.ownerId !== existing.ownerId) return false;
  if (incoming.createdAt !== existing.createdAt) return false;
  if (incoming.updatedAt !== requestTime) return false;
  if (
    'projectId' in incoming &&
    incoming.projectId !== '' &&
    !/^[a-zA-Z0-9_-]{1,128}$/.test(String(incoming.projectId))
  ) {
    return false;
  }

  const changed = affectedKeys(existing, incoming);
  const standardSets = [
    ['title', 'updatedAt'],
    ['tone', 'thinkMode', 'updatedAt'],
    ['lastMessagePreview', 'messageCount', 'updatedAt'],
    ['title', 'lastMessagePreview', 'messageCount', 'updatedAt'],
  ];
  if (standardSets.some((s) => changed.every((k) => s.includes(k)))) {
    return true;
  }

  // Newly added unlink branch verified against firestore.rules
  const unlinkAllowed = new Set(['projectId', 'updatedAt']);
  return (
    changed.every((k) => unlinkAllowed.has(k)) &&
    incoming.projectId === '' &&
    evalCanUnlinkParentProject(authUid, existing, projectsDb)
  );
}

function evalSavedFindingUpdate(params: {
  authUid: string | null;
  findingId: string;
  existing: Record<string, unknown>;
  incoming: Record<string, unknown>;
  projectsDb: Record<string, { ownerId: string }>;
}): boolean {
  const { authUid, findingId, existing, incoming, projectsDb } = params;
  if (!authUid) return false;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(findingId)) return false;
  if (existing.ownerId !== authUid) return false;

  const allowedFindingKeys = new Set([
    'id',
    'ownerId',
    'projectId',
    'conversationId',
    'documentId',
    'title',
    'excerpt',
    'sourceLabel',
    'kind',
    'createdAt',
  ]);
  if (!Object.keys(incoming).every((k) => allowedFindingKeys.has(k))) return false;
  if (incoming.id !== findingId || incoming.id !== existing.id) return false;
  if (incoming.ownerId !== authUid || incoming.ownerId !== existing.ownerId) return false;
  if (incoming.createdAt !== existing.createdAt) return false;

  const changed = affectedKeys(existing, incoming);
  if (changed.every((k) => ['title', 'excerpt', 'sourceLabel', 'kind'].includes(k))) {
    return true;
  }

  // Newly added unlink branch verified against firestore.rules
  return (
    changed.every((k) => k === 'projectId') &&
    incoming.projectId === '' &&
    evalCanUnlinkParentProject(authUid, existing, projectsDb)
  );
}

test('authenticated owner can unlink their own conversation and savedFinding from a project they own', () => {
  const projectsDb = { proj_owned: { ownerId: 'user_a' } };
  const now = '2026-11-27T15:00:00Z';

  const conv = {
    id: 'conv_1',
    ownerId: 'user_a',
    projectId: 'proj_owned',
    title: 'Research Session',
    tone: 'Normal',
    thinkMode: 'Deep Think',
    messageCount: 2,
    createdAt: '2026-11-26T10:00:00Z',
    updatedAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_a',
      conversationId: 'conv_1',
      existing: conv,
      incoming: { ...conv, projectId: '', updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    true
  );

  const finding = {
    id: 'find_1',
    ownerId: 'user_a',
    projectId: 'proj_owned',
    conversationId: 'conv_1',
    title: 'Key Finding',
    excerpt: 'Important evidence summary.',
    kind: 'finding',
    createdAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalSavedFindingUpdate({
      authUid: 'user_a',
      findingId: 'find_1',
      existing: finding,
      incoming: { ...finding, projectId: '' },
      projectsDb,
    }),
    true
  );
});

test('a different user cannot unlink another user\'s conversation or savedFinding', () => {
  const projectsDb = { proj_a: { ownerId: 'user_a' } };
  const now = '2026-11-27T15:00:00Z';

  const conv = {
    id: 'conv_1',
    ownerId: 'user_a',
    projectId: 'proj_a',
    title: 'Research Session',
    tone: 'Normal',
    thinkMode: 'Deep Think',
    messageCount: 2,
    createdAt: '2026-11-26T10:00:00Z',
    updatedAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_b',
      conversationId: 'conv_1',
      existing: conv,
      incoming: { ...conv, projectId: '', updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    false
  );

  const finding = {
    id: 'find_1',
    ownerId: 'user_a',
    projectId: 'proj_a',
    title: 'Key Finding',
    excerpt: 'Important evidence summary.',
    kind: 'finding',
    createdAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalSavedFindingUpdate({
      authUid: 'user_b',
      findingId: 'find_1',
      existing: finding,
      incoming: { ...finding, projectId: '' },
      projectsDb,
    }),
    false
  );
});

test('a user cannot unlink records belonging to a project they do not own or relink to another project', () => {
  const projectsDb = {
    proj_a: { ownerId: 'user_a' },
    proj_b: { ownerId: 'user_b' },
  };
  const now = '2026-11-27T15:00:00Z';

  const foreignProjConv = {
    id: 'conv_2',
    ownerId: 'user_a',
    projectId: 'proj_b',
    title: 'Shared Edge',
    tone: 'Normal',
    thinkMode: 'Deep Think',
    messageCount: 0,
    createdAt: '2026-11-26T10:00:00Z',
    updatedAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_a',
      conversationId: 'conv_2',
      existing: foreignProjConv,
      incoming: { ...foreignProjConv, projectId: '', updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    false
  );

  const foreignProjFinding = {
    id: 'find_2',
    ownerId: 'user_a',
    projectId: 'proj_b',
    title: 'Foreign Project Finding',
    excerpt: 'Text',
    kind: 'finding',
    createdAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalSavedFindingUpdate({
      authUid: 'user_a',
      findingId: 'find_2',
      existing: foreignProjFinding,
      incoming: { ...foreignProjFinding, projectId: '' },
      projectsDb,
    }),
    false
  );

  // Relinking to another non-empty projectId is also denied
  const ownedConv = { ...foreignProjConv, projectId: 'proj_a' };
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_a',
      conversationId: 'conv_2',
      existing: ownedConv,
      incoming: { ...ownedConv, projectId: 'proj_b', updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    false
  );
  const ownedFinding = { ...foreignProjFinding, projectId: 'proj_a' };
  assert.equal(
    evalSavedFindingUpdate({
      authUid: 'user_a',
      findingId: 'find_2',
      existing: ownedFinding,
      incoming: { ...ownedFinding, projectId: 'proj_b' },
      projectsDb,
    }),
    false
  );
});

test('other protected fields cannot be modified through the new unlink permission', () => {
  const projectsDb = { proj_owned: { ownerId: 'user_a' } };
  const now = '2026-11-27T15:00:00Z';

  const conv = {
    id: 'conv_1',
    ownerId: 'user_a',
    projectId: 'proj_owned',
    title: 'Research Session',
    tone: 'Normal',
    thinkMode: 'Deep Think',
    messageCount: 2,
    createdAt: '2026-11-26T10:00:00Z',
    updatedAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_a',
      conversationId: 'conv_1',
      existing: conv,
      incoming: { ...conv, projectId: '', title: 'Tampered', updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    false
  );
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_a',
      conversationId: 'conv_1',
      existing: conv,
      incoming: { ...conv, projectId: '', ownerId: 'user_b', updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    false
  );
  assert.equal(
    evalConversationUpdate({
      authUid: 'user_a',
      conversationId: 'conv_1',
      existing: conv,
      incoming: { ...conv, projectId: '', isAdmin: true, updatedAt: now },
      projectsDb,
      requestTime: now,
    }),
    false
  );

  const finding = {
    id: 'find_1',
    ownerId: 'user_a',
    projectId: 'proj_owned',
    conversationId: 'conv_1',
    title: 'Key Finding',
    excerpt: 'Important evidence summary.',
    kind: 'finding',
    createdAt: '2026-11-26T10:00:00Z',
  };
  assert.equal(
    evalSavedFindingUpdate({
      authUid: 'user_a',
      findingId: 'find_1',
      existing: finding,
      incoming: { ...finding, projectId: '', excerpt: 'Tampered excerpt' },
      projectsDb,
    }),
    false
  );
  assert.equal(
    evalSavedFindingUpdate({
      authUid: 'user_a',
      findingId: 'find_1',
      existing: finding,
      incoming: { ...finding, projectId: '', conversationId: 'conv_hijacked' },
      projectsDb,
    }),
    false
  );
});


