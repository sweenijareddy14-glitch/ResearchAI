import { getApiBaseUrl } from '../config/urls';
import { auth } from './firebase';

export interface SessionUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  emailVerified: boolean;
  provider: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  firstName?: string;
  lastName?: string;
  displayName: string;
  photoURL?: string;
  provider: string;
  tone: 'Normal' | 'Concise' | 'Detailed';
  thinkMode: 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
  plan?: 'free' | 'pro' | 'team';
  planStatus?: 'active' | 'trialing' | 'canceled';
  reduceAnimations?: boolean;
  showStarterPrompts?: boolean;
}

export interface ResearchProject {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  topic?: string;
  status: 'active' | 'archived';
  createdAt?: string;
  updatedAt?: string;
}

export interface ResearchConversation {
  id: string;
  ownerId: string;
  projectId?: string;
  title: string;
  tone: string;
  thinkMode: string;
  lastMessagePreview?: string;
  messageCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface MetricBox {
  label: string;
  val: string;
  delta: string;
}

export interface AttachedDocumentMeta {
  id?: string;
  title: string;
  fileName?: string;
  sourceType?: string;
  includedChars?: number;
  originalChars?: number;
  truncated?: boolean;
  truncationReason?: string;
}

export interface ChatMessage {
  id?: string;
  role: 'user' | 'assistant';
  text: string;
  metrics?: MetricBox[];
  attachedDocumentIds?: string[];
  attachedDocumentsMeta?: AttachedDocumentMeta[];
  warnings?: string[];
  isError?: boolean;
}

export interface ResearchDocument {
  id: string;
  ownerId: string;
  projectId?: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sourceType: 'upload' | 'article' | 'note' | 'url';
  sourceUrl?: string;
  summary?: string;
  extractedText?: string;
  tags?: string[];
  storageStatus?: 'firebase_storage' | 'extracted_text_only';
  storageBucket?: string;
  storagePath?: string;
  storageNote?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SavedFinding {
  id: string;
  ownerId: string;
  projectId?: string;
  conversationId?: string;
  documentId?: string;
  title: string;
  excerpt: string;
  sourceLabel?: string;
  kind: 'bookmark' | 'finding' | 'citation';
  createdAt?: string;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function getAuthHeaders(
  includeJson = true,
  forceRefreshToken = false
): Promise<HeadersInit> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (!auth.currentUser) {
    await auth.authStateReady().catch(() => undefined);
  }
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken(forceRefreshToken);
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  includeJsonHeader = true
): Promise<T> {
  const base = getApiBaseUrl();
  const executeFetch = async (forceRefreshToken: boolean) => {
    const authHeaders = await getAuthHeaders(
      includeJsonHeader,
      forceRefreshToken
    );
    return fetch(`${base}${path}`, {
      ...options,
      credentials: 'include',
      headers: {
        ...authHeaders,
        ...(options.headers || {}),
      },
    });
  };

  let res = await executeFetch(false);
  if (res.status === 401 && auth.currentUser) {
    res = await executeFetch(true);
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function exchangeHandoffTicket(ticket: string) {
  return apiRequest<{ authenticated: boolean; user: SessionUser }>(
    '/api/auth/handoff/exchange',
    {
      method: 'POST',
      body: JSON.stringify({ ticket }),
    }
  );
}

export async function fetchAuthSession() {
  return apiRequest<{ authenticated: boolean; user: SessionUser | null }>(
    '/api/auth/session'
  );
}

export async function syncAuthSession(idToken: string) {
  return apiRequest<{ authenticated: boolean; user: SessionUser }>(
    '/api/auth/session',
    {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }
  );
}

export async function logoutSession() {
  return apiRequest<{ success: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export async function fetchUserProfile() {
  return apiRequest<{ profile: UserProfile }>('/api/profile');
}

export async function updateUserPreferences(updates: {
  tone?: 'Normal' | 'Concise' | 'Detailed';
  thinkMode?: 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
  displayName?: string;
  reduceAnimations?: boolean;
  showStarterPrompts?: boolean;
  plan?: 'free' | 'pro' | 'team';
  planStatus?: 'active' | 'trialing' | 'canceled';
}) {
  return apiRequest<{ profile: UserProfile }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
}

export async function fetchConversations(options?: { projectId?: string }) {
  const params = new URLSearchParams();
  if (options?.projectId) params.set('projectId', options.projectId);
  const qs = params.toString();
  return apiRequest<{ conversations: ResearchConversation[] }>(
    `/api/conversations${qs ? `?${qs}` : ''}`
  );
}

export async function fetchConversationDetail(conversationId: string) {
  return apiRequest<{
    conversation: ResearchConversation;
    messages: ChatMessage[];
    referencedDocuments?: AttachedDocumentMeta[];
  }>(`/api/conversations/${encodeURIComponent(conversationId)}`);
}

export async function deleteConversation(conversationId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/conversations/${encodeURIComponent(conversationId)}`,
    { method: 'DELETE' }
  );
}

export async function sendChatPrompt(payload: {
  prompt: string;
  conversationId?: string;
  tone: string;
  thinkMode: string;
  projectId?: string;
  attachedDocumentIds?: string[];
}) {
  return apiRequest<{
    conversationId: string;
    userMessage: ChatMessage;
    assistantMessage: ChatMessage;
    attachedDocuments?: AttachedDocumentMeta[];
    warnings?: string[];
    inheritedThreadDocuments?: boolean;
  }>('/api/chat', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchProjects() {
  return apiRequest<{ projects: ResearchProject[] }>('/api/projects');
}

export async function createProject(payload: {
  title: string;
  description?: string;
  topic?: string;
}) {
  return apiRequest<{ project: ResearchProject }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateProject(
  projectId: string,
  updates: {
    title?: string;
    description?: string;
    topic?: string;
    status?: 'active' | 'archived';
  }
) {
  return apiRequest<{ project: ResearchProject }>(
    `/api/projects/${encodeURIComponent(projectId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
}

export async function deleteProject(projectId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/projects/${encodeURIComponent(projectId)}`,
    { method: 'DELETE' }
  );
}

export async function fetchDocuments(options?: {
  projectId?: string;
  scope?: 'library';
  includeText?: boolean;
}) {
  const params = new URLSearchParams();
  if (options?.projectId) params.set('projectId', options.projectId);
  if (options?.scope) params.set('scope', options.scope);
  if (options?.includeText) params.set('includeText', '1');
  const qs = params.toString();
  return apiRequest<{
    documents: ResearchDocument[];
    libraryLimit?: number;
    totalLibraryCount?: number;
  }>(`/api/documents${qs ? `?${qs}` : ''}`);
}

export async function fetchDocumentDetail(documentId: string) {
  return apiRequest<{ document: ResearchDocument }>(
    `/api/documents/${encodeURIComponent(documentId)}`
  );
}

export async function fetchSystemHealth() {
  return apiRequest<{
    status: string;
    firebaseConfigured: boolean;
    storageBucket?: string;
    storageProvisioned?: boolean;
    storageNote?: string;
    geminiConfigured: boolean;
  }>('/api/health');
}

export async function uploadDocumentFile(
  file: File,
  title?: string,
  projectId?: string
) {
  const formData = new FormData();
  formData.append('file', file);
  if (title) formData.append('title', title);
  if (projectId) formData.append('projectId', projectId);
  return apiRequest<{
    document: ResearchDocument;
    extractionTruncated?: boolean;
    extractedChars?: number;
    originalChars?: number;
    truncationWarning?: string;
    storageProvisioned?: boolean;
    storageNote?: string;
  }>(
    '/api/documents/upload',
    {
      method: 'POST',
      body: formData,
    },
    false
  );
}

export async function downloadOriginalDocument(
  documentId: string,
  fileName: string
): Promise<void> {
  const base = getApiBaseUrl();
  const authHeaders = await getAuthHeaders(false);
  const res = await fetch(
    `${base}/api/documents/${encodeURIComponent(documentId)}/download`,
    {
      credentials: 'include',
      headers: authHeaders,
    }
  );
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName || 'document';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export async function createDocumentMetadata(payload: {
  title: string;
  sourceType: 'article' | 'note' | 'url';
  sourceUrl?: string;
  summary?: string;
  extractedText?: string;
  projectId?: string;
}) {
  return apiRequest<{ document: ResearchDocument }>('/api/documents', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateDocument(
  documentId: string,
  updates: {
    title?: string;
    summary?: string;
    extractedText?: string;
    tags?: string[];
    projectId?: string;
  }
) {
  return apiRequest<{ document: ResearchDocument }>(
    `/api/documents/${encodeURIComponent(documentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
}

export async function deleteDocument(documentId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/documents/${encodeURIComponent(documentId)}`,
    { method: 'DELETE' }
  );
}

export async function fetchSavedFindings(options?: { projectId?: string }) {
  const params = new URLSearchParams();
  if (options?.projectId) params.set('projectId', options.projectId);
  const qs = params.toString();
  return apiRequest<{ findings: SavedFinding[] }>(
    `/api/saved${qs ? `?${qs}` : ''}`
  );
}

export async function createSavedFinding(payload: {
  title: string;
  excerpt: string;
  sourceLabel?: string;
  kind: 'bookmark' | 'finding' | 'citation';
  conversationId?: string;
  documentId?: string;
  projectId?: string;
}) {
  return apiRequest<{ finding: SavedFinding }>('/api/saved', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteSavedFinding(findingId: string) {
  return apiRequest<{ deleted: boolean }>(
    `/api/saved/${encodeURIComponent(findingId)}`,
    { method: 'DELETE' }
  );
}
