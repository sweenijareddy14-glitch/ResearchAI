import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ThinkModeOption, ToneOption } from './validators.js';

export const PRIMARY_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const FALLBACK_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const MAX_SINGLE_DOC_PROMPT_CHARS = 48000;
export const MAX_TOTAL_DOCS_PROMPT_CHARS = 96000;
export const MAX_PERSISTABLE_REPLY_CHARS = 19800;

export interface ResearchMetricBox {
  label: string;
  val: string;
  delta: string;
}

export interface DocumentContextInput {
  id?: string;
  title: string;
  content: string;
  fileName?: string;
  sourceType?: string;
  extractionTruncated?: boolean;
}

export interface PreparedDocumentMeta {
  id?: string;
  title: string;
  fileName?: string;
  sourceType?: string;
  includedChars: number;
  originalChars: number;
  truncated: boolean;
  truncationReason?: string;
}

export interface ResearchAssistantOutput {
  reply: string;
  metrics: ResearchMetricBox[];
  modelUsed?: string;
  attachedDocumentsMeta?: PreparedDocumentMeta[];
  warnings?: string[];
}

export class GeminiServiceError extends Error {
  readonly httpStatus: number;
  readonly apiStatus: string;

  constructor(message: string, httpStatus = 502, apiStatus = 'INTERNAL') {
    super(message);
    this.name = 'GeminiServiceError';
    this.httpStatus = httpStatus;
    this.apiStatus = apiStatus;
  }
}

export interface ParsedGeminiError {
  httpStatus: number;
  apiStatus: string;
  rawMessage: string;
  isTransient: boolean;
}

export function extractGeminiErrorDetails(err: unknown): ParsedGeminiError {
  const errObj =
    typeof err === 'object' && err !== null
      ? (err as {
          status?: number;
          statusCode?: number;
          code?: string | number;
          message?: string;
        })
      : {};

  let httpStatus =
    typeof errObj.status === 'number'
      ? errObj.status
      : typeof errObj.statusCode === 'number'
        ? errObj.statusCode
        : typeof errObj.code === 'number'
          ? errObj.code
          : 0;
  let apiStatus = typeof errObj.code === 'string' ? errObj.code : '';
  let rawMessage =
    err instanceof Error ? err.message : String(err || 'Gemini request failed.');

  // Parse JSON payloads embedded inside SDK error messages if present
  const jsonStart = rawMessage.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed?.error) {
        if (!httpStatus && typeof parsed.error.code === 'number') {
          httpStatus = parsed.error.code;
        }
        if (!apiStatus && typeof parsed.error.status === 'string') {
          apiStatus = parsed.error.status;
        }
        if (typeof parsed.error.message === 'string' && parsed.error.message) {
          rawMessage = parsed.error.message;
        }
      }
    } catch {
      // Non-JSON message; continue with regex heuristics
    }
  }

  const lower = rawMessage.toLowerCase();
  const upperStatus = apiStatus.toUpperCase();

  if (!httpStatus) {
    if (
      upperStatus === 'UNAVAILABLE' ||
      lower.includes('high demand') ||
      lower.includes('overloaded') ||
      lower.includes('temporarily unavailable') ||
      /\b503\b/.test(rawMessage)
    ) {
      httpStatus = 503;
    } else if (
      upperStatus === 'RESOURCE_EXHAUSTED' ||
      /\b429\b/.test(rawMessage)
    ) {
      httpStatus = 429;
    } else if (
      upperStatus === 'PERMISSION_DENIED' ||
      /\b403\b/.test(rawMessage)
    ) {
      httpStatus = 403;
    } else if (
      upperStatus === 'NOT_FOUND' ||
      /\b404\b/.test(rawMessage)
    ) {
      httpStatus = 404;
    } else if (
      upperStatus === 'INVALID_ARGUMENT' ||
      lower.includes('api_key_invalid') ||
      /\b400\b/.test(rawMessage)
    ) {
      httpStatus = 400;
    } else {
      httpStatus = 502;
    }
  }

  if (!apiStatus) {
    if (httpStatus === 503) apiStatus = 'UNAVAILABLE';
    else if (httpStatus === 429) apiStatus = 'RESOURCE_EXHAUSTED';
    else if (httpStatus === 403) apiStatus = 'PERMISSION_DENIED';
    else if (httpStatus === 404) apiStatus = 'NOT_FOUND';
    else if (httpStatus === 400) apiStatus = 'INVALID_ARGUMENT';
    else apiStatus = 'UNKNOWN';
  }

  const isTransient =
    httpStatus === 503 ||
    httpStatus === 502 ||
    httpStatus === 504 ||
    httpStatus === 500 ||
    httpStatus === 429 ||
    upperStatus === 'UNAVAILABLE' ||
    upperStatus === 'RESOURCE_EXHAUSTED' ||
    upperStatus === 'ECONNRESET' ||
    upperStatus === 'ETIMEDOUT' ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('fetch failed');

  return {
    httpStatus,
    apiStatus,
    rawMessage,
    isTransient,
  };
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new GeminiServiceError(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your server environment variables.',
      503,
      'MISSING_API_KEY'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function listSupportedGeminiModels(limit = 50): Promise<
  Array<{
    name: string;
    displayName?: string;
    supportedActions?: string[];
  }>
> {
  const ai = getGeminiClient();
  const pager = await ai.models.list({ config: { pageSize: limit } });
  const items: Array<{
    name: string;
    displayName?: string;
    supportedActions?: string[];
  }> = [];
  for await (const m of pager) {
    items.push({
      name: String(m.name || ''),
      displayName: m.displayName,
      supportedActions: m.supportedActions,
    });
    if (items.length >= limit) break;
  }
  return items;
}

export async function probeGeminiModel(model: string): Promise<{
  model: string;
  ok: boolean;
  httpStatus: number;
  apiStatus: string;
  sampleReply?: string;
  error?: string;
}> {
  const ai = getGeminiClient();
  try {
    const res = await ai.models.generateContent({
      model,
      contents: 'Respond with the exact word OK.',
    });
    return {
      model,
      ok: true,
      httpStatus: 200,
      apiStatus: 'OK',
      sampleReply: (res.text ?? '').trim().slice(0, 120),
    };
  } catch (err) {
    const parsed = extractGeminiErrorDetails(err);
    return {
      model,
      ok: false,
      httpStatus: parsed.httpStatus,
      apiStatus: parsed.apiStatus,
      error: parsed.rawMessage,
    };
  }
}

function mapThinkingLevel(thinkMode: ThinkModeOption): ThinkingLevel {
  if (thinkMode === 'Fast Reply') return ThinkingLevel.LOW;
  if (thinkMode === 'Forecast Sim') return ThinkingLevel.MEDIUM;
  return ThinkingLevel.HIGH;
}

export function buildToneInstruction(tone: ToneOption): string {
  if (tone === 'Concise') {
    return (
      'Keep your response crisp and focused using tight Markdown bullet points or compact subsections ' +
      '(typically 2-6 sentences or key bullets), prioritizing high signal while still answering every part of the question accurately.'
    );
  }
  if (tone === 'Detailed') {
    return (
      'Provide a thorough, publication-grade, evidence-oriented analysis written in clean Markdown. ' +
      'Include clear section headings, concrete explanations, mechanisms, examples from attached sources, methodological assumptions, limitations, and actionable next steps.'
    );
  }
  return (
    'Provide a well-structured, insightful, academic-grade response in clean Markdown. ' +
    'Naturally adapt depth and length to the request: keep simple or targeted questions direct, and provide thorough multi-section analysis when evaluating a research paper, methodology, or complex topic.'
  );
}

export function buildResearchSystemInstruction(params: {
  tone: ToneOption;
  thinkMode: ThinkModeOption;
  hasDocuments: boolean;
}): string {
  const parts = [
    'You are Research AI (Glass Iris), an intelligent academic and scientific research assistant.',
    buildToneInstruction(params.tone),
    'Format the `reply` field in clean GitHub-Flavored Markdown (`##` headings, `###` subheadings, bullet/numbered lists, bold key terms, Markdown tables for comparisons/metrics, and fenced code blocks for algorithms or formulas). Write clear, scannable prose with zero filler.',
    params.thinkMode === 'Forecast Sim'
      ? 'When the question involves projections, scenarios, or quantitative trade-offs, present structured scenario comparisons with explicit assumptions.'
      : params.thinkMode === 'Deep Think'
        ? 'Reason deeply from available evidence, highlighting mechanisms, empirical trade-offs, and technical significance rather than surface-level summaries.'
        : '',
  ];

  if (params.hasDocuments) {
    parts.push(
      'Document & Research Paper Grounding Rules: ' +
        '(1) Ground claims in the attached document text and synthesize relevant details, mechanisms, datasets, results, and concrete examples directly from the source. ' +
        '(2) When the user asks to analyze, explain, or summarize an uploaded paper or report, adaptively organize with relevant academic sections when appropriate—such as Research Overview, Research Objectives, Core Technologies & Concepts, Research Methodology, Key Findings, Results & Discussion, Limitations, Future Research Directions, Practical Applications, and Important Takeaways—while omitting irrelevant boilerplate and respecting any user request for brief or targeted answers. ' +
        '(3) Clearly distinguish claims supported directly by the attached document(s) from general domain background (explicitly labeling general knowledge as broader context, not paper evidence). ' +
        '(4) Never fabricate statistics, metrics, p-values, sample sizes, authors, citations, or experimental results. ' +
        '(5) If requested details are not present in the provided document text or fall outside a marked truncated excerpt, explicitly state what is missing rather than guessing.'
    );
  }

  parts.push(
    'Always return valid JSON matching the schema with a Markdown `reply` string (kept concise enough to fit cleanly under 18,000 characters) and up to 3 concise `metrics` cards summarizing key findings, evidence scope, figures, or action items.'
  );

  return parts.filter(Boolean).join(' ');
}

export function prepareDocumentContextBlock(
  documents: DocumentContextInput[] = [],
  maxTotalChars = MAX_TOTAL_DOCS_PROMPT_CHARS
): {
  docsBlock: string;
  documentsMeta: PreparedDocumentMeta[];
  warnings: string[];
} {
  if (!documents || documents.length === 0) {
    return { docsBlock: '', documentsMeta: [], warnings: [] };
  }

  const perDocBudget = Math.min(
    MAX_SINGLE_DOC_PROMPT_CHARS,
    Math.max(8000, Math.floor(maxTotalChars / documents.length))
  );

  const documentsMeta: PreparedDocumentMeta[] = [];
  const warnings: string[] = [];
  const blocks: string[] = [];

  documents.forEach((doc, idx) => {
    const rawContent = String(doc.content || '');
    const originalChars = rawContent.length;
    const sliced = rawContent.slice(0, perDocBudget);
    const promptSliced = originalChars > perDocBudget;
    const extractionTruncated = Boolean(doc.extractionTruncated);
    const truncated = extractionTruncated || promptSliced;

    let truncationReason: string | undefined;
    if (extractionTruncated && promptSliced) {
      truncationReason = `Document "${doc.title}" exceeded the 48,000-character extraction cap and was further trimmed to ${sliced.length.toLocaleString()} characters for multi-document prompt capacity.`;
    } else if (extractionTruncated) {
      truncationReason = `Document "${doc.title}" was truncated at the 48,000-character extraction limit during upload; later pages/sections were not indexed.`;
    } else if (promptSliced) {
      truncationReason = `Document "${doc.title}" was shortened from ${originalChars.toLocaleString()} to ${sliced.length.toLocaleString()} characters to fit multi-document context capacity.`;
    }

    if (truncationReason) {
      warnings.push(truncationReason);
    }

    documentsMeta.push({
      ...(doc.id ? { id: doc.id } : {}),
      title: doc.title,
      ...(doc.fileName ? { fileName: doc.fileName } : {}),
      ...(doc.sourceType ? { sourceType: doc.sourceType } : {}),
      includedChars: sliced.length,
      originalChars,
      truncated,
      ...(truncationReason ? { truncationReason } : {}),
    });

    const headerLines = [
      `[Document ${idx + 1}: ${doc.title}${doc.fileName && doc.fileName !== doc.title ? ` (${doc.fileName})` : ''}]`,
      truncated && truncationReason ? `[TRUNCATION NOTICE: ${truncationReason}]` : '',
    ].filter(Boolean);

    blocks.push(`${headerLines.join('\n')}\n${sliced}`);
  });

  return {
    docsBlock: `\n\nAttached Research Materials:\n${blocks.join('\n\n')}`,
    documentsMeta,
    warnings,
  };
}

export function boundReplyForStorage(
  reply: string,
  maxChars = MAX_PERSISTABLE_REPLY_CHARS
): { text: string; truncatedForStorage: boolean } {
  const trimmed = reply.trim();
  if (trimmed.length <= maxChars) {
    return { text: trimmed, truncatedForStorage: false };
  }
  const notice =
    '\n\n> *Note: This response was trimmed at the 20,000-character workspace storage limit.*';
  const targetLen = Math.max(200, maxChars - notice.length);
  const rawSlice = trimmed.slice(0, targetLen);
  const lastBreak = Math.max(
    rawSlice.lastIndexOf('\n\n'),
    rawSlice.lastIndexOf('\n'),
    rawSlice.lastIndexOf('. ')
  );
  const cleanCut =
    lastBreak > targetLen * 0.7 ? rawSlice.slice(0, lastBreak).trimEnd() : rawSlice.trimEnd();
  return {
    text: `${cleanCut}${notice}`,
    truncatedForStorage: true,
  };
}

function parseAssistantJson(rawText: string): {
  reply: string;
  metrics: ResearchMetricBox[];
} {
  try {
    const parsed = JSON.parse(rawText) as {
      reply?: string;
      metrics?: ResearchMetricBox[];
    };
    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : rawText;
    const metrics = Array.isArray(parsed.metrics)
      ? parsed.metrics
          .filter(
            (m) =>
              m &&
              typeof m.label === 'string' &&
              typeof m.val === 'string' &&
              typeof m.delta === 'string'
          )
          .slice(0, 3)
      : [];
    return { reply, metrics };
  } catch {
    return {
      reply: rawText,
      metrics: [],
    };
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface ModelExecutionOptions {
  primaryModel?: string;
  fallbackModel?: string;
  maxAttemptsPerModel?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export async function runWithRetriesAndFallback<T>(
  invokeModel: (model: string, attempt: number) => Promise<T>,
  options: ModelExecutionOptions = {}
): Promise<{ result: T; modelUsed: string }> {
  const primaryModel = options.primaryModel || PRIMARY_GEMINI_MODEL;
  const fallbackModel = options.fallbackModel || FALLBACK_GEMINI_MODEL;
  const maxAttemptsPerModel = options.maxAttemptsPerModel ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 450;
  const sleep = options.sleep || defaultSleep;

  const modelsToTry =
    fallbackModel && fallbackModel !== primaryModel
      ? [primaryModel, fallbackModel]
      : [primaryModel];

  let lastParsedError: ParsedGeminiError | null = null;

  for (let modelIndex = 0; modelIndex < modelsToTry.length; modelIndex++) {
    const model = modelsToTry[modelIndex];
    const hasNextFallback = modelIndex < modelsToTry.length - 1;

    for (let attempt = 1; attempt <= maxAttemptsPerModel; attempt++) {
      try {
        const result = await invokeModel(model, attempt);
        return { result, modelUsed: model };
      } catch (err) {
        const parsed = extractGeminiErrorDetails(err);
        lastParsedError = parsed;

        // Immediately propagate non-transient auth / invalid request errors
        if (!parsed.isTransient) {
          throw new GeminiServiceError(
            parsed.rawMessage,
            parsed.httpStatus || 500,
            parsed.apiStatus
          );
        }

        const hasMoreAttemptsOnModel = attempt < maxAttemptsPerModel;
        if (hasMoreAttemptsOnModel) {
          const delayMs = baseDelayMs * Math.pow(2, attempt - 1);
          await sleep(delayMs);
          continue;
        }

        if (hasNextFallback) {
          console.warn(
            `Gemini model "${model}" unavailable (${parsed.httpStatus} ${parsed.apiStatus}); falling back to "${modelsToTry[modelIndex + 1]}".`
          );
          await sleep(Math.min(baseDelayMs, 300));
        }
      }
    }
  }

  const finalStatus = lastParsedError?.httpStatus || 503;
  const finalApiStatus = lastParsedError?.apiStatus || 'UNAVAILABLE';
  const friendlyMessage =
    finalStatus === 503 || finalApiStatus === 'UNAVAILABLE'
      ? 'The Gemini AI models are temporarily experiencing high demand. Please retry your research prompt in a few moments.'
      : finalStatus === 429 || finalApiStatus === 'RESOURCE_EXHAUSTED'
        ? 'Gemini API rate or quota limit reached. Please wait a moment or check your Gemini API quota in Settings > Secrets.'
        : lastParsedError?.rawMessage ||
          'Unable to generate a research response right now.';

  throw new GeminiServiceError(friendlyMessage, finalStatus, finalApiStatus);
}

export async function generateResearchReply(params: {
  prompt: string;
  tone: ToneOption;
  thinkMode: ThinkModeOption;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  documentContexts?: DocumentContextInput[];
}): Promise<ResearchAssistantOutput> {
  const ai = getGeminiClient();

  const { docsBlock, documentsMeta, warnings } = prepareDocumentContextBlock(
    params.documentContexts
  );

  const historyBlock =
    params.history.length > 0
      ? `Conversation History:\n${params.history
          .slice(-10)
          .map(
            (msg) =>
              `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.text}`
          )
          .join('\n')}\n\n`
      : '';

  const systemInstruction = buildResearchSystemInstruction({
    tone: params.tone,
    thinkMode: params.thinkMode,
    hasDocuments: documentsMeta.length > 0,
  });

  const contents = `${historyBlock}User Question: ${params.prompt}${docsBlock}`;
  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      reply: {
        type: Type.STRING,
        description: 'The main research assistant response formatted in Markdown.',
      },
      metrics: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            label: {
              type: Type.STRING,
              description: 'Short 1-3 word metric or insight label.',
            },
            val: {
              type: Type.STRING,
              description: 'Primary metric value or short summary tag.',
            },
            delta: {
              type: Type.STRING,
              description: 'Supporting context or qualifier.',
            },
          },
          required: ['label', 'val', 'delta'],
        },
      },
    },
    required: ['reply', 'metrics'],
  };

  const { result: response, modelUsed } = await runWithRetriesAndFallback(
    async (model) => {
      const config: {
        systemInstruction: string;
        thinkingConfig?: { thinkingLevel: ThinkingLevel };
        responseMimeType: string;
        responseSchema: typeof responseSchema;
      } = {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
      };

      if (model === PRIMARY_GEMINI_MODEL) {
        config.thinkingConfig = {
          thinkingLevel: mapThinkingLevel(params.thinkMode),
        };
      }

      const res = await ai.models.generateContent({
        model,
        contents,
        config,
      });

      const rawText = (res.text ?? '').trim();
      if (!rawText) {
        throw new GeminiServiceError(
          'Gemini returned an empty response.',
          503,
          'UNAVAILABLE'
        );
      }
      return rawText;
    }
  );

  const parsed = parseAssistantJson(response);
  const bounded = boundReplyForStorage(parsed.reply);
  const combinedWarnings = [...warnings];
  if (bounded.truncatedForStorage) {
    combinedWarnings.push(
      'The AI response exceeded the 20,000-character message limit and was trimmed cleanly.'
    );
  }

  return {
    reply: bounded.text,
    metrics: parsed.metrics,
    modelUsed,
    attachedDocumentsMeta: documentsMeta,
    ...(combinedWarnings.length > 0 ? { warnings: combinedWarnings } : {}),
  };
}
