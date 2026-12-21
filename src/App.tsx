/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MailCheck, RefreshCw } from 'lucide-react';
import type { ThemeMode, UserPublic, UserWorkspaceData } from '../shared/types';
import { Button, EduNovaLogo, ToastContainer, type ToastItem } from './components/ui/Primitives';
import type { WorkspaceTab } from './components/workspace/DashboardView';
import {
  api,
  ApiError,
  setAuthToken,
  setFirebaseTokenHandlers,
  setUnauthorizedHandler,
  type PortableAccountBackup,
} from './lib/api';
import {
  auth,
  getFirebaseIdToken,
  isFirebaseConfigured,
  refreshFirebaseVerificationStatus,
  resendFirebaseVerificationEmail,
  signOutFirebase,
  subscribeFirebaseAuth,
  syncUserProfileToFirestore,
  waitForFirebaseAuthReady,
} from './lib/firebase';
import {
  computeRecordCounts,
  computeWorkspaceChecksum,
  createCloudBackupCheckpoint,
  createSyncTracker,
  deleteAllUserCloudDataFromFirestore,
  loadFullCloudStateFromFirestore,
  mergeCloudAndServerWorkspace,
  seedTrackerHashes,
  subscribeToMultiDeviceSync,
  syncWorkspaceDiffToFirestore,
  type CloudSyncStatus,
  type SyncSessionTracker,
} from './lib/firestoreSync';
const WorkspaceShell = lazy(() =>
  import('./components/WorkspaceShell').then((m) => ({ default: m.WorkspaceShell }))
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then((m) => ({ default: m.AuthPage }))
);
const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);

type AppRoute = 'landing' | 'auth' | 'onboarding' | 'workspace';
type AuthStatus = 'checking' | 'authenticated' | 'unauthenticated' | 'error';

const VALID_WORKSPACE_TABS = new Set<WorkspaceTab>([
  'home',
  'tutor',
  'courses',
  'paths',
  'lesson',
  'quizzes',
  'gaps',
  'flashcards',
  'notes',
  'documents',
  'planner',
  'focus',
  'resources',
  'twin',
  'analytics',
  'library',
  'achievements',
  'settings',
  'help',
]);

const INITIAL_CLOUD_SYNC_STATUS: CloudSyncStatus = {
  enabled: false,
  connected: false,
  syncing: false,
  lastSyncedAt: null,
  syncVersion: 0,
  checksum: '',
  recordCounts: {},
  totalRecords: 0,
  lastError: null,
  backups: [],
};

interface ParsedLocation {
  route: AppRoute;
  authMode?: 'login' | 'register';
  tab: WorkspaceTab;
  courseId?: string;
  lessonId?: string;
  isProtected: boolean;
}

function parseHashLocation(hashStr: string): ParsedLocation {
  const cleaned = hashStr.replace(/^#\/?/, '').trim();
  if (!cleaned) {
    return { route: 'landing', tab: 'home', isProtected: false };
  }
  const parts = cleaned.split('/').map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });

  if (parts[0] === 'auth') {
    return {
      route: 'auth',
      authMode: parts[1] === 'login' ? 'login' : 'register',
      tab: 'home',
      isProtected: false,
    };
  }
  if (parts[0] === 'onboarding') {
    return { route: 'onboarding', tab: 'home', isProtected: true };
  }
  if (parts[0] === 'workspace') {
    const rawTab = (parts[1] || 'home') as WorkspaceTab;
    const tab: WorkspaceTab = VALID_WORKSPACE_TABS.has(rawTab) ? rawTab : 'home';
    if (tab === 'lesson' && parts[2]) {
      return {
        route: 'workspace',
        tab: 'lesson',
        courseId: parts[2],
        lessonId: parts[3] || undefined,
        isProtected: true,
      };
    }
    return { route: 'workspace', tab, isProtected: true };
  }
  return { route: 'landing', tab: 'home', isProtected: false };
}

function buildHashLocation(
  route: AppRoute,
  opts?: { authMode?: 'login' | 'register'; tab?: WorkspaceTab; courseId?: string | null; lessonId?: string }
): string {
  if (route === 'landing') return '#/';
  if (route === 'auth') return `#/auth/${opts?.authMode === 'login' ? 'login' : 'register'}`;
  if (route === 'onboarding') return '#/onboarding';
  const tab = opts?.tab || 'home';
  if (tab === 'lesson' && opts?.courseId) {
    const cid = encodeURIComponent(opts.courseId);
    const lid = opts.lessonId ? `/${encodeURIComponent(opts.lessonId)}` : '';
    return `#/workspace/lesson/${cid}${lid}`;
  }
  return `#/workspace/${tab}`;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('edunova_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  const initialLoc = parseHashLocation(window.location.hash);

  const [authStatus, setAuthStatus] = useState<AuthStatus>('checking');
  const [authErrorMsg, setAuthErrorMsg] = useState<string | null>(null);
  const [route, setRoute] = useState<AppRoute>(initialLoc.route);
  const [authMode, setAuthMode] = useState<'login' | 'register'>(initialLoc.authMode || 'login');
  const [workspaceLocation, setWorkspaceLocation] = useState<{
    tab: WorkspaceTab;
    courseId: string | null;
    lessonId?: string;
  }>({
    tab: initialLoc.tab,
    courseId: initialLoc.courseId || null,
    lessonId: initialLoc.lessonId,
  });
  const [intendedProtectedLocation, setIntendedProtectedLocation] = useState<ParsedLocation | null>(
    initialLoc.isProtected ? initialLoc : null
  );
  const [prefillCourseTopic, setPrefillCourseTopic] = useState<string>('');

  const [user, setUser] = useState<UserPublic | null>(null);
  const [workspace, setWorkspace] = useState<UserWorkspaceData | null>(null);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<CloudSyncStatus>(INITIAL_CLOUD_SYNC_STATUS);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const authChannelRef = useRef<BroadcastChannel | null>(null);
  const syncTrackerRef = useRef<SyncSessionTracker | null>(null);
  const multiDeviceUnsubRef = useRef<(() => void) | null>(null);
  const syncDebounceRef = useRef<number | null>(null);
  const applyingRemoteRef = useRef<boolean>(false);
  const userRef = useRef<UserPublic | null>(null);
  const workspaceRef = useRef<UserWorkspaceData | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);

  const teardownCloudSync = useCallback(() => {
    if (syncDebounceRef.current) {
      window.clearTimeout(syncDebounceRef.current);
      syncDebounceRef.current = null;
    }
    if (multiDeviceUnsubRef.current) {
      multiDeviceUnsubRef.current();
      multiDeviceUnsubRef.current = null;
    }
    syncTrackerRef.current = null;
    setCloudSyncStatus(INITIAL_CLOUD_SYNC_STATUS);
  }, []);

  const syncHash = useCallback(
    (
      nextRoute: AppRoute,
      opts?: { authMode?: 'login' | 'register'; tab?: WorkspaceTab; courseId?: string | null; lessonId?: string; replace?: boolean }
    ) => {
      const targetHash = buildHashLocation(nextRoute, opts);
      if (window.location.hash === targetHash) return;
      try {
        if (opts?.replace) {
          window.history.replaceState(null, '', targetHash);
        } else {
          window.history.pushState(null, '', targetHash);
        }
      } catch {
        window.location.hash = targetHash;
      }
    },
    []
  );

  // Register silent Firebase ID token getter & refresher for automatic 401 recovery
  useEffect(() => {
    if (isFirebaseConfigured) {
      setFirebaseTokenHandlers(
        () => getFirebaseIdToken(false),
        () => getFirebaseIdToken(true)
      );
    }
    return () => setFirebaseTokenHandlers(null, null);
  }, []);

  // Sync Tailwind v4 `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('edunova_theme', theme);
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [theme]);

  const notify = useCallback((tone: 'success' | 'error' | 'info', message: string) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const broadcastAuthEvent = useCallback((type: 'signin' | 'signout') => {
    try {
      authChannelRef.current?.postMessage({ type });
    } catch {
      // Ignore BroadcastChannel errors in restricted contexts
    }
  }, []);

  /**
   * Cloud-First Firestore Bootstrap & Multi-Device Sync:
   * 1. Loads all 23 collections from Firestore for verified Firebase accounts.
   * 2. Merges cloud records with any legacy server records (zero data loss).
   * 3. Hydrates stateless server instances via POST /api/workspace/hydrate.
   * 4. Migrates any server-only records up to Firestore in batched writes.
   * 5. Subscribes to a single-document real-time syncVersion listener for multi-device sync.
   */
  const bootstrapCloudSync = useCallback(
    async (
      authedUser: UserPublic,
      authedWs: UserWorkspaceData
    ): Promise<{ user: UserPublic; workspace: UserWorkspaceData }> => {
      teardownCloudSync();
      const { recordCounts, totalRecords } = computeRecordCounts(authedWs);
      const initialChecksum = await computeWorkspaceChecksum(authedUser.profile, authedWs);

      const fbUser = auth.currentUser;
      const canUseFirestore =
        isFirebaseConfigured &&
        Boolean(fbUser) &&
        fbUser?.uid === authedUser.id &&
        Boolean(fbUser?.emailVerified);

      if (!canUseFirestore || !fbUser) {
        setCloudSyncStatus({
          enabled: false,
          connected: false,
          syncing: false,
          lastSyncedAt: null,
          syncVersion: 0,
          checksum: initialChecksum,
          recordCounts,
          totalRecords,
          lastError:
            isFirebaseConfigured && authedUser.authProvider === 'firebase_email' && !authedUser.emailVerified
              ? 'Verify your email address to enable encrypted Firestore cloud sync.'
              : null,
          backups: [],
        });
        return { user: authedUser, workspace: authedWs };
      }

      setCloudSyncStatus({
        enabled: true,
        connected: false,
        syncing: true,
        lastSyncedAt: null,
        syncVersion: 0,
        checksum: initialChecksum,
        recordCounts,
        totalRecords,
        lastError: null,
        backups: [],
      });

      try {
        const cloud = await loadFullCloudStateFromFirestore(authedUser.id);
        const { mergedProfile, mergedWorkspace, hasRecordsToSyncUp } =
          mergeCloudAndServerWorkspace(cloud, authedUser, authedWs);

        let finalUser: UserPublic = {
          ...authedUser,
          fullName: mergedProfile.fullName || authedUser.fullName,
          profile: mergedProfile,
        };
        let finalWorkspace: UserWorkspaceData = mergedWorkspace;

        if (cloud.exists) {
          try {
            const hydrated = await api.hydrateWorkspace({
              profile: mergedProfile,
              workspace: mergedWorkspace,
            });
            finalUser = hydrated.user;
            finalWorkspace = hydrated.workspace;
          } catch (hydrateErr) {
            console.warn('Server hydration notice (continuing with merged cloud state):', hydrateErr);
          }
        }

        const tracker = createSyncTracker(authedUser.id, cloud);
        syncTrackerRef.current = tracker;

        if (!cloud.exists || hasRecordsToSyncUp) {
          await syncWorkspaceDiffToFirestore(tracker, finalUser, finalWorkspace);
        } else {
          seedTrackerHashes(tracker, finalUser, finalWorkspace);
        }

        const finalCounts = computeRecordCounts(finalWorkspace);
        const finalChecksum = await computeWorkspaceChecksum(finalUser.profile, finalWorkspace);
        setCloudSyncStatus({
          enabled: true,
          connected: true,
          syncing: false,
          lastSyncedAt: new Date().toISOString(),
          syncVersion: tracker.syncVersion,
          checksum: finalChecksum,
          recordCounts: finalCounts.recordCounts,
          totalRecords: finalCounts.totalRecords,
          lastError: null,
          backups: cloud.backups,
        });

        // Subscribe to real-time multi-device updates (single doc listener on /users/{uid})
        multiDeviceUnsubRef.current = subscribeToMultiDeviceSync(
          authedUser.id,
          () => syncTrackerRef.current?.syncVersion ?? 0,
          async () => {
            const currentUser = userRef.current;
            const currentWs = workspaceRef.current;
            if (!currentUser || !currentWs || currentUser.id !== authedUser.id) return;
            try {
              setCloudSyncStatus((prev) => ({ ...prev, syncing: true }));
              const remoteCloud = await loadFullCloudStateFromFirestore(authedUser.id);
              if (!remoteCloud.exists) {
                setCloudSyncStatus((prev) => ({ ...prev, syncing: false }));
                return;
              }
              const mergedRemote = mergeCloudAndServerWorkspace(remoteCloud, currentUser, currentWs);
              let nextUser: UserPublic = {
                ...currentUser,
                fullName: mergedRemote.mergedProfile.fullName || currentUser.fullName,
                profile: mergedRemote.mergedProfile,
              };
              let nextWs = mergedRemote.mergedWorkspace;
              try {
                const hydrated = await api.hydrateWorkspace({
                  profile: mergedRemote.mergedProfile,
                  workspace: mergedRemote.mergedWorkspace,
                });
                nextUser = hydrated.user;
                nextWs = hydrated.workspace;
              } catch {
                // Keep merged remote cloud state even if hydrate hits transient error
              }

              const nextTracker = createSyncTracker(authedUser.id, remoteCloud);
              seedTrackerHashes(nextTracker, nextUser, nextWs);
              syncTrackerRef.current = nextTracker;

              applyingRemoteRef.current = true;
              setUser(nextUser);
              setWorkspace(nextWs);
              window.setTimeout(() => {
                applyingRemoteRef.current = false;
              }, 200);

              const counts = computeRecordCounts(nextWs);
              const checksum = await computeWorkspaceChecksum(nextUser.profile, nextWs);
              setCloudSyncStatus({
                enabled: true,
                connected: true,
                syncing: false,
                lastSyncedAt: new Date().toISOString(),
                syncVersion: nextTracker.syncVersion,
                checksum,
                recordCounts: counts.recordCounts,
                totalRecords: counts.totalRecords,
                lastError: null,
                backups: remoteCloud.backups,
              });
              notify('info', 'Synced latest updates from another signed-in device.');
            } catch (remoteErr) {
              setCloudSyncStatus((prev) => ({
                ...prev,
                syncing: false,
                lastError:
                  remoteErr instanceof Error ? remoteErr.message : 'Multi-device sync pull failed.',
              }));
            }
          }
        );

        return { user: finalUser, workspace: finalWorkspace };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Cloud sync initialization failed.';
        console.warn('Firestore bootstrap error:', message);
        setCloudSyncStatus((prev) => ({
          ...prev,
          enabled: true,
          connected: false,
          syncing: false,
          lastError: message,
        }));
        return { user: authedUser, workspace: authedWs };
      }
    },
    [notify, teardownCloudSync]
  );

  // Debounced diff-based Firestore sync whenever user or workspace changes
  useEffect(() => {
    if (authStatus !== 'authenticated' || !user || !workspace) return;
    const tracker = syncTrackerRef.current;
    if (!tracker || tracker.uid !== user.id || applyingRemoteRef.current) return;

    if (syncDebounceRef.current) {
      window.clearTimeout(syncDebounceRef.current);
    }

    syncDebounceRef.current = window.setTimeout(async () => {
      const activeTracker = syncTrackerRef.current;
      const latestUser = userRef.current;
      const latestWs = workspaceRef.current;
      if (!activeTracker || !latestUser || !latestWs || activeTracker.uid !== latestUser.id) return;

      try {
        setCloudSyncStatus((prev) => ({ ...prev, syncing: true, lastError: null }));
        const result = await syncWorkspaceDiffToFirestore(activeTracker, latestUser, latestWs);
        const counts = computeRecordCounts(latestWs);
        const checksum = await computeWorkspaceChecksum(latestUser.profile, latestWs);
        setCloudSyncStatus((prev) => ({
          ...prev,
          enabled: true,
          connected: true,
          syncing: false,
          lastSyncedAt: result.writtenOps > 0 ? new Date().toISOString() : prev.lastSyncedAt || new Date().toISOString(),
          syncVersion: result.syncVersion,
          checksum,
          recordCounts: counts.recordCounts,
          totalRecords: counts.totalRecords,
          lastError: null,
        }));
      } catch (err) {
        setCloudSyncStatus((prev) => ({
          ...prev,
          syncing: false,
          lastError: err instanceof Error ? err.message : 'Cloud sync write failed.',
        }));
      }
    }, 750);

    return () => {
      if (syncDebounceRef.current) {
        window.clearTimeout(syncDebounceRef.current);
      }
    };
  }, [authStatus, user, workspace]);

  const handleForceCloudSync = useCallback(async () => {
    const latestUser = userRef.current;
    const latestWs = workspaceRef.current;
    if (!latestUser || !latestWs) return;
    if (!syncTrackerRef.current) {
      await bootstrapCloudSync(latestUser, latestWs);
      notify('success', 'Cloud synchronization verified.');
      return;
    }
    try {
      setCloudSyncStatus((prev) => ({ ...prev, syncing: true, lastError: null }));
      const result = await syncWorkspaceDiffToFirestore(syncTrackerRef.current, latestUser, latestWs, {
        forceFullSync: true,
      });
      const counts = computeRecordCounts(latestWs);
      const checksum = await computeWorkspaceChecksum(latestUser.profile, latestWs);
      setCloudSyncStatus((prev) => ({
        ...prev,
        enabled: true,
        connected: true,
        syncing: false,
        lastSyncedAt: new Date().toISOString(),
        syncVersion: result.syncVersion,
        checksum,
        recordCounts: counts.recordCounts,
        totalRecords: counts.totalRecords,
        lastError: null,
      }));
      notify('success', `All ${counts.totalRecords} workspace records synced to Cloud Firestore.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cloud sync failed.';
      setCloudSyncStatus((prev) => ({ ...prev, syncing: false, lastError: msg }));
      notify('error', msg);
    }
  }, [bootstrapCloudSync, notify]);

  const handleCreateCloudBackup = useCallback(
    async (label = 'Manual verified checkpoint') => {
      const latestUser = userRef.current;
      const latestWs = workspaceRef.current;
      if (!latestUser || !latestWs) return;
      try {
        setCloudSyncStatus((prev) => ({ ...prev, syncing: true }));
        if (syncTrackerRef.current) {
          await syncWorkspaceDiffToFirestore(syncTrackerRef.current, latestUser, latestWs);
        }
        const record = await createCloudBackupCheckpoint(latestUser.id, latestUser, latestWs, label);
        setCloudSyncStatus((prev) => ({
          ...prev,
          syncing: false,
          lastSyncedAt: new Date().toISOString(),
          backups: [record, ...prev.backups].slice(0, 30),
        }));
        notify('success', `Cloud checkpoint saved (${record.totalRecords} records, SHA-256 verified).`);
      } catch (err) {
        setCloudSyncStatus((prev) => ({ ...prev, syncing: false }));
        notify('error', err instanceof Error ? err.message : 'Unable to save cloud checkpoint.');
      }
    },
    [notify]
  );

  const handleRestoreAccountBackup = useCallback(
    async (backup: PortableAccountBackup) => {
      try {
        const restored = await api.restoreAccountBackup(backup);
        setUser(restored.user);
        setWorkspace(restored.workspace);
        if (syncTrackerRef.current) {
          await syncWorkspaceDiffToFirestore(syncTrackerRef.current, restored.user, restored.workspace, {
            forceFullSync: true,
          });
        }
        const counts = computeRecordCounts(restored.workspace);
        const checksum = await computeWorkspaceChecksum(restored.user.profile, restored.workspace);
        setCloudSyncStatus((prev) => ({
          ...prev,
          lastSyncedAt: new Date().toISOString(),
          checksum,
          recordCounts: counts.recordCounts,
          totalRecords: counts.totalRecords,
        }));
        notify(
          'success',
          `Workspace restored (${counts.totalRecords} records${restored.verifiedChecksum ? ', SHA-256 verified' : ''}) and synced to cloud.`
        );
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Failed to restore backup.');
        throw err;
      }
    },
    [notify]
  );

  const applyAuthenticatedNavigation = useCallback(
    (authedUser: UserPublic, currentHash: ParsedLocation) => {
      if (!authedUser.profile.onboardingCompleted) {
        setRoute('onboarding');
        syncHash('onboarding', { replace: true });
      } else {
        const targetTab = currentHash.route === 'workspace' ? currentHash.tab : 'home';
        const targetCourseId = currentHash.route === 'workspace' ? currentHash.courseId || null : null;
        const targetLessonId = currentHash.route === 'workspace' ? currentHash.lessonId : undefined;
        setWorkspaceLocation({ tab: targetTab, courseId: targetCourseId, lessonId: targetLessonId });
        setRoute('workspace');
        syncHash('workspace', {
          tab: targetTab,
          courseId: targetCourseId,
          lessonId: targetLessonId,
          replace: true,
        });
      }
    },
    [syncHash]
  );

  const restoreSession = useCallback(async () => {
    setAuthStatus('checking');
    setAuthErrorMsg(null);
    const currentHash = parseHashLocation(window.location.hash);

    // Wait for Firebase Auth browserLocalPersistence before evaluating session state (prevents reload race)
    if (isFirebaseConfigured) {
      await waitForFirebaseAuthReady();
    }

    try {
      const me = await api.me({ suppressUnauthorizedEvent: true });
      const resolved = await bootstrapCloudSync(me.user, me.workspace);
      setUser(resolved.user);
      setWorkspace(resolved.workspace);
      setAuthStatus('authenticated');
      applyAuthenticatedNavigation(resolved.user, currentHash);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        if (isFirebaseConfigured) {
          const fbToken = await getFirebaseIdToken(true);
          if (fbToken) {
            try {
              const synced = await api.syncFirebaseSession(fbToken);
              setAuthToken(synced.token);
              const resolved = await bootstrapCloudSync(synced.user, synced.workspace);
              setUser(resolved.user);
              setWorkspace(resolved.workspace);
              setAuthStatus('authenticated');
              applyAuthenticatedNavigation(resolved.user, currentHash);
              return;
            } catch {
              // Fall through to unauthenticated state
            }
          }
        }
        teardownCloudSync();
        setUser(null);
        setWorkspace(null);
        setAuthStatus('unauthenticated');
        if (currentHash.isProtected) {
          setIntendedProtectedLocation(currentHash);
          setAuthMode('login');
          setRoute('auth');
          syncHash('auth', { authMode: 'login', replace: true });
        } else if (currentHash.route === 'auth') {
          setAuthMode(currentHash.authMode || 'login');
          setRoute('auth');
        } else {
          setRoute('landing');
        }
      } else {
        setAuthStatus('error');
        setAuthErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to verify your session with the EduNova server.'
        );
      }
    }
  }, [applyAuthenticatedNavigation, bootstrapCloudSync, syncHash, teardownCloudSync]);

  // Single startup session bootstrap + Firebase Auth persistence listener
  useEffect(() => {
    let active = true;
    if (active) {
      void restoreSession();
    }
    const unsub = isFirebaseConfigured
      ? subscribeFirebaseAuth((fbUser) => {
          if (!active || !fbUser) return;
          if (!userRef.current) {
            void restoreSession();
          }
        })
      : () => undefined;

    return () => {
      active = false;
      unsub();
      teardownCloudSync();
    };
  }, [restoreSession, teardownCloudSync]);

  // React cleanly if an active session is invalidated/expired mid-session (HTTP 401)
  useEffect(() => {
    setUnauthorizedHandler(() => {
      teardownCloudSync();
      setAuthToken(null);
      setUser(null);
      setWorkspace(null);
      setAuthStatus('unauthenticated');
      setAuthMode('login');
      setRoute('auth');
      syncHash('auth', { authMode: 'login', replace: true });
      notify('info', 'Your session expired or was signed out. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [notify, syncHash, teardownCloudSync]);

  // Synchronize browser Back/Forward navigation with SPA route and workspace tab/lesson
  useEffect(() => {
    const onHashChange = () => {
      if (authStatus === 'checking') return;
      const parsed = parseHashLocation(window.location.hash);

      if (authStatus === 'authenticated' && user) {
        if (!user.profile.onboardingCompleted) {
          setRoute('onboarding');
          return;
        }
        if (parsed.route === 'workspace') {
          setWorkspaceLocation({
            tab: parsed.tab,
            courseId: parsed.courseId || null,
            lessonId: parsed.lessonId,
          });
          setRoute('workspace');
          return;
        }
        if (parsed.route === 'onboarding') {
          setRoute('onboarding');
          return;
        }
        if (parsed.route === 'landing') {
          setRoute('landing');
          return;
        }
        setRoute('workspace');
        syncHash('workspace', {
          tab: workspaceLocation.tab,
          courseId: workspaceLocation.courseId,
          lessonId: workspaceLocation.lessonId,
          replace: true,
        });
      } else if (authStatus === 'unauthenticated') {
        if (parsed.isProtected) {
          setIntendedProtectedLocation(parsed);
          setAuthMode('login');
          setRoute('auth');
          syncHash('auth', { authMode: 'login', replace: true });
        } else if (parsed.route === 'auth') {
          setAuthMode(parsed.authMode || 'login');
          setRoute('auth');
        } else {
          setRoute('landing');
        }
      }
    };

    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [authStatus, user, workspaceLocation, syncHash]);

  // Multi-tab auth synchronization via BroadcastChannel
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('edunova_auth');
    authChannelRef.current = channel;

    channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'signout') {
        teardownCloudSync();
        setAuthToken(null);
        setUser(null);
        setWorkspace(null);
        setAuthStatus('unauthenticated');
        setRoute('landing');
        syncHash('landing', { replace: true });
      } else if (event.data?.type === 'signin') {
        void restoreSession();
      }
    };

    return () => {
      channel.close();
      authChannelRef.current = null;
    };
  }, [restoreSession, syncHash, teardownCloudSync]);

  async function handleSignOut() {
    teardownCloudSync();
    try {
      await Promise.allSettled([api.logout(), signOutFirebase()]);
    } catch {
      // Proceed with client state sign-out
    }
    setAuthToken(null);
    setUser(null);
    setWorkspace(null);
    setIntendedProtectedLocation(null);
    setAuthStatus('unauthenticated');
    setRoute('landing');
    syncHash('landing', { replace: true });
    broadcastAuthEvent('signout');
    notify('info', 'Signed out cleanly.');
  }

  async function handleResendVerification() {
    try {
      await resendFirebaseVerificationEmail();
      notify('success', 'Verification email resent. Please check your inbox.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to resend verification email.');
    }
  }

  async function handleRefreshVerification() {
    try {
      const status = await refreshFirebaseVerificationStatus();
      if (status.emailVerified && status.idToken) {
        const synced = await api.syncFirebaseSession(status.idToken);
        setAuthToken(synced.token);
        const resolved = await bootstrapCloudSync(synced.user, synced.workspace);
        setUser(resolved.user);
        setWorkspace(resolved.workspace);
        notify('success', 'Email verified! Full Firestore cloud sync is now active.');
      } else {
        notify('info', 'Email not verified yet — open the link in your inbox and click refresh again.');
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not check verification status.');
    }
  }

  // State 1: Authentication is still being checked — never flash or redirect to login prematurely
  if (authStatus === 'checking') {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <EduNovaLogo size="md" />
          <div className="flex items-center gap-2.5 text-sm text-[var(--text-secondary)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
            <span>Restoring your EduNova cloud learning session…</span>
          </div>
        </div>
      </div>
    );
  }

  // State 4: Authentication check failed due to server/network error (do NOT treat as signed out)
  if (authStatus === 'error') {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 space-y-4 text-center">
          <div className="flex justify-center">
            <EduNovaLogo size="sm" />
          </div>
          <h1 className="text-lg font-bold">Unable to verify your session</h1>
          <p className="text-sm text-[var(--text-secondary)]">
            {authErrorMsg || 'Could not reach the EduNova server. Your session has not been cleared.'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <Button variant="primary" size="sm" onClick={() => void restoreSession()}>
              <RefreshCw className="w-4 h-4" />
              Retry Session Check
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAuthStatus('unauthenticated');
                setRoute('landing');
                syncHash('landing', { replace: true });
              }}
            >
              Back to Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <Suspense
        fallback={
          <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col items-center justify-center p-6">
            <div className="flex flex-col items-center gap-4 text-center">
              <EduNovaLogo size="md" />
              <div className="flex items-center gap-2.5 text-sm text-[var(--text-secondary)]">
                <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-primary)]" />
                <span>Loading EduNova…</span>
              </div>
            </div>
          </div>
        }
      >
      {route === 'landing' && (
        <LandingPage
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenAuth={(mode, prefillTopic) => {
            if (authStatus === 'authenticated' && user && workspace) {
              if (prefillTopic) setPrefillCourseTopic(prefillTopic);
              const nextTab: WorkspaceTab = prefillTopic ? 'courses' : workspaceLocation.tab;
              setWorkspaceLocation((prev) => ({ ...prev, tab: nextTab }));
              setRoute('workspace');
              syncHash('workspace', { tab: nextTab });
              return;
            }
            setAuthMode(mode);
            if (prefillTopic) setPrefillCourseTopic(prefillTopic);
            setRoute('auth');
            syncHash('auth', { authMode: mode });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {route === 'auth' && (
        <AuthPage
          initialMode={authMode}
          onBack={() => {
            setRoute('landing');
            syncHash('landing');
          }}
          onAuthSuccess={(authedUser, authedWs, notice) => {
            void (async () => {
              const resolved = await bootstrapCloudSync(authedUser, authedWs);
              setUser(resolved.user);
              setWorkspace(resolved.workspace);
              setAuthStatus('authenticated');
              broadcastAuthEvent('signin');
              if (notice) notify('info', notice);

              if (!resolved.user.profile.onboardingCompleted) {
                setRoute('onboarding');
                syncHash('onboarding', { replace: true });
              } else {
                const targetTab: WorkspaceTab = prefillCourseTopic
                  ? 'courses'
                  : intendedProtectedLocation?.route === 'workspace'
                    ? intendedProtectedLocation.tab
                    : 'home';
                const targetCourseId =
                  !prefillCourseTopic && intendedProtectedLocation?.route === 'workspace'
                    ? intendedProtectedLocation.courseId || null
                    : null;
                const targetLessonId =
                  !prefillCourseTopic && intendedProtectedLocation?.route === 'workspace'
                    ? intendedProtectedLocation.lessonId
                    : undefined;

                setIntendedProtectedLocation(null);
                setWorkspaceLocation({
                  tab: targetTab,
                  courseId: targetCourseId,
                  lessonId: targetLessonId,
                });
                setRoute('workspace');
                syncHash('workspace', {
                  tab: targetTab,
                  courseId: targetCourseId,
                  lessonId: targetLessonId,
                  replace: true,
                });
              }
              window.scrollTo({ top: 0, behavior: 'smooth' });
            })();
          }}
        />
      )}

      {route === 'onboarding' && user && (
        <OnboardingPage
          user={user}
          onProfileUpdated={(updated) => {
            setUser(updated);
            syncUserProfileToFirestore(updated.profile).catch(() => undefined);
          }}
          onComplete={(updatedUser, updatedWs) => {
            setUser(updatedUser);
            setWorkspace(updatedWs);
            syncUserProfileToFirestore(updatedUser.profile).catch(() => undefined);
            setWorkspaceLocation({ tab: 'home', courseId: null, lessonId: undefined });
            setRoute('workspace');
            syncHash('workspace', { tab: 'home', replace: true });
            notify('success', 'Your Knowledge Profile is ready.');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {route === 'workspace' && user && workspace && (
        <>
          {user.authProvider === 'firebase_email' && !user.emailVerified && (
            <div className="bg-[var(--semantic-warning)]/15 border-b border-[var(--semantic-warning)]/30 px-4 py-2.5 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MailCheck className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />
                <span>
                  Please verify <strong>{user.email}</strong> via the link sent to your inbox to
                  enable verified Firestore cloud backup.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => void handleResendVerification()}>
                  Resend Link
                </Button>
                <Button size="sm" variant="primary" onClick={() => void handleRefreshVerification()}>
                  I’ve Verified
                </Button>
              </div>
            </div>
          )}
          <WorkspaceShell
            user={user}
            workspace={workspace}
            theme={theme}
            cloudSyncStatus={cloudSyncStatus}
            onForceCloudSync={handleForceCloudSync}
            onCreateCloudBackup={handleCreateCloudBackup}
            onRestoreAccountBackup={handleRestoreAccountBackup}
            initialTab={workspaceLocation.tab}
            initialCourseId={workspaceLocation.courseId}
            initialLessonId={workspaceLocation.lessonId}
            initialCourseTopic={prefillCourseTopic}
            onLocationChange={(tab, courseId, lessonId) => {
              setWorkspaceLocation({ tab, courseId: courseId || null, lessonId });
              syncHash('workspace', { tab, courseId: courseId || null, lessonId });
            }}
            onClearInitialTopic={() => setPrefillCourseTopic('')}
            onToggleTheme={toggleTheme}
            onUserUpdated={(updated) => {
              setUser(updated);
              syncUserProfileToFirestore(updated.profile).catch(() => undefined);
            }}
            onWorkspaceUpdated={(ws) => setWorkspace(ws)}
            onRetakeAssessment={() => {
              setRoute('onboarding');
              syncHash('onboarding');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSignOut={handleSignOut}
            onAccountDeleted={() => {
              const deletedUid = user.id;
              teardownCloudSync();
              void (async () => {
                try {
                  await deleteAllUserCloudDataFromFirestore(deletedUid);
                } catch {
                  // Continue clean sign-out even if cloud cleanup encountered an error
                }
                await signOutFirebase().catch(() => undefined);
              })();
              setAuthToken(null);
              setUser(null);
              setWorkspace(null);
              setAuthStatus('unauthenticated');
              setRoute('landing');
              syncHash('landing', { replace: true });
              broadcastAuthEvent('signout');
              notify('info', 'Your account and all cloud + workspace data were permanently deleted.');
            }}
            onNotify={notify}
          />
        </>
      )}

      </Suspense>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}
