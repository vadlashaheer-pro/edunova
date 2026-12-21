# EduNova Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Strict Owner Isolation (PII & Workspace):** Every document under `/users/{userId}` and all 22 subcollections belongs exclusively to `userId` (`ownerId == request.auth.uid && ownerId == userId`). No authenticated user may read, list, create, update, or delete another user's profile or workspace records.
2. **Global Default-Deny:** Any path not explicitly matched under `/databases/{database}/documents` is unconditionally denied (`allow read, write: if false;`).
3. **Verified Identity for Mutations:** All Firestore write operations (`create`, `update`, `delete`) require `request.auth != null && request.auth.uid == userId && request.auth.token.email_verified == true`.
4. **Master Gate Parent Integrity:** Every subcollection write (`create`, `update`) verifies that the parent `/users/{userId}` document exists (`exists(/databases/$(database)/documents/users/$(userId))`).
5. **Path Variable Hardening:** Every single-document operation (`get`, `create`, `update`, `delete`) validates all path IDs with `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, 1–128 chars).
6. **Strict Schema & No Shadow Fields:** Every `create` enforces both `data.keys().hasAll(...)` and `data.keys().hasOnly(...)`; every `update` enforces `isValid[Entity](incoming(), userId)` AND `incoming().diff(existing()).affectedKeys().hasOnly(...)`.
7. **Immutable Fields & Temporal Integrity:** `ownerId` and `createdAt` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
8. **Immutable Append-Only Collections:** `progressReports`, `focusSessions`, `activityEvents`, `securityAudit`, `contentReports`, and `backups` forbid client updates (`allow update: if false;`).
9. **Terminal State Locking:** `supportTickets` cannot be modified after creation (`allow update: if false;`); `courseJobs` cannot be updated once in terminal `completed` or `cancelled` status.
10. **Bounded Volumetric Limits:** Every string has an explicit `.size() <= MAX` cap and every list has an explicit `.size() <= MAX` cap plus first-element type validation where applicable.
11. **Secure List Queries:** `/users` prohibits `list` entirely (`allow list: if false;`). Every user subcollection `allow list` explicitly checks `isOwner(userId) && resource.data.ownerId == request.auth.uid`.

---

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Class | Target Path | Malicious Payload / Action | Expected Rule Result |
|---|---|---|---|---|
| 1 | **Cross-User PII Read** | `GET /users/victim_uid` | Signed in as `attacker_uid` | `PERMISSION_DENIED` |
| 2 | **User Directory Enumeration** | `LIST /users` | Signed in as verified user | `PERMISSION_DENIED` |
| 3 | **Identity Spoofing on Create** | `CREATE /users/attacker_uid/notes/n1` | `{ ownerId: "victim_uid", title: "x", ... }` | `PERMISSION_DENIED` |
| 4 | **Unverified Email Spoof** | `CREATE /users/u1` | `email_verified: false` in token, `{ emailVerified: true }` | `PERMISSION_DENIED` |
| 5 | **Shadow Field Injection** | `CREATE /users/u1/flashcards/f1` | Valid flashcard + `{ isAdmin: true, role: "superuser" }` | `PERMISSION_DENIED` |
| 6 | **Value Poisoning on Update** | `UPDATE /users/u1/notes/n1` | `{ title: 999999, updatedAt: request.time }` (wrong type) | `PERMISSION_DENIED` |
| 7 | **ID Poisoning** | `CREATE /users/u1/notes/bad..id$%` | Path ID containing disallowed characters or >128 chars | `PERMISSION_DENIED` |
| 8 | **Immutable Field Tampering** | `UPDATE /users/u1/courses/c1` | Mutating `createdAt` or `ownerId` | `PERMISSION_DENIED` |
| 9 | **Client Timestamp Forgery** | `CREATE /users/u1/studyTasks/t1` | `{ createdAt: Timestamp("2020-01-01") }` (`!= request.time`) | `PERMISSION_DENIED` |
| 10 | **Immutable Audit Tampering** | `UPDATE /users/u1/securityAudit/a1` | Attempt to edit or hide security log entry | `PERMISSION_DENIED` |
| 11 | **Resource Exhaustion (DoW)** | `CREATE /users/u1/documents/d1` | `rawText` of 500,000 chars (`> 200000` cap) | `PERMISSION_DENIED` |
| 12 | **Terminal Job State Tampering** | `UPDATE /users/u1/courseJobs/j1` | Updating a job whose `existing().status == 'completed'` | `PERMISSION_DENIED` |
