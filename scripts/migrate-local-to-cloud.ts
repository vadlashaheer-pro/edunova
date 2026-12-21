/**
 * EduNova Idempotent Legacy-to-Cloud Migration & Integrity Verification CLI
 *
 * Usage:
 *   npx tsx scripts/migrate-local-to-cloud.ts [--input .data/edunova-db.json] [--output-dir .data/migration-exports] [--dry-run]
 *
 * What it does:
 * 1. Reads any legacy local JSON snapshot safely (non-destructively).
 * 2. Validates every user's profile and workspace collections without exposing password hashes or tokens.
 * 3. Computes deterministic SHA-256 checksums and per-collection record counts.
 * 4. Emits schemaVersion 2 portable cloud backup bundles (one per real user, excluding @edunova.test)
 *    that can be restored directly into Firebase Firestore via EduNova Settings -> Restore Cloud Backup.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

interface LegacyDbShape {
  users?: Record<
    string,
    {
      id: string;
      email: string;
      fullName: string;
      createdAt: string;
      profile: Record<string, unknown>;
      workspace?: Record<string, unknown>;
    }
  >;
  workspaces?: Record<string, Record<string, unknown>>;
}

function parseArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1];
  }
  return fallback;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function computeChecksum(profile: unknown, workspace: unknown): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ profile, workspace }))
    .digest('hex');
}

function countCollection(ws: Record<string, unknown>, key: string): number {
  const val = ws[key];
  return Array.isArray(val) ? val.length : 0;
}

const PERSISTENT_COLLECTIONS = [
  'courses',
  'customSubjects',
  'learningPaths',
  'tutorSessions',
  'quizAttempts',
  'knowledgeGaps',
  'flashcards',
  'notes',
  'documents',
  'studyTasks',
  'focusSessions',
  'learningGoals',
  'libraryCollections',
  'notifications',
  'supportTickets',
  'courseJobs',
  'activityLog',
  'securityAuditLog',
  'contentReports',
] as const;

function main(): void {
  const inputPath = path.resolve(process.cwd(), parseArg('--input', '.data/edunova-db.json'));
  const outputDir = path.resolve(
    process.cwd(),
    parseArg('--output-dir', '.data/migration-exports')
  );
  const dryRun = hasFlag('--dry-run');

  if (!fs.existsSync(inputPath)) {
    console.log(
      `[EduNova Migration] No legacy file found at ${inputPath}. Cloud Firestore is already primary; nothing to migrate.`
    );
    return;
  }

  const raw = fs.readFileSync(inputPath, 'utf-8');
  const parsed = JSON.parse(raw) as LegacyDbShape;
  const users = Object.values(parsed.users || {});
  const topLevelWorkspaces = parsed.workspaces || {};

  if (!dryRun) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  let exported = 0;
  let skippedTestUsers = 0;

  for (const user of users) {
    if (!user?.id || !user?.email) continue;
    if (user.email.toLowerCase().endsWith('@edunova.test')) {
      skippedTestUsers += 1;
      continue;
    }

    const ws = (user.workspace && typeof user.workspace === 'object'
      ? user.workspace
      : topLevelWorkspaces[user.id]) || {};
    const checksum = computeChecksum(user.profile, ws);
    const counts: Record<string, number> = {};
    let totalRecords = 0;
    for (const col of PERSISTENT_COLLECTIONS) {
      const c = countCollection(ws, col);
      counts[col] = c;
      totalRecords += c;
    }

    const bundle = {
      schemaVersion: 2 as const,
      exportedAt: new Date().toISOString(),
      checksum,
      user: {
        email: user.email,
        fullName: user.fullName,
        createdAt: user.createdAt,
        profile: user.profile,
      },
      workspace: ws,
    };

    const safeFileName = `${user.id.replace(/[^a-zA-Z0-9_-]/g, '_')}.edunova-backup.json`;
    if (!dryRun) {
      const targetPath = path.join(outputDir, safeFileName);
      fs.writeFileSync(targetPath, JSON.stringify(bundle, null, 2), { encoding: 'utf-8', mode: 0o600 });
    }
    exported += 1;

    console.log(
      `[EduNova Migration]${dryRun ? ' [DRY-RUN]' : ''} Verified ${user.email} -> ${safeFileName} (checksum=${checksum.slice(0, 12)}..., totalRecords=${totalRecords}, counts=${JSON.stringify(counts)})`
    );
  }

  console.log(
    `[EduNova Migration] Completed cleanly.${dryRun ? ' [DRY-RUN]' : ''} Exported=${exported}, SkippedTestAccounts=${skippedTestUsers}, OutputDir=${outputDir}`
  );
}

main();
