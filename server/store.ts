import crypto from 'crypto';
import fs from 'fs';
import fsp from 'fs/promises';
import path from 'path';
import type {
  LearnerProfile,
  UserPublic,
  UserWorkspaceData,
} from '../shared/types.ts';

export type ServerStorageMode = 'cloud_stateless' | 'local_file_cache';

export interface StoredUserRecord {
  id: string;
  email: string;
  emailVerified?: boolean;
  authProvider?: 'firebase_google' | 'firebase_email' | 'local';
  fullName: string;
  passwordHash: string;
  passwordSalt: string;
  createdAt: string;
  profile: LearnerProfile;
  workspace: UserWorkspaceData;
}

interface StoredSessionRecord {
  userId: string;
  createdAt: number;
  expiresAt: number;
}

interface DatabaseSchema {
  users: Record<string, StoredUserRecord>;
  emailToUserId: Record<string, string>;
  sessions: Record<string, StoredSessionRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), process.env.EDUNOVA_DATA_DIR || '.data');
const DB_FILE = path.join(DATA_DIR, 'edunova-db.json');

/**
 * Storage mode resolution:
 * - On Vercel (`VERCEL=1`), explicit `DISABLE_LOCAL_JSON_DB=true`, or `EDUNOVA_STORAGE_MODE=memory`:
 *   Runs 100% statelessly in memory with ZERO local filesystem reads/writes (Firestore is the cloud source of truth).
 * - In local/preview development without `DISABLE_LOCAL_JSON_DB=true`:
 *   Uses an optional non-blocking file cache that gracefully degrades to pure memory if the filesystem is read-only.
 */
function resolveStorageMode(): ServerStorageMode {
  if (
    process.env.DISABLE_LOCAL_JSON_DB === 'true' ||
    process.env.VERCEL === '1' ||
    process.env.EDUNOVA_STORAGE_MODE === 'memory' ||
    process.env.EDUNOVA_STORAGE_MODE === 'cloud_stateless'
  ) {
    return 'cloud_stateless';
  }
  return 'local_file_cache';
}

// Session signing key: read from env or generate ephemeral strong key in memory
export const isSessionSecretConfigured = Boolean(
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
);
const SESSION_SECRET = isSessionSecretConfigured
  ? (process.env.SESSION_SECRET as string)
  : crypto.randomBytes(32).toString('hex');

if (process.env.NODE_ENV === 'production' && !isSessionSecretConfigured) {
  console.warn(
    '[EduNova Security] SESSION_SECRET is unset or shorter than 16 characters; using an ephemeral per-instance signing key.'
  );
}

const revokedTokens = new Set<string>();

function createDefaultNotificationPreferences() {
  return {
    studyReminders: true,
    revisionReminders: true,
    courseUpdates: true,
    goalMilestones: true,
    accountAlerts: true,
  };
}

function createEmptyAiUsage() {
  const now = new Date();
  return {
    totalRequests: 0,
    tutorRequests: 0,
    coursePlans: 0,
    lessonsGenerated: 0,
    quizzesGenerated: 0,
    documentsAnalyzed: 0,
    noteAssists: 0,
    lastRequestAt: null as string | null,
    dailyDate: now.toISOString().slice(0, 10),
    dailyCount: 0,
    dailyLimit: Number(process.env.DAILY_AI_QUOTA) || 150,
    monthlyKey: now.toISOString().slice(0, 7),
    monthlyCount: 0,
    monthlyLimit: Number(process.env.MONTHLY_AI_QUOTA) || 2500,
  };
}

export function createEmptyWorkspace(): UserWorkspaceData {
  return {
    courses: [],
    customSubjects: [],
    lastLearningPosition: null,
    courseJobs: [],
    learningPaths: [],
    tutorSessions: [],
    quizAttempts: [],
    examAttempts: [],
    knowledgeGaps: [],
    flashcards: [],
    notes: [],
    documents: [],
    studyGuides: [],
    studyTasks: [],
    focusSessions: [],
    learningGoals: [],
    savedResourceIds: [],
    libraryCollections: [],
    notifications: [],
    notificationPreferences: createDefaultNotificationPreferences(),
    supportTickets: [],
    securityAuditLog: [],
    dismissedRecommendationIds: [],
    contentReports: [],
    aiUsage: createEmptyAiUsage(),
    activityLog: [],
  };
}

export function normalizeWorkspace(ws?: Partial<UserWorkspaceData>): UserWorkspaceData {
  const base = createEmptyWorkspace();
  if (!ws || typeof ws !== 'object') return base;
  return {
    ...base,
    ...ws,
    courses: Array.isArray(ws.courses) ? ws.courses : [],
    customSubjects: Array.isArray(ws.customSubjects) ? ws.customSubjects : [],
    lastLearningPosition: ws.lastLearningPosition ?? null,
    courseJobs: Array.isArray(ws.courseJobs) ? ws.courseJobs : [],
    learningPaths: Array.isArray(ws.learningPaths) ? ws.learningPaths : [],
    tutorSessions: Array.isArray(ws.tutorSessions) ? ws.tutorSessions : [],
    quizAttempts: Array.isArray(ws.quizAttempts) ? ws.quizAttempts : [],
    examAttempts: Array.isArray(ws.examAttempts) ? ws.examAttempts : [],
    knowledgeGaps: Array.isArray(ws.knowledgeGaps) ? ws.knowledgeGaps : [],
    flashcards: Array.isArray(ws.flashcards) ? ws.flashcards : [],
    notes: Array.isArray(ws.notes) ? ws.notes : [],
    documents: Array.isArray(ws.documents) ? ws.documents : [],
    studyGuides: Array.isArray(ws.studyGuides) ? ws.studyGuides : [],
    studyTasks: Array.isArray(ws.studyTasks) ? ws.studyTasks : [],
    focusSessions: Array.isArray(ws.focusSessions) ? ws.focusSessions : [],
    learningGoals: Array.isArray(ws.learningGoals) ? ws.learningGoals : [],
    savedResourceIds: Array.isArray(ws.savedResourceIds) ? ws.savedResourceIds : [],
    libraryCollections: Array.isArray(ws.libraryCollections) ? ws.libraryCollections : [],
    notifications: Array.isArray(ws.notifications) ? ws.notifications : [],
    notificationPreferences: {
      ...createDefaultNotificationPreferences(),
      ...(ws.notificationPreferences || {}),
    },
    supportTickets: Array.isArray(ws.supportTickets) ? ws.supportTickets : [],
    securityAuditLog: Array.isArray(ws.securityAuditLog) ? ws.securityAuditLog : [],
    dismissedRecommendationIds: Array.isArray(ws.dismissedRecommendationIds)
      ? ws.dismissedRecommendationIds
      : [],
    contentReports: Array.isArray(ws.contentReports) ? ws.contentReports : [],
    aiUsage: { ...createEmptyAiUsage(), ...(ws.aiUsage || {}) },
    activityLog: Array.isArray(ws.activityLog) ? ws.activityLog : [],
  };
}

export function createDefaultProfile(fullName: string): LearnerProfile {
  return {
    fullName,
    ageRange: '',
    country: '',
    preferredLanguage: 'English',
    educationSystem: '',
    educationBackground: 'self_learner',
    currentStageLabel: '',
    classOrGrade: '',
    institutionType: 'independent',
    studiedSubjects: [],
    examGoals: [],
    interests: [],
    goals: [],
    dailyMinutes: 30,
    onboardingCompleted: false,
    assessmentCompleted: false,
    knowledgeProfile: {
      topicMastery: [],
      recommendedPaths: [],
      summary: '',
      lastAssessedAt: null,
    },
  };
}

export function normalizeProfile(
  incoming: Partial<LearnerProfile> | undefined,
  fallbackName: string
): LearnerProfile {
  const base = createDefaultProfile(fallbackName);
  if (!incoming || typeof incoming !== 'object') return base;
  return {
    ...base,
    ...incoming,
    fullName:
      typeof incoming.fullName === 'string' && incoming.fullName.trim().length >= 2
        ? incoming.fullName.trim().slice(0, 80)
        : base.fullName,
    dailyMinutes:
      typeof incoming.dailyMinutes === 'number' && Number.isFinite(incoming.dailyMinutes)
        ? Math.max(5, Math.min(360, Math.round(incoming.dailyMinutes)))
        : base.dailyMinutes,
    studiedSubjects: Array.isArray(incoming.studiedSubjects) ? incoming.studiedSubjects : [],
    examGoals: Array.isArray(incoming.examGoals) ? incoming.examGoals : [],
    interests: Array.isArray(incoming.interests) ? incoming.interests : [],
    goals: Array.isArray(incoming.goals) ? incoming.goals : [],
    knowledgeProfile: {
      topicMastery: Array.isArray(incoming.knowledgeProfile?.topicMastery)
        ? incoming.knowledgeProfile.topicMastery
        : [],
      recommendedPaths: Array.isArray(incoming.knowledgeProfile?.recommendedPaths)
        ? incoming.knowledgeProfile.recommendedPaths
        : [],
      summary:
        typeof incoming.knowledgeProfile?.summary === 'string'
          ? incoming.knowledgeProfile.summary
          : '',
      lastAssessedAt: incoming.knowledgeProfile?.lastAssessedAt ?? null,
      ...(incoming.knowledgeProfile?.learningTwinState
        ? { learningTwinState: incoming.knowledgeProfile.learningTwinState }
        : {}),
    },
  };
}

export interface PortableAccountBackup {
  schemaVersion: 2;
  exportedAt: string;
  checksum: string;
  user: {
    email: string;
    fullName: string;
    createdAt: string;
    profile: LearnerProfile;
  };
  workspace: UserWorkspaceData;
}

export function computeBackupChecksum(payload: {
  profile: LearnerProfile;
  workspace: UserWorkspaceData;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');
}

class EduNovaStore {
  private db: DatabaseSchema = { users: {}, emailToUserId: {}, sessions: {} };
  private storageMode: ServerStorageMode = resolveStorageMode();
  private dirty = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistChain: Promise<void> = Promise.resolve();

  constructor() {
    if (this.storageMode === 'local_file_cache') {
      this.load();
      const flushOnExit = () => {
        if (this.dirty && this.storageMode === 'local_file_cache') {
          this.persistSync();
        }
      };
      process.once('beforeExit', flushOnExit);
      process.once('SIGINT', () => {
        flushOnExit();
        process.exit(0);
      });
      process.once('SIGTERM', () => {
        flushOnExit();
        process.exit(0);
      });
    }
  }

  public getStorageInfo(): {
    mode: ServerStorageMode;
    localJsonEnabled: boolean;
    cachedUsers: number;
    activeSessions: number;
  } {
    return {
      mode: this.storageMode,
      localJsonEnabled: this.storageMode === 'local_file_cache',
      cachedUsers: Object.keys(this.db.users).length,
      activeSessions: Object.keys(this.db.sessions).length,
    };
  }

  public getAllUserIds(): string[] {
    return Object.keys(this.db.users);
  }

  private load(): void {
    if (this.storageMode !== 'local_file_cache') return;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
        const loadedUsers =
          parsed.users && typeof parsed.users === 'object' ? parsed.users : {};
        for (const uid of Object.keys(loadedUsers)) {
          if (loadedUsers[uid]) {
            loadedUsers[uid].workspace = normalizeWorkspace(loadedUsers[uid].workspace);
          }
        }
        const now = Date.now();
        const loadedSessions: Record<string, StoredSessionRecord> = {};
        if (parsed.sessions && typeof parsed.sessions === 'object') {
          for (const [hash, sess] of Object.entries(parsed.sessions)) {
            if (
              sess &&
              typeof sess.userId === 'string' &&
              typeof sess.expiresAt === 'number' &&
              sess.expiresAt > now &&
              loadedUsers[sess.userId]
            ) {
              loadedSessions[hash] = sess;
            }
          }
        }
        this.db = {
          users: loadedUsers,
          emailToUserId:
            parsed.emailToUserId && typeof parsed.emailToUserId === 'object'
              ? parsed.emailToUserId
              : {},
          sessions: loadedSessions,
        };
      }
    } catch (err) {
      // Gracefully fall back to stateless memory mode if disk is read-only or unavailable
      console.warn('Local cache unavailable; continuing in cloud_stateless memory mode:', err);
      this.storageMode = 'cloud_stateless';
      this.db = { users: {}, emailToUserId: {}, sessions: {} };
    }
  }

  private schedulePersist(): void {
    if (this.storageMode !== 'local_file_cache') return;
    this.dirty = true;
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      if (!this.dirty || this.storageMode !== 'local_file_cache') return;
      this.dirty = false;
      const snapshot = JSON.stringify(this.db);
      this.persistChain = this.persistChain
        .then(async () => {
          await fsp.mkdir(DATA_DIR, { recursive: true });
          const tmp = `${DB_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
          await fsp.writeFile(tmp, snapshot, 'utf-8');
          await fsp.rename(tmp, DB_FILE);
        })
        .catch((err) => {
          console.warn('Local cache write skipped (switching to stateless mode):', err);
          this.storageMode = 'cloud_stateless';
        });
    }, 35);
  }

  public persistSync(): void {
    if (this.storageMode !== 'local_file_cache') return;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.dirty = false;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db), 'utf-8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.warn('Local cache sync skipped (switching to stateless mode):', err);
      this.storageMode = 'cloud_stateless';
    }
  }

  private hashPassword(password: string, salt: string): string {
    return crypto.scryptSync(password, salt, 64).toString('hex');
  }

  private hashSessionToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
  }

  private pruneExpiredSessions(now = Date.now()): void {
    for (const [hash, sess] of Object.entries(this.db.sessions)) {
      if (!sess || sess.expiresAt <= now || !this.db.users[sess.userId]) {
        delete this.db.sessions[hash];
      }
    }
  }

  public createSessionToken(userId: string): string {
    const now = Date.now();
    const expiresAt = now + 30 * 24 * 60 * 60 * 1000; // 30-day persistent session
    const payload = Buffer.from(
      JSON.stringify({
        uid: userId,
        iat: now,
        exp: expiresAt,
        jti: crypto.randomBytes(16).toString('hex'),
      })
    ).toString('base64url');
    const sig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(payload)
      .digest('base64url');
    const token = `${payload}.${sig}`;

    this.pruneExpiredSessions(now);
    this.db.sessions[this.hashSessionToken(token)] = {
      userId,
      createdAt: now,
      expiresAt,
    };
    this.persistSync();
    return token;
  }

  public verifySessionToken(token: string): string | null {
    if (!token || revokedTokens.has(token)) return null;
    const tokenHash = this.hashSessionToken(token);
    const persisted = this.db.sessions[tokenHash];
    if (persisted) {
      if (Date.now() > persisted.expiresAt) {
        delete this.db.sessions[tokenHash];
        this.schedulePersist();
        return null;
      }
      if (!this.db.users[persisted.userId]) {
        delete this.db.sessions[tokenHash];
        this.schedulePersist();
        return null;
      }
      return persisted.userId;
    }

    // Stateless HMAC verification fallback if SESSION_SECRET is configured across restarts
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, providedSig] = parts;
    try {
      const expectedSig = crypto
        .createHmac('sha256', SESSION_SECRET)
        .update(payloadB64)
        .digest('base64url');
      const a = Buffer.from(providedSig);
      const b = Buffer.from(expectedSig);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
        uid?: string;
        exp?: number;
      };
      if (!decoded.uid || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
        return null;
      }
      if (!this.db.users[decoded.uid]) return null;
      return decoded.uid;
    } catch {
      return null;
    }
  }

  public revokeToken(token: string): void {
    if (!token) return;
    revokedTokens.add(token);
    const tokenHash = this.hashSessionToken(token);
    if (this.db.sessions[tokenHash]) {
      delete this.db.sessions[tokenHash];
      this.persistSync();
    }
  }

  public registerUser(
    fullName: string,
    email: string,
    password: string
  ): { user: UserPublic; token: string } {
    const normalizedEmail = email.trim().toLowerCase();
    if (this.db.emailToUserId[normalizedEmail]) {
      throw new Error('An account with this email already exists.');
    }

    const id = `usr_${crypto.randomBytes(10).toString('hex')}`;
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = this.hashPassword(password, salt);
    const createdAt = new Date().toISOString();

    const record: StoredUserRecord = {
      id,
      email: normalizedEmail,
      authProvider: 'local',
      emailVerified: false,
      fullName: fullName.trim(),
      passwordHash,
      passwordSalt: salt,
      createdAt,
      profile: createDefaultProfile(fullName.trim()),
      workspace: createEmptyWorkspace(),
    };

    this.db.users[id] = record;
    this.db.emailToUserId[normalizedEmail] = id;
    this.persistSync();

    return {
      user: this.toPublicUser(record),
      token: this.createSessionToken(id),
    };
  }

  public authenticateUser(
    email: string,
    password: string
  ): { user: UserPublic; token: string } {
    const normalizedEmail = email.trim().toLowerCase();
    const userId = this.db.emailToUserId[normalizedEmail];
    if (!userId) {
      throw new Error('Invalid email or password.');
    }
    const record = this.db.users[userId];
    if (!record) {
      throw new Error('Invalid email or password.');
    }

    const candidateHash = this.hashPassword(password, record.passwordSalt);
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(record.passwordHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new Error('Invalid email or password.');
    }

    return {
      user: this.toPublicUser(record),
      token: this.createSessionToken(record.id),
    };
  }

  public getPublicUser(userId: string): UserPublic | null {
    const record = this.db.users[userId];
    if (!record) return null;
    return this.toPublicUser(record);
  }

  public updateProfile(
    userId: string,
    updater: (profile: LearnerProfile) => LearnerProfile
  ): UserPublic {
    const record = this.db.users[userId];
    if (!record) throw new Error('User not found.');
    record.profile = updater(record.profile);
    if (record.profile.fullName) {
      record.fullName = record.profile.fullName;
    }
    this.schedulePersist();
    return this.toPublicUser(record);
  }

  public getWorkspace(userId: string): UserWorkspaceData {
    const record = this.db.users[userId];
    if (!record) throw new Error('User not found.');
    return record.workspace;
  }

  public updateWorkspace(
    userId: string,
    updater: (workspace: UserWorkspaceData) => UserWorkspaceData
  ): UserWorkspaceData {
    const record = this.db.users[userId];
    if (!record) throw new Error('User not found.');
    record.workspace = updater(record.workspace);
    this.schedulePersist();
    return record.workspace;
  }

  /**
   * Hydrates the server's in-memory working copy for the authenticated user from
   * Firestore (cloud source of truth) on stateless cold starts or multi-device updates.
   * Never mutates id, email, authProvider, or password hashes.
   */
  public hydrateUserFromCloud(
    userId: string,
    payload: {
      profile?: Partial<LearnerProfile>;
      workspace?: Partial<UserWorkspaceData>;
    }
  ): { user: UserPublic; workspace: UserWorkspaceData } {
    const record = this.db.users[userId];
    if (!record) throw new Error('User not found.');

    if (payload.profile && typeof payload.profile === 'object') {
      record.profile = normalizeProfile(payload.profile, record.fullName);
      record.fullName = record.profile.fullName;
    }
    if (payload.workspace && typeof payload.workspace === 'object') {
      record.workspace = normalizeWorkspace(payload.workspace);
    }

    this.schedulePersist();
    return {
      user: this.toPublicUser(record),
      workspace: record.workspace,
    };
  }

  public exportUserBackup(userId: string): PortableAccountBackup {
    const record = this.db.users[userId];
    if (!record) throw new Error('User not found.');
    const payload = {
      profile: record.profile,
      workspace: record.workspace,
    };
    return {
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      checksum: computeBackupChecksum(payload),
      user: {
        email: record.email,
        fullName: record.fullName,
        createdAt: record.createdAt,
        profile: record.profile,
      },
      workspace: record.workspace,
    };
  }

  public restoreUserBackup(
    userId: string,
    backup: Partial<PortableAccountBackup>
  ): { user: UserPublic; workspace: UserWorkspaceData; verifiedChecksum: boolean } {
    const record = this.db.users[userId];
    if (!record) throw new Error('User not found.');
    if (!backup || typeof backup !== 'object' || !backup.workspace) {
      throw new Error('Invalid backup file: missing workspace data.');
    }

    const incomingProfile = backup.user?.profile;
    let verifiedChecksum = false;
    if (typeof backup.checksum === 'string' && incomingProfile && backup.workspace) {
      const expected = computeBackupChecksum({
        profile: incomingProfile,
        workspace: backup.workspace,
      });
      if (expected !== backup.checksum) {
        throw new Error(
          'Backup integrity check failed: the file checksum does not match its contents.'
        );
      }
      verifiedChecksum = true;
    }

    if (incomingProfile) {
      record.profile = normalizeProfile(incomingProfile, record.fullName);
      record.fullName = record.profile.fullName;
    }
    const dedupeById = <T extends { id: string }>(items?: T[]): T[] => {
      if (!Array.isArray(items)) return [];
      const seen = new Set<string>();
      const out: T[] = [];
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
        seen.add(item.id);
        out.push(item);
      }
      return out;
    };
    const normalizedWs = normalizeWorkspace(backup.workspace);
    record.workspace = {
      ...normalizedWs,
      courses: dedupeById(normalizedWs.courses),
      customSubjects: dedupeById(normalizedWs.customSubjects),
      courseJobs: dedupeById(normalizedWs.courseJobs),
      learningPaths: dedupeById(normalizedWs.learningPaths),
      tutorSessions: dedupeById(normalizedWs.tutorSessions),
      quizAttempts: dedupeById(normalizedWs.quizAttempts),
      knowledgeGaps: dedupeById(normalizedWs.knowledgeGaps),
      flashcards: dedupeById(normalizedWs.flashcards),
      notes: dedupeById(normalizedWs.notes),
      documents: dedupeById(normalizedWs.documents),
      studyTasks: dedupeById(normalizedWs.studyTasks),
      focusSessions: dedupeById(normalizedWs.focusSessions),
      learningGoals: dedupeById(normalizedWs.learningGoals),
      libraryCollections: dedupeById(normalizedWs.libraryCollections),
      notifications: dedupeById(normalizedWs.notifications),
      supportTickets: dedupeById(normalizedWs.supportTickets),
      activityLog: dedupeById(normalizedWs.activityLog),
      securityAuditLog: dedupeById(normalizedWs.securityAuditLog),
      contentReports: dedupeById(normalizedWs.contentReports),
      savedResourceIds: Array.from(new Set(normalizedWs.savedResourceIds || [])),
      dismissedRecommendationIds: Array.from(new Set(normalizedWs.dismissedRecommendationIds || [])),
    };
    this.persistSync();

    return {
      user: this.toPublicUser(record),
      workspace: record.workspace,
      verifiedChecksum,
    };
  }

  public deleteUser(userId: string, activeToken?: string): boolean {
    const record = this.db.users[userId];
    if (!record) return false;
    delete this.db.emailToUserId[record.email];
    delete this.db.users[userId];
    for (const [hash, sess] of Object.entries(this.db.sessions)) {
      if (sess.userId === userId) {
        delete this.db.sessions[hash];
      }
    }
    if (activeToken) {
      revokedTokens.add(activeToken);
    }
    this.persistSync();
    return true;
  }

  public upsertFirebaseUser(params: {
    uid: string;
    email: string;
    fullName: string;
    emailVerified: boolean;
    provider: 'firebase_google' | 'firebase_email';
  }): { user: UserPublic; token: string } {
    const normalizedEmail = params.email.trim().toLowerCase();
    const existingByUid = this.db.users[params.uid];
    const existingIdByEmail = this.db.emailToUserId[normalizedEmail];
    const targetRecord =
      existingByUid || (existingIdByEmail ? this.db.users[existingIdByEmail] : undefined);

    if (targetRecord) {
      targetRecord.emailVerified = params.emailVerified;
      targetRecord.authProvider = params.provider;
      if (!targetRecord.fullName && params.fullName) {
        targetRecord.fullName = params.fullName;
      }
      this.persistSync();
      return {
        user: this.toPublicUser(targetRecord),
        token: this.createSessionToken(targetRecord.id),
      };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = this.hashPassword(crypto.randomBytes(24).toString('hex'), salt);
    const createdAt = new Date().toISOString();
    const cleanName = params.fullName.trim() || normalizedEmail.split('@')[0] || 'EduNova Learner';

    const record: StoredUserRecord = {
      id: params.uid,
      email: normalizedEmail,
      emailVerified: params.emailVerified,
      authProvider: params.provider,
      fullName: cleanName,
      passwordHash,
      passwordSalt: salt,
      createdAt,
      profile: createDefaultProfile(cleanName),
      workspace: createEmptyWorkspace(),
    };

    this.db.users[record.id] = record;
    this.db.emailToUserId[normalizedEmail] = record.id;
    this.persistSync();

    return {
      user: this.toPublicUser(record),
      token: this.createSessionToken(record.id),
    };
  }

  public getUserRecord(userId: string): StoredUserRecord | null {
    return this.db.users[userId] ?? null;
  }

  private toPublicUser(record: StoredUserRecord): UserPublic {
    return {
      id: record.id,
      email: record.email,
      emailVerified: record.emailVerified ?? false,
      authProvider: record.authProvider ?? 'local',
      fullName: record.fullName,
      createdAt: record.createdAt,
      profile: record.profile,
    };
  }
}

export const store = new EduNovaStore();
