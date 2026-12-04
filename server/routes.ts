import crypto from 'node:crypto';
import express, { type Response } from 'express';
import multer from 'multer';
import {
  clearSessionCookie,
  consumeHandoffTicket,
  createHandoffTicket,
  requireAuth,
  resolveAuthFromRequest,
  setSessionCookie,
  verifyFirebaseIdToken,
  type AuthedRequest,
} from './auth.js';
import { firebaseConfig } from './config.js';
import {
  createFirestoreDoc,
  deleteFirestoreDoc,
  getFirestoreDoc,
  patchFirestoreDoc,
  queryOwnerCollection,
} from './firestoreRest.js';
import {
  FALLBACK_GEMINI_MODEL,
  GeminiServiceError,
  generateResearchReply,
  listSupportedGeminiModels,
  PRIMARY_GEMINI_MODEL,
  probeGeminiModel,
  type DocumentContextInput,
} from './gemini.js';
import {
  deleteFromFirebaseStorage,
  downloadFromFirebaseStorage,
  probeStorageBucket,
  sanitizeStorageFileName,
  uploadToFirebaseStorage,
  type StorageBucketStatus,
} from './firebaseStorage.js';
import {
  PdfExtractionError,
  extractTextFromPdf,
} from './pdfExtractor.js';
import {
  RESEARCH_LIBRARY_LIMIT,
  findDuplicateLibraryDocument,
  isAllowedUploadFile,
  isLibraryResource,
  isValidDocumentSource,
  isValidFindingKind,
  isValidHttpUrl,
  isValidId,
  isValidPlan,
  isValidPlanStatus,
  isValidProjectStatus,
  isValidThinkMode,
  isValidTone,
  sanitizeString,
  sanitizeTags,
} from './validators.js';
import {
  HttpStatusError,
  filterDocumentsForQuery,
  mergeThreadDocumentIds,
  selectRecentChatHistory,
  unlinkAndDeleteProject,
} from './workspaceHelpers.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB max
    files: 1,
  },
});

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
}

function getBearerIdToken(req: AuthedRequest): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    return token || null;
  }
  return req.user?.idToken || null;
}

function requireBearerIdToken(req: AuthedRequest, res: Response): string | null {
  const token = getBearerIdToken(req);
  if (!token) {
    res.status(401).json({
      error:
        'A fresh Firebase ID token (Authorization: Bearer <token>) is required for Firestore operations.',
    });
    return null;
  }
  return token;
}

function handleApiError(res: Response, err: unknown, fallbackStatus = 500) {
  if (err instanceof HttpStatusError) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err instanceof GeminiServiceError) {
    return res.status(err.httpStatus).json({ error: err.message });
  }
  const message =
    err instanceof Error ? err.message : 'Unexpected server error.';
  if (
    message.includes('PERMISSION_DENIED') ||
    message.includes('Missing or insufficient permissions')
  ) {
    return res.status(403).json({ error: message });
  }
  if (message.includes('GEMINI_API_KEY')) {
    return res.status(503).json({ error: message });
  }
  return res.status(fallbackStatus).json({ error: message });
}

function isDirectLoopback(req: express.Request): boolean {
  if (req.headers['x-forwarded-for']) return false;
  const addr = req.socket.remoteAddress || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function createApiRouter() {
  const router = express.Router();
  let cachedStorageStatus: { status: StorageBucketStatus; expiresAt: number } | null = null;

  async function getStorageStatus(forceRefresh = false): Promise<StorageBucketStatus> {
    if (!forceRefresh && cachedStorageStatus && cachedStorageStatus.expiresAt > Date.now()) {
      return cachedStorageStatus.status;
    }
    const status = await probeStorageBucket(firebaseConfig.storageBucket);
    cachedStorageStatus = { status, expiresAt: Date.now() + 30_000 };
    return status;
  }

  // Health & config status
  router.get('/health', async (req, res) => {
    const storageStatus = await getStorageStatus(req.query.verify === 'storage');
    const base = {
      status: 'ok',
      firebaseConfigured: Boolean(
        firebaseConfig.projectId && firebaseConfig.apiKey
      ),
      storageBucket: storageStatus.bucket,
      storageProvisioned: storageStatus.provisioned,
      storageNote: storageStatus.note,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      primaryModel: PRIMARY_GEMINI_MODEL,
      fallbackModel: FALLBACK_GEMINI_MODEL,
    };

    if (req.query.verify === 'models' && isDirectLoopback(req)) {
      try {
        const models = await listSupportedGeminiModels(100);
        const candidates = [
          'gemini-3.5-flash-lite',
          'gemini-3.1-flash-lite',
          'gemini-4-hydrogen',
          'gemini-2.5-flash',
          'gemini-2.5-flash-lite',
        ];
        const probes = [];
        for (const model of candidates) {
          probes.push(await probeGeminiModel(model));
        }
        return res.json({
          ...base,
          availableModelIds: models.map((m) => m.name),
          probes,
        });
      } catch (err) {
        return res.status(500).json({
          ...base,
          verifyError: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (req.query.verify === 'chat' && isDirectLoopback(req)) {
      try {
        const out = await generateResearchReply({
          prompt:
            'Give one concise sentence summarizing why peer review matters in scientific research.',
          tone: 'Concise',
          thinkMode: 'Fast Reply',
          history: [],
        });
        return res.json({
          ...base,
          liveChatTest: {
            ok: true,
            modelUsed: out.modelUsed,
            reply: out.reply,
            metricsCount: out.metrics.length,
            metrics: out.metrics,
          },
        });
      } catch (err) {
        const status = err instanceof GeminiServiceError ? err.httpStatus : 500;
        return res.status(status).json({
          ...base,
          liveChatTest: {
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          },
        });
      }
    }

    return res.json(base);
  });

  // ---------------------------------------------------------------------------
  // Authentication & Session Endpoints
  // ---------------------------------------------------------------------------
  router.post('/auth/session', async (req, res) => {
    try {
      const idToken =
        typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      if (!idToken) {
        return res.status(400).json({ error: 'idToken is required.' });
      }

      const verifiedUser = await verifyFirebaseIdToken(idToken);
      const firstName = sanitizeString(req.body?.firstName, 80);
      const lastName = sanitizeString(req.body?.lastName, 80);
      const requestedDisplayName = sanitizeString(req.body?.displayName, 160);

      const displayName =
        requestedDisplayName ||
        [firstName, lastName].filter(Boolean).join(' ') ||
        verifiedUser.displayName;

      const userPayload = {
        ...verifiedUser,
        displayName,
      };

      // Ensure user profile exists in Firestore /users/{uid}
      try {
        const existingProfile = await getFirestoreDoc(
          `users/${verifiedUser.uid}`,
          idToken
        );
        if (!existingProfile) {
          await createFirestoreDoc(
            `users/${verifiedUser.uid}`,
            {
              uid: verifiedUser.uid,
              email: verifiedUser.email,
              firstName: firstName || displayName.split(' ')[0] || '',
              lastName:
                lastName || displayName.split(' ').slice(1).join(' ') || '',
              displayName,
              photoURL: verifiedUser.photoURL || '',
              provider: verifiedUser.provider,
              tone: 'Normal',
              thinkMode: 'Deep Think',
              plan: 'free',
              planStatus: 'active',
              reduceAnimations: false,
              showStarterPrompts: true,
            },
            idToken,
            ['createdAt', 'updatedAt']
          );
        }
      } catch (profileErr) {
        // Log but do not block session creation if Firestore write fails transiently
        console.warn('Profile sync warning during /api/auth/session:', profileErr);
      }

      setSessionCookie(req, res, userPayload);
      return res.json({
        authenticated: true,
        user: {
          uid: userPayload.uid,
          email: userPayload.email,
          displayName: userPayload.displayName,
          photoURL: userPayload.photoURL,
          emailVerified: userPayload.emailVerified,
          provider: userPayload.provider,
        },
      });
    } catch (err) {
      return res.status(401).json({
        error:
          err instanceof Error
            ? err.message
            : 'Invalid Firebase authentication token.',
      });
    }
  });

  router.get('/auth/session', async (req, res) => {
    try {
      const user = await resolveAuthFromRequest(req);
      if (!user) {
        return res.json({ authenticated: false, user: null });
      }
      return res.json({
        authenticated: true,
        user: {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
          emailVerified: user.emailVerified,
          provider: user.provider,
        },
      });
    } catch {
      return res.json({ authenticated: false, user: null });
    }
  });

  router.get('/auth/me', async (req, res) => {
    try {
      const user = await resolveAuthFromRequest(req);
      if (!user) {
        return res.status(401).json({ authenticated: false, user: null });
      }
      return res.json({
        authenticated: true,
        user: {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          photoURL: user.photoURL,
          emailVerified: user.emailVerified,
          provider: user.provider,
        },
      });
    } catch {
      return res.status(401).json({ authenticated: false, user: null });
    }
  });

  router.post('/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  router.post('/auth/handoff', requireAuth, (req: AuthedRequest, res) => {
    const idToken = getBearerIdToken(req);
    if (!idToken || !req.user) {
      return res.status(401).json({
        error: 'Bearer Firebase ID token is required to create a handoff ticket.',
      });
    }
    const ticket = createHandoffTicket(req.user, idToken);
    return res.json({ ticket, expiresInSeconds: 60 });
  });

  router.post('/auth/handoff/exchange', (req, res) => {
    const ticket =
      typeof req.body?.ticket === 'string' ? req.body.ticket.trim() : '';
    if (!ticket) {
      return res.status(400).json({ error: 'Handoff ticket is required.' });
    }
    const entry = consumeHandoffTicket(ticket);
    if (!entry) {
      return res
        .status(401)
        .json({ error: 'Handoff ticket is invalid or has expired.' });
    }
    setSessionCookie(req, res, entry.user);
    return res.json({
      authenticated: true,
      user: {
        uid: entry.user.uid,
        email: entry.user.email,
        displayName: entry.user.displayName,
        photoURL: entry.user.photoURL,
        emailVerified: entry.user.emailVerified,
        provider: entry.user.provider,
      },
    });
  });

  // ---------------------------------------------------------------------------
  // User Profile & Preferences
  // ---------------------------------------------------------------------------
  router.get('/profile', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    try {
      const profile = await getFirestoreDoc(`users/${req.user.uid}`, idToken);
      if (!profile) {
        return res.status(404).json({ error: 'User profile not found.' });
      }
      return res.json({ profile });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.patch('/profile', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    try {
      const updates: Record<string, unknown> = {};
      if (req.body?.firstName !== undefined) {
        updates.firstName = sanitizeString(req.body.firstName, 80);
      }
      if (req.body?.lastName !== undefined) {
        updates.lastName = sanitizeString(req.body.lastName, 80);
      }
      if (req.body?.displayName !== undefined) {
        const dn = sanitizeString(req.body.displayName, 160);
        if (!dn) {
          return res
            .status(400)
            .json({ error: 'displayName cannot be empty.' });
        }
        updates.displayName = dn;
      }
      if (req.body?.tone !== undefined) {
        if (!isValidTone(req.body.tone)) {
          return res.status(400).json({ error: 'Invalid tone value.' });
        }
        updates.tone = req.body.tone;
      }
      if (req.body?.thinkMode !== undefined) {
        if (!isValidThinkMode(req.body.thinkMode)) {
          return res.status(400).json({ error: 'Invalid thinkMode value.' });
        }
        updates.thinkMode = req.body.thinkMode;
      }
      if (req.body?.reduceAnimations !== undefined) {
        if (typeof req.body.reduceAnimations !== 'boolean') {
          return res
            .status(400)
            .json({ error: 'reduceAnimations must be a boolean.' });
        }
        updates.reduceAnimations = req.body.reduceAnimations;
      }
      if (req.body?.showStarterPrompts !== undefined) {
        if (typeof req.body.showStarterPrompts !== 'boolean') {
          return res
            .status(400)
            .json({ error: 'showStarterPrompts must be a boolean.' });
        }
        updates.showStarterPrompts = req.body.showStarterPrompts;
      }
      if (req.body?.plan !== undefined) {
        if (!isValidPlan(req.body.plan)) {
          return res.status(400).json({ error: 'Invalid subscription plan.' });
        }
        updates.plan = req.body.plan;
        if (req.body?.planStatus === undefined) {
          updates.planStatus = 'active';
        }
      }
      if (req.body?.planStatus !== undefined) {
        if (!isValidPlanStatus(req.body.planStatus)) {
          return res.status(400).json({ error: 'Invalid planStatus value.' });
        }
        updates.planStatus = req.body.planStatus;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No valid fields to update.' });
      }

      await patchFirestoreDoc(`users/${req.user.uid}`, updates, idToken, true);
      const profile = await getFirestoreDoc(`users/${req.user.uid}`, idToken);
      return res.json({ profile });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Research Projects
  // ---------------------------------------------------------------------------
  router.get('/projects', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    try {
      const projects = await queryOwnerCollection<Record<string, unknown>>(
        'projects',
        req.user.uid,
        idToken,
        undefined,
        {
          limit: 500,
          orderBy: { field: 'updatedAt', direction: 'DESCENDING' },
        }
      );
      projects.sort((a, b) =>
        String(b.updatedAt || b.createdAt || '').localeCompare(
          String(a.updatedAt || a.createdAt || '')
        )
      );
      return res.json({ projects });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.post('/projects', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    try {
      const title = sanitizeString(req.body?.title, 160);
      if (!title) {
        return res.status(400).json({ error: 'Project title is required.' });
      }
      const id = generateId('proj');
      const description = sanitizeString(req.body?.description, 1000);
      const topic = sanitizeString(req.body?.topic, 100);

      await createFirestoreDoc(
        `projects/${id}`,
        {
          id,
          ownerId: req.user.uid,
          title,
          description,
          topic,
          status: 'active',
        },
        idToken
      );
      const project = await getFirestoreDoc(`projects/${id}`, idToken);
      return res.status(201).json({ project });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.patch('/projects/:id', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const projectId = req.params.id;
    if (!isValidId(projectId)) {
      return res.status(400).json({ error: 'Invalid project ID.' });
    }
    try {
      const updates: Record<string, unknown> = {};
      if (req.body?.title !== undefined) {
        const title = sanitizeString(req.body.title, 160);
        if (!title) {
          return res.status(400).json({ error: 'Title cannot be empty.' });
        }
        updates.title = title;
      }
      if (req.body?.description !== undefined) {
        updates.description = sanitizeString(req.body.description, 1000);
      }
      if (req.body?.topic !== undefined) {
        updates.topic = sanitizeString(req.body.topic, 100);
      }
      if (req.body?.status !== undefined) {
        if (!isValidProjectStatus(req.body.status)) {
          return res.status(400).json({ error: 'Invalid project status.' });
        }
        updates.status = req.body.status;
      }
      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No valid update fields.' });
      }

      await patchFirestoreDoc(`projects/${projectId}`, updates, idToken, true);
      const project = await getFirestoreDoc(`projects/${projectId}`, idToken);
      return res.json({ project });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.delete(
    '/projects/:id',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const projectId = req.params.id;
      if (!isValidId(projectId)) {
        return res.status(400).json({ error: 'Invalid project ID.' });
      }
      const ownerUid = req.user.uid;
      try {
        const result = await unlinkAndDeleteProject({
          projectId,
          ownerUid,
          store: {
            getProject: (id) =>
              getFirestoreDoc<Record<string, unknown>>(`projects/${id}`, idToken),
            listOwnerItems: (collection, targetProjectId) =>
              queryOwnerCollection<Record<string, unknown>>(
                collection,
                ownerUid,
                idToken,
                undefined,
                {
                  limit: 500,
                  extraFilters: [{ field: 'projectId', value: targetProjectId }],
                }
              ),
            patchUnlink: (collection, id, includeUpdatedAt) =>
              patchFirestoreDoc(
                `${collection}/${id}`,
                { projectId: '' },
                idToken,
                includeUpdatedAt
              ),
            deleteProject: (id) =>
              deleteFirestoreDoc(`projects/${id}`, idToken),
          },
        });
        return res.json(result);
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Conversations & Messages
  // ---------------------------------------------------------------------------
  router.get('/conversations', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const rawProjectId =
      typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
    if (rawProjectId && !isValidId(rawProjectId)) {
      return res.status(400).json({ error: 'Invalid project ID filter.' });
    }
    try {
      const conversations = await queryOwnerCollection<Record<string, unknown>>(
        'conversations',
        req.user.uid,
        idToken,
        undefined,
        {
          limit: 500,
          orderBy: { field: 'updatedAt', direction: 'DESCENDING' },
          ...(rawProjectId
            ? { extraFilters: [{ field: 'projectId', value: rawProjectId }] }
            : {}),
        }
      );
      conversations.sort((a, b) =>
        String(b.updatedAt || b.createdAt || '').localeCompare(
          String(a.updatedAt || a.createdAt || '')
        )
      );
      return res.json({ conversations });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.post(
    '/conversations',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      try {
        const title = sanitizeString(
          req.body?.title,
          200,
          'Research Session'
        );
        const tone = isValidTone(req.body?.tone) ? req.body.tone : 'Normal';
        const thinkMode = isValidThinkMode(req.body?.thinkMode)
          ? req.body.thinkMode
          : 'Deep Think';
        const projectId = isValidId(req.body?.projectId)
          ? req.body.projectId
          : '';

        const id = generateId('conv');
        await createFirestoreDoc(
          `conversations/${id}`,
          {
            id,
            ownerId: req.user.uid,
            ...(projectId ? { projectId } : {}),
            title,
            tone,
            thinkMode,
            lastMessagePreview: '',
            messageCount: 0,
          },
          idToken
        );
        const conversation = await getFirestoreDoc(
          `conversations/${id}`,
          idToken
        );
        return res.status(201).json({ conversation });
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  router.get(
    '/conversations/:id',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const conversationId = req.params.id;
      if (!isValidId(conversationId)) {
        return res.status(400).json({ error: 'Invalid conversation ID.' });
      }
      try {
        let conversation: Record<string, unknown> | null = null;
        try {
          conversation = await getFirestoreDoc<Record<string, unknown>>(
            `conversations/${conversationId}`,
            idToken
          );
        } catch (getErr) {
          const msg = getErr instanceof Error ? getErr.message : '';
          if (
            !msg.includes('PERMISSION_DENIED') &&
            !msg.includes('Missing or insufficient permissions')
          ) {
            throw getErr;
          }
          // When Firestore rules require existing().ownerId == uid on get,
          // deleted/missing docs trigger PERMISSION_DENIED. Distinguish an
          // owner's deleted finding-linked conversation (404) from another user's doc (403).
          const ownedConvs = await queryOwnerCollection<Record<string, unknown>>(
            'conversations',
            req.user.uid,
            idToken,
            undefined,
            { limit: 500 }
          );
          conversation =
            ownedConvs.find((c) => c.id === conversationId) || null;
          if (!conversation) {
            const ownedFindings = await queryOwnerCollection<Record<string, unknown>>(
              'savedFindings',
              req.user.uid,
              idToken,
              undefined,
              { limit: 500 }
            );
            const hasOwnedFindingRef = ownedFindings.some(
              (f) => f.conversationId === conversationId
            );
            if (hasOwnedFindingRef) {
              return res.status(404).json({
                error: 'This conversation was deleted or is no longer available.',
              });
            }
            return res.status(403).json({
              error: 'You do not have permission to access this conversation.',
            });
          }
        }

        if (!conversation) {
          return res.status(404).json({ error: 'Conversation not found.' });
        }
        if (conversation.ownerId !== req.user.uid) {
          return res.status(403).json({
            error: 'You do not have permission to access this conversation.',
          });
        }

        const messages = await queryOwnerCollection<Record<string, unknown>>(
          'messages',
          req.user.uid,
          idToken,
          `conversations/${conversationId}`,
          {
            limit: 500,
            orderBy: { field: 'createdAt', direction: 'ASCENDING' },
          }
        );
        messages.sort((a, b) =>
          String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
        );

        const uniqueReferencedDocIds = Array.from(
          new Set(
            messages.flatMap((m) =>
              Array.isArray(m.attachedDocumentIds)
                ? m.attachedDocumentIds.filter((id): id is string => isValidId(id))
                : []
            )
          )
        ).slice(0, 10);

        const referencedDocuments: Array<{
          id: string;
          title: string;
          fileName?: string;
          sourceType?: string;
          truncated: boolean;
        }> = [];
        for (const refDocId of uniqueReferencedDocIds) {
          const refDoc = await getFirestoreDoc<Record<string, unknown>>(
            `documents/${refDocId}`,
            idToken
          ).catch(() => null);
          if (refDoc && refDoc.ownerId === req.user.uid) {
            const summaryStr = String(refDoc.summary || '');
            const extractedStr = String(refDoc.extractedText || '');
            referencedDocuments.push({
              id: refDocId,
              title: String(refDoc.title || refDoc.fileName || 'Document'),
              ...(typeof refDoc.fileName === 'string' ? { fileName: refDoc.fileName } : {}),
              ...(typeof refDoc.sourceType === 'string' ? { sourceType: refDoc.sourceType } : {}),
              truncated:
                /truncated at 48k chars/i.test(summaryStr) ||
                extractedStr.length >= 48000,
            });
          }
        }

        return res.json({ conversation, messages, referencedDocuments });
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  router.patch(
    '/conversations/:id',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const conversationId = req.params.id;
      if (!isValidId(conversationId)) {
        return res.status(400).json({ error: 'Invalid conversation ID.' });
      }
      try {
        const title = sanitizeString(req.body?.title, 200);
        if (!title) {
          return res.status(400).json({ error: 'Title is required.' });
        }
        await patchFirestoreDoc(
          `conversations/${conversationId}`,
          { title },
          idToken,
          true
        );
        const conversation = await getFirestoreDoc(
          `conversations/${conversationId}`,
          idToken
        );
        return res.json({ conversation });
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  router.delete(
    '/conversations/:id',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const conversationId = req.params.id;
      if (!isValidId(conversationId)) {
        return res.status(400).json({ error: 'Invalid conversation ID.' });
      }
      try {
        // Delete child messages owned by the caller before deleting parent doc
        const childMessages = await queryOwnerCollection<Record<string, unknown>>(
          'messages',
          req.user.uid,
          idToken,
          `conversations/${conversationId}`,
          { limit: 500 }
        ).catch(() => []);
        for (const msg of childMessages) {
          const msgId = typeof msg.id === 'string' ? msg.id : '';
          if (msgId && isValidId(msgId)) {
            await deleteFirestoreDoc(
              `conversations/${conversationId}/messages/${msgId}`,
              idToken
            ).catch(() => undefined);
          }
        }
        await deleteFirestoreDoc(`conversations/${conversationId}`, idToken);
        return res.json({ deleted: true, id: conversationId });
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // AI Research Chat Endpoint (Server-Side Gemini + Firestore Persistence)
  // ---------------------------------------------------------------------------
  router.post('/chat', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;

    const prompt = sanitizeString(req.body?.prompt, 15000);
    if (!prompt) {
      return res.status(400).json({ error: 'Prompt text is required.' });
    }

    const tone = isValidTone(req.body?.tone) ? req.body.tone : 'Normal';
    const thinkMode = isValidThinkMode(req.body?.thinkMode)
      ? req.body.thinkMode
      : 'Deep Think';
    const projectId = isValidId(req.body?.projectId)
      ? req.body.projectId
      : '';
    const attachedDocumentIds = Array.isArray(req.body?.attachedDocumentIds)
      ? req.body.attachedDocumentIds
          .filter((id: unknown): id is string => isValidId(id))
          .slice(0, 5)
      : [];

    let conversationId = isValidId(req.body?.conversationId)
      ? req.body.conversationId
      : '';

    try {
      let existingCount = 0;
      let existingMessages: Array<Record<string, unknown>> = [];
      let history: Array<{ role: 'user' | 'assistant'; text: string }> = [];

      if (conversationId) {
        const existingConv = await getFirestoreDoc<Record<string, unknown>>(
          `conversations/${conversationId}`,
          idToken
        );
        if (!existingConv) {
          return res.status(404).json({ error: 'Conversation not found.' });
        }
        existingCount = Number(existingConv.messageCount || 0);
        existingMessages = await queryOwnerCollection<Record<string, unknown>>(
          'messages',
          req.user.uid,
          idToken,
          `conversations/${conversationId}`,
          {
            limit: 40,
            orderBy: { field: 'createdAt', direction: 'DESCENDING' },
            fallbackLimit: 500,
          }
        );
        history = selectRecentChatHistory(existingMessages, 20);
      } else {
        conversationId = generateId('conv');
        await createFirestoreDoc(
          `conversations/${conversationId}`,
          {
            id: conversationId,
            ownerId: req.user.uid,
            ...(projectId ? { projectId } : {}),
            title: prompt.slice(0, 120),
            tone,
            thinkMode,
            lastMessagePreview: prompt.slice(0, 280),
            messageCount: 0,
          },
          idToken
        );
      }

      const { effectiveIds: targetDocIds, inheritedFromThread } =
        mergeThreadDocumentIds(attachedDocumentIds, existingMessages, 3);

      // Load attached (or thread-inherited) document contexts owned by the user
      const documentContexts: DocumentContextInput[] = [];
      for (const docId of targetDocIds) {
        const docRecord = await getFirestoreDoc<Record<string, unknown>>(
          `documents/${docId}`,
          idToken
        ).catch(() => null);
        if (docRecord && docRecord.ownerId === req.user.uid) {
          const extracted = String(docRecord.extractedText || '').trim();
          const summary = String(docRecord.summary || '').trim();
          const content =
            extracted || summary || `File: ${String(docRecord.fileName || '')}`;
          documentContexts.push({
            id: docId,
            title: String(docRecord.title || 'Attached Document'),
            fileName: String(docRecord.fileName || ''),
            sourceType: String(docRecord.sourceType || ''),
            content,
            extractionTruncated:
              /truncated at 48k chars/i.test(summary) || extracted.length >= 48000,
          });
        }
      }

      // Call Gemini server-side
      const aiResult = await generateResearchReply({
        prompt,
        tone,
        thinkMode,
        history,
        documentContexts,
      });

      const userMsgId = generateId('msg');
      const assistantMsgId = generateId('msg');

      await createFirestoreDoc(
        `conversations/${conversationId}/messages/${userMsgId}`,
        {
          id: userMsgId,
          ownerId: req.user.uid,
          conversationId,
          role: 'user',
          text: prompt,
          ...(attachedDocumentIds.length > 0 ? { attachedDocumentIds } : {}),
        },
        idToken,
        ['createdAt']
      );

      await createFirestoreDoc(
        `conversations/${conversationId}/messages/${assistantMsgId}`,
        {
          id: assistantMsgId,
          ownerId: req.user.uid,
          conversationId,
          role: 'assistant',
          text: aiResult.reply,
          ...(targetDocIds.length > 0 ? { attachedDocumentIds: targetDocIds } : {}),
          ...(aiResult.metrics.length > 0 ? { metrics: aiResult.metrics } : {}),
        },
        idToken,
        ['createdAt']
      );

      await patchFirestoreDoc(
        `conversations/${conversationId}`,
        {
          lastMessagePreview: aiResult.reply.slice(0, 280),
          messageCount: existingCount + 2,
        },
        idToken,
        true
      );

      return res.json({
        conversationId,
        userMessage: {
          id: userMsgId,
          role: 'user',
          text: prompt,
          attachedDocumentIds,
        },
        assistantMessage: {
          id: assistantMsgId,
          role: 'assistant',
          text: aiResult.reply,
          metrics: aiResult.metrics,
          attachedDocumentIds: targetDocIds,
        },
        attachedDocuments: aiResult.attachedDocumentsMeta || [],
        warnings: aiResult.warnings || [],
        inheritedThreadDocuments: inheritedFromThread,
      });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  // ---------------------------------------------------------------------------
  // Documents & Article Metadata
  // ---------------------------------------------------------------------------
  router.get('/documents', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const rawProjectId =
      typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
    if (rawProjectId && !isValidId(rawProjectId)) {
      return res.status(400).json({ error: 'Invalid project ID filter.' });
    }
    const scope =
      typeof req.query.scope === 'string' ? req.query.scope.trim() : '';
    const includeText = req.query.includeText === '1' || req.query.includeText === 'true';
    try {
      const rawDocs = await queryOwnerCollection<Record<string, unknown>>(
        'documents',
        req.user.uid,
        idToken,
        undefined,
        {
          limit: 500,
          orderBy: { field: 'updatedAt', direction: 'DESCENDING' },
        }
      );
      const { documents, totalLibraryCount } = filterDocumentsForQuery(rawDocs, {
        projectId: rawProjectId || undefined,
        scope: scope || undefined,
        includeText,
      });
      return res.json({
        documents,
        libraryLimit: RESEARCH_LIBRARY_LIMIT,
        totalLibraryCount,
      });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.get('/documents/:id', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const docId = req.params.id;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }
    try {
      const document = await getFirestoreDoc<Record<string, unknown>>(
        `documents/${docId}`,
        idToken
      );
      if (!document) {
        return res.status(404).json({ error: 'Document not found.' });
      }
      if (document.ownerId !== req.user.uid) {
        return res.status(403).json({
          error: 'You do not have permission to access this document.',
        });
      }
      return res.json({ document });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.post(
    '/documents/upload',
    requireAuth,
    upload.single('file'),
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'No file uploaded.' });
      }
      if (!isAllowedUploadFile(file.mimetype, file.originalname)) {
        return res.status(400).json({
          error:
            'Unsupported file type. Allowed formats: .txt, .md, .csv, .json, .pdf.',
        });
      }
      try {
        const safeFileName = sanitizeString(file.originalname, 240, 'upload.txt');
        const title = sanitizeString(
          req.body?.title,
          240,
          safeFileName.replace(/\.[^.]+$/, '') || 'Uploaded Document'
        );
        const projectId = isValidId(req.body?.projectId)
          ? req.body.projectId
          : '';

        const existingDocs = await queryOwnerCollection<Record<string, unknown>>(
          'documents',
          req.user.uid,
          idToken,
          undefined,
          { limit: 500 }
        );
        const libraryDocs = existingDocs.filter((d) => isLibraryResource(d));
        if (libraryDocs.length >= RESEARCH_LIBRARY_LIMIT) {
          return res.status(400).json({
            error: `Research Library limit reached (${RESEARCH_LIBRARY_LIMIT} saved resources max). Remove an older item before uploading another.`,
          });
        }
        const duplicateError = findDuplicateLibraryDocument(libraryDocs, {
          title,
          fileName: safeFileName,
          sizeBytes: file.size,
          sourceType: 'upload',
          projectId,
        });
        if (duplicateError) {
          return res.status(409).json({ error: duplicateError });
        }

        const isPdf =
          file.mimetype === 'application/pdf' || /\.pdf$/i.test(safeFileName);
        let extractedText = '';
        let pdfPagesLabel = '';
        let extractionTruncated = false;
        let originalChars = 0;

        if (isPdf) {
          const pdfResult = await extractTextFromPdf(file.buffer);
          extractedText = pdfResult.text;
          extractionTruncated = pdfResult.truncated;
          originalChars = extractedText.length;
          pdfPagesLabel = `PDF (${pdfResult.totalPages} ${pdfResult.totalPages === 1 ? 'page' : 'pages'})${pdfResult.truncated ? ' · truncated at 48k chars' : ''}: `;
        } else {
          const rawText = file.buffer
            .toString('utf-8')
            .replace(/\r\n/g, '\n')
            .trim();
          if (!rawText) {
            return res.status(400).json({
              error: 'Uploaded text document is empty.',
            });
          }
          originalChars = rawText.length;
          extractionTruncated = rawText.length > 48000;
          extractedText = rawText.slice(0, 48000);
          pdfPagesLabel = extractionTruncated
            ? `Text (${originalChars.toLocaleString()} chars · truncated at 48k chars): `
            : '';
        }

        const id = generateId('doc');
        const tags = sanitizeTags(
          typeof req.body?.tags === 'string'
            ? req.body.tags.split(',')
            : req.body?.tags
        );

        const defaultSummary = `${pdfPagesLabel}${extractedText.slice(0, 260)}`;
        const summary = sanitizeString(
          req.body?.summary,
          4000,
          defaultSummary
        );

        const mimeType = isPdf
          ? 'application/pdf'
          : sanitizeString(file.mimetype, 120, 'text/plain');

        const storageResult = await uploadToFirebaseStorage({
          bucket: firebaseConfig.storageBucket,
          uid: req.user.uid,
          docId: id,
          fileName: safeFileName,
          contentType: mimeType,
          buffer: file.buffer,
          idToken,
        });

        await createFirestoreDoc(
          `documents/${id}`,
          {
            id,
            ownerId: req.user.uid,
            ...(projectId ? { projectId } : {}),
            title,
            fileName: safeFileName,
            mimeType,
            sizeBytes: file.size,
            sourceType: 'upload',
            summary,
            extractedText,
            storageStatus: storageResult.stored
              ? 'firebase_storage'
              : 'extracted_text_only',
            ...(storageResult.bucket ? { storageBucket: storageResult.bucket } : {}),
            ...(storageResult.stored && storageResult.objectPath
              ? { storagePath: storageResult.objectPath }
              : {}),
            storageNote: sanitizeString(storageResult.note, 500),
            ...(tags.length > 0 ? { tags } : {}),
          },
          idToken
        );
        const document = await getFirestoreDoc(`documents/${id}`, idToken);
        const truncationWarning = extractionTruncated
          ? `"${title}" was truncated at the 48,000-character indexing limit; content beyond 48,000 characters is not included in AI analysis.`
          : undefined;

        return res.status(201).json({
          document,
          extractionTruncated,
          extractedChars: extractedText.length,
          originalChars,
          ...(truncationWarning ? { truncationWarning } : {}),
          storageProvisioned: storageResult.stored,
          storageNote: storageResult.note,
        });
      } catch (err) {
        if (err instanceof PdfExtractionError) {
          return res.status(err.statusCode).json({ error: err.message });
        }
        return handleApiError(res, err);
      }
    }
  );

  router.post('/documents', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    try {
      const title = sanitizeString(req.body?.title, 240);
      if (!title) {
        return res.status(400).json({ error: 'Document title is required.' });
      }
      const sourceType = isValidDocumentSource(req.body?.sourceType)
        ? req.body.sourceType
        : 'article';
      const fileName = sanitizeString(req.body?.fileName, 240, title);
      const mimeType = sanitizeString(req.body?.mimeType, 120, 'text/plain');
      const sourceUrl = sanitizeString(req.body?.sourceUrl, 1000);
      if (sourceUrl && !isValidHttpUrl(sourceUrl)) {
        return res.status(400).json({
          error: 'Article URL must be a valid http:// or https:// URL.',
        });
      }
      const summary = sanitizeString(req.body?.summary, 4000);
      const extractedText = sanitizeString(req.body?.extractedText, 48000);
      const projectId = isValidId(req.body?.projectId)
        ? req.body.projectId
        : '';
      const tags = sanitizeTags(req.body?.tags);

      if (sourceType !== 'note') {
        const existingDocs = await queryOwnerCollection<Record<string, unknown>>(
          'documents',
          req.user.uid,
          idToken,
          undefined,
          { limit: 500 }
        );
        const libraryDocs = existingDocs.filter((d) => isLibraryResource(d));
        if (libraryDocs.length >= RESEARCH_LIBRARY_LIMIT) {
          return res.status(400).json({
            error: `Research Library limit reached (${RESEARCH_LIBRARY_LIMIT} saved resources max). Remove an older item before saving another.`,
          });
        }
        const duplicateError = findDuplicateLibraryDocument(libraryDocs, {
          title,
          fileName,
          sourceType,
          sourceUrl,
          projectId,
        });
        if (duplicateError) {
          return res.status(409).json({ error: duplicateError });
        }
      }

      const id = generateId('doc');
      await createFirestoreDoc(
        `documents/${id}`,
        {
          id,
          ownerId: req.user.uid,
          ...(projectId ? { projectId } : {}),
          title,
          fileName,
          mimeType,
          sizeBytes: Buffer.byteLength(extractedText || summary || title, 'utf-8'),
          sourceType,
          ...(sourceUrl ? { sourceUrl } : {}),
          ...(summary ? { summary } : {}),
          ...(extractedText ? { extractedText } : {}),
          ...(tags.length > 0 ? { tags } : {}),
        },
        idToken
      );
      const document = await getFirestoreDoc(`documents/${id}`, idToken);
      return res.status(201).json({ document });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.patch('/documents/:id', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const docId = req.params.id;
    if (!isValidId(docId)) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }
    try {
      const updates: Record<string, unknown> = {};
      if (req.body?.projectId !== undefined) {
        const rawProjectId =
          typeof req.body.projectId === 'string' ? req.body.projectId.trim() : '';
        if (rawProjectId && !isValidId(rawProjectId)) {
          return res.status(400).json({ error: 'Invalid project ID.' });
        }
        updates.projectId = rawProjectId;
      } else {
        if (req.body?.title !== undefined) {
          const title = sanitizeString(req.body.title, 240);
          if (!title) {
            return res.status(400).json({ error: 'Title cannot be empty.' });
          }
          updates.title = title;
        }
        if (req.body?.summary !== undefined) {
          updates.summary = sanitizeString(req.body.summary, 4000);
        }
        if (req.body?.extractedText !== undefined) {
          updates.extractedText = sanitizeString(req.body.extractedText, 48000);
        }
        if (req.body?.tags !== undefined) {
          updates.tags = sanitizeTags(req.body.tags);
        }
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'No valid update fields.' });
      }

      await patchFirestoreDoc(`documents/${docId}`, updates, idToken, true);
      const document = await getFirestoreDoc(`documents/${docId}`, idToken);
      return res.json({ document });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.get(
    '/documents/:id/download',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const docId = req.params.id;
      if (!isValidId(docId)) {
        return res.status(400).json({ error: 'Invalid document ID.' });
      }
      try {
        const docRecord = await getFirestoreDoc<Record<string, unknown>>(
          `documents/${docId}`,
          idToken
        );
        if (!docRecord) {
          return res.status(404).json({ error: 'Document not found.' });
        }
        if (docRecord.ownerId !== req.user.uid) {
          return res.status(403).json({
            error: 'You do not have permission to access this document.',
          });
        }
        const storageStatus = String(docRecord.storageStatus || '');
        const storagePath = String(docRecord.storagePath || '');
        const storageBucket = String(
          docRecord.storageBucket || firebaseConfig.storageBucket || ''
        );

        if (storageStatus !== 'firebase_storage' || !storagePath || !storageBucket) {
          return res.status(404).json({
            error:
              String(docRecord.storageNote || '') ||
              'Original raw file is not stored because Firebase Storage is not provisioned for this project.',
          });
        }

        const downloaded = await downloadFromFirebaseStorage({
          bucket: storageBucket,
          objectPath: storagePath,
          idToken,
        });
        if (!downloaded.ok) {
          return res.status(downloaded.status).json({ error: downloaded.error });
        }

        const safeName = sanitizeStorageFileName(
          String(docRecord.fileName || 'document')
        );
        res.setHeader(
          'Content-Type',
          String(docRecord.mimeType || downloaded.contentType || 'application/octet-stream')
        );
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${safeName}"`
        );
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.send(downloaded.buffer);
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  router.delete(
    '/documents/:id',
    requireAuth,
    async (req: AuthedRequest, res) => {
      const idToken = requireBearerIdToken(req, res);
      if (!idToken || !req.user) return;
      const docId = req.params.id;
      if (!isValidId(docId)) {
        return res.status(400).json({ error: 'Invalid document ID.' });
      }
      try {
        const existingDoc = await getFirestoreDoc<Record<string, unknown>>(
          `documents/${docId}`,
          idToken
        ).catch(() => null);
        if (
          existingDoc &&
          existingDoc.ownerId === req.user.uid &&
          typeof existingDoc.storagePath === 'string' &&
          existingDoc.storagePath
        ) {
          await deleteFromFirebaseStorage({
            bucket: String(
              existingDoc.storageBucket || firebaseConfig.storageBucket || ''
            ),
            objectPath: existingDoc.storagePath,
            idToken,
          });
        }
        await deleteFirestoreDoc(`documents/${docId}`, idToken);
        return res.json({ deleted: true, id: docId });
      } catch (err) {
        return handleApiError(res, err);
      }
    }
  );

  // ---------------------------------------------------------------------------
  // Saved Findings & Bookmarks
  // ---------------------------------------------------------------------------
  router.get('/saved', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const rawProjectId =
      typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
    if (rawProjectId && !isValidId(rawProjectId)) {
      return res.status(400).json({ error: 'Invalid project ID filter.' });
    }
    try {
      const findings = await queryOwnerCollection<Record<string, unknown>>(
        'savedFindings',
        req.user.uid,
        idToken,
        undefined,
        {
          limit: 500,
          orderBy: { field: 'createdAt', direction: 'DESCENDING' },
          ...(rawProjectId
            ? { extraFilters: [{ field: 'projectId', value: rawProjectId }] }
            : {}),
        }
      );
      findings.sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      return res.json({ findings });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.post('/saved', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    try {
      const title = sanitizeString(req.body?.title, 240);
      const excerpt = sanitizeString(req.body?.excerpt, 5000);
      if (!title || !excerpt) {
        return res
          .status(400)
          .json({ error: 'Title and excerpt are required.' });
      }
      const id = generateId('find');
      const kind = isValidFindingKind(req.body?.kind)
        ? req.body.kind
        : 'finding';
      const sourceLabel = sanitizeString(req.body?.sourceLabel, 200);
      const projectId = isValidId(req.body?.projectId)
        ? req.body.projectId
        : '';
      const conversationId = isValidId(req.body?.conversationId)
        ? req.body.conversationId
        : '';
      const documentId = isValidId(req.body?.documentId)
        ? req.body.documentId
        : '';

      await createFirestoreDoc(
        `savedFindings/${id}`,
        {
          id,
          ownerId: req.user.uid,
          ...(projectId ? { projectId } : {}),
          ...(conversationId ? { conversationId } : {}),
          ...(documentId ? { documentId } : {}),
          title,
          excerpt,
          ...(sourceLabel ? { sourceLabel } : {}),
          kind,
        },
        idToken,
        ['createdAt']
      );
      const finding = await getFirestoreDoc(`savedFindings/${id}`, idToken);
      return res.status(201).json({ finding });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  router.delete('/saved/:id', requireAuth, async (req: AuthedRequest, res) => {
    const idToken = requireBearerIdToken(req, res);
    if (!idToken || !req.user) return;
    const findingId = req.params.id;
    if (!isValidId(findingId)) {
      return res.status(400).json({ error: 'Invalid finding ID.' });
    }
    try {
      await deleteFirestoreDoc(`savedFindings/${findingId}`, idToken);
      return res.json({ deleted: true, id: findingId });
    } catch (err) {
      return handleApiError(res, err);
    }
  });

  return router;
}
