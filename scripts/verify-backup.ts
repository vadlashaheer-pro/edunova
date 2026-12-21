/**
 * EduNova Backup Verification & Snapshot Utility
 *
 * Usage:
 *   npx tsx scripts/verify-backup.ts <path-to-backup.json>
 *   npx tsx scripts/verify-backup.ts --snapshot
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function verifyPortableBackup(parsed: Record<string, unknown>): void {
  const user = parsed.user as Record<string, unknown> | undefined;
  const workspace = parsed.workspace as Record<string, unknown> | undefined;
  if (!user || !workspace || !user.profile) {
    throw new Error('Portable backup is missing required user.profile or workspace fields.');
  }

  const expectedChecksum = sha256(
    JSON.stringify({
      profile: user.profile,
      workspace,
    })
  );
  const declaredChecksum = typeof parsed.checksum === 'string' ? parsed.checksum : null;
  if (declaredChecksum && declaredChecksum !== expectedChecksum) {
    throw new Error(
      `SHA-256 checksum mismatch! Expected ${expectedChecksum}, found ${declaredChecksum}.`
    );
  }

  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(workspace)) {
    if (Array.isArray(v)) counts[k] = v.length;
  }

  console.log('Backup Type: Portable Account Backup (schemaVersion:', parsed.schemaVersion ?? 'legacy', ')');
  console.log('Checksum Status:', declaredChecksum ? 'VERIFIED (SHA-256 match)' : 'UNVERIFIED (legacy export)');
  console.log('Computed SHA-256:', expectedChecksum);
  console.log('Collection Record Counts:', counts);
}

function verifyLegacyStoreBackup(parsed: Record<string, unknown>, rawText: string): void {
  const users = (parsed.users || {}) as Record<string, Record<string, unknown>>;
  const userList = Object.values(users);
  console.log('Backup Type: Legacy Local Store Snapshot');
  console.log('File SHA-256:', sha256(rawText));
  console.log('Users:', userList.length);
  for (const u of userList) {
    const ws = (u.workspace || {}) as Record<string, unknown>;
    console.log(
      `  - ${u.email} (id=${u.id}): courses=${Array.isArray(ws.courses) ? ws.courses.length : 0}, notes=${Array.isArray(ws.notes) ? ws.notes.length : 0}, quizzes=${Array.isArray(ws.quizAttempts) ? ws.quizAttempts.length : 0}`
    );
  }
}

function createSnapshot(): void {
  const srcPath = path.resolve(process.cwd(), '.data', 'edunova-db.json');
  if (!fs.existsSync(srcPath)) {
    console.error('No local .data/edunova-db.json file found to snapshot.');
    process.exit(1);
  }
  const raw = fs.readFileSync(srcPath, 'utf-8');
  JSON.parse(raw); // Ensure valid JSON before writing snapshot
  const backupsDir = path.resolve(process.cwd(), '.data', 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(backupsDir, `edunova-db.snapshot.${stamp}.json`);
  fs.writeFileSync(destPath, raw, { mode: 0o600 });
  console.log('Created verified snapshot:', destPath);
  console.log('SHA-256:', sha256(raw));
}

function main(): void {
  const arg = process.argv[2];
  if (!arg) {
    console.log('Usage:');
    console.log('  npx tsx scripts/verify-backup.ts <path-to-backup.json>');
    console.log('  npx tsx scripts/verify-backup.ts --snapshot');
    process.exit(1);
  }

  if (arg === '--snapshot') {
    createSnapshot();
    return;
  }

  const target = path.resolve(process.cwd(), arg);
  if (!fs.existsSync(target)) {
    console.error('Backup file not found:', target);
    process.exit(1);
  }

  const raw = fs.readFileSync(target, 'utf-8');
  const parsed = JSON.parse(raw) as Record<string, unknown>;

  if (parsed.workspace && parsed.user) {
    verifyPortableBackup(parsed);
  } else if (parsed.users && typeof parsed.users === 'object') {
    verifyLegacyStoreBackup(parsed, raw);
  } else {
    throw new Error('Unrecognized backup format.');
  }
}

main();
