import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boundReplyForStorage,
  buildResearchSystemInstruction,
  buildToneInstruction,
  extractGeminiErrorDetails,
  FALLBACK_GEMINI_MODEL,
  GeminiServiceError,
  prepareDocumentContextBlock,
  PRIMARY_GEMINI_MODEL,
  runWithRetriesAndFallback,
} from './gemini';

test('verified primary and fallback Gemini model IDs are configured', () => {
  assert.equal(PRIMARY_GEMINI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(FALLBACK_GEMINI_MODEL, 'gemini-3.1-flash-lite');
});

test('extractGeminiErrorDetails parses 503 UNAVAILABLE JSON errors accurately', () => {
  const sdkError = new Error(
    'got status: 503 Service Unavailable. {"error":{"code":503,"message":"This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.","status":"UNAVAILABLE"}}'
  );
  const parsed = extractGeminiErrorDetails(sdkError);
  assert.equal(parsed.httpStatus, 503);
  assert.equal(parsed.apiStatus, 'UNAVAILABLE');
  assert.equal(parsed.isTransient, true);
  assert.equal(
    parsed.rawMessage.includes('currently experiencing high demand'),
    true
  );
});

test('extractGeminiErrorDetails treats 400 API_KEY_INVALID and 403 PERMISSION_DENIED as non-transient', () => {
  const authErr = Object.assign(new Error('PERMISSION_DENIED'), {
    status: 403,
    code: 'PERMISSION_DENIED',
  });
  const parsedAuth = extractGeminiErrorDetails(authErr);
  assert.equal(parsedAuth.httpStatus, 403);
  assert.equal(parsedAuth.isTransient, false);

  const badArgErr = Object.assign(new Error('API_KEY_INVALID'), {
    status: 400,
  });
  const parsedBadArg = extractGeminiErrorDetails(badArgErr);
  assert.equal(parsedBadArg.httpStatus, 400);
  assert.equal(parsedBadArg.isTransient, false);
});

test('runWithRetriesAndFallback retries transient 503 on primary model and succeeds without falling back', async () => {
  const calls: Array<{ model: string; attempt: number }> = [];
  const sleeps: number[] = [];

  const out = await runWithRetriesAndFallback(
    async (model, attempt) => {
      calls.push({ model, attempt });
      if (attempt === 1) {
        throw Object.assign(
          new Error('This model is currently experiencing high demand'),
          { status: 503, code: 'UNAVAILABLE' }
        );
      }
      return '{"reply":"Recovered on retry","metrics":[]}';
    },
    {
      maxAttemptsPerModel: 2,
      baseDelayMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    }
  );

  assert.equal(out.modelUsed, PRIMARY_GEMINI_MODEL);
  assert.deepEqual(calls, [
    { model: PRIMARY_GEMINI_MODEL, attempt: 1 },
    { model: PRIMARY_GEMINI_MODEL, attempt: 2 },
  ]);
  assert.deepEqual(sleeps, [100]);
});

test('runWithRetriesAndFallback falls back to gemini-3.1-flash-lite when primary returns repeated 503 UNAVAILABLE', async () => {
  const calls: Array<{ model: string; attempt: number }> = [];

  const out = await runWithRetriesAndFallback(
    async (model, attempt) => {
      calls.push({ model, attempt });
      if (model === PRIMARY_GEMINI_MODEL) {
        throw Object.assign(
          new Error('This model is currently experiencing high demand'),
          { status: 503, code: 'UNAVAILABLE' }
        );
      }
      return '{"reply":"Served by fallback","metrics":[]}';
    },
    {
      maxAttemptsPerModel: 2,
      baseDelayMs: 10,
      sleep: async () => {},
    }
  );

  assert.equal(out.modelUsed, FALLBACK_GEMINI_MODEL);
  assert.deepEqual(calls, [
    { model: PRIMARY_GEMINI_MODEL, attempt: 1 },
    { model: PRIMARY_GEMINI_MODEL, attempt: 2 },
    { model: FALLBACK_GEMINI_MODEL, attempt: 1 },
  ]);
});

test('runWithRetriesAndFallback does not retry or fall back on 403 PERMISSION_DENIED', async () => {
  const calls: string[] = [];

  await assert.rejects(
    () =>
      runWithRetriesAndFallback(
        async (model) => {
          calls.push(model);
          throw Object.assign(new Error('PERMISSION_DENIED'), {
            status: 403,
            code: 'PERMISSION_DENIED',
          });
        },
        {
          maxAttemptsPerModel: 2,
          sleep: async () => {},
        }
      ),
    (err: unknown) =>
      err instanceof GeminiServiceError &&
      err.httpStatus === 403 &&
      err.apiStatus === 'PERMISSION_DENIED'
  );

  assert.deepEqual(calls, [PRIMARY_GEMINI_MODEL]);
});

test('runWithRetriesAndFallback throws 503 GeminiServiceError when both primary and fallback are unavailable', async () => {
  const calls: string[] = [];

  await assert.rejects(
    () =>
      runWithRetriesAndFallback(
        async (model) => {
          calls.push(model);
          throw Object.assign(
            new Error('This model is currently experiencing high demand'),
            { status: 503, code: 'UNAVAILABLE' }
          );
        },
        {
          maxAttemptsPerModel: 2,
          baseDelayMs: 10,
          sleep: async () => {},
        }
      ),
    (err: unknown) =>
      err instanceof GeminiServiceError &&
      err.httpStatus === 503 &&
      err.message.includes('temporarily experiencing high demand')
  );

  assert.deepEqual(calls, [
    PRIMARY_GEMINI_MODEL,
    PRIMARY_GEMINI_MODEL,
    FALLBACK_GEMINI_MODEL,
    FALLBACK_GEMINI_MODEL,
  ]);
});

test('buildToneInstruction and buildResearchSystemInstruction avoid 3-5 sentence caps and enforce document grounding', () => {
  const normalTone = buildToneInstruction('Normal');
  assert.equal(normalTone.includes('3-5 sentences'), false);
  assert.equal(normalTone.includes('Markdown'), true);

  const detailedTone = buildToneInstruction('Detailed');
  assert.equal(detailedTone.includes('evidence-oriented'), true);

  const docSystem = buildResearchSystemInstruction({
    tone: 'Normal',
    thinkMode: 'Deep Think',
    hasDocuments: true,
  });
  assert.equal(docSystem.includes('GitHub-Flavored Markdown'), true);
  assert.equal(docSystem.includes('Research Methodology'), true);
  assert.equal(docSystem.includes('Never fabricate statistics'), true);
  assert.equal(docSystem.includes('explicitly state what is missing'), true);
});

test('prepareDocumentContextBlock includes full 48k single document without silent 24k truncation and reports truncation explicitly', () => {
  const longText = 'A'.repeat(40000);
  const single = prepareDocumentContextBlock([
    {
      id: 'doc_1',
      title: 'Attention Paper',
      fileName: 'attention.pdf',
      content: longText,
    },
  ]);

  assert.equal(single.documentsMeta.length, 1);
  assert.equal(single.documentsMeta[0].includedChars, 40000);
  assert.equal(single.documentsMeta[0].truncated, false);
  assert.equal(single.warnings.length, 0);
  assert.equal(single.docsBlock.includes(longText), true);

  const extractionTrunc = prepareDocumentContextBlock([
    {
      id: 'doc_2',
      title: 'Long Monograph',
      fileName: 'monograph.pdf',
      content: 'B'.repeat(48000),
      extractionTruncated: true,
    },
  ]);
  assert.equal(extractionTrunc.documentsMeta[0].truncated, true);
  assert.equal(extractionTrunc.warnings.length, 1);
  assert.equal(extractionTrunc.docsBlock.includes('TRUNCATION NOTICE'), true);

  const multiDoc = prepareDocumentContextBlock(
    [
      { id: 'd1', title: 'Doc One', content: 'X'.repeat(30000) },
      { id: 'd2', title: 'Doc Two', content: 'Y'.repeat(30000) },
      { id: 'd3', title: 'Doc Three', content: 'Z'.repeat(30000) },
    ],
    45000
  );
  assert.equal(multiDoc.warnings.length, 3);
  assert.equal(multiDoc.documentsMeta.every((m) => m.includedChars === 15000 && m.truncated), true);
});

test('boundReplyForStorage keeps normal replies intact and cleanly trims replies above Firestore 20k limit', () => {
  const clean = '## Summary\n\nEverything fits cleanly.';
  assert.deepEqual(boundReplyForStorage(clean), {
    text: clean,
    truncatedForStorage: false,
  });

  const oversized = `${'Paragraph sentence one.\n\n'.repeat(1000)}End`;
  const bounded = boundReplyForStorage(oversized, 19800);
  assert.equal(bounded.truncatedForStorage, true);
  assert.equal(bounded.text.length <= 19800, true);
  assert.equal(bounded.text.includes('workspace storage limit'), true);
});
