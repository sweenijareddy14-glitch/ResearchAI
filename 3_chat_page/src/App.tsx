/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  AlertTriangle,
  FileText,
  Menu,
  X,
} from 'lucide-react';
import { AssistantMessage } from './components/AssistantMessage';
import { ChatComposer } from './components/ChatComposer';
import { LibraryPage } from './components/LibraryPage';
import { ProjectsPage } from './components/ProjectsPage';
import { ProjectWorkspacePage } from './components/ProjectWorkspacePage';
import { ResearchOrb, ORB_IMAGE_SRC } from './components/ResearchOrb';
import { SavedFindingsPage } from './components/SavedFindingsPage';
import { SessionHeader } from './components/SessionHeader';
import { SettingsPage } from './components/SettingsPage';
import { WorkspaceLauncherDrawer } from './components/WorkspaceLauncherDrawer';
import {
  buildSignInRedirectUrl,
  getLandingBaseUrl,
} from './config/urls';
import {
  createDocumentMetadata,
  createProject,
  createSavedFinding,
  deleteConversation,
  deleteDocument,
  deleteProject,
  deleteSavedFinding,
  exchangeHandoffTicket,
  fetchAuthSession,
  fetchConversationDetail,
  fetchConversations,
  fetchDocumentDetail,
  fetchDocuments,
  fetchProjects,
  fetchSavedFindings,
  fetchSystemHealth,
  fetchUserProfile,
  logoutSession,
  sendChatPrompt,
  syncAuthSession,
  updateDocument,
  updateProject,
  updateUserPreferences,
  uploadDocumentFile,
  type AttachedDocumentMeta,
  type ChatMessage,
  type ResearchConversation,
  type ResearchDocument,
  type ResearchProject,
  type SavedFinding,
  type SessionUser,
  type UserProfile,
} from './lib/api';
import { auth } from './lib/firebase';
import {
  buildResponseMarkdownFilename,
  copyTextToClipboard,
  formatAssistantExportMarkdown,
  resolveMessageSources,
} from './lib/chatFormatting';
import {
  DEFAULT_RESEARCH_LIBRARY_LIMIT,
  buildChatRoutePath,
  computeComposerTextareaHeight,
  computeOverviewSummary,
  getCollectionErrorSummary,
  isDistractionFreeChatView,
  parseChatRoute,
  unlinkProjectFromRecords,
  type RouteState,
  type ViewMode,
  type WorkspaceCollectionKey,
} from './lib/workspaceUtils';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';
type PopoverType = null | 'agents' | 'alerts' | 'all-recent' | 'profile';
type LazyCollectionKey = 'projects' | 'documents' | 'savedFindings';
type FeedbackBanner = { type: 'ok' | 'err'; text: string };

interface AgentItem {
  name: string;
  status: 'Running' | 'Paused';
}

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionLike {
  lang: string;
  onresult: ((evt: SpeechRecognitionResultEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

const AVATAR_IMAGE_SRC = '/src/assets/images/avatar_jason_1794824367798.jpg';

const INITIAL_AGENTS: AgentItem[] = [
  { name: 'Research Synthesiser', status: 'Running' },
  { name: 'Document Analyser', status: 'Running' },
  { name: 'Citation Tracker', status: 'Running' },
  { name: 'Fact Cross-Checker', status: 'Running' },
  { name: 'Summary Generator', status: 'Running' },
  { name: 'Topic Explorer', status: 'Running' },
];

const STARTER_PROMPTS = [
  {
    q: 'Summarise key breakthroughs and open challenges in reasoning-capable language models.',
    t: 'Starter',
  },
  {
    q: 'Compare qualitative vs. mixed-methods research designs for user behaviour studies.',
    t: 'Starter',
  },
  {
    q: 'Outline a structured literature review framework for evaluating clinical AI tools.',
    t: 'Starter',
  },
  {
    q: 'Draft clear research hypotheses and methodology steps for an energy grid study.',
    t: 'Starter',
  },
];

function formatRelativeDate(iso?: string): string {
  if (!iso) return 'Recent';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Recent';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function App() {
  const initialRouteRef = useRef<RouteState>(
    typeof window !== 'undefined'
      ? parseChatRoute(window.location.pathname)
      : { view: 'hero' }
  );

  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [sessionUser, setSessionUser] = useState<SessionUser | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [dataLoading, setDataLoading] = useState<boolean>(true);

  const [route, setRoute] = useState<RouteState>(initialRouteRef.current);
  const [historyStack, setHistoryStack] = useState<string[]>([
    buildChatRoutePath(initialRouteRef.current),
  ]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);

  const [tone, setTone] = useState<'Normal' | 'Concise' | 'Detailed'>('Normal');
  const [think, setThink] = useState<'Deep Think' | 'Fast Reply' | 'Forecast Sim'>('Deep Think');
  const [reduceAnimationsPref, setReduceAnimationsPref] = useState<boolean>(false);
  const [showStarterPrompts, setShowStarterPrompts] = useState<boolean>(true);

  const [attachedDocId, setAttachedDocId] = useState<string | null>(null);
  const [attachedLabel, setAttachedLabel] = useState<string | null>(null);
  const [openChipMenu, setOpenChipMenu] = useState<'attach' | 'tone' | 'think' | null>(null);

  const [heroInput, setHeroInput] = useState<string>('');
  const [threadInput, setThreadInput] = useState<string>('');
  const [activeConversationId, setActiveConversationId] = useState<string | undefined>(
    initialRouteRef.current.conversationId
  );
  const [activeConversationProjectId, setActiveConversationProjectId] = useState<string | undefined>(undefined);
  const [activeThread, setActiveThread] = useState<ChatMessage[]>([]);
  const [threadTitle, setThreadTitle] = useState<string>('Research AI Session');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [listening, setListening] = useState<boolean>(false);

  const [conversations, setConversations] = useState<ResearchConversation[]>([]);
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [documents, setDocuments] = useState<ResearchDocument[]>([]);
  const [libraryLimit, setLibraryLimit] = useState<number>(DEFAULT_RESEARCH_LIBRARY_LIMIT);
  const [savedFindings, setSavedFindings] = useState<SavedFinding[]>([]);

  const [workspaceFeedback, setWorkspaceFeedback] = useState<FeedbackBanner | null>(null);
  const [collectionErrors, setCollectionErrors] = useState<
    Partial<Record<WorkspaceCollectionKey, string | null>>
  >({});
  const [storageStatus, setStorageStatus] = useState<{
    checked: boolean;
    provisioned?: boolean;
    note?: string;
  }>({ checked: false });
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [hasUnreadBell, setHasUnreadBell] = useState<boolean>(true);
  const [agents, setAgents] = useState<AgentItem[]>(INITIAL_AGENTS);
  const [activePopover, setActivePopover] = useState<PopoverType>(null);
  const [launcherOpen, setLauncherOpen] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [threadDocLookup, setThreadDocLookup] = useState<Record<string, AttachedDocumentMeta>>({});
  const [threadWarnings, setThreadWarnings] = useState<string[]>([]);
  const [copiedMsgKey, setCopiedMsgKey] = useState<string | null>(null);
  const [savedMsgKeys, setSavedMsgKeys] = useState<Record<string, boolean>>({});
  const [lastSelectedProjectId, setLastSelectedProjectId] = useState<string | undefined>(
    initialRouteRef.current.projectId
  );
  const [suiteLoading, setSuiteLoading] = useState<boolean>(false);
  const [profileNameDraft, setProfileNameDraft] = useState<string>('');
  const [profileSaving, setProfileSaving] = useState<boolean>(false);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const threadInputRef = useRef<HTMLTextAreaElement | null>(null);
  const chatMessagesRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isLoggingOutRef = useRef(false);
  const hasPlayedEntranceRef = useRef(false);
  const historyIndexRef = useRef(0);
  const activeUidRef = useRef<string | null>(null);
  const authEpochRef = useRef(0);
  const inFlightWorkspaceLoadRef = useRef<Promise<void> | null>(null);
  const loadedCollectionsRef = useRef<Record<LazyCollectionKey, boolean>>({
    projects: false,
    documents: false,
    savedFindings: false,
  });
  const inFlightCollectionsRef = useRef<Partial<Record<LazyCollectionKey, Promise<void>>>>({});

  const systemReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const effectiveReducedMotion = systemReducedMotion || reduceAnimationsPref;

  const view: ViewMode = route.view;

  const navigateTo = useCallback(
    (
      nextView: ViewMode,
      options?: {
        projectId?: string;
        conversationId?: string;
        replace?: boolean;
      }
    ) => {
      const nextRoute: RouteState = {
        view: nextView,
        projectId: options?.projectId,
        conversationId: options?.conversationId,
      };
      const nextPath = buildChatRoutePath(nextRoute);
      setRoute(nextRoute);
      setActivePopover(null);
      setLauncherOpen(false);
      setMobileNavOpen(false);
      if (nextView === 'project-workspace' && options?.projectId) {
        setLastSelectedProjectId(options.projectId);
      }

      if (typeof window !== 'undefined') {
        const currentPath = window.location.pathname;
        if (options?.replace) {
          window.history.replaceState(
            { idx: historyIndexRef.current },
            '',
            nextPath
          );
          setHistoryStack((prev) => {
            const copy = [...prev];
            copy[historyIndexRef.current] = nextPath;
            return copy;
          });
        } else if (currentPath !== nextPath) {
          const nextIdx = historyIndexRef.current + 1;
          historyIndexRef.current = nextIdx;
          window.history.pushState({ idx: nextIdx }, '', nextPath);
          setHistoryStack((prev) => {
            const trimmed = prev.slice(0, nextIdx);
            trimmed.push(nextPath);
            return trimmed;
          });
          setHistoryIndex(nextIdx);
        }
      }
    },
    []
  );

  // Sync browser Back / Forward buttons (popstate)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!window.history.state || typeof window.history.state.idx !== 'number') {
      window.history.replaceState(
        { idx: 0 },
        '',
        buildChatRoutePath(initialRouteRef.current)
      );
    }

    const onPopState = (evt: PopStateEvent) => {
      const parsed = parseChatRoute(window.location.pathname);
      setRoute(parsed);
      setActivePopover(null);

      const stateIdx =
        evt.state && typeof (evt.state as { idx?: unknown }).idx === 'number'
          ? (evt.state as { idx: number }).idx
          : undefined;
      if (stateIdx !== undefined) {
        historyIndexRef.current = stateIdx;
        setHistoryIndex(stateIdx);
      }

      if (parsed.view === 'chat' && parsed.conversationId) {
        void (async () => {
          try {
            const detail = await fetchConversationDetail(parsed.conversationId!);
            setActiveConversationId(detail.conversation.id);
            setActiveConversationProjectId(detail.conversation.projectId);
            setThreadTitle(detail.conversation.title);
            setActiveThread(detail.messages || []);
            const refMap: Record<string, AttachedDocumentMeta> = {};
            const warnings: string[] = [];
            (detail.referencedDocuments || []).forEach((d) => {
              if (d.id) refMap[d.id] = d;
              if (d.truncated) {
                warnings.push(
                  `"${d.title}" was truncated at the 48,000-character indexing limit; later sections are not indexed.`
                );
              }
            });
            setThreadDocLookup(refMap);
            setThreadWarnings(warnings);
          } catch {
            setRoute({ view: 'hero' });
          }
        })();
      }
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // ---------------------------------------------------------------------------
  // Authentication Guard & Lazy Workspace Data Loading
  // ---------------------------------------------------------------------------
  const resetWorkspaceState = useCallback(() => {
    authEpochRef.current += 1;
    inFlightWorkspaceLoadRef.current = null;
    inFlightCollectionsRef.current = {};
    loadedCollectionsRef.current = {
      projects: false,
      documents: false,
      savedFindings: false,
    };
    setUserProfile(null);
    setConversations([]);
    setProjects([]);
    setDocuments([]);
    setSavedFindings([]);
    setCollectionErrors({});
    setWorkspaceFeedback(null);
    setActiveConversationId(undefined);
    setActiveConversationProjectId(undefined);
    setActiveThread([]);
    setThreadDocLookup({});
    setThreadWarnings([]);
    setSavedMsgKeys({});
    setAttachedDocId(null);
    setAttachedLabel(null);
    setLastSelectedProjectId(undefined);
    setTone('Normal');
    setThink('Deep Think');
    setReduceAnimationsPref(false);
    setShowStarterPrompts(true);
    setProfileNameDraft('');
  }, []);

  const ensureCollectionsLoaded = useCallback(
    async (keys: LazyCollectionKey[], options?: { force?: boolean }) => {
      const epoch = authEpochRef.current;
      const pending: Promise<void>[] = [];
      let startedNewFetch = false;

      for (const key of keys) {
        if (options?.force) {
          loadedCollectionsRef.current[key] = false;
        }
        if (loadedCollectionsRef.current[key]) continue;
        const existing = inFlightCollectionsRef.current[key];
        if (existing) {
          pending.push(existing);
          continue;
        }

        startedNewFetch = true;
        setCollectionErrors((prev) => ({ ...prev, [key]: null }));
        const loader = (async () => {
          try {
            if (key === 'projects') {
              const projRes = await fetchProjects();
              if (authEpochRef.current !== epoch) return;
              setProjects(projRes.projects || []);
              loadedCollectionsRef.current.projects = true;
            } else if (key === 'documents') {
              const docRes = await fetchDocuments();
              if (authEpochRef.current !== epoch) return;
              setDocuments(docRes.documents || []);
              if (typeof docRes.libraryLimit === 'number') {
                setLibraryLimit(docRes.libraryLimit);
              }
              loadedCollectionsRef.current.documents = true;
            } else if (key === 'savedFindings') {
              const savedRes = await fetchSavedFindings();
              if (authEpochRef.current !== epoch) return;
              setSavedFindings(savedRes.findings || []);
              loadedCollectionsRef.current.savedFindings = true;
            }
          } catch (err) {
            if (authEpochRef.current !== epoch) return;
            const message =
              err instanceof Error
                ? err.message
                : `Unable to load ${key === 'savedFindings' ? 'saved findings' : key}.`;
            setCollectionErrors((prev) => ({ ...prev, [key]: message }));
          } finally {
            if (authEpochRef.current === epoch) {
              delete inFlightCollectionsRef.current[key];
            }
          }
        })();

        inFlightCollectionsRef.current[key] = loader;
        pending.push(loader);
      }

      if (pending.length === 0) return;
      if (startedNewFetch) setSuiteLoading(true);
      try {
        await Promise.all(pending);
      } finally {
        if (authEpochRef.current === epoch) {
          setSuiteLoading(false);
        }
      }
    },
    []
  );

  const loadWorkspaceData = useCallback(async (force = false) => {
    if (!force && inFlightWorkspaceLoadRef.current) {
      return inFlightWorkspaceLoadRef.current;
    }

    const epoch = authEpochRef.current;
    const task = (async () => {
      setDataLoading(true);
      setCollectionErrors((prev) => ({
        ...prev,
        profile: null,
        conversations: null,
      }));
      try {
        const [profileRes, convRes] = await Promise.allSettled([
          fetchUserProfile(),
          fetchConversations(),
        ]);
        if (authEpochRef.current !== epoch) return;

        if (profileRes.status === 'fulfilled' && profileRes.value.profile) {
          const p = profileRes.value.profile;
          setUserProfile(p);
          setProfileNameDraft(p.displayName || '');
          if (p.tone) setTone(p.tone);
          if (p.thinkMode) setThink(p.thinkMode);
          if (typeof p.reduceAnimations === 'boolean') {
            setReduceAnimationsPref(p.reduceAnimations);
          }
          if (typeof p.showStarterPrompts === 'boolean') {
            setShowStarterPrompts(p.showStarterPrompts);
          }
        } else if (profileRes.status === 'rejected') {
          const msg =
            profileRes.reason instanceof Error
              ? profileRes.reason.message
              : 'Unable to load user profile.';
          setCollectionErrors((prev) => ({ ...prev, profile: msg }));
        }

        if (convRes.status === 'fulfilled') {
          setConversations(convRes.value.conversations || []);
        } else if (convRes.status === 'rejected') {
          const msg =
            convRes.reason instanceof Error
              ? convRes.reason.message
              : 'Unable to load conversations.';
          setCollectionErrors((prev) => ({ ...prev, conversations: msg }));
        }
      } finally {
        if (authEpochRef.current === epoch) {
          setDataLoading(false);
          inFlightWorkspaceLoadRef.current = null;
        }
      }
    })();

    inFlightWorkspaceLoadRef.current = task;
    return task;
  }, []);

  const retryCollections = useCallback(
    (keys: WorkspaceCollectionKey[]) => {
      const startupKeys = keys.filter(
        (k) => k === 'profile' || k === 'conversations'
      );
      const lazyKeys = keys.filter(
        (k): k is LazyCollectionKey =>
          k === 'projects' || k === 'documents' || k === 'savedFindings'
      );
      if (startupKeys.length > 0) {
        void loadWorkspaceData(true);
      }
      if (lazyKeys.length > 0) {
        void ensureCollectionsLoaded(lazyKeys, { force: true });
      }
    },
    [loadWorkspaceData, ensureCollectionsLoaded]
  );

  useEffect(() => {
    let mounted = true;
    let unsubscribeAuth: (() => void) | null = null;

    const initAuth = async () => {
      const params = new URLSearchParams(window.location.search);
      const handoffTicket = params.get('handoff');
      if (handoffTicket) {
        try {
          const exchanged = await exchangeHandoffTicket(handoffTicket);
          if (mounted && exchanged.authenticated && exchanged.user) {
            setSessionUser(exchanged.user);
          }
        } catch {
          // Invalid or expired handoff ticket; fall through to standard auth check
        } finally {
          params.delete('handoff');
          const cleanQs = params.toString();
          const cleanUrl = `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ''}`;
          window.history.replaceState({ idx: historyIndexRef.current }, '', cleanUrl);
        }
      }

      await auth.authStateReady().catch(() => undefined);
      if (!mounted || isLoggingOutRef.current) return;

      unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
        if (!mounted || isLoggingOutRef.current) return;
        setFirebaseUser(user);

        if (user) {
          const uidChanged =
            activeUidRef.current !== null && activeUidRef.current !== user.uid;
          if (uidChanged) {
            resetWorkspaceState();
          }
          const isSameSession = activeUidRef.current === user.uid;
          activeUidRef.current = user.uid;

          try {
            const idToken = await user.getIdToken();
            const synced = await syncAuthSession(idToken);
            if (mounted && synced.user) {
              setSessionUser(synced.user);
            }
          } catch {
            if (mounted) {
              setSessionUser({
                uid: user.uid,
                email: user.email || '',
                displayName: user.displayName || user.email?.split('@')[0] || 'Researcher',
                photoURL: user.photoURL || '',
                emailVerified: user.emailVerified,
                provider: user.providerData?.[0]?.providerId || 'password',
              });
            }
          }
          if (mounted && !isLoggingOutRef.current) {
            setAuthStatus('authenticated');
            if (!isSameSession || !inFlightWorkspaceLoadRef.current) {
              void loadWorkspaceData(!isSameSession);
            }
          }
          return;
        }

        if (activeUidRef.current !== null) {
          activeUidRef.current = null;
          resetWorkspaceState();
        }

        try {
          const me = await fetchAuthSession();
          if (mounted && !isLoggingOutRef.current && me.authenticated && me.user) {
            const uidChanged =
              activeUidRef.current !== null &&
              activeUidRef.current !== me.user.uid;
            if (uidChanged) {
              resetWorkspaceState();
            }
            activeUidRef.current = me.user.uid;
            setSessionUser(me.user);
            setAuthStatus('authenticated');
            void loadWorkspaceData();
            return;
          }
        } catch {
          // 401 expected when unauthenticated
        }

        if (mounted && !isLoggingOutRef.current) {
          setSessionUser(null);
          setAuthStatus('unauthenticated');
          window.location.replace(buildSignInRedirectUrl());
        }
      });
    };

    void initAuth();

    return () => {
      mounted = false;
      if (unsubscribeAuth) unsubscribeAuth();
    };
  }, [loadWorkspaceData, resetWorkspaceState]);

  const didRestoreDeepLinkRef = useRef(false);

  // Lazy-load extended suite collections only when relevant views or menus open
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    if (view === 'overview' || view === 'projects' || view === 'project-workspace') {
      void ensureCollectionsLoaded(['projects', 'documents', 'savedFindings']);
    } else if (view === 'library') {
      void ensureCollectionsLoaded(['documents', 'projects']);
    } else if (view === 'saved') {
      void ensureCollectionsLoaded(['savedFindings', 'projects']);
    } else if (openChipMenu === 'attach') {
      void ensureCollectionsLoaded(['documents']);
    }
  }, [authStatus, view, openChipMenu, ensureCollectionsLoaded]);

  // Lazy-check Storage provisioning capability when Library or Project Workspace opens
  useEffect(() => {
    if (authStatus !== 'authenticated' || storageStatus.checked) return;
    if (view !== 'library' && view !== 'project-workspace') return;
    let active = true;
    void fetchSystemHealth()
      .then((health) => {
        if (!active) return;
        setStorageStatus({
          checked: true,
          provisioned: health.storageProvisioned,
          note: health.storageNote,
        });
      })
      .catch(() => {
        // Keep unchecked if transient health failure occurs
      });
    return () => {
      active = false;
    };
  }, [authStatus, view, storageStatus.checked]);

  // Keep selected project state aligned with route & existing projects
  useEffect(() => {
    if (route.view === 'project-workspace' && route.projectId) {
      setLastSelectedProjectId(route.projectId);
    }
  }, [route.view, route.projectId]);

  useEffect(() => {
    if (
      loadedCollectionsRef.current.projects &&
      lastSelectedProjectId &&
      !projects.some((p) => p.id === lastSelectedProjectId)
    ) {
      setLastSelectedProjectId(undefined);
    }
  }, [projects, lastSelectedProjectId]);

  // Restore deep-linked conversation if landing directly on /chat/session/:id
  useEffect(() => {
    if (authStatus !== 'authenticated' || didRestoreDeepLinkRef.current) return;
    didRestoreDeepLinkRef.current = true;
    const initRoute = initialRouteRef.current;
    if (initRoute.view === 'chat' && initRoute.conversationId) {
      void (async () => {
        try {
          const detail = await fetchConversationDetail(initRoute.conversationId!);
          setActiveConversationId(detail.conversation.id);
          setActiveConversationProjectId(detail.conversation.projectId);
          setThreadTitle(detail.conversation.title);
          setActiveThread(detail.messages || []);
          const refMap: Record<string, AttachedDocumentMeta> = {};
          const warnings: string[] = [];
          (detail.referencedDocuments || []).forEach((d) => {
            if (d.id) refMap[d.id] = d;
            if (d.truncated) {
              warnings.push(
                `"${d.title}" was truncated at the 48,000-character indexing limit; later sections are not indexed.`
              );
            }
          });
          setThreadDocLookup(refMap);
          setThreadWarnings(warnings);
        } catch {
          navigateTo('hero', { replace: true });
        }
      })();
    }
  }, [authStatus, navigateTo]);

  // One-time entrance timeline on initial workspace load
  useEffect(() => {
    if (
      authStatus !== 'authenticated' ||
      hasPlayedEntranceRef.current ||
      effectiveReducedMotion ||
      typeof Element.prototype.animate !== 'function'
    ) {
      return;
    }
    hasPlayedEntranceRef.current = true;
    const easeOut = 'cubic-bezier(0.16, 1, 0.3, 1)';

    document.querySelectorAll('[data-anim="rail"]').forEach((el, idx) => {
      el.animate(
        [
          { opacity: 0, transform: 'translateY(10px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 380, delay: idx * 24, easing: easeOut, fill: 'backwards' }
      );
    });

    document.querySelectorAll('[data-anim="topbar"]').forEach((el, idx) => {
      el.animate(
        [
          { opacity: 0, transform: 'translateY(10px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 400, delay: 40 + idx * 55, easing: easeOut, fill: 'backwards' }
      );
    });

    document.querySelectorAll('[data-anim="subbar"]').forEach((el, idx) => {
      el.animate(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 380, delay: 90 + idx * 50, easing: easeOut, fill: 'backwards' }
      );
    });
  }, [effectiveReducedMotion, authStatus]);

  // Global keyboard shortcuts & click-outside dismissal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLauncherOpen(false);
        setMobileNavOpen(false);
        setActivePopover(null);
        setOpenChipMenu(null);
        setSearchOpen(false);
        return;
      }
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest('.chip-wrap')) {
        setOpenChipMenu(null);
      }
      if (!target.closest('.search-wrap')) {
        setSearchOpen(false);
      }
      if (
        !target.closest('#contextPopover') &&
        !target.closest('#agentsPillBtn') &&
        !target.closest('#bellBtn') &&
        !target.closest('#seeMoreBtn') &&
        !target.closest('#railUserBtn') &&
        !target.closest('#topAvatarBtn')
      ) {
        setActivePopover(null);
      }
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onDocClick);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onDocClick);
    };
  }, []);

  // Auto-scroll chat thread on new messages
  useEffect(() => {
    if (chatMessagesRef.current) {
      chatMessagesRef.current.scrollTop = chatMessagesRef.current.scrollHeight;
    }
  }, [activeThread, view]);

  const syncComposerHeight = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    const { height, shouldScroll } = computeComposerTextareaHeight(el.scrollHeight);
    el.style.height = `${height}px`;
    el.style.overflowY = shouldScroll ? 'auto' : 'hidden';
  }, []);

  useLayoutEffect(() => {
    if (view === 'hero') {
      syncComposerHeight(composerInputRef.current);
    } else if (view === 'chat') {
      syncComposerHeight(threadInputRef.current);
    }
  }, [heroInput, threadInput, view, syncComposerHeight]);

  useEffect(() => {
    const onResize = () => {
      if (view === 'hero') {
        syncComposerHeight(composerInputRef.current);
      } else if (view === 'chat') {
        syncComposerHeight(threadInputRef.current);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [view, syncComposerHeight]);

  const openSavedConversation = async (
    conversationId: string,
    options?: { suppressGlobalFeedback?: boolean }
  ) => {
    try {
      const detail = await fetchConversationDetail(conversationId);
      setActiveConversationId(detail.conversation.id);
      setActiveConversationProjectId(detail.conversation.projectId);
      setThreadTitle(detail.conversation.title);
      setActiveThread(detail.messages || []);
      const refMap: Record<string, AttachedDocumentMeta> = {};
      const warnings: string[] = [];
      (detail.referencedDocuments || []).forEach((d) => {
        if (d.id) refMap[d.id] = d;
        if (d.truncated) {
          warnings.push(
            `"${d.title}" was truncated at the 48,000-character indexing limit; later sections are not indexed.`
          );
        }
      });
      setThreadDocLookup(refMap);
      setThreadWarnings(warnings);
      setSavedMsgKeys({});
      navigateTo('chat', { conversationId: detail.conversation.id });
    } catch (err) {
      if (!options?.suppressGlobalFeedback) {
        setWorkspaceFeedback({
          type: 'err',
          text:
            err instanceof Error ? err.message : 'Unable to load conversation.',
        });
      }
      throw err;
    }
  };

  const submitPrompt = async (
    rawText: string,
    explicitProjectId?: string,
    forceNewConversation = false
  ) => {
    const text = rawText.trim();
    if (!text || isSending) return;

    const targetConversationId = forceNewConversation
      ? undefined
      : activeConversationId;
    const targetProjectId = explicitProjectId ?? activeConversationProjectId;
    const currentAttachedId = attachedDocId;
    const currentAttachedLabel = attachedLabel;

    if (forceNewConversation || activeThread.length === 0) {
      setThreadTitle(text);
    }

    const tempUserMsg: ChatMessage = {
      role: 'user',
      text,
      attachedDocumentIds: currentAttachedId ? [currentAttachedId] : undefined,
      attachedDocumentsMeta:
        currentAttachedId && currentAttachedLabel
          ? [{ id: currentAttachedId, title: currentAttachedLabel }]
          : undefined,
    };

    if (forceNewConversation) {
      setActiveConversationId(undefined);
      setActiveConversationProjectId(explicitProjectId);
      setActiveThread([tempUserMsg]);
      setThreadDocLookup({});
      setThreadWarnings([]);
      setSavedMsgKeys({});
    } else {
      setActiveThread((prev) => [...prev, tempUserMsg]);
    }

    setHeroInput('');
    setThreadInput('');
    setOpenChipMenu(null);
    setIsSending(true);
    navigateTo('chat', { conversationId: targetConversationId });

    try {
      const result = await sendChatPrompt({
        prompt: text,
        conversationId: targetConversationId,
        tone,
        thinkMode: think,
        projectId: targetProjectId,
        attachedDocumentIds: currentAttachedId ? [currentAttachedId] : undefined,
      });

      setActiveConversationId(result.conversationId);
      if (targetProjectId) {
        setActiveConversationProjectId(targetProjectId);
      }
      setAttachedDocId(null);
      setAttachedLabel(null);

      const nextDocMeta = result.attachedDocuments || [];
      if (nextDocMeta.length > 0) {
        setThreadDocLookup((prev) => {
          const updated = { ...prev };
          nextDocMeta.forEach((d) => {
            if (d.id) updated[d.id] = d;
          });
          return updated;
        });
      }
      const responseWarnings = result.warnings || [];
      setThreadWarnings(responseWarnings);

      const enrichedAssistantMessage: ChatMessage = {
        ...result.assistantMessage,
        attachedDocumentsMeta: nextDocMeta,
        warnings: responseWarnings,
      };
      setActiveThread((prev) => [...prev, enrichedAssistantMessage]);
      navigateTo('chat', {
        conversationId: result.conversationId,
        replace: true,
      });

      const convRes = await fetchConversations();
      setConversations(convRes.conversations || []);
    } catch (err) {
      const errMessage =
        err instanceof Error
          ? err.message
          : 'Unable to reach the Research AI backend.';
      setActiveThread((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: errMessage,
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleVoiceInput = () => {
    const next = !listening;
    setListening(next);
    if (!next) return;

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.onresult = (evt) => {
        const transcript = evt.results[0][0].transcript;
        if (view === 'chat') {
          setThreadInput(transcript);
        } else {
          setHeroInput(transcript);
        }
        setListening(false);
      };
      rec.onerror = rec.onend = () => {
        setListening(false);
      };
      rec.start();
    } else {
      setListening(false);
      if (view === 'chat') {
        threadInputRef.current?.focus();
      } else {
        composerInputRef.current?.focus();
      }
    }
  };

  const handleLogout = async () => {
    isLoggingOutRef.current = true;
    try {
      await logoutSession();
    } catch {
      // Clear local Firebase auth even if backend logout fails
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore
    }
    window.location.replace(getLandingBaseUrl());
  };

  const handleUpdateSettings = async (updates: {
    tone?: 'Normal' | 'Concise' | 'Detailed';
    thinkMode?: 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
    reduceAnimations?: boolean;
    showStarterPrompts?: boolean;
  }) => {
    const prevTone = tone;
    const prevThink = think;
    const prevReduceAnimations = reduceAnimationsPref;
    const prevShowStarterPrompts = showStarterPrompts;

    if (updates.tone) setTone(updates.tone);
    if (updates.thinkMode) setThink(updates.thinkMode);
    if (typeof updates.reduceAnimations === 'boolean') {
      setReduceAnimationsPref(updates.reduceAnimations);
    }
    if (typeof updates.showStarterPrompts === 'boolean') {
      setShowStarterPrompts(updates.showStarterPrompts);
    }
    try {
      const res = await updateUserPreferences(updates);
      if (res.profile) {
        setUserProfile(res.profile);
      }
    } catch (err) {
      setTone(prevTone);
      setThink(prevThink);
      setReduceAnimationsPref(prevReduceAnimations);
      setShowStarterPrompts(prevShowStarterPrompts);
      throw err;
    }
  };

  const handleSaveDisplayName = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = profileNameDraft.trim();
    if (!trimmed || profileSaving) return;
    setProfileSaving(true);
    setProfileStatusMsg(null);
    try {
      const res = await updateUserPreferences({ displayName: trimmed });
      if (res.profile) {
        setUserProfile(res.profile);
        setProfileNameDraft(res.profile.displayName || trimmed);
      }
      setProfileStatusMsg('Display name updated.');
    } catch (err) {
      setProfileStatusMsg(
        err instanceof Error ? err.message : 'Unable to update display name.'
      );
    } finally {
      setProfileSaving(false);
    }
  };

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    projectId?: string
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setWorkspaceFeedback(null);
    try {
      const res = await uploadDocumentFile(file, undefined, projectId);
      if (typeof res.storageProvisioned === 'boolean') {
        setStorageStatus({
          checked: true,
          provisioned: res.storageProvisioned,
          note: res.storageNote,
        });
      }
      if (res.document) {
        setDocuments((prev) => [res.document, ...prev]);
        if (!projectId) {
          setAttachedDocId(res.document.id);
          setAttachedLabel(res.document.title);
          const truncNote = res.truncationWarning ? ` ${res.truncationWarning}` : '';
          const storageExtra =
            res.storageProvisioned === false
              ? ' (Text extracted for AI; enable Firebase Storage for raw binary archiving.)'
              : '';
          setWorkspaceFeedback({
            type: 'ok',
            text: `Extracted "${res.document.title}" and attached to prompt.${truncNote}${storageExtra}`,
          });
        }
      }
    } catch (err) {
      setWorkspaceFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Document upload failed.',
      });
    }
  };

  const handleCopyMessage = async (msgKey: string, text: string) => {
    const copied = await copyTextToClipboard(text);
    if (copied) {
      setCopiedMsgKey(msgKey);
      window.setTimeout(() => {
        setCopiedMsgKey((cur) => (cur === msgKey ? null : cur));
      }, 2000);
    } else {
      setWorkspaceFeedback({
        type: 'err',
        text: 'Clipboard access was blocked by the browser.',
      });
    }
  };

  const handleDownloadMessage = (
    msg: ChatMessage,
    sources: AttachedDocumentMeta[]
  ) => {
    const markdown = formatAssistantExportMarkdown({
      threadTitle,
      msg,
      sources,
    });
    const filename = buildResponseMarkdownFilename(threadTitle);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };

  const handleBookmarkMessage = async (msg: ChatMessage, msgKey: string) => {
    try {
      const res = await createSavedFinding({
        title: threadTitle.slice(0, 120) || 'Saved Research Finding',
        excerpt: (msg?.text || '').slice(0, 4000),
        sourceLabel: 'Research AI Chat',
        kind: 'finding',
        conversationId: activeConversationId,
        projectId: activeConversationProjectId,
      });
      if (res.finding) {
        setSavedFindings((prev) => [res.finding, ...prev]);
        setSavedMsgKeys((prev) => ({ ...prev, [msgKey]: true }));
        setWorkspaceFeedback({
          type: 'ok',
          text: 'Saved finding to Saved Findings.',
        });
      }
    } catch (err) {
      setWorkspaceFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save finding.',
      });
    }
  };

  const toggleAgent = (idx: number) => {
    setAgents((prev) =>
      prev.map((ag, i) =>
        i === idx
          ? { ...ag, status: ag.status === 'Running' ? 'Paused' : 'Running' }
          : ag
      )
    );
  };

  const activeAgentCount =
    17 - agents.filter((a) => a.status !== 'Running').length;

  const ownerId =
    userProfile?.uid || sessionUser?.uid || firebaseUser?.uid || '';
  const displayName =
    userProfile?.displayName ||
    sessionUser?.displayName ||
    firebaseUser?.displayName ||
    firebaseUser?.email?.split('@')[0] ||
    'Researcher';
  const firstName =
    userProfile?.firstName || displayName.split(' ')[0] || 'Researcher';
  const userEmail =
    userProfile?.email || sessionUser?.email || firebaseUser?.email || '';
  const providerName =
    userProfile?.provider || sessionUser?.provider || 'Firebase Auth';
  const avatarSrc =
    userProfile?.photoURL ||
    sessionUser?.photoURL ||
    firebaseUser?.photoURL ||
    AVATAR_IMAGE_SRC;

  const libraryItems = documents.filter((d) => d.sourceType !== 'note');
  const combinedDocLookup: Record<string, AttachedDocumentMeta> = {
    ...Object.fromEntries(
      documents.map((d) => [
        d.id,
        {
          id: d.id,
          title: d.title,
          fileName: d.fileName,
          sourceType: d.sourceType,
          truncated: /truncated at 48k chars/i.test(d.summary || ''),
        },
      ])
    ),
    ...threadDocLookup,
  };
  const threadSources = Object.values(threadDocLookup);
  const recentDisplayItems =
    conversations.length > 0
      ? conversations.slice(0, 4).map((c) => ({
          id: c.id,
          q: c.title,
          t: formatRelativeDate(c.updatedAt),
        }))
      : showStarterPrompts
        ? STARTER_PROMPTS.map((s) => ({ id: '', q: s.q, t: s.t }))
        : [];

  const searchPool =
    conversations.length > 0
      ? conversations.map((c) => ({
          id: c.id,
          q: c.title,
          t: formatRelativeDate(c.updatedAt),
        }))
      : STARTER_PROMPTS.map((s) => ({ id: '', q: s.q, t: s.t }));

  const searchMatches = searchPool
    .filter((item) => {
      const q = searchQuery.trim().toLowerCase();
      return !q || item.q.toLowerCase().includes(q);
    })
    .slice(0, 4);

  const selectedProject =
    view === 'project-workspace' && route.projectId
      ? projects.find((p) => p.id === route.projectId)
      : undefined;

  const activeSuiteProject = lastSelectedProjectId
    ? projects.find((p) => p.id === lastSelectedProjectId)
    : undefined;

  const overviewSummary = computeOverviewSummary({
    conversations,
    projects,
    documents,
    savedFindings,
    libraryLimit,
    tone,
    thinkMode: think,
  });

  const isDistractionFreeChat = isDistractionFreeChatView(view);

  const handleExitChatSession = () => {
    setActiveConversationId(undefined);
    setActiveConversationProjectId(undefined);
    setActiveThread([]);
    setThreadDocLookup({});
    setThreadWarnings([]);
    navigateTo('hero');
  };

  const isSuiteView =
    view === 'projects' ||
    view === 'project-workspace' ||
    view === 'library' ||
    view === 'saved' ||
    view === 'settings';

  const breadcrumbLabel = (() => {
    switch (view) {
      case 'overview':
        return 'Overview';
      case 'chat':
        return 'Research Chat · Session';
      case 'projects':
        return 'Research Projects';
      case 'project-workspace':
        return selectedProject?.title || 'Project Workspace';
      case 'library':
        return 'Research Library';
      case 'saved':
        return 'Saved Findings';
      case 'settings':
        return 'Settings';
      default:
        return 'Research Chat';
    }
  })();

  if (authStatus === 'loading') {
    return (
      <>
        <div className="ambient-light" aria-hidden="true" />
        <div className="auth-gate">
          <div className="auth-gate-card">
            <div className="auth-gate-title">Verifying your Research AI session...</div>
            <p className="auth-gate-sub">
              Connecting securely to your workspace.
            </p>
          </div>
        </div>
      </>
    );
  }

  if (authStatus === 'unauthenticated') {
    return (
      <>
        <div className="ambient-light" aria-hidden="true" />
        <div className="auth-gate">
          <div className="auth-gate-card">
            <div className="auth-gate-title">Authentication Required</div>
            <p className="auth-gate-sub">
              Please sign in to access your private Research AI workspace.
            </p>
            <a className="auth-gate-btn" href={buildSignInRedirectUrl()}>
              Sign In to Continue
            </a>
          </div>
        </div>
      </>
    );
  }

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < historyStack.length - 1;

  return (
    <>
      <div className="ambient-light" aria-hidden="true" />
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.csv,.json,.pdf"
        style={{ display: 'none' }}
        onChange={(e) => void handleFileUpload(e)}
      />

      <div className={`app-shell ${isDistractionFreeChat ? 'is-chat-active' : ''}`}>
        {!isDistractionFreeChat && mobileNavOpen && (
          <div
            className="mobile-nav-backdrop"
            aria-hidden="true"
            onClick={() => setMobileNavOpen(false)}
          />
        )}

        {/* Left Rail — Hidden during individual distraction-free Research Chat session */}
        {!isDistractionFreeChat && (
          <aside
            className={`left-rail ${mobileNavOpen ? 'is-mobile-open' : ''}`}
            aria-label="Primary navigation"
          >
          <div className="rail-top-group">
            <button
              type="button"
              className="rail-logo"
              data-anim="rail"
              title="Glass Iris Home"
              aria-label="Glass Iris Home"
              onClick={() => {
                setActiveConversationId(undefined);
                setActiveConversationProjectId(undefined);
                setActiveThread([]);
                setThreadDocLookup({});
                setThreadWarnings([]);
                navigateTo('hero');
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="8" />
                <circle cx="12" cy="12" r="3" fill="currentColor" />
              </svg>
            </button>

            <button
              type="button"
              id="railChatBtn"
              className={`rail-tile ${view === 'hero' || view === 'chat' ? 'is-active' : ''}`}
              data-anim="rail"
              data-tooltip="Research Chat"
              aria-label="Research Chat"
              onClick={() =>
                navigateTo(activeThread.length ? 'chat' : 'hero', {
                  conversationId: activeThread.length ? activeConversationId : undefined,
                })
              }
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3a9 9 0 0 0-9 9c0 1.8.54 3.47 1.46 4.86L3 21l4.14-1.46A9 9 0 1 0 12 3z" />
              </svg>
            </button>

            <button
              type="button"
              id="railOverviewBtn"
              className={`rail-tile ${view === 'overview' ? 'is-active' : ''}`}
              data-anim="rail"
              data-tooltip="Overview"
              aria-label="Overview"
              onClick={() => navigateTo('overview')}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </button>

            <div className="rail-divider" aria-hidden="true" />

            <button
              type="button"
              id="railLauncherBtn"
              className={`rail-tile ${launcherOpen || isSuiteView ? 'is-active' : ''}`}
              data-anim="rail"
              data-tooltip="Workspace Menu"
              aria-label="Workspace Menu"
              aria-expanded={launcherOpen}
              onClick={() => {
                setMobileNavOpen(false);
                setActivePopover(null);
                setLauncherOpen((prev) => !prev);
              }}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
                <circle cx="5.5" cy="5.5" r="1.75" />
                <circle cx="12" cy="5.5" r="1.75" />
                <circle cx="18.5" cy="5.5" r="1.75" />
                <circle cx="5.5" cy="12" r="1.75" />
                <circle cx="12" cy="12" r="1.75" />
                <circle cx="18.5" cy="12" r="1.75" />
                <circle cx="5.5" cy="18.5" r="1.75" />
                <circle cx="12" cy="18.5" r="1.75" />
                <circle cx="18.5" cy="18.5" r="1.75" />
              </svg>
            </button>
          </div>

          <div className="rail-bottom-group">
            <button
              type="button"
              className={`rail-avatar-tile ${activePopover === 'profile' ? 'is-active' : ''}`}
              data-anim="rail"
              id="railUserBtn"
              data-tooltip="Account & Profile"
              title="Account & Profile"
              aria-label="Account and Profile"
              aria-expanded={activePopover === 'profile'}
              onClick={(e) => {
                e.stopPropagation();
                setMobileNavOpen(false);
                setLauncherOpen(false);
                setProfileStatusMsg(null);
                setProfileNameDraft(displayName);
                setActivePopover(activePopover === 'profile' ? null : 'profile');
              }}
            >
              <img src={avatarSrc} alt={displayName} referrerPolicy="no-referrer" />
            </button>
            </div>
          </aside>
        )}

        {/* Main Column */}
        <div className="main-column">
          {isDistractionFreeChat ? (
            <SessionHeader onBack={handleExitChatSession} />
          ) : (
            <>
              {/* Top Bar */}
              <header className="top-bar">
                <div className="top-bar-left" data-anim="topbar">
              <button
                type="button"
                className="nav-btn mobile-nav-toggle"
                aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileNavOpen}
                onClick={() => setMobileNavOpen((prev) => !prev)}
              >
                {mobileNavOpen ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />}
              </button>

              <button
                type="button"
                className="nav-btn"
                aria-label="Back"
                disabled={!canGoBack}
                onClick={() => {
                  if (canGoBack && typeof window !== 'undefined') {
                    window.history.back();
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>

              <button
                type="button"
                className="nav-btn is-ghost"
                aria-label="Forward"
                disabled={!canGoForward}
                onClick={() => {
                  if (canGoForward && typeof window !== 'undefined') {
                    window.history.forward();
                  }
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>

              <nav className="breadcrumbs" aria-label="Breadcrumb">
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() => {
                    setActiveConversationId(undefined);
                    setActiveConversationProjectId(undefined);
                    setActiveThread([]);
                    navigateTo('hero');
                  }}
                >
                  Home
                </button>
                {view === 'project-workspace' && (
                  <>
                    <span className="breadcrumb-sep" aria-hidden="true">›</span>
                    <button
                      type="button"
                      className="breadcrumb-link"
                      onClick={() => navigateTo('projects')}
                    >
                      Research Projects
                    </button>
                  </>
                )}
                <span className="breadcrumb-sep" aria-hidden="true">›</span>
                <span className="breadcrumb-current">{breadcrumbLabel}</span>
              </nav>
            </div>

            <div className="top-bar-right" data-anim="topbar">
              <div className="search-wrap">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  ref={searchInputRef}
                  type="search"
                  className="search-input"
                  placeholder="Search Anything..."
                  aria-label="Search Anything"
                  autoComplete="off"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      setSearchOpen(false);
                      void submitPrompt(searchQuery);
                      setSearchQuery('');
                    }
                  }}
                />
                <span className="search-kbd" aria-hidden="true">/</span>

                {searchOpen && (
                  <div className="search-results-popover" role="listbox" aria-label="Search suggestions">
                    {searchMatches.length === 0 ? (
                      <div style={{ padding: '8px 10px', fontSize: '12.5px', color: 'var(--text-secondary)' }}>
                        No matching conversations. Press Enter to ask AI.
                      </div>
                    ) : (
                      searchMatches.map((item) => (
                        <button
                          key={item.id || item.q}
                          type="button"
                          className="search-result-item"
                          onClick={() => {
                            setSearchOpen(false);
                            if (item.id) {
                              void openSavedConversation(item.id).catch(() => undefined);
                            } else {
                              void submitPrompt(item.q);
                            }
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.q}
                          </span>
                          <span className="search-result-meta">{item.t}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="icon-btn"
                id="bellBtn"
                aria-label="Notifications"
                onClick={(e) => {
                  e.stopPropagation();
                  setHasUnreadBell(false);
                  setActivePopover(activePopover === 'alerts' ? null : 'alerts');
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                {hasUnreadBell && <span className="bell-dot" />}
              </button>

              <button
                type="button"
                className="top-avatar"
                id="topAvatarBtn"
                aria-label="Account and Profile"
                title="Account & Profile"
                aria-expanded={activePopover === 'profile'}
                onClick={(e) => {
                  e.stopPropagation();
                  setLauncherOpen(false);
                  setProfileStatusMsg(null);
                  setProfileNameDraft(displayName);
                  setActivePopover(activePopover === 'profile' ? null : 'profile');
                }}
              >
                <img src={avatarSrc} alt={`${displayName} avatar`} referrerPolicy="no-referrer" />
              </button>
            </div>
          </header>

          {/* Sub-bar */}
          <div className="sub-bar">
            <div className="segmented-toggle" data-anim="subbar" role="tablist" aria-label="Workspace mode">
              <button
                type="button"
                className={`seg-btn ${view === 'hero' || view === 'chat' ? 'is-active' : ''}`}
                role="tab"
                aria-selected={view === 'hero' || view === 'chat'}
                onClick={() =>
                  navigateTo(activeThread.length ? 'chat' : 'hero', {
                    conversationId: activeThread.length ? activeConversationId : undefined,
                  })
                }
              >
                Chat Mode
              </button>
              <button
                type="button"
                className={`seg-btn ${view === 'overview' ? 'is-active' : ''}`}
                role="tab"
                aria-selected={view === 'overview'}
                onClick={() => navigateTo('overview')}
              >
                Overview
              </button>
            </div>

            <button
              type="button"
              className="agents-pill"
              data-anim="subbar"
              id="agentsPillBtn"
              aria-expanded={activePopover === 'agents'}
              onClick={(e) => {
                e.stopPropagation();
                setActivePopover(activePopover === 'agents' ? null : 'agents');
              }}
            >
              <span className="agents-dot" aria-hidden="true" />
              <span>AI Agents Running</span>
              <span className="agents-count">{activeAgentCount}</span>
            </button>
          </div>
            </>
          )}

          {/* Main Viewport */}
          <main className="workspace-viewport">
            {/* Hero / Research Chat View */}
            {view === 'hero' && (
              <section className="hero-column" aria-label="Research Chat">
                <ResearchOrb reducedMotion={effectiveReducedMotion} />

                <p className="hero-greeting" data-anim="greeting">
                  Good Morning, {firstName}
                </p>

                <h1 className="hero-headline" aria-label="What's on your mind?">
                  <span className="word-mask"><span className="word-inner" data-anim="word">WHAT&apos;S</span></span>
                  <span className="word-mask"><span className="word-inner" data-anim="word">ON</span></span>
                  <span className="word-mask"><span className="word-inner" data-anim="word">YOUR</span></span>
                  <span className="word-mask"><span className="word-inner" data-anim="word">MIND?</span></span>
                </h1>

                <p className="hero-subline" data-anim="subline">
                  Explore information, analyse documents, and discover deeper research insights.
                </p>

                {/* Composer */}
                <div className="composer-shell" data-anim="composer">
                  <ChatComposer
                    variant="hero"
                    value={heroInput}
                    onChange={setHeroInput}
                    onSubmit={() => void submitPrompt(heroInput)}
                    textareaRef={composerInputRef}
                    placeholder="Ask Anything..."
                    ariaLabel="Ask Anything"
                    isSending={isSending}
                    tone={tone}
                    think={think}
                    onSelectTone={(opt) => void handleUpdateSettings({ tone: opt })}
                    onSelectThink={(opt) => void handleUpdateSettings({ thinkMode: opt })}
                    openChipMenu={openChipMenu}
                    setOpenChipMenu={setOpenChipMenu}
                    attachedDocId={attachedDocId}
                    attachedLabel={attachedLabel}
                    onSelectLibraryDoc={(doc) => {
                      setAttachedDocId(doc.id);
                      setAttachedLabel(doc.title);
                    }}
                    onClearAttachment={() => {
                      setAttachedDocId(null);
                      setAttachedLabel(null);
                    }}
                    onTriggerUpload={() => fileInputRef.current?.click()}
                    libraryItems={libraryItems}
                    listening={listening}
                    onVoiceInput={handleVoiceInput}
                    sendAriaLabel="Send message"
                  />
                  {workspaceFeedback && (
                    <div
                      className={`inline-alert ${
                        workspaceFeedback.type === 'err' ? 'is-error' : 'is-success'
                      } inline-alert-row composer-feedback`}
                      role={workspaceFeedback.type === 'err' ? 'alert' : 'status'}
                    >
                      <span>{workspaceFeedback.text}</span>
                      <button
                        type="button"
                        className="ghost-btn is-compact"
                        onClick={() => setWorkspaceFeedback(null)}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>

                {/* Three Quick-Action Cards */}
                <div className="quick-cards">
                  <button
                    type="button"
                    className="quick-card"
                    data-anim="card"
                    onClick={() =>
                      void submitPrompt(
                        'Synthesise a structured research brief on emerging AI reasoning architectures with key milestones and risks.'
                      )
                    }
                  >
                    <span className="quick-icon is-primary-violet" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="4" width="18" height="16" rx="2" />
                        <path d="M3 10h18" />
                        <path d="M8 15h3" />
                      </svg>
                    </span>
                    <span className="quick-card-text">
                      <span className="quick-card-title">Smart Research Brief</span>
                      <span className="quick-card-sub">Synthesise Topic</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="quick-card"
                    data-anim="card"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <span className="quick-icon is-bright-purple" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="9" />
                        <circle cx="12" cy="12" r="4.5" />
                        <path d="M12 7.5V3" />
                      </svg>
                    </span>
                    <span className="quick-card-text">
                      <span className="quick-card-title">Analyse a Document</span>
                      <span className="quick-card-sub">Upload PDF or Notes</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    className="quick-card"
                    data-anim="card"
                    onClick={() =>
                      void submitPrompt(
                        'Compare primary sources, methodology trade-offs, and evidence strength for evaluating enterprise knowledge graphs.'
                      )
                    }
                  >
                    <span className="quick-icon is-deep-violet" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 3v18h18" />
                        <path d="m18 9-5 5-4-4-3 3" />
                      </svg>
                    </span>
                    <span className="quick-card-text">
                      <span className="quick-card-title">Compare Evidence</span>
                      <span className="quick-card-sub">Explore Insights</span>
                    </span>
                  </button>
                </div>

                {/* Recent Conversations */}
                {recentDisplayItems.length > 0 && (
                  <div className="recent-section">
                    <div className="recent-header" data-anim="history">Recent Conversations</div>
                    <div className="recent-tree-wrap">
                      <ul className="recent-tree">
                        {recentDisplayItems.map((item) => (
                          <li className="recent-item" data-anim="history" key={item.id || item.q}>
                            <button
                              type="button"
                              className="recent-btn"
                              onClick={() => {
                                if (item.id) {
                                  void openSavedConversation(item.id).catch(() => undefined);
                                } else {
                                  void submitPrompt(item.q);
                                }
                              }}
                            >
                              <span className="recent-q">{item.q}</span>
                              <span className="recent-time">{item.t}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="see-more-row" data-anim="seemore">
                      <button
                        type="button"
                        className="see-more-btn"
                        id="seeMoreBtn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePopover(activePopover === 'all-recent' ? null : 'all-recent');
                        }}
                      >
                        See More →
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Active Chat Thread View */}
            {view === 'chat' && (
              <section className="chat-view" aria-label="Conversation">
                <div className="chat-header">
                  <div className="chat-header-left">
                    <span className="chat-orb-mini" aria-hidden="true">
                      <img src={ORB_IMAGE_SRC} alt="" referrerPolicy="no-referrer" />
                    </span>
                    <div className="chat-header-meta">
                      <span className="chat-thread-title">{threadTitle}</span>
                      {threadSources.length > 0 && (
                        <span className="chat-thread-sources" title={threadSources.map((s) => s.title).join(', ')}>
                          <FileText size={12} aria-hidden="true" />
                          <span>
                            Grounded in {threadSources.map((s) => s.title).join(', ')}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {threadWarnings.length > 0 && (
                  <div
                    className="inline-alert is-warning inline-alert-row chat-truncation-banner"
                    role="status"
                  >
                    <span className="chat-warning-copy">
                      <AlertTriangle size={14} aria-hidden="true" />
                      <span>{threadWarnings.join(' ')}</span>
                    </span>
                    <button
                      type="button"
                      className="ghost-btn is-compact"
                      onClick={() => setThreadWarnings([])}
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                {workspaceFeedback && (
                  <div
                    className={`inline-alert ${
                      workspaceFeedback.type === 'err' ? 'is-error' : 'is-success'
                    } inline-alert-row`}
                    role={workspaceFeedback.type === 'err' ? 'alert' : 'status'}
                  >
                    <span>{workspaceFeedback.text}</span>
                    <button
                      type="button"
                      className="ghost-btn is-compact"
                      onClick={() => setWorkspaceFeedback(null)}
                    >
                      Dismiss
                    </button>
                  </div>
                )}

                <div className="chat-messages" ref={chatMessagesRef}>
                  {activeThread.map((msg, idx) => {
                    const msgKey = msg.id || `msg-${idx}`;
                    const sources = resolveMessageSources(msg, combinedDocLookup);

                    if (msg.role === 'user') {
                      return (
                        <div key={msgKey} className="msg-bubble is-user">
                          {sources.length > 0 && (
                            <div className="msg-user-sources">
                              {sources.map((src) => (
                                <span key={src.id || src.title} className="msg-source-tag">
                                  <FileText size={12} aria-hidden="true" />
                                  <span>{src.title}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          <p className="msg-user-text">{msg.text}</p>
                        </div>
                      );
                    }

                    if (msg.isError) {
                      return (
                        <div key={msgKey} className="msg-bubble is-assistant is-error">
                          <p>{msg.text}</p>
                        </div>
                      );
                    }

                    return (
                      <AssistantMessage
                        key={msgKey}
                        msg={msg}
                        msgKey={msgKey}
                        sources={sources}
                        isCopied={copiedMsgKey === msgKey}
                        isSaved={Boolean(savedMsgKeys[msgKey])}
                        onCopy={(k, t) => void handleCopyMessage(k, t)}
                        onDownload={handleDownloadMessage}
                        onBookmark={(m, k) => void handleBookmarkMessage(m, k)}
                      />
                    );
                  })}

                  {isSending && (
                    <div className="assistant-turn is-pending" aria-live="polite">
                      <div className="assistant-turn-head">
                        <span className="assistant-turn-identity">
                          <span className="chat-orb-mini is-inline" aria-hidden="true">
                            <img src={ORB_IMAGE_SRC} alt="" referrerPolicy="no-referrer" />
                          </span>
                          <span className="assistant-turn-author">Research AI</span>
                        </span>
                      </div>
                      <p className="msg-pending-copy">
                        Analysing research context and structuring findings...
                      </p>
                    </div>
                  )}
                </div>

                <div className="chat-composer-dock">
                  <ChatComposer
                    variant="thread"
                    value={threadInput}
                    onChange={setThreadInput}
                    onSubmit={() => void submitPrompt(threadInput)}
                    textareaRef={threadInputRef}
                    placeholder="Ask a follow-up question..."
                    ariaLabel="Ask a follow-up question"
                    isSending={isSending}
                    tone={tone}
                    think={think}
                    onSelectTone={(opt) => void handleUpdateSettings({ tone: opt })}
                    onSelectThink={(opt) => void handleUpdateSettings({ thinkMode: opt })}
                    openChipMenu={openChipMenu}
                    setOpenChipMenu={setOpenChipMenu}
                    attachedDocId={attachedDocId}
                    attachedLabel={attachedLabel}
                    onSelectLibraryDoc={(doc) => {
                      setAttachedDocId(doc.id);
                      setAttachedLabel(doc.title);
                    }}
                    onClearAttachment={() => {
                      setAttachedDocId(null);
                      setAttachedLabel(null);
                    }}
                    onTriggerUpload={() => fileInputRef.current?.click()}
                    libraryItems={libraryItems}
                    listening={listening}
                    onVoiceInput={handleVoiceInput}
                    sendAriaLabel="Send follow-up"
                  />
                </div>
              </section>
            )}

            {/* Overview View (Flat Dark Typography-Focused Dashboard) */}
            {view === 'overview' && (
              <section className="overview-view" aria-label="Research Workspace Overview">
                <header className="overview-header">
                  <h1 className="overview-title">Research Workspace Overview</h1>
                  <p className="overview-subtitle">
                    A unified view of your research activity, resources, and workspace usage.
                  </p>
                </header>

                {getCollectionErrorSummary(collectionErrors, [
                  'conversations',
                  'projects',
                  'documents',
                  'savedFindings',
                ]) && (
                  <div className="inline-alert is-error inline-alert-row" role="alert">
                    <span>
                      {getCollectionErrorSummary(collectionErrors, [
                        'conversations',
                        'projects',
                        'documents',
                        'savedFindings',
                      ])}
                    </span>
                    <button
                      type="button"
                      className="secondary-btn is-compact"
                      onClick={() =>
                        retryCollections([
                          'conversations',
                          'projects',
                          'documents',
                          'savedFindings',
                        ])
                      }
                    >
                      Retry
                    </button>
                  </div>
                )}

                <div className="overview-grid-top">
                  <div className="kpi-card">
                    <div className="kpi-label">Conversations</div>
                    <div className="kpi-value">{conversations.length}</div>
                    <div className="kpi-sub">Saved to Cloud Firestore</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Research Projects</div>
                    <div className="kpi-value">{projects.length}</div>
                    <div className="kpi-sub">Active workspaces</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Uploaded Documents</div>
                    <div className="kpi-value">{documents.length}</div>
                    <div className="kpi-sub">Indexed materials</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Saved Findings</div>
                    <div className="kpi-value">{savedFindings.length}</div>
                    <div className="kpi-sub">Bookmarked insights</div>
                  </div>
                </div>

                <div className="overview-grid-bottom">
                  <div className="panel-card overview-panel">
                    <div className="panel-title-row overview-panel-head">
                      <h2 className="panel-title">Workspace Allocation</h2>
                      <span className="panel-meta">
                        {overviewSummary.totalTrackedItems} tracked
                      </span>
                    </div>
                    <div className="alloc-list">
                      {overviewSummary.allocations.map((row) => (
                        <div className="alloc-row" key={row.label}>
                          <div className="alloc-row-head">
                            <span className="alloc-label">{row.label}</span>
                            <span className="alloc-value">
                              {row.count} ({row.percent}%)
                            </span>
                          </div>
                          <div className="alloc-track">
                            <div
                              className="alloc-fill"
                              style={{ width: `${row.percent}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="panel-card overview-panel">
                    <div className="panel-title-row overview-panel-head">
                      <h2 className="panel-title">Research Summary</h2>
                      <span className="panel-meta">
                        {overviewSummary.totalMessages} msgs
                      </span>
                    </div>
                    <div className="goal-list">
                      {overviewSummary.summaryRows.map((item) => (
                        <div className="goal-item" key={item.id}>
                          <div className="goal-copy">
                            <div className="goal-name">{item.name}</div>
                            <div className="goal-sub">{item.sub}</div>
                          </div>
                          <span className="goal-pct">{item.badge}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Dedicated Page A: Research Projects */}
            {view === 'projects' && (
              <ProjectsPage
                ownerId={ownerId}
                projects={projects}
                conversations={conversations}
                documents={documents}
                savedFindings={savedFindings}
                isLoading={dataLoading || suiteLoading}
                loadError={getCollectionErrorSummary(collectionErrors, [
                  'projects',
                  'documents',
                  'savedFindings',
                ])}
                onRetry={() =>
                  retryCollections(['projects', 'documents', 'savedFindings'])
                }
                onCreateProject={async (payload) => {
                  const res = await createProject(payload);
                  if (res.project) {
                    setProjects((prev) => [res.project, ...prev]);
                    setLastSelectedProjectId(res.project.id);
                    return res.project;
                  }
                  return null;
                }}
                onUpdateProject={async (projectId, updates) => {
                  const res = await updateProject(projectId, updates);
                  if (res.project) {
                    setProjects((prev) =>
                      prev.map((p) => (p.id === projectId ? res.project : p))
                    );
                  }
                }}
                onDeleteProject={async (projectId) => {
                  await deleteProject(projectId);
                  setProjects((prev) => prev.filter((p) => p.id !== projectId));
                  setConversations((prev) =>
                    unlinkProjectFromRecords(prev, projectId)
                  );
                  setDocuments((prev) =>
                    unlinkProjectFromRecords(prev, projectId)
                  );
                  setSavedFindings((prev) =>
                    unlinkProjectFromRecords(prev, projectId)
                  );
                  if (activeConversationProjectId === projectId) {
                    setActiveConversationProjectId(undefined);
                  }
                  if (lastSelectedProjectId === projectId) {
                    setLastSelectedProjectId(undefined);
                  }
                }}
                onOpenProject={(projectId) => {
                  setLastSelectedProjectId(projectId);
                  navigateTo('project-workspace', { projectId });
                }}
              />
            )}

            {/* Dedicated Page B: Project Workspace */}
            {view === 'project-workspace' && (
              <ProjectWorkspacePage
                project={selectedProject}
                ownerId={ownerId}
                conversations={conversations}
                documents={documents}
                savedFindings={savedFindings}
                libraryLimit={libraryLimit}
                isLoading={dataLoading || suiteLoading}
                loadError={getCollectionErrorSummary(collectionErrors, [
                  'projects',
                  'conversations',
                  'documents',
                  'savedFindings',
                ])}
                onRetry={() =>
                  retryCollections([
                    'projects',
                    'conversations',
                    'documents',
                    'savedFindings',
                  ])
                }
                storageProvisioned={storageStatus.provisioned}
                storageNote={storageStatus.note}
                onInspectDocumentText={async (docId) => {
                  const res = await fetchDocumentDetail(docId);
                  if (res.document) {
                    setDocuments((prev) =>
                      prev.map((d) => (d.id === docId ? res.document : d))
                    );
                  }
                  return res.document;
                }}
                onBackToProjects={() => navigateTo('projects')}
                onUpdateProject={async (projectId, updates) => {
                  const res = await updateProject(projectId, updates);
                  if (res.project) {
                    setProjects((prev) =>
                      prev.map((p) => (p.id === projectId ? res.project : p))
                    );
                  }
                }}
                onStartProjectChat={async (projectId, prompt) => {
                  await submitPrompt(prompt, projectId, true);
                }}
                onOpenConversation={(conversationId) =>
                  openSavedConversation(conversationId, {
                    suppressGlobalFeedback: true,
                  })
                }
                onDeleteConversation={async (conversationId) => {
                  await deleteConversation(conversationId);
                  setConversations((prev) =>
                    prev.filter((c) => c.id !== conversationId)
                  );
                }}
                onCreateResource={async (payload) => {
                  const res = await createDocumentMetadata(payload);
                  if (res.document) {
                    setDocuments((prev) => [res.document, ...prev]);
                  }
                }}
                onUploadProjectFile={async (file, projectId) => {
                  const res = await uploadDocumentFile(file, undefined, projectId);
                  if (typeof res.storageProvisioned === 'boolean') {
                    setStorageStatus({
                      checked: true,
                      provisioned: res.storageProvisioned,
                      note: res.storageNote,
                    });
                  }
                  if (res.document) {
                    setDocuments((prev) => [res.document, ...prev]);
                  }
                  return res;
                }}
                onAssignDocumentProject={async (docId, projectId) => {
                  const res = await updateDocument(docId, { projectId });
                  if (res.document) {
                    setDocuments((prev) =>
                      prev.map((d) => (d.id === docId ? res.document : d))
                    );
                  }
                }}
                onDeleteDocument={async (docId) => {
                  await deleteDocument(docId);
                  setDocuments((prev) => prev.filter((d) => d.id !== docId));
                }}
                onCreateNote={async ({ title, body, projectId }) => {
                  const res = await createDocumentMetadata({
                    title,
                    sourceType: 'note',
                    summary: body.slice(0, 4000),
                    extractedText: body,
                    projectId,
                  });
                  if (res.document) {
                    setDocuments((prev) => [res.document, ...prev]);
                  }
                }}
                onUpdateNote={async (docId, { title, body }) => {
                  const res = await updateDocument(docId, {
                    title,
                    summary: body.slice(0, 4000),
                    extractedText: body,
                  });
                  if (res.document) {
                    setDocuments((prev) =>
                      prev.map((d) => (d.id === docId ? res.document : d))
                    );
                  }
                }}
                onCreateFinding={async (payload) => {
                  const res = await createSavedFinding(payload);
                  if (res.finding) {
                    setSavedFindings((prev) => [res.finding, ...prev]);
                  }
                }}
                onDeleteFinding={async (findingId) => {
                  await deleteSavedFinding(findingId);
                  setSavedFindings((prev) =>
                    prev.filter((f) => f.id !== findingId)
                  );
                }}
              />
            )}

            {/* Dedicated Page C: Research Library */}
            {view === 'library' && (
              <LibraryPage
                documents={documents}
                projects={projects}
                libraryLimit={libraryLimit}
                isLoading={dataLoading || suiteLoading}
                loadError={getCollectionErrorSummary(collectionErrors, [
                  'documents',
                  'projects',
                ])}
                onRetry={() => retryCollections(['documents', 'projects'])}
                storageProvisioned={storageStatus.provisioned}
                storageNote={storageStatus.note}
                onInspectDocumentText={async (docId) => {
                  const res = await fetchDocumentDetail(docId);
                  if (res.document) {
                    setDocuments((prev) =>
                      prev.map((d) => (d.id === docId ? res.document : d))
                    );
                  }
                  return res.document;
                }}
                onSaveArticle={async (payload) => {
                  const res = await createDocumentMetadata(payload);
                  if (res.document) {
                    setDocuments((prev) => [res.document, ...prev]);
                  }
                }}
                onUploadFile={async (file, projectId) => {
                  const res = await uploadDocumentFile(file, undefined, projectId);
                  if (typeof res.storageProvisioned === 'boolean') {
                    setStorageStatus({
                      checked: true,
                      provisioned: res.storageProvisioned,
                      note: res.storageNote,
                    });
                  }
                  if (res.document) {
                    setDocuments((prev) => [res.document, ...prev]);
                  }
                  return res;
                }}
                onAttachToChat={(doc) => {
                  setAttachedDocId(doc.id);
                  setAttachedLabel(doc.title);
                  setActiveConversationId(undefined);
                  setActiveConversationProjectId(doc.projectId);
                  setActiveThread([]);
                  navigateTo('hero');
                }}
                onAssignProject={async (docId, projectId) => {
                  const res = await updateDocument(docId, { projectId });
                  if (res.document) {
                    setDocuments((prev) =>
                      prev.map((d) => (d.id === docId ? res.document : d))
                    );
                  }
                }}
                onDeleteDocument={async (docId) => {
                  await deleteDocument(docId);
                  setDocuments((prev) => prev.filter((d) => d.id !== docId));
                }}
              />
            )}

            {/* Dedicated Page D: Saved Findings */}
            {view === 'saved' && (
              <SavedFindingsPage
                findings={savedFindings}
                projects={projects}
                isLoading={dataLoading || suiteLoading}
                loadError={getCollectionErrorSummary(collectionErrors, [
                  'savedFindings',
                  'projects',
                ])}
                onRetry={() => retryCollections(['savedFindings', 'projects'])}
                onOpenConversation={(conversationId) =>
                  openSavedConversation(conversationId, {
                    suppressGlobalFeedback: true,
                  })
                }
                onOpenProject={(projectId) =>
                  navigateTo('project-workspace', { projectId })
                }
                onExploreInChat={async (finding) => {
                  await submitPrompt(
                    `Expand on this saved finding: ${finding.title} — ${finding.excerpt}`,
                    finding.projectId,
                    true
                  );
                }}
                onDeleteFinding={async (findingId) => {
                  await deleteSavedFinding(findingId);
                  setSavedFindings((prev) =>
                    prev.filter((f) => f.id !== findingId)
                  );
                }}
              />
            )}

            {/* Dedicated Page E: Settings */}
            {view === 'settings' && (
              <SettingsPage
                tone={tone}
                thinkMode={think}
                reduceAnimations={reduceAnimationsPref}
                showStarterPrompts={showStarterPrompts}
                isLoading={dataLoading}
                loadError={collectionErrors.profile ?? null}
                onRetry={() => retryCollections(['profile'])}
                onUpdateSettings={handleUpdateSettings}
              />
            )}
          </main>
        </div>
      </div>

      {/* Slide-Over Workspace Suite Menu & Dashboard Popovers (hidden during active chat session) */}
      {!isDistractionFreeChat && (
        <WorkspaceLauncherDrawer
          open={launcherOpen}
          currentView={view}
          activeProjectId={lastSelectedProjectId}
          activeProjectTitle={activeSuiteProject?.title}
          onClose={() => setLauncherOpen(false)}
          onNavigate={(nextView, projectId) => {
            setLauncherOpen(false);
            navigateTo(nextView, projectId ? { projectId } : undefined);
          }}
        />
      )}

      {/* Header & Avatar Popovers (Agents, Alerts, All-Recent, Profile) */}
      {!isDistractionFreeChat && activePopover && (
        <div
          className="popover-panel"
          id="contextPopover"
          role="dialog"
          aria-modal="false"
          aria-labelledby="popoverTitle"
        >
          <div className="popover-head">
            <span id="popoverTitle">
              {activePopover === 'agents' && `AI Agents Running (${activeAgentCount} Active)`}
              {activePopover === 'alerts' && 'Workspace Activity'}
              {activePopover === 'all-recent' && 'All Conversations'}
              {activePopover === 'profile' && 'Account & Profile'}
            </span>
            <button
              type="button"
              className="popover-close"
              onClick={() => setActivePopover(null)}
            >
              Close
            </button>
          </div>

          {workspaceFeedback && (
            <div
              style={{
                fontSize: '12px',
                color:
                  workspaceFeedback.type === 'err'
                    ? '#fecdd3'
                    : 'var(--accent-lavender)',
              }}
            >
              {workspaceFeedback.text}
            </div>
          )}

          <div className="popover-list">
            {activePopover === 'agents' &&
              agents.map((ag, idx) => (
                <button
                  key={ag.name}
                  type="button"
                  className="popover-item"
                  onClick={() => toggleAgent(idx)}
                >
                  <span>{ag.name}</span>
                  <span className={`agent-state ${ag.status !== 'Running' ? 'is-paused' : ''}`}>
                    {ag.status}
                  </span>
                </button>
              ))}

            {activePopover === 'alerts' && (
              <>
                <div className="popover-item">
                  <span>Signed in as {userEmail || displayName}</span>
                  <span className="recent-time">Active</span>
                </div>
                <div className="popover-item">
                  <span>{conversations.length} saved conversations synced</span>
                  <span className="recent-time">Firestore</span>
                </div>
                <div className="popover-item">
                  <span>{libraryItems.length} research library resources</span>
                  <span className="recent-time">Library</span>
                </div>
              </>
            )}

            {activePopover === 'all-recent' &&
              (conversations.length === 0 ? (
                <div className="popover-item">
                  <span>No saved conversations yet. Start a prompt below.</span>
                </div>
              ) : (
                conversations.map((item) => (
                  <div key={item.id} className="popover-item">
                    <button
                      type="button"
                      style={{
                        flex: 1,
                        textAlign: 'left',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      onClick={() => {
                        setActivePopover(null);
                        void openSavedConversation(item.id).catch(() => undefined);
                      }}
                    >
                      {item.title}
                    </button>
                    <button
                      type="button"
                      className="popover-delete-btn"
                      onClick={async () => {
                        await deleteConversation(item.id);
                        setConversations((prev) =>
                          prev.filter((c) => c.id !== item.id)
                        );
                      }}
                    >
                      Delete
                    </button>
                  </div>
                ))
              ))}

            {activePopover === 'profile' && (
              <>
                <div className="profile-popover-card">
                  <img
                    src={avatarSrc}
                    alt={displayName}
                    className="profile-popover-avatar"
                    referrerPolicy="no-referrer"
                  />
                  <div className="profile-popover-meta">
                    <div className="profile-popover-name">{displayName}</div>
                    <div className="profile-popover-email">
                      {userEmail || 'Authenticated session'}
                    </div>
                    <div className="profile-popover-provider">{providerName}</div>
                  </div>
                </div>

                <form className="popover-form" onSubmit={(e) => void handleSaveDisplayName(e)}>
                  <label htmlFor="profileNameInput" className="field-label">
                    Display Name
                  </label>
                  <input
                    id="profileNameInput"
                    type="text"
                    className="popover-input"
                    value={profileNameDraft}
                    onChange={(e) => setProfileNameDraft(e.target.value)}
                    placeholder="Your display name"
                    maxLength={80}
                  />
                  <button
                    type="submit"
                    className="popover-action-btn"
                    disabled={profileSaving || !profileNameDraft.trim()}
                  >
                    {profileSaving ? 'Saving...' : 'Save Display Name'}
                  </button>
                  {profileStatusMsg && (
                    <div style={{ fontSize: '12px', color: 'var(--accent-lavender)' }}>
                      {profileStatusMsg}
                    </div>
                  )}
                </form>

                <button
                  type="button"
                  className="popover-action-btn is-danger"
                  onClick={() => void handleLogout()}
                >
                  Sign Out
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
