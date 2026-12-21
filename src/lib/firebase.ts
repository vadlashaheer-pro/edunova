import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  CustomSubject,
  LearnerProfile,
  LessonTeachingState,
  ProgressReportData,
} from '../../shared/types';

export const isFirebaseConfigured = Boolean(
  firebaseConfig?.projectId &&
    firebaseConfig.projectId !== 'remixed-project-id' &&
    firebaseConfig?.apiKey
);

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db =
  firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);

// Explicitly persist Firebase Auth sessions across browser refreshes and restarts
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Could not enforce browserLocalPersistence:', err);
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate live Firestore reachability on boot
async function testConnection(): Promise<void> {
  if (!isFirebaseConfigured) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function waitForFirebaseAuthReady(timeoutMs = 4000): Promise<FirebaseUser | null> {
  if (!isFirebaseConfigured) return null;
  try {
    await Promise.race([
      auth.authStateReady(),
      new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    // Fallback gracefully if authStateReady rejects in restricted contexts
  }
  return auth.currentUser;
}

export function subscribeFirebaseAuth(callback: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGooglePopup(): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken();
  return { user: cred.user, idToken };
}

export async function registerWithEmailFirebase(
  fullName: string,
  email: string,
  password: string
): Promise<{
  user: FirebaseUser;
  idToken: string;
  verificationSent: boolean;
}> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  if (fullName.trim()) {
    await updateProfile(cred.user, { displayName: fullName.trim() });
  }
  let verificationSent = false;
  try {
    await sendEmailVerification(cred.user);
    verificationSent = true;
  } catch (err) {
    console.warn('sendEmailVerification notice:', err);
  }
  const idToken = await cred.user.getIdToken(true);
  return { user: cred.user, idToken, verificationSent };
}

export async function loginWithEmailFirebase(
  email: string,
  password: string
): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  const idToken = await cred.user.getIdToken(true);
  return { user: cred.user, idToken };
}

export async function resendFirebaseVerificationEmail(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first to resend your verification email.');
  await sendEmailVerification(user);
}

export async function refreshFirebaseVerificationStatus(): Promise<{
  emailVerified: boolean;
  idToken: string | null;
}> {
  const user = auth.currentUser;
  if (!user) return { emailVerified: false, idToken: null };
  await reload(user);
  const idToken = await user.getIdToken(true);
  return { emailVerified: Boolean(user.emailVerified), idToken };
}

export async function sendFirebasePasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function signOutFirebase(): Promise<void> {
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

// ============================================================
// FIRESTORE SYNC HELPERS (STRICTLY VERIFIED-OWNER SCOPED)
// ============================================================

export async function syncUserProfileToFirestore(profile: LearnerProfile): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !user.email) return;

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const payload = {
      ownerId: user.uid,
      email: user.email.toLowerCase(),
      emailVerified: true,
      fullName: (profile.fullName || user.displayName || 'EduNova Learner').slice(0, 80),
      country: (profile.country || '').slice(0, 60),
      preferredLanguage: (profile.preferredLanguage || 'English').slice(0, 40),
      educationSystem: (profile.educationSystem || '').slice(0, 80),
      educationBackground: (profile.educationBackground || 'self_learner').slice(0, 40),
      classOrGrade: (profile.classOrGrade || profile.currentStageLabel || '').slice(0, 60),
      institutionType: profile.institutionType || 'independent',
      dailyMinutes: Math.max(5, Math.min(360, profile.dailyMinutes || 30)),
      onboardingCompleted: Boolean(profile.onboardingCompleted),
      assessmentCompleted: Boolean(profile.assessmentCompleted),
      updatedAt: serverTimestamp(),
    };

    if (!snap.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, payload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncCustomSubjectToFirestore(
  subject: CustomSubject,
  masteryScore = 0
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const safeId = subject.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const path = `users/${user.uid}/customSubjects/${safeId}`;
  const ref = doc(db, 'users', user.uid, 'customSubjects', safeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        name: subject.name.slice(0, 120),
        description: (subject.description || '').slice(0, 600),
        status: subject.status,
        topicCount: Math.min(100, subject.topics.length),
        masteryScore: Math.max(0, Math.min(100, Math.round(masteryScore))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: subject.name.slice(0, 120),
        description: (subject.description || '').slice(0, 600),
        topicCount: Math.min(100, subject.topics.length),
        masteryScore: Math.max(0, Math.min(100, Math.round(masteryScore))),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomSubjectFromFirestore(subjectId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const safeId = subjectId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  const path = `users/${user.uid}/customSubjects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'customSubjects', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncTeachingSessionToFirestore(
  meta: {
    courseId: string;
    lessonId: string;
    subject: string;
    lessonTitle: string;
    completed?: boolean;
  },
  session: LessonTeachingState
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const safeId = `${meta.courseId}_${meta.lessonId}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  const path = `users/${user.uid}/teachingSessions/${safeId}`;
  const ref = doc(db, 'users', user.uid, 'teachingSessions', safeId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: user.uid,
        courseId: meta.courseId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
        lessonId: meta.lessonId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120),
        subject: meta.subject.slice(0, 120),
        lessonTitle: meta.lessonTitle.slice(0, 200),
        currentStepIndex: Math.max(0, Math.min(50, session.currentStepIndex)),
        totalSteps: Math.max(1, Math.min(50, session.totalSteps)),
        difficultyStage: Math.max(1, Math.min(7, session.difficultyStage)),
        completed: Boolean(meta.completed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        currentStepIndex: Math.max(0, Math.min(50, session.currentStepIndex)),
        totalSteps: Math.max(1, Math.min(50, session.totalSteps)),
        difficultyStage: Math.max(1, Math.min(7, session.difficultyStage)),
        completed: Boolean(meta.completed),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveProgressReportToFirestore(report: ProgressReportData): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const safeId = `rep_${report.period}_${Date.now()}`;
  const path = `users/${user.uid}/progressReports/${safeId}`;
  try {
    await setDoc(doc(db, 'users', user.uid, 'progressReports', safeId), {
      ownerId: user.uid,
      period: report.period,
      periodLabel: report.periodLabel.slice(0, 80),
      studyMinutes: Math.max(0, Math.min(50000, Math.round(report.measuredMetrics.studyMinutes))),
      lessonsCompleted: Math.max(0, Math.min(5000, report.measuredMetrics.lessonsCompleted)),
      quizzesCompleted: Math.max(0, Math.min(5000, report.measuredMetrics.quizzesCompleted)),
      ...(report.measuredMetrics.averageQuizScore !== null
        ? { averageQuizScore: Math.max(0, Math.min(100, report.measuredMetrics.averageQuizScore)) }
        : {}),
      masteredTopicsCount: Math.max(0, Math.min(5000, report.masteryBreakdown.mastered.length)),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
