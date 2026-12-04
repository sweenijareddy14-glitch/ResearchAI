import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findDuplicateLibraryDocument,
  isAllowedUploadFile,
  isSafeRedirectUrl,
  isValidEmail,
  isValidHttpUrl,
  isValidId,
  isValidPlan,
  isValidPlanStatus,
  isValidThinkMode,
  isValidTone,
  normalizeSourceUrl,
  sanitizeString,
  sanitizeTags,
  validatePasswordStrength,
} from './validators';

test('isValidId accepts safe IDs and rejects path traversal or oversized IDs', () => {
  assert.equal(isValidId('proj_123-abc'), true);
  assert.equal(isValidId(''), false);
  assert.equal(isValidId('../etc/passwd'), false);
  assert.equal(isValidId('a'.repeat(129)), false);
});

test('isValidEmail validates basic email format and bounds', () => {
  assert.equal(isValidEmail('researcher@example.com'), true);
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidEmail(''), false);
});

test('validatePasswordStrength requires 8..128 chars', () => {
  assert.equal(validatePasswordStrength('short').valid, false);
  assert.equal(validatePasswordStrength('validPass123').valid, true);
  assert.equal(validatePasswordStrength('x'.repeat(129)).valid, false);
});

test('sanitizeString trims and truncates to maxLength', () => {
  assert.equal(sanitizeString('  hello world  ', 5), 'hello');
  assert.equal(sanitizeString(123, 10, 'fallback'), 'fallback');
});

test('enum validators accept only allowlisted tones, think modes, and plans', () => {
  assert.equal(isValidTone('Normal'), true);
  assert.equal(isValidTone('Pirate'), false);
  assert.equal(isValidThinkMode('Deep Think'), true);
  assert.equal(isValidThinkMode('Hack'), false);
  assert.equal(isValidPlan('free'), true);
  assert.equal(isValidPlan('pro'), true);
  assert.equal(isValidPlan('enterprise'), false);
  assert.equal(isValidPlanStatus('active'), true);
  assert.equal(isValidPlanStatus('expired'), false);
});

test('isValidHttpUrl accepts http/https URLs and blocks javascript/data/invalid URLs', () => {
  assert.equal(isValidHttpUrl('https://arxiv.org/abs/2501.00001'), true);
  assert.equal(isValidHttpUrl('http://example.com/paper.pdf'), true);
  assert.equal(isValidHttpUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isValidHttpUrl('not-a-url'), false);
  assert.equal(isValidHttpUrl(''), false);
});

test('normalizeSourceUrl and findDuplicateLibraryDocument block duplicate URLs and uploads while allowing notes', () => {
  assert.equal(
    normalizeSourceUrl('HTTPS://Arxiv.org/abs/2501.00001/'),
    'https://arxiv.org/abs/2501.00001'
  );
  const docs = [
    {
      title: 'Attention Study',
      sourceType: 'url',
      sourceUrl: 'https://arxiv.org/abs/2501.00001/',
    },
    {
      title: 'Dataset CSV',
      fileName: 'metrics.csv',
      sizeBytes: 1024,
      sourceType: 'upload',
    },
  ];
  assert.ok(
    findDuplicateLibraryDocument(docs, {
      title: 'Copy URL',
      sourceType: 'url',
      sourceUrl: 'https://ARXIV.org/abs/2501.00001',
    })
  );
  assert.ok(
    findDuplicateLibraryDocument(docs, {
      title: 'Different Title',
      fileName: 'Metrics.csv',
      sizeBytes: 1024,
      sourceType: 'upload',
    })
  );
  assert.equal(
    findDuplicateLibraryDocument(docs, {
      title: 'Attention Study',
      sourceType: 'note',
      projectId: 'proj_1',
    }),
    null
  );
});

test('sanitizeTags limits to 10 non-empty trimmed string tags', () => {
  const tags = sanitizeTags([
    '  ai  ',
    '',
    123,
    't1',
    't2',
    't3',
    't4',
    't5',
    't6',
    't7',
    't8',
    't9',
    't10',
  ]);
  assert.equal(tags.length, 10);
  assert.equal(tags[0], 'ai');
});

test('isAllowedUploadFile permits safe research formats and blocks executables', () => {
  assert.equal(isAllowedUploadFile('application/pdf', 'paper.pdf'), true);
  assert.equal(isAllowedUploadFile('text/markdown', 'notes.md'), true);
  assert.equal(
    isAllowedUploadFile('application/x-msdownload', 'malware.exe'),
    false
  );
});

test('isSafeRedirectUrl blocks open redirects while permitting relative and allowlisted origins', () => {
  assert.equal(isSafeRedirectUrl('/chat/', []), true);
  assert.equal(isSafeRedirectUrl('//evil.com', []), false);
  assert.equal(isSafeRedirectUrl('https://evil.com', []), false);
  assert.equal(
    isSafeRedirectUrl('https://chat.example.com/chat', [
      'https://chat.example.com',
    ]),
    true
  );
});
