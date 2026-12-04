# Security Specification — Research AI Firestore Rules

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, created, updated, or deleted when `request.auth.uid == userId`, and `uid` is immutable and equals `userId`.
2. A `ResearchProject` at `/projects/{projectId}` can only be read, created, updated, or deleted by its `ownerId == request.auth.uid`. `ownerId` and `createdAt` are immutable.
3. A `ResearchConversation` at `/conversations/{conversationId}` can only be accessed by `ownerId == request.auth.uid`. If `projectId` is provided, that parent project must exist and belong to `request.auth.uid`.
4. A `ConversationMessage` at `/conversations/{conversationId}/messages/{messageId}` requires the parent `/conversations/{conversationId}` document to exist and have `ownerId == request.auth.uid` (Master Gate), and `data.conversationId == conversationId` and `data.ownerId == request.auth.uid`.
5. A `ResearchDocument` at `/documents/{documentId}` can only be accessed by `ownerId == request.auth.uid`. If `projectId` is provided, that parent project must exist and belong to `request.auth.uid`. `tags` is bounded (`<= 10`) and validated.
6. A `SavedFinding` at `/savedFindings/{findingId}` can only be accessed by `ownerId == request.auth.uid`. Optional `projectId`, `conversationId`, or `documentId` references are verified to belong to the user on creation.
7. All `list` rules explicitly enforce `resource.data.ownerId == request.auth.uid` (or deny listing `/users`) with zero `get()`/`exists()` calls inside `allow list`.
8. All timestamps (`createdAt`, `updatedAt`) must equal `request.time` on write, and `createdAt` is immutable on update.
9. All shadow/ghost fields are blocked by `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update.

## 2. Dirty Dozen Adversarial Payloads
1. **Unauthenticated read on `/users/{uid}`** -> `PERMISSION_DENIED`.
2. **Cross-user read on `/users/{otherUid}`** -> `PERMISSION_DENIED`.
3. **Shadow field `isAdmin: true` on `/users/{uid}` create** -> `PERMISSION_DENIED`.
4. **UID spoofing (`ownerId: 'victim'`) on `/projects/{id}` create** -> `PERMISSION_DENIED`.
5. **1.5KB junk document ID poisoning on `/projects/{hugeId}`** -> `PERMISSION_DENIED`.
6. **Client-forged `createdAt` timestamp on `/conversations/{id}` create** -> `PERMISSION_DENIED`.
7. **Orphan message write under non-existent or unowned `/conversations/{otherId}/messages/{msgId}`** -> `PERMISSION_DENIED`.
8. **Mutation of immutable `ownerId` or `createdAt` on `/projects/{id}` update** -> `PERMISSION_DENIED`.
9. **Blanket list query on `/users`** -> `PERMISSION_DENIED`.
10. **Oversized `tags` array (`size > 10`) or invalid element type on `/documents/{id}`** -> `PERMISSION_DENIED`.
11. **Oversized `text` (`> 20000` chars) on `/conversations/{cid}/messages/{mid}`** -> `PERMISSION_DENIED`.
12. **Type-poisoned `status: 123` on `/projects/{id}` update** -> `PERMISSION_DENIED`.
