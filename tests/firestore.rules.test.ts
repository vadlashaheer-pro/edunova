import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { describe } from 'node:test';

const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');
const BLUEPRINT_PATH = path.resolve(process.cwd(), 'firebase-blueprint.json');

const rulesText = fs.readFileSync(RULES_PATH, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(BLUEPRINT_PATH, 'utf-8')) as {
  entities: Record<string, { properties: Record<string, unknown>; required?: string[] }>;
  firestore: Record<string, { schema: { $ref: string }; description: string }>;
};

const EXPECTED_SUBCOLLECTIONS = [
  'courses',
  'customSubjects',
  'teachingSessions',
  'progressReports',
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
  'activityEvents',
  'securityAudit',
  'contentReports',
  'backups',
];

const IMMUTABLE_SUBCOLLECTIONS = [
  'progressReports',
  'quizAttempts',
  'documents',
  'focusSessions',
  'supportTickets',
  'activityEvents',
  'securityAudit',
  'contentReports',
  'backups',
];

describe('Firestore Security Rules & Blueprint Synchronicity (Eight Pillars & Dirty Dozen Verification)', () => {
  test('uses rules_version 2 and enforces global default-deny catch-all first', () => {
    assert.match(rulesText, /^rules_version\s*=\s*'2';/);
    const catchAllIdx = rulesText.indexOf('match /{document=**}');
    const usersIdx = rulesText.indexOf('match /users/{userId}');
    assert.ok(catchAllIdx > 0 && usersIdx > catchAllIdx, 'Default-deny catch-all must precede all rules');
    assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  test('covers all 23 blueprint collections (users root + 22 subcollections) with zero omissions', () => {
    assert.ok(blueprint.firestore['/users/{userId}'], 'Blueprint missing /users/{userId}');
    for (const sub of EXPECTED_SUBCOLLECTIONS) {
      const bpKey = Object.keys(blueprint.firestore).find((k) =>
        k.startsWith(`/users/{userId}/${sub}/`)
      );
      assert.ok(bpKey, `Blueprint missing subcollection /users/{userId}/${sub}/...`);
      assert.match(
        rulesText,
        new RegExp(`match\\s+/${sub}/\\{[a-zA-Z0-9_]+\\}`),
        `firestore.rules missing match block for /${sub}`
      );
    }
  });

  test('Dirty Dozen #1 & #2: isolates user PII and blocks /users directory listing', () => {
    assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow get:\s*if isValidId\(userId\) && isOwner\(userId\);/);
    assert.match(rulesText, /match \/users\/\{userId\}[\s\S]*?allow list:\s*if false;/);
  });

  test('Dirty Dozen #3, #4 & #7: enforces verified owner, strict ownerId equality, and ID regex hardening', () => {
    assert.match(
      rulesText,
      /function isVerifiedOwner\(userId\)\s*\{\s*return isOwner\(userId\) && request\.auth\.token\.email_verified == true;\s*\}/
    );
    assert.match(
      rulesText,
      /function isValidId\(id\)\s*\{\s*return id is string && id\.size\(\) >= 1 && id\.size\(\) <= 128 && id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\);\s*\}/
    );
    assert.match(rulesText, /data\.emailVerified is bool && data\.emailVerified == request\.auth\.token\.email_verified/);
  });

  test('Dirty Dozen #5, #6 & #8: enforces strict hasAll/hasOnly blueprints and affectedKeys().hasOnly() on updates', () => {
    const validators = rulesText.match(/function isValid[A-Z][a-zA-Z]+\(data, userId\)/g) || [];
    assert.equal(validators.length, 23, `Expected 23 validation helpers, found ${validators.length}`);
    const hasAllCount = (rulesText.match(/data\.keys\(\)\.hasAll\(/g) || []).length;
    const hasOnlyCount = (rulesText.match(/data\.keys\(\)\.hasOnly\(/g) || []).length;
    assert.equal(hasAllCount, 23, 'Every validator must enforce data.keys().hasAll(...)');
    assert.equal(hasOnlyCount, 23, 'Every validator must enforce data.keys().hasOnly(...)');
    assert.ok(
      (rulesText.match(/incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly\(/g) || []).length >= 13,
      'Mutable collections must use affectedKeys().hasOnly(...)'
    );
  });

  test('Dirty Dozen #9, #10, #11 & #12: enforces request.time, immutable collections, DoW caps, and terminal job locking', () => {
    assert.ok((rulesText.match(/incoming\(\)\.createdAt == request\.time/g) || []).length >= 23);
    assert.match(rulesText, /data\.rawText is string && data\.rawText\.size\(\) <= 200000/);
    assert.match(rulesText, /existing\(\)\.status != 'completed'/);
    for (const sub of IMMUTABLE_SUBCOLLECTIONS) {
      const idx = rulesText.indexOf(`match /${sub}/`);
      assert.ok(idx > 0, `Missing block for immutable collection ${sub}`);
      const slice = rulesText.slice(idx, idx + 800);
      assert.match(slice, /allow update:\s*if false;/, `Collection ${sub} must forbid client updates`);
    }
  });

  test('Secure List Queries: every subcollection allow list enforces resource.data.ownerId == request.auth.uid', () => {
    const listRules = rulesText.match(/allow list:[^\n]+/g) || [];
    assert.equal(listRules.length, 23, `Expected 23 allow list rules (1 false + 22 scoped), found ${listRules.length}`);
    const scopedLists = listRules.filter((line) =>
      line.includes('isOwner(userId) && resource.data.ownerId == request.auth.uid')
    );
    assert.equal(scopedLists.length, 22, 'All 22 subcollections must enforce resource.data.ownerId == request.auth.uid on list');
  });
});
